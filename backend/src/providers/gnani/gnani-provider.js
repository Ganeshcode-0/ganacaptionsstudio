/**
 * Gnani Prisma v3.0 speech-to-text adapter.
 *
 * REST is used for short clips. Longer WAV audio is submitted through Gnani's
 * Batch Jobs API. Prisma v3.0 does not expose word-level timestamps, so every
 * returned word boundary is explicitly marked as estimated.
 */
'use strict';

const crypto = require('crypto');
const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError, ValidationError } = require('../../errors/app-errors');
const { transliterationEngine } = require('../../../../js/transliteration');

const GNANI_REST_MAX_SECONDS = 30;
const GNANI_BATCH_MAX_FILE_BYTES = 9 * 1024 * 1024;
const GNANI_BATCH_MAX_FILES = 100;

function buildBatchMultipart(config, chunks) {
  const boundary = '----GanaGnaniBoundary' + crypto.randomBytes(12).toString('hex');
  const parts = [];
  parts.push(Buffer.from(
    '--' + boundary + '\r\nContent-Disposition: form-data; name="config"\r\nContent-Type: application/json\r\n\r\n' +
    JSON.stringify(config) + '\r\n',
    'utf8'
  ));
  for (const chunk of chunks) {
    parts.push(Buffer.from(
      '--' + boundary + '\r\nContent-Disposition: form-data; name="files"; filename="' +
      chunk.filename + '"\r\nContent-Type: audio/wav\r\n\r\n',
      'utf8'
    ));
    parts.push(chunk.buffer);
    parts.push(Buffer.from('\r\n', 'utf8'));
  }
  parts.push(Buffer.from('--' + boundary + '--\r\n', 'utf8'));
  return {
    contentType: 'multipart/form-data; boundary=' + boundary,
    body: Buffer.concat(parts)
  };
}

function splitWavForBatch(audioBuffer, maxFileBytes = GNANI_BATCH_MAX_FILE_BYTES) {
  if (audioBuffer.length <= maxFileBytes) {
    return [{ filename: 'audio-000.wav', buffer: audioBuffer, offsetSec: 0 }];
  }
  const isSimplePcmWav = Buffer.isBuffer(audioBuffer) &&
    audioBuffer.length > 44 &&
    audioBuffer.toString('ascii', 0, 4) === 'RIFF' &&
    audioBuffer.toString('ascii', 8, 12) === 'WAVE' &&
    audioBuffer.toString('ascii', 12, 16) === 'fmt ' &&
    audioBuffer.toString('ascii', 36, 40) === 'data';
  if (!isSimplePcmWav) {
    throw new ValidationError('Gnani long-audio batch upload needs standard PCM WAV audio. The audio extractor did not return that format.');
  }

  const blockAlign = audioBuffer.readUInt16LE(32);
  const byteRate = audioBuffer.readUInt32LE(28);
  if (!blockAlign || !byteRate) {
    throw new ValidationError('Gnani batch could not read the PCM WAV audio format.');
  }

  const pcm = audioBuffer.subarray(44);
  const maxDataBytes = Math.floor((maxFileBytes - 44) / blockAlign) * blockAlign;
  if (maxDataBytes < blockAlign * 2) {
    throw new ValidationError('Gnani Batch chunk size is too small for valid PCM WAV audio.');
  }
  const desiredOverlapBytes = Math.floor(Math.min(byteRate * 1.25, maxDataBytes * 0.25) / blockAlign) * blockAlign;
  const stepBytes = Math.max(blockAlign, maxDataBytes - desiredOverlapBytes);
  const chunks = [];

  for (let start = 0; start < pcm.length; start += stepBytes) {
    const end = Math.min(pcm.length, start + maxDataBytes);
    const data = pcm.subarray(start, end);
    const header = Buffer.from(audioBuffer.subarray(0, 44));
    header.writeUInt32LE(36 + data.length, 4);
    header.writeUInt32LE(data.length, 40);
    chunks.push({
      filename: 'audio-' + String(chunks.length).padStart(3, '0') + '.wav',
      buffer: Buffer.concat([header, data]),
      offsetSec: Number((start / byteRate).toFixed(3))
    });
    if (end >= pcm.length) break;
    if (chunks.length >= GNANI_BATCH_MAX_FILES) {
      throw new ValidationError('Gnani Batch accepts at most 100 audio chunks per job. Use a shorter source file.');
    }
  }
  return chunks;
}

