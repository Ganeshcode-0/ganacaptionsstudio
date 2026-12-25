/**
 * Chariot file ASR adapter.
 * Word timestamps returned by this endpoint are provider estimates, not native
 * token-alignment guarantees. Preserve that distinction in the normalized result.
 */
const { BaseTranscriptionProvider, buildMultipartBody } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');

class ChariotProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('chariot', options);
    this.baseUrl = options.baseUrl || 'https://api.chariot.in';
    this.model = options.model || 'chariot-1-asr-realtime';
  }

  async testConnection() {
    return {
      success: false,
      configured: this.isConfigured(),
      provider: 'chariot',
      status: this.isConfigured() ? 'configured_unverified' : 'unconfigured',
      message: 'Credentials are present. No credit-consuming test transcription was sent.'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);

    const language = this.normalizeLanguage(options.language || 'auto');
    const mappedLanguage = this.mapLanguage(language);
    const scriptMode = String(options.scriptMode || options.mode || 'codemix').toLowerCase();
    const style = ['native', 'codemix'].includes(scriptMode) ? scriptMode : 'codemix';
    const fields = [
      { name: 'model_type', value: this.model },
      { name: 'mode', value: 'high_accuracy' },
      { name: 'style', value: style },
      { name: 'include_timestamps', value: 'true' }
    ];
    if (mappedLanguage) fields.push({ name: 'language', value: mappedLanguage });

    const { contentType, body } = buildMultipartBody(fields, [{
      name: 'input_audio_file',
      filename: 'audio.wav',
      contentType: options.mimeType || 'audio/wav',
      buffer: audioBuffer
    }]);

    const { data } = await this.requestJsonWithRetry(
      this.baseUrl + '/v1/asr/transcribe',
      {
        method: 'POST',
        headers: {
          'chariotai-api-key': this.apiKey,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    const transcript = String(data?.text || data?.transcript || '').trim();
    if (!transcript) {
      throw new ProviderError('Chariot response did not contain a transcript.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'chariot'
      });
    }

    const words = Array.isArray(data.words)
      ? data.words
          .filter(w => w && typeof (w.text || w.word) === 'string' &&
            Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)) &&
            Number(w.end) >= Number(w.start))
          .map(w => ({
            word: String(w.text || w.word).trim(),
            start: Number(w.start),
            end: Number(w.end),
            timing_source: 'provider_estimated'
          }))
          .filter(w => w.word)
      : [];

    const duration = Number(data.duration || options.durationSec || 0);
    const start = words.length ? words[0].start : 0;
    const end = words.length ? words[words.length - 1].end : duration;

    return {
      provider: 'chariot',
      model: data.model_type || this.model,
      requestId: data.request_id || null,
      language: mappedLanguage || language,
      timing_source: words.length ? 'provider_estimated' : 'none',
      segments: [{
        start,
        end,
        text: transcript,
        words
      }]
    };
  }
}

module.exports = { ChariotProvider };
