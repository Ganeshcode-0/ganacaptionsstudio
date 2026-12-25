/**
 * Gnani Prisma v3 REST adapter.
 * The published response contains transcript text but does not document native
 * word-level timings. This adapter therefore returns words: [] and timing_source:
 * 'none'; it never invents per-word timestamps.
 */
const { BaseTranscriptionProvider, buildMultipartBody } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');

class GnaniProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('gnani', options);
    this.baseUrl = options.baseUrl || 'https://api.vachana.ai';
    this.model = options.model || 'prisma-v3.0';
  }

  async testConnection() {
    return {
      success: false,
      configured: this.isConfigured(),
      provider: 'gnani',
      status: this.isConfigured() ? 'configured_unverified' : 'unconfigured',
      message: 'Credentials are present. No audio was sent during this configuration check.'
    };
  }

  resolveFormat(options = {}) {
    const requested = String(options.mode || options.scriptMode || '').toLowerCase();
    if (['verbatim', 'transcribe', 'codemix', 'transliterate'].includes(requested)) return requested;
    if (requested === 'romanized' || requested === 'tenglish') return 'transliterate';
    if (requested === 'mixed') return 'codemix';
    return 'verbatim';
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);

    const language = this.normalizeLanguage(options.language || 'auto');
    const mappedLanguage = this.mapLanguage(language);
    const format = this.resolveFormat(options);
    const fields = [
      { name: 'model', value: this.model },
      { name: 'format', value: format },
      { name: 'itn_native_numerals', value: 'true' }
    ];
    if (mappedLanguage) {
      fields.push({ name: 'language_code', value: mappedLanguage });
      if (mappedLanguage !== 'indic-auto') {
        fields.push({ name: 'preferred_language', value: mappedLanguage });
      }
    }

    const { contentType, body } = buildMultipartBody(fields, [{
      name: 'audio_file',
      filename: 'audio.wav',
      contentType: options.mimeType || 'audio/wav',
      buffer: audioBuffer
    }]);

    const { data } = await this.requestJsonWithRetry(
      this.baseUrl + '/stt/v3',
      {
        method: 'POST',
        headers: {
          'X-API-Key-ID': this.apiKey,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    const transcript = String(data?.transcript || data?.text || '').trim();
    if (data?.success === false || !transcript) {
      throw new ProviderError('Gnani Prisma response did not contain a successful transcript.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'gnani'
      });
    }

    return {
      provider: 'gnani',
      model: this.model,
      requestId: data.request_id || null,
      language: mappedLanguage || language,
      timing_source: 'none',
      segments: [{
        start: 0,
        end: Number(options.durationSec) > 0 ? Number(options.durationSec) : 0,
        text: transcript,
        words: []
      }]
    };
  }
}

module.exports = { GnaniProvider };
