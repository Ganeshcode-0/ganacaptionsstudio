/**
 * ElevenLabs Scribe adapter (scribe_v1) supporting regional Indian ISO-639-3 codes and word tokens.
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');

class ElevenLabsProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('elevenlabs', options);
    this.baseUrl = options.baseUrl || 'https://api.elevenlabs.io';
    this.model = options.model || 'scribe_v1';
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'elevenlabs', status: 'unconfigured' };
    }
    await this.requestJsonWithRetry(
      `${this.baseUrl}/v1/models`,
      { method: 'GET', headers: { 'xi-api-key': this.apiKey } },
      { ...options, maxRetries: 0 }
    );
    return {
      success: true,
      configured: true,
      provider: 'elevenlabs',
      status: 'connected'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const langCode = this.mapLanguage(options.language || 'auto');

    const selectedModel = options.model || this.model;
    const fields = [{ name: 'model_id', value: selectedModel }];
    if (langCode) {
      fields.push({ name: 'language_code', value: langCode });
    }

    const { contentType, body } = buildMultipartBody(
      fields,
      [{ name: 'file', filename: 'audio.wav', contentType: 'audio/wav', buffer: audioBuffer }]
    );

    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/v1/speech-to-text`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': this.apiKey,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    if (!data || typeof data.text !== 'string') {
      throw new ProviderError('ElevenLabs response missing text field.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'elevenlabs'
      });
    }

    const rawWords = Array.isArray(data.words)
      ? data.words
          .filter(w => w && w.type === 'word' && typeof w.text === 'string' && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
          .map(w => ({ word: w.text, start: Number(w.start), end: Number(w.end), timing_source: 'asr_word' }))
      : [];

    const hasRealWords = rawWords.length > 0;
    const words = hasRealWords ? rawWords : buildEstimatedWords(data.text, 0, Number(options.durationSec) || undefined);
    const start = words.length > 0 ? words[0].start : 0;
    const end = words.length > 0 ? words[words.length - 1].end : Math.max(0.5, Number(options.durationSec) || 1);

    return {
      provider: 'elevenlabs',
      model: selectedModel,
      timing_source: hasRealWords ? 'asr_word' : 'estimated',
      segments: [{
        start,
        end,
        text: data.text,
        textTelugu: (langCode === 'tel' || data.language_code === 'tel') ? data.text : '',
        textTenglish: '',
        textEnglish: (langCode === 'eng' || data.language_code === 'eng') ? data.text : '',
        timing_source: hasRealWords ? 'asr_word' : 'estimated',
        words
      }]
    };
  }
}

module.exports = { ElevenLabsProvider };
