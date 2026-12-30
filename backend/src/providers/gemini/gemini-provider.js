/**
 * Google Gemini transcription, translation, and connection adapter.
 * Passes API key via x-goog-api-key header (never URL query params).
 */

const { BaseTranscriptionProvider, buildEstimatedWords } = require('../base-provider');
const { ProviderError, ValidationError } = require('../../errors/app-errors');

const DEFAULT_GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
const MAX_INLINE_AUDIO_BYTES = 15 * 1024 * 1024;

class GeminiProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('gemini', options);
    this.baseUrl = options.baseUrl || 'https://generativelanguage.googleapis.com';
    this.models = Array.isArray(options.models) && options.models.length > 0
      ? options.models
      : DEFAULT_GEMINI_MODELS;
  }

  buildHeaders() {
    return {
      'Content-Type': 'application/json',
      'x-goog-api-key': this.apiKey
    };
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'gemini', status: 'unconfigured' };
    }
    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/v1beta/models`,
      { method: 'GET', headers: { 'x-goog-api-key': this.apiKey } },
      { ...options, maxRetries: 0 }
    );
    return {
      success: true,
      configured: true,
      provider: 'gemini',
      status: 'connected',
      modelCount: Array.isArray(data?.models) ? data.models.length : 0
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    if (audioBuffer.length > MAX_INLINE_AUDIO_BYTES) {
      throw new ValidationError(`Inline Gemini audio exceeds ${MAX_INLINE_AUDIO_BYTES} bytes.`);
    }

    const langHint = this.mapLanguage(options.language || 'auto');
    const prompt = [
      `Transcribe spoken audio verbatim (${langHint}).`,
      'Return JSON array of segments: [{"start":number,"end":number,"text":string,"textTelugu":string,"textTenglish":string,"textEnglish":string,"words":[{"word":string,"start":number,"end":number}]}].'
    ].join(' ');

    const payload = {
      contents: [{
        parts: [
          { text: prompt },
          { inlineData: { mimeType: options.mimeType || 'audio/wav', data: audioBuffer.toString('base64') } }
        ]
      }],
      generationConfig: { responseMimeType: 'application/json' }
    };

    const model = options.model || this.models[0];
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const { data } = await this.requestJsonWithRetry(
      url,
      { method: 'POST', headers: this.buildHeaders(), body: JSON.stringify(payload) },
      options
    );

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new ProviderError('Gemini returned empty transcription content.', {
        code: 'PROVIDER_EMPTY_RESPONSE',
        statusCode: 502,
        provider: 'gemini'
      });
    }

    let rawSegments;
    try {
      rawSegments = JSON.parse(text);
    } catch (_) {
      throw new ProviderError('Gemini returned non-JSON structured caption content.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'gemini'
      });
    }
    if (!Array.isArray(rawSegments)) {
      throw new ProviderError('Gemini transcription schema must be a JSON array.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'gemini'
      });
    }

    const segments = rawSegments.map((seg) => {
      const start = Number(seg.start) || 0;
      const end = Number(seg.end) > start ? Number(seg.end) : start + 0.5;
      const hasModelWords = Array.isArray(seg.words) && seg.words.length > 0 && seg.words.every(w => Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)));
      // Gemini is a generative LLM, not a forced-alignment ASR engine; its word boundaries are always estimated.
      const words = hasModelWords
        ? seg.words.map((w, idx) => ({
            id: w.id || w.wordId || `w_${idx + 1}`,
            word: String(w.word || w.text || ''),
            start: Number(w.start),
            end: Number(w.end),
            timing_source: 'estimated'
          }))
        : buildEstimatedWords(seg.text || seg.textTenglish || '', start, end);

      return {
        start,
        end,
        text: String(seg.text || ''),
        textTelugu: String(seg.textTelugu || ''),
        textTenglish: String(seg.textTenglish || seg.text || ''),
        textEnglish: String(seg.textEnglish || ''),
        timing_source: 'estimated',
        words
      };
    });

    return {
      provider: 'gemini',
      model,
      timing_source: 'estimated',
      timing_note: 'Gemini returns LLM-estimated word and segment boundaries, not measured ASR word timestamps.',
      segments
    };
  }

  async translate(texts, targetLang, options = {}) {
    this.requireConfigured();
    if (!Array.isArray(texts) || texts.length === 0) {
      throw new ValidationError('texts must be a non-empty array.');
    }
    this.mapLanguage(targetLang);

    const model = options.model || this.models[0];
    const url = `${this.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const prompt = `Translate each caption line to "${targetLang}". Return strictly a JSON array of ${texts.length} strings preserving order:\n${JSON.stringify(texts)}`;

    const { data } = await this.requestJsonWithRetry(
      url,
      {
        method: 'POST',
        headers: this.buildHeaders(),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      },
      options
    );

    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    let translated;
    try {
      translated = JSON.parse(text);
    } catch (_) {
      throw new ProviderError('Gemini translation returned invalid JSON.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'gemini'
      });
    }
    if (!Array.isArray(translated) || translated.length !== texts.length) {
      throw new ProviderError('Gemini translation array length mismatch.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'gemini'
      });
    }
    return { provider: 'gemini', model, translations: translated.map(String) };
  }
}

module.exports = { GeminiProvider, DEFAULT_GEMINI_MODELS, MAX_INLINE_AUDIO_BYTES };
