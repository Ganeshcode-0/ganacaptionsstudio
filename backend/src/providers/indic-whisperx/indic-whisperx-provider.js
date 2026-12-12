/**
 * Self-hosted Open-Source Indic Speech + Alignment Sidecar Adapter
 * Connects cleanly to a Python GPU worker running:
 *   - Silero VAD (MIT) for speech-boundary pause segmentation
 *   - AI4Bharat IndicConformer / WhisperX (MIT / BSD-2-Clause) for millisecond forced word timestamps
 *   - AI4Bharat IndicXlit (MIT) for native script <-> Romanized (Tenglish/Hinglish/Tanglish) output
 * Stays cleanly unconfigured until INDIC_ASR_URL is set.
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');

class IndicWhisperXProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('indic_whisperx', { ...options, apiKey: options.serviceUrl || '' });
    this.serviceUrl = String(options.serviceUrl || '').replace(/\/+$/, '');
    this.authToken = String(options.authToken || '');
  }

  isConfigured() {
    return /^https?:\/\/.+/.test(this.serviceUrl);
  }

  requireConfigured() {
    if (!this.isConfigured()) {
      throw new ProviderError('Indic WhisperX/IndicConformer sidecar URL (INDIC_ASR_URL) is not configured.', {
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 400,
        provider: this.name,
        retryable: false
      });
    }
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: this.name, status: 'unconfigured' };
    }
    const headers = {};
    if (this.authToken) headers.Authorization = `Bearer ${this.authToken}`;
    const { data } = await this.requestJsonWithRetry(
      `${this.serviceUrl}/health`,
      { method: 'GET', headers },
      { ...options, maxRetries: 0 }
    );
    return {
      success: Boolean(data?.ok !== false),
      configured: true,
      provider: this.name,
      status: 'connected',
      models: data?.models || ['silero-vad', 'indicconformer', 'whisperx', 'indicxlit'],
      message: 'Connected to Indic WhisperX/Conformer alignment worker!'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const canonicalLang = this.normalizeLanguage(options.language || 'auto');
    const mappedLang = this.mapLanguage(canonicalLang);

    const fields = [
      { name: 'language', value: mappedLang || 'auto' },
      { name: 'romanize', value: 'true' },
      { name: 'word_timestamps', value: 'true' }
    ];
    const { contentType, body } = buildMultipartBody(
      fields,
      [{ name: 'file', filename: 'audio.wav', contentType: options.mimeType || 'audio/wav', buffer: audioBuffer }]
    );

    const headers = { 'Content-Type': contentType };
    if (this.authToken) headers.Authorization = `Bearer ${this.authToken}`;

    const { data } = await this.requestJsonWithRetry(
      `${this.serviceUrl}/v1/transcribe-align`,
      { method: 'POST', headers, body },
      options
    );

    if (!data || !Array.isArray(data.segments)) {
      throw new ProviderError('Indic WhisperX sidecar response missing segments array.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: this.name
      });
    }

    let hasAnyRealWords = false;
    const segments = data.segments
      .map((seg) => {
        const text = String(seg.text || '').trim();
        if (!text) return null;
        const start = Number.isFinite(Number(seg.start)) ? Number(seg.start) : 0;
        const endRaw = Number(seg.end);
        const end = Number.isFinite(endRaw) && endRaw > start ? endRaw : start + 0.5;
        const rawWords = Array.isArray(seg.words)
          ? seg.words
              .filter(w => w && typeof (w.word || w.text) === 'string' && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
              .map(w => ({
                word: String(w.word || w.text).trim(),
                romanized: String(w.romanized || w.textTenglish || '').trim(),
                start: Number(w.start),
                end: Number(w.end),
                confidence: Number.isFinite(Number(w.confidence)) ? Number(w.confidence) : undefined,
                timing_source: 'asr_word'
              }))
              .filter(w => w.word.length > 0)
          : [];
        const segReal = rawWords.length > 0;
        if (segReal) hasAnyRealWords = true;
        const words = segReal ? rawWords : buildEstimatedWords(text, start, end);
        const textTenglish = String(seg.textRomanized || seg.textTenglish || words.map(w => w.romanized || '').join(' ')).trim();
        return {
          start,
          end,
          text,
          textTelugu: canonicalLang === 'te' ? text : '',
          textTenglish,
          textEnglish: canonicalLang === 'en' ? text : String(seg.textEnglish || ''),
          timing_source: segReal ? 'asr_word' : 'estimated',
          words
        };
      })
      .filter(Boolean);

    return {
      provider: this.name,
      model: data.model || 'whisperx-indicconformer',
      language: data.language || mappedLang || canonicalLang,
      timing_source: hasAnyRealWords ? 'asr_word' : 'estimated',
      segments
    };
  }
}

module.exports = { IndicWhisperXProvider };
