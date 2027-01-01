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
    this.apiKeys = this._collectKeys(options);
    this._activeKeyIndex = 0;
    if (!this.apiKey && this.apiKeys.length) {
      this.apiKey = this.apiKeys[0];
    }
  }

  _collectKeys(options = {}) {
    const keys = [];
    const add = (k) => {
      const s = String(k || '').trim();
      if (s && !keys.includes(s)) keys.push(s);
    };
    add(options.apiKey || this.apiKey);
    if (Array.isArray(options.apiKeys)) {
      options.apiKeys.forEach(add);
    }
    if (typeof process !== 'undefined' && process.env) {
      add(process.env.ELEVENLABS_API_KEY);
      for (let i = 1; i <= 15; i += 1) {
        add(process.env[`ELEVEN_LAB_API_${i}`]);
        add(process.env[`ELEVENLABS_API_KEY_${i}`]);
      }
    }
    return keys;
  }

  getApiKeys() {
    if (!this.apiKeys.length && this.apiKey) this.apiKeys = [this.apiKey];
    if (this.apiKey && !this.apiKeys.includes(this.apiKey)) {
      this.apiKeys = [this.apiKey, ...this.apiKeys];
    }
    return this.apiKeys;
  }

  isConfigured() {
    return this.getApiKeys().length > 0;
  }

  _shouldFailoverKey(err) {
    const status = Number(err?.upstreamStatus || err?.statusCode || err?.status || 0);
    if ([401, 402, 403, 429].includes(status)) return true;
    const msg = String(err?.message || '').toLowerCase();
    return /quota|credit|exceeded|limit|unauthorized|invalid.*api.*key|insufficient/.test(msg);
  }

  async _withKeyRotation(fn) {
    this.requireConfigured();
    const keys = this.getApiKeys();
    const total = keys.length;
    let lastError = null;
    for (let offset = 0; offset < total; offset += 1) {
      const idx = (this._activeKeyIndex + offset) % total;
      const key = keys[idx];
      try {
        const result = await fn(key);
        this._activeKeyIndex = idx;
        this.apiKey = key;
        return result;
      } catch (err) {
        lastError = err;
        if (offset < total - 1 && this._shouldFailoverKey(err)) {
          continue;
        }
        throw err;
      }
    }
    throw lastError;
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'elevenlabs', status: 'unconfigured' };
    }
    await this._withKeyRotation((key) => this.requestJsonWithRetry(
      `${this.baseUrl}/v1/models`,
      { method: 'GET', headers: { 'xi-api-key': key } },
      { ...options, maxRetries: 0 }
    ));
    return {
      success: true,
      configured: true,
      keyCount: this.getApiKeys().length,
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

    const { data } = await this._withKeyRotation((key) => this.requestJsonWithRetry(
      `${this.baseUrl}/v1/speech-to-text`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': key,
          'Content-Type': contentType
        },
        body
      },
      options
    ));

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
