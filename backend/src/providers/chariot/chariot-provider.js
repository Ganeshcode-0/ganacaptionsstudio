'use strict';

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError, ValidationError } = require('../../errors/app-errors');

const MAX_CHARIOT_AUDIO_BYTES = 50 * 1024 * 1024;

class ChariotProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('chariot', options);
    this.baseUrl = (options.baseUrl || 'https://api.chariot.in').replace(/\/+$/, '');
    this.model = options.model || 'chariot-1-asr-realtime';
  }

  async testConnection() {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'chariot', status: 'unconfigured' };
    }
    // File transcription is billable, so don't issue a hidden test transcription.
    return {
      success: false,
      configured: true,
      provider: 'chariot',
      status: 'configured_unverified',
      message: 'API key is configured. Verify it with a real transcription request.'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    if (audioBuffer.length > MAX_CHARIOT_AUDIO_BYTES) {
      throw new ValidationError(`Chariot audio upload exceeds ${MAX_CHARIOT_AUDIO_BYTES} bytes (50 MB limit).`);
    }
    const canonicalLang = this.normalizeLanguage(options.language || 'auto');
    const mappedLang = this.mapLanguage(canonicalLang);
    const model = options.model || this.model;
    const requestedStyle = String(options.style || '').toLowerCase();
    const scriptMode = String(options.scriptMode || '').toLowerCase();
    const style = ['codemix', 'native'].includes(requestedStyle)
      ? requestedStyle
      : (['tenglish', 'romanized'].includes(scriptMode) ? 'codemix' : 'native');

    const fields = [
      { name: 'model_type', value: model },
      { name: 'mode', value: 'high_accuracy' },
      { name: 'style', value: style },
      { name: 'include_timestamps', value: 'true' }
    ];
    if (mappedLang) fields.push({ name: 'language', value: mappedLang });

    const mimeType = options.mimeType || 'audio/wav';
    const filename = mimeType.includes('webm')
      ? 'audio.webm'
      : (mimeType.includes('mpeg') || mimeType.includes('mp3') ? 'audio.mp3' : 'audio.wav');
    const { contentType, body } = buildMultipartBody(
      fields,
      [{ name: 'input_audio_file', filename, contentType: mimeType, buffer: audioBuffer }]
    );

    const { data } = await this.requestJsonWithRetry(
      this.baseUrl + '/v1/asr/transcribe',
      {
        method: 'POST',
        headers: { 'chariotai-api-key': this.apiKey, 'Content-Type': contentType },
        body
      },
      options
    );

    if (!data || typeof data.text !== 'string') {
      throw new ProviderError('Chariot response is missing the transcript text.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'chariot'
      });
    }

    const timedWords = Array.isArray(data.words)
      ? data.words.filter(word => word &&
          typeof (word.text || word.word) === 'string' &&
          Number.isFinite(Number(word.start)) &&
          Number.isFinite(Number(word.end)) &&
          Number(word.end) > Number(word.start))
        .map(word => ({
          word: String(word.text || word.word).trim(),
          start: Number(word.start),
          end: Number(word.end),
          timing_source: 'estimated'
        })).filter(word => word.word.length > 0)
      : [];

    const durationSec = Math.max(
      0.5,
      Number(data.duration) || 0,
      Number(options.durationSec) || 0,
      timedWords.length ? timedWords[timedWords.length - 1].end : 0
    );
    const text = data.text.trim();
    const words = timedWords.length > 0 ? timedWords : buildEstimatedWords(text, 0, durationSec);
    const hasTranscript = Boolean(text || words.length);
    const start = words.length ? words[0].start : 0;
    const end = words.length ? Math.max(start + 0.04, words[words.length - 1].end) : durationSec;
    const segments = hasTranscript ? [{
      start,
      end,
      text: text || words.map(word => word.word).join(' '),
      textTelugu: canonicalLang === 'te' ? text : '',
      textTenglish: style === 'codemix' ? text : '',
      textEnglish: canonicalLang === 'en' ? text : '',
      timing_source: 'estimated',
      words
    }] : [];

    return {
      provider: 'chariot',
      model: data.model_type || model,
      language: data.language || mappedLang || canonicalLang,
      requestId: data.request_id || undefined,
      timing_source: 'estimated',
      timing_note: timedWords.length > 0
        ? 'Chariot returns estimated word boundaries, not measured ASR word timestamps.'
        : 'Word boundaries were estimated by Gana because Chariot did not return timestamp data.',
      segments
    };
  }
}

module.exports = { ChariotProvider, MAX_CHARIOT_AUDIO_BYTES };
