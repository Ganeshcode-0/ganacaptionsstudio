/**
 * Sarvam AI transcription adapter (saaras:v4) supporting all 5 modes
 * (transcribe, translit, codemix, translate, verbatim), word-level timestamps,
 * synchronous REST (<= 30s), and Batch API (> 30s).
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');
const { transliterationEngine } = require('../../utils/transliteration');

const SARVAM_MODES = Object.freeze(['transcribe', 'translit', 'codemix', 'translate', 'verbatim']);
const SARVAM_SYNC_MAX_SEC = 30;

class SarvamProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('sarvam', options);
    this.baseUrl = options.baseUrl || 'https://api.sarvam.ai';
    this.model = options.model || 'saaras:v4';
  }

  async testConnection() {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'sarvam', status: 'unconfigured' };
    }
    // Sarvam has no documented lightweight unbilled ping endpoint; report configured-unverified honestly
    return {
      success: false,
      configured: true,
      provider: 'sarvam',
      status: 'configured_unverified',
      message: 'Sarvam API key is configured, but live remote validation requires a transcription call.'
    };
  }

  resolveMode(options = {}) {
    if (options.mode && SARVAM_MODES.includes(String(options.mode).toLowerCase())) {
      return String(options.mode).toLowerCase();
    }
    const sm = String(options.scriptMode || '').toLowerCase();
    if (sm === 'tenglish' || sm === 'romanized') return 'translit';
    if (sm === 'mixed') return 'codemix';
    if (sm === 'english') return 'translate';
    return 'transcribe';
  }

  estimateDurationSec(audioBuffer, options = {}) {
    if (Number.isFinite(Number(options.durationSec)) && Number(options.durationSec) > 0) {
      return Number(options.durationSec);
    }
    const isWav = audioBuffer.length > 44 && audioBuffer.toString('ascii', 0, 4) === 'RIFF';
    return isWav ? Math.max(0.5, (audioBuffer.length - 44) / 32000) : 15;
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const langCode = this.mapLanguage(options.language || 'te');
    const mode = this.resolveMode(options);
    const durationSec = this.estimateDurationSec(audioBuffer, options);
    const selectedModel = options.model || this.model;

    if (durationSec > SARVAM_SYNC_MAX_SEC) {
      return this.transcribeBatch(audioBuffer, { ...options, langCode, mode, durationSec, model: selectedModel });
    }

    const { contentType, body } = buildMultipartBody(
      [
        { name: 'model', value: selectedModel },
        { name: 'mode', value: mode },
        ...(langCode !== 'unknown' ? [{ name: 'language_code', value: langCode }] : []),
        { name: 'with_timestamps', value: 'true' }
      ],
      [{ name: 'file', filename: 'audio.wav', contentType: 'audio/wav', buffer: audioBuffer }]
    );

    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/speech-to-text`,
      {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    return this._normalizeSarvamResponse(data, { langCode, mode, durationSec, isBatch: false, model: selectedModel });
  }

  async transcribeBatch(audioBuffer, options = {}) {
    const langCode = options.langCode || this.mapLanguage(options.language || 'te');
    const mode = options.mode || this.resolveMode(options);

    // 1. Initialize Batch Job
    const { data: jobInit } = await this.requestJsonWithRetry(
      `${this.baseUrl}/speech-to-text/job/v1`,
      {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          job_parameters: {
            model: options.model || this.model,
            mode,
            ...(langCode !== 'unknown' ? { language_code: langCode } : {}),
            with_timestamps: true
          }
        })
      },
      options
    );

    const jobId = jobInit?.job_id;
    if (!jobId) {
      throw new ProviderError('Sarvam Batch API did not return a job_id.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'sarvam'
      });
    }

    // 2. Get Upload URL & Upload Audio
    const { data: uploadMeta } = await this.requestJsonWithRetry(
      `${this.baseUrl}/speech-to-text/job/v1/upload-files`,
      {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ job_id: jobId, files: ['audio.wav'] })
      },
      options
    );

    const uploadUrl = uploadMeta?.upload_urls?.['audio.wav']?.file_url;
    if (uploadUrl) {
      await this.fetchImpl(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'audio/wav', 'x-ms-blob-type': 'BlockBlob' },
        body: audioBuffer,
        signal: options.signal
      });
    }

    // 3. Start Job
    await this.requestJsonWithRetry(
      `${this.baseUrl}/speech-to-text/job/v1/${encodeURIComponent(jobId)}/start`,
      { method: 'POST', headers: { 'api-subscription-key': this.apiKey } },
      options
    );

    // 4. Poll until Completed
    const maxPolls = Number(options.maxBatchPolls) || 40;
    const pollDelayMs = Number(options.batchPollIntervalMs ?? 500);
    let finalStatus = null;
    for (let i = 0; i < maxPolls; i++) {
      const { data: statusData } = await this.requestJsonWithRetry(
        `${this.baseUrl}/speech-to-text/job/v1/${encodeURIComponent(jobId)}/status`,
        { method: 'GET', headers: { 'api-subscription-key': this.apiKey } },
        options
      );
      if (statusData?.job_state === 'Completed') {
        finalStatus = statusData;
        break;
      }
      if (statusData?.job_state === 'Failed') {
        throw new ProviderError(statusData?.error_message || 'Sarvam Batch job failed.', {
          code: 'PROVIDER_JOB_FAILED',
          statusCode: 502,
          provider: 'sarvam'
        });
      }
      if (pollDelayMs > 0) await new Promise(r => setTimeout(r, pollDelayMs));
    }

    if (!finalStatus) {
      throw new ProviderError('Sarvam Batch job timed out.', {
        code: 'PROVIDER_TIMEOUT',
        statusCode: 504,
        provider: 'sarvam'
      });
    }

    const transcriptPayload = finalStatus?.result || finalStatus;
    return this._normalizeSarvamResponse(transcriptPayload, { langCode, mode, durationSec: options.durationSec, isBatch: true, model: options.model || this.model });
  }

  _normalizeSarvamResponse(data, { langCode, mode, durationSec, isBatch, model }) {
    if (!data || typeof data.transcript !== 'string') {
      throw new ProviderError('Sarvam response missing transcript field.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'sarvam'
      });
    }

    // Prefer saaras:v4 `words: [{ text, start, end }]`, fallback to legacy `timestamps`
    const apiWords = Array.isArray(data.words) && data.words.length > 0
      ? data.words
          .filter(w => w && typeof (w.text || w.word) === 'string' && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
          .map((w, idx) => ({
            id: w.id || w.wordId || `w_${idx + 1}`,
            word: String(w.text || w.word).trim(),
            start: Number(w.start),
            end: Number(w.end),
            timing_source: 'asr_word'
          }))
      : null;

    const timestamps = data.timestamps;
    const legacyParallelWords = !apiWords && Boolean(
      timestamps &&
      Array.isArray(timestamps.words) &&
      Array.isArray(timestamps.start_time_seconds) &&
      Array.isArray(timestamps.end_time_seconds) &&
      timestamps.words.length > 0 &&
      timestamps.words.length === timestamps.start_time_seconds.length &&
      timestamps.words.length === timestamps.end_time_seconds.length
    )
      ? timestamps.words.map((word, idx) => ({
          id: `w_${idx + 1}`,
          word: String(word),
          start: Number(timestamps.start_time_seconds[idx]),
          end: Number(timestamps.end_time_seconds[idx]),
          timing_source: 'asr_word'
        }))
      : null;

    const legacyObjectWords = !apiWords && !legacyParallelWords && Array.isArray(timestamps) && timestamps.length > 0
      ? timestamps
          .filter(w => w && typeof (w.text || w.word) === 'string' && Number.isFinite(Number(w.start_time_seconds ?? w.start)) && Number.isFinite(Number(w.end_time_seconds ?? w.end)))
          .map((w, idx) => ({
            id: w.id || w.wordId || `w_${idx + 1}`,
            word: String(w.text || w.word).trim(),
            start: Number(w.start_time_seconds ?? w.start),
            end: Number(w.end_time_seconds ?? w.end),
            timing_source: 'asr_word'
          }))
      : null;

    const legacyWords = legacyParallelWords || legacyObjectWords;
    const hasWordTimings = Boolean((apiWords && apiWords.length > 0) || (legacyWords && legacyWords.length > 0));
    const rawWords = hasWordTimings
      ? (apiWords || legacyWords)
      : buildEstimatedWords(data.transcript, 0, Number(durationSec) || undefined);

    const words = rawWords.map((w, idx) => {
      const roman = mode === 'translit' ? w.word : transliterationEngine.toRomanized(w.word);
      return {
        ...w,
        id: w.id || `w_${idx + 1}`,
        romanized: roman,
        textTenglish: roman
      };
    });

    const start = words.length > 0 ? words[0].start : 0;
    const end = words.length > 0 ? words[words.length - 1].end : Math.max(0.5, Number(durationSec) || 1);
    const resolvedLang = data.language_code || langCode;
    const segTextTenglish = mode === 'translit'
      ? data.transcript
      : (mode === 'translate' ? '' : transliterationEngine.toRomanized(data.transcript));

    return {
      provider: 'sarvam',
      model: model || this.model,
      mode,
      batch: Boolean(isBatch),
      language: resolvedLang,
      languageCode: resolvedLang,
      timing_source: hasWordTimings ? 'asr_word' : 'estimated',
      segments: [{
        start,
        end,
        text: data.transcript,
        textTelugu: String(resolvedLang).startsWith('te') && mode !== 'translit' && mode !== 'translate' ? data.transcript : '',
        textTenglish: segTextTenglish,
        textEnglish: mode === 'translate' ? data.transcript : '',
        timing_source: hasWordTimings ? 'asr_word' : 'estimated',
        words
      }]
    };
  }
}

module.exports = { SarvamProvider, SARVAM_MODES, SARVAM_SYNC_MAX_SEC };