function mergeOverlappingTranscripts(values) {
  let merged = '';
  for (const value of values) {
    const next = String(value || '').trim();
    if (!next) continue;
    if (!merged) {
      merged = next;
      continue;
    }
    const left = merged.split(/\s+/);
    const right = next.split(/\s+/);
    let overlap = 0;
    const max = Math.min(16, left.length, right.length);
    for (let size = max; size > 0; size--) {
      const a = left.slice(-size).map(x => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
      const b = right.slice(0, size).map(x => x.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
      if (a.every((token, index) => token && token === b[index])) {
        overlap = size;
        break;
      }
    }
    merged = (merged + ' ' + right.slice(overlap).join(' ')).trim();
  }
  return merged;
}

class GnaniProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('gnani', options);
    this.baseUrl = (options.baseUrl || 'https://api.vachana.ai').replace(/\/+$/, '');
    this.model = options.model || 'prisma-v3.0';
  }

  async testConnection() {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'gnani', status: 'unconfigured' };
    }
    return {
      success: false,
      configured: true,
      provider: 'gnani',
      status: 'configured_unverified',
      message: 'Gnani API key is configured. The provider has no unbilled connection-check endpoint.'
    };
  }

  resolveFormat(options = {}) {
    const scriptMode = String(options.scriptMode || '').toLowerCase();
    const mode = String(options.mode || '').toLowerCase();
    if (scriptMode === 'tenglish' || scriptMode === 'romanized' || mode === 'translit' || mode === 'transliterate') {
      return 'transliterate';
    }
    if (mode === 'codemix' || scriptMode === 'mixed') return 'codemix';
    if (this.normalizeLanguage(options.language || 'auto') === 'en' || mode === 'translate') return 'transcribe';
    return 'verbatim';
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const languageCode = this.mapLanguage(options.language || 'auto') || 'indic-auto';
    const format = this.resolveFormat(options);
    const durationSec = Number(options.durationSec) > 0
      ? Number(options.durationSec)
      : this.estimateWavDuration(audioBuffer);

    if (durationSec <= GNANI_REST_MAX_SECONDS) {
      return this.transcribeRest(audioBuffer, { ...options, languageCode, format, durationSec });
    }
    return this.transcribeBatch(audioBuffer, { ...options, languageCode, format, durationSec });
  }

  estimateWavDuration(audioBuffer) {
    if (audioBuffer.length > 44 && audioBuffer.toString('ascii', 0, 4) === 'RIFF') {
      const byteRate = audioBuffer.readUInt32LE(28);
      if (byteRate > 0) return Math.max(0.5, (audioBuffer.length - 44) / byteRate);
    }
    return 1;
  }

  async transcribeRest(audioBuffer, options = {}) {
    const { contentType, body } = buildMultipartBody(
      [
        { name: 'model', value: options.model || this.model },
        { name: 'language_code', value: options.languageCode || 'indic-auto' },
        { name: 'format', value: options.format || 'verbatim' }
      ],
      [{ name: 'audio_file', filename: 'audio.wav', contentType: 'audio/wav', buffer: audioBuffer }]
    );
    const { data } = await this.requestJsonWithRetry(
      this.baseUrl + '/stt/v3',
      {
        method: 'POST',
        headers: { 'X-API-Key-ID': this.apiKey, 'Content-Type': contentType },
        body
      },
      options
    );
    return this.normalizeTranscript(data, options, false);
  }

  async transcribeBatch(audioBuffer, options = {}) {
    if (options.format === 'transliterate') {
      throw new ValidationError('Gnani Prisma v3.0 Batch does not support Tenglish/transliterate output for long recordings. Choose Telugu/native output or a different transcription provider.');
    }

    const chunks = splitWavForBatch(audioBuffer);
    const config = {
      model: options.model || this.model,
      language_code: options.languageCode || 'indic-auto',
      format: options.format || 'verbatim',
      mode: 'transcribe',
      with_diarization: false
    };
    const multipart = buildBatchMultipart(config, chunks);
    const headers = {
      'X-API-Key-ID': this.apiKey,
      'Content-Type': multipart.contentType
    };

    const { data: created } = await this.requestJsonWithRetry(
      this.baseUrl + '/stt/v3/batch/jobs',
      { method: 'POST', headers, body: multipart.body },
      options
    );
    const jobId = created && created.job_id;
    if (!jobId || typeof jobId !== 'string') {
      throw new ProviderError('Gnani Batch did not return a job_id.', {
        code: 'PROVIDER_MALFORMED_RESPONSE', statusCode: 502, provider: 'gnani'
      });
    }

    await this.requestJsonWithRetry(
      this.baseUrl + '/stt/v3/batch/jobs/' + encodeURIComponent(jobId) + '/start',
      { method: 'POST', headers: { 'X-API-Key-ID': this.apiKey } },
      options
    );

    const maxPolls = Math.max(1, Number(options.maxBatchPolls) || 60);
    const pollDelayMs = Math.max(0, Number(options.batchPollIntervalMs ?? 10_000));
    let completed = false;
    for (let poll = 0; poll < maxPolls; poll++) {
      const { data: statusData } = await this.requestJsonWithRetry(
        this.baseUrl + '/stt/v3/batch/jobs/' + encodeURIComponent(jobId),
        { method: 'GET', headers: { 'X-API-Key-ID': this.apiKey } },
        options
      );
      const status = String(statusData && (statusData.status || statusData.job_status) || '').toUpperCase();
      if (['COMPLETED', 'PARTIAL_FAILURE'].includes(status)) {
        completed = true;
        break;
      }
      if (['FAILED', 'START_FAILED', 'CANCELLED', 'CANCELED'].includes(status)) {
        throw new ProviderError((statusData && statusData.error_message) || ('Gnani Batch job ' + status.toLowerCase() + '.'), {
          code: 'PROVIDER_JOB_FAILED', statusCode: 502, provider: 'gnani'
        });
      }
      if (pollDelayMs > 0 && poll + 1 < maxPolls) {
        await new Promise((resolve, reject) => {
          const onAbort = () => {
            clearTimeout(timer);
            if (options.signal) options.signal.removeEventListener('abort', onAbort);
            reject(new ProviderError('Gnani Batch transcription was cancelled.', {
              code: 'REQUEST_CANCELLED', statusCode: 499, provider: 'gnani', retryable: false
            }));
          };
          const timer = setTimeout(() => {
            if (options.signal) options.signal.removeEventListener('abort', onAbort);
            resolve();
          }, pollDelayMs);
          if (options.signal) {
            if (options.signal.aborted) onAbort();
            else options.signal.addEventListener('abort', onAbort, { once: true });
          }
        });
      }
    }
    if (!completed) {
      throw new ProviderError('Gnani Batch transcription timed out. Try a shorter clip or increase the backend job timeout.', {
        code: 'PROVIDER_TIMEOUT', statusCode: 504, provider: 'gnani'
      });
    }

    const { data: filesPage } = await this.requestJsonWithRetry(
      this.baseUrl + '/stt/v3/batch/jobs/' + encodeURIComponent(jobId) + '/files?limit=100',
      { method: 'GET', headers: { 'X-API-Key-ID': this.apiKey } },
      options
    );
    const fileRecords = Array.isArray(filesPage && filesPage.data) ? filesPage.data : [];
    if (!fileRecords.length) {
      throw new ProviderError('Gnani Batch completed without transcript files.', {
        code: 'PROVIDER_EMPTY_RESPONSE', statusCode: 502, provider: 'gnani'
      });
    }
    const completedRecords = fileRecords.filter(record =>
      !record.status || String(record.status).toUpperCase() === 'COMPLETED'
    );
    if (completedRecords.length !== chunks.length) {
      const failed = fileRecords.filter(record => String(record.status || '').toUpperCase() !== 'COMPLETED');
      const firstFailure = failed[0]?.error_message || 'one or more source chunks did not complete';
      throw new ProviderError(
        'Gnani Batch transcribed ' + completedRecords.length + ' of ' + chunks.length +
        ' audio chunks. No partial transcript was applied. ' + firstFailure,
        { code: 'PROVIDER_JOB_FAILED', statusCode: 502, provider: 'gnani' }
      );
    }

    completedRecords.sort((a, b) => String(a.original_path || '').localeCompare(String(b.original_path || '')));
    const transcriptParts = [];
    const batchSegments = [];
    for (const record of completedRecords) {
      if (!record.transcript_url) {
        throw new ProviderError('Gnani Batch completed a file without a transcript URL.', {
          code: 'PROVIDER_MALFORMED_RESPONSE', statusCode: 502, provider: 'gnani'
        });
      }
      let resultUrl;
      try { resultUrl = new URL(record.transcript_url); } catch (_) {
        throw new ProviderError('Gnani returned an invalid transcript URL.', {
          code: 'PROVIDER_MALFORMED_RESPONSE', statusCode: 502, provider: 'gnani'
        });
      }
      if (resultUrl.protocol !== 'https:') {
        throw new ProviderError('Gnani returned a non-HTTPS transcript URL.', {
          code: 'PROVIDER_MALFORMED_RESPONSE', statusCode: 502, provider: 'gnani'
        });
      }
      const { data: transcriptDoc } = await this.requestJsonWithRetry(resultUrl.toString(), { method: 'GET' }, options);
      const fullText = transcriptDoc &&
        (transcriptDoc.full_transcript || transcriptDoc.transcript || transcriptDoc.text) || '';
      if (fullText) transcriptParts.push(fullText);

      const recordPath = String(record.original_path || record.file_name || record.filename || '');
      const chunk = chunks.find(item => recordPath.endsWith(item.filename)) || chunks[completedRecords.indexOf(record)];
      const offsetSec = Number(chunk?.offsetSec) || 0;
      const rawSegments = Array.isArray(transcriptDoc?.segments) ? transcriptDoc.segments : [];
      for (const raw of rawSegments) {
        const text = String(raw.text || '').trim();
        const localStart = Number(raw.start_time ?? raw.start);
        const localEnd = Number(raw.end_time ?? raw.end);
        if (!text || !Number.isFinite(localStart) || !Number.isFinite(localEnd) || localEnd <= localStart) continue;
        const start = Number((localStart + offsetSec).toFixed(3));
        const end = Number((localEnd + offsetSec).toFixed(3));
        const normalized = text.toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
        const duplicate = batchSegments.some(existing =>
          existing.normalized === normalized && Math.abs(existing.start - start) <= 1.5
        );
        if (duplicate) continue;
        batchSegments.push({
          start,
          end,
          text,
          speakerId: raw.speaker_id || undefined,
          normalized
        });
      }
    }

    batchSegments.sort((a, b) => a.start - b.start);
    const transcript = batchSegments.length
      ? batchSegments.map(segment => segment.text).join(' ')
      : mergeOverlappingTranscripts(transcriptParts);
    return this.normalizeTranscript({
      transcript,
      segments: batchSegments.map(({ normalized, ...segment }) => segment),
      detected_language_code: options.languageCode
    }, options, true);
  }

  normalizeTranscript(data, options = {}, isBatch = false) {
    if (data && data.success === false || !data || typeof data.transcript !== 'string') {
      const providerMessage = data && (data.error && data.error.message || data.message);
      throw new ProviderError(providerMessage || 'Gnani response did not contain a transcript.', {
        code: 'PROVIDER_MALFORMED_RESPONSE', statusCode: 502, provider: 'gnani'
      });
    }
    const transcript = data.transcript.trim();
    if (!transcript) {
      throw new ProviderError('Gnani returned an empty transcript.', {
        code: 'PROVIDER_EMPTY_RESPONSE', statusCode: 502, provider: 'gnani'
      });
    }

    const durationSec = Math.max(0.5, Number(options.durationSec) || 1);
    const language = data.detected_language_code || data.language_code || options.languageCode || 'auto';
    const isTelugu = String(language).toLowerCase().startsWith('te') || this.normalizeLanguage(options.language || '') === 'te';
    const isEnglish = String(language).toLowerCase().startsWith('en') || this.normalizeLanguage(options.language || '') === 'en';
    const isRomanized = options.format === 'transliterate';
    const romanized = isRomanized
      ? transcript
      : (transliterationEngine && transliterationEngine.toRomanized ? transliterationEngine.toRomanized(transcript) : '');
    const sourceSegments = Array.isArray(data.segments) ? data.segments : [];
    const normalizedSegments = sourceSegments.map(raw => {
      const text = String(raw.text || '').trim();
      const start = Number(raw.start);
      const end = Number(raw.end);
      if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
      return {
        start,
        end,
        text,
        textTelugu: isTelugu ? text : '',
        textTenglish: transliterationEngine?.toRomanized?.(text) || '',
        textEnglish: isEnglish ? text : '',
        speakerId: raw.speakerId || undefined,
        timing_source: 'estimated',
        words: buildEstimatedWords(text, start, end)
      };
    }).filter(Boolean);
    const fallbackWords = buildEstimatedWords(transcript, 0, durationSec);
    const segments = normalizedSegments.length ? normalizedSegments : [{
      start: 0,
      end: durationSec,
      text: transcript,
      textTelugu: isTelugu ? transcript : '',
      textTenglish: romanized,
      textEnglish: isEnglish ? transcript : '',
      timing_source: 'estimated',
      words: fallbackWords
    }];

    return {
      provider: 'gnani',
      model: options.model || this.model,
      language,
      languageCode: language,
      mode: options.format || 'verbatim',
      batch: Boolean(isBatch),
      timing_source: 'estimated',
      timing_note: 'Gnani provides segment boundaries for Batch results; Gana estimates individual word timings. REST word timings are estimated across the returned clip.',
      segments
    };
  }
}

module.exports = {
  GnaniProvider,
  GNANI_REST_MAX_SECONDS,
  GNANI_BATCH_MAX_FILE_BYTES,
  splitWavForBatch,
  mergeOverlappingTranscripts
};
