/**
 * Groq Whisper Large V3 adapter with verbose_json word timestamps and full language mapping.
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');

class GroqProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('groq', options);
    this.baseUrl = options.baseUrl || 'https://api.groq.com';
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'groq', status: 'unconfigured' };
    }
    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/openai/v1/models`,
      { method: 'GET', headers: { Authorization: `Bearer ${this.apiKey}` } },
      { ...options, maxRetries: 0 }
    );
    return {
      success: true,
      configured: true,
      provider: 'groq',
      status: 'connected',
      modelCount: Array.isArray(data?.data) ? data.data.length : 0
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const mappedLang = this.mapLanguage(options.language || 'auto');

    const fields = [
      { name: 'model', value: 'whisper-large-v3' },
      { name: 'response_format', value: 'verbose_json' },
      { name: 'timestamp_granularities[]', value: 'word' },
      { name: 'timestamp_granularities[]', value: 'segment' }
    ];
    if (mappedLang) {
      fields.push({ name: 'language', value: mappedLang });
    }

    const { contentType, body } = buildMultipartBody(
      fields,
      [{ name: 'file', filename: 'audio.wav', contentType: 'audio/wav', buffer: audioBuffer }]
    );

    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/openai/v1/audio/transcriptions`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    if (!data || typeof data.text !== 'string') {
      throw new ProviderError('Groq response missing text transcript.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'groq'
      });
    }

    const apiWords = Array.isArray(data.words)
      ? data.words
          .filter(w => w && typeof w.word === 'string' && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
          .map(w => ({ word: w.word.trim(), start: Number(w.start), end: Number(w.end), timing_source: 'asr_word' }))
      : [];

    const hasRealWords = apiWords.length > 0;
    const rawSegs = Array.isArray(data.segments) && data.segments.length > 0
      ? data.segments
      : [{ start: 0, end: Number(data.duration) || 1, text: data.text }];

    const segments = rawSegs.map((seg) => {
      const sStart = Number(seg.start) || 0;
      const sEnd = Number(seg.end) > sStart ? Number(seg.end) : sStart + 0.5;
      const segWords = hasRealWords
        ? apiWords.filter(w => w.start >= sStart - 0.05 && w.end <= sEnd + 0.05)
        : [];
      const resolvedWords = segWords.length > 0 ? segWords : buildEstimatedWords(seg.text || '', sStart, sEnd);
      const source = segWords.length > 0 ? 'asr_word' : 'estimated';
      return {
        start: sStart,
        end: sEnd,
        text: String(seg.text || '').trim(),
        textTelugu: mappedLang === 'te' ? String(seg.text || '').trim() : '',
        textTenglish: '',
        textEnglish: mappedLang === 'en' ? String(seg.text || '').trim() : '',
        timing_source: source,
        words: resolvedWords
      };
    });

    return {
      provider: 'groq',
      model: 'whisper-large-v3',
      timing_source: hasRealWords ? 'asr_word' : 'estimated',
      segments
    };
  }
}

module.exports = { GroqProvider };
