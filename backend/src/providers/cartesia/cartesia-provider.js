/**
 * Cartesia Speech-to-Text adapter (ink-whisper) with word-level timestamps
 * and multilingual Indic/global support (including Telugu and Hindi).
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError, ValidationError } = require('../../errors/app-errors');

const MAX_CARTESIA_AUDIO_BYTES = 25 * 1024 * 1024;

class CartesiaProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('cartesia', options);
    this.baseUrl = (options.baseUrl || 'https://api.cartesia.ai').replace(/\/+$/, '');
    this.model = options.model || 'ink-whisper';
    this.apiVersion = options.apiVersion || '2026-08-14';
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'cartesia', status: 'unconfigured' };
    }
    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/voices?limit=1`,
      {
        method: 'GET',
        headers: {
          'X-API-Key': this.apiKey,
          'Cartesia-Version': this.apiVersion
        }
      },
      { ...options, maxRetries: 0 }
    );
    return {
      success: true,
      configured: true,
      provider: 'cartesia',
      status: 'credentials_accepted',
      sampleCount: Array.isArray(data?.data) ? data.data.length : 0,
      message: 'Cartesia accepted these credentials. This check does not verify STT access or run a billable transcription.'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    if (audioBuffer.length > MAX_CARTESIA_AUDIO_BYTES) {
      throw new ValidationError(`Cartesia audio upload exceeds ${MAX_CARTESIA_AUDIO_BYTES} bytes (25 MB limit).`);
    }
    const canonicalLang = this.normalizeLanguage(options.language || 'auto');
    const mappedLang = this.mapLanguage(canonicalLang);

    const fields = [
      { name: 'model', value: options.model || this.model },
      { name: 'timestamp_granularities[]', value: 'word' }
    ];
    if (mappedLang) {
      fields.push({ name: 'language', value: mappedLang });
    }

    const { contentType, body } = buildMultipartBody(
      fields,
      [{ name: 'file', filename: 'audio.wav', contentType: options.mimeType || 'audio/wav', buffer: audioBuffer }]
    );

    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/stt`,
      {
        method: 'POST',
        headers: {
          'X-API-Key': this.apiKey,
          'Cartesia-Version': this.apiVersion,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    if (!data || typeof data.text !== 'string') {
      throw new ProviderError('Cartesia response missing text transcript.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'cartesia'
      });
    }

    const apiWords = Array.isArray(data.words)
      ? data.words
          .filter(w => w && typeof w.word === 'string' && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
          .map(w => ({
            word: w.word.trim(),
            start: Number(w.start),
            end: Number(w.end),
            timing_source: 'asr_word'
          }))
          .filter(w => w.word.length > 0)
      : [];

    const hasRealWords = apiWords.length > 0;
    const totalDur = Math.max(1, Number(data.duration) || Number(options.durationSec) || (apiWords.length ? apiWords[apiWords.length - 1].end : 2));

    // Chunk word-timestamped tokens cleanly into readable 5-word or pause-split segments
    const segments = [];
    if (hasRealWords) {
      let bucket = [];
      const flushBucket = () => {
        if (bucket.length === 0) return;
        const text = bucket.map(w => w.word).join(' ').trim();
        segments.push({
          start: bucket[0].start,
          end: Math.max(bucket[0].start + 0.2, bucket[bucket.length - 1].end),
          text,
          textTelugu: canonicalLang === 'te' ? text : '',
          textTenglish: '',
          textEnglish: canonicalLang === 'en' ? text : '',
          timing_source: 'asr_word',
          words: bucket
        });
        bucket = [];
      };

      for (const w of apiWords) {
        const prev = bucket[bucket.length - 1];
        const gap = prev ? (w.start - prev.end) : 0;
        if (bucket.length >= 6 || gap > 0.55 || (prev && /[.!?।]$/.test(prev.word))) {
          flushBucket();
        }
        bucket.push(w);
      }
      flushBucket();
    } else if (data.text.trim()) {
      const segText = data.text.trim();
      segments.push({
        start: 0,
        end: totalDur,
        text: segText,
        textTelugu: canonicalLang === 'te' ? segText : '',
        textEnglish: canonicalLang === 'en' ? segText : '',
        words: buildEstimatedWords(segText, 0, totalDur)
      });
    }

    return {
      provider: this.name,
      model: options.model || this.model,
      language: data.language || mappedLang || canonicalLang,
      timing_source: hasRealWords ? 'asr_word' : 'estimated',
      segments
    };
  }
}

module.exports = { CartesiaProvider, MAX_CARTESIA_AUDIO_BYTES };
