/**
 * Groq Whisper Large V3 adapter with verbose_json word timestamps and full language mapping.
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');
const { transliterationEngine } = require('../../utils/transliteration');

const DEFAULT_GROQ_MAX_BYTES = 24 * 1024 * 1024; // Safely under Groq's 25 MB limit

function buildWavHeader(dataByteLength, sampleRate = 16000, channels = 1, bitsPerSample = 16) {
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(36 + dataByteLength, 4);
  header.write('WAVE', 8, 4, 'ascii');
  header.write('fmt ', 12, 4, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 4, 'ascii');
  header.writeUInt32LE(dataByteLength, 40);
  return header;
}

function splitWavBufferWithOverlap(audioBuffer, maxChunkBytes = DEFAULT_GROQ_MAX_BYTES, overlapSec = 2.0) {
  if (audioBuffer.length <= maxChunkBytes) {
    return [{ buffer: audioBuffer, offsetSec: 0 }];
  }
  const isWav = audioBuffer.length > 44 && audioBuffer.toString('ascii', 0, 4) === 'RIFF' && audioBuffer.toString('ascii', 8, 12) === 'WAVE';
  const pcmData = isWav ? audioBuffer.subarray(44) : audioBuffer;
  const bytesPerSec = 32000; // 16kHz * 1ch * 2 bytes
  const chunkDataLimit = Math.max(bytesPerSec * 2, (maxChunkBytes - 44) & ~1);
  const overlapBytes = Math.min(Math.floor(chunkDataLimit * 0.25), Math.floor(overlapSec * bytesPerSec)) & ~1;
  const stepBytes = Math.max(bytesPerSec, chunkDataLimit - overlapBytes);

  const chunks = [];
  for (let startByte = 0; startByte < pcmData.length; startByte += stepBytes) {
    const endByte = Math.min(pcmData.length, startByte + chunkDataLimit);
    const slice = pcmData.subarray(startByte, endByte);
    const chunkBuf = Buffer.concat([buildWavHeader(slice.length), slice]);
    chunks.push({ buffer: chunkBuf, offsetSec: Number((startByte / bytesPerSec).toFixed(3)) });
    if (endByte >= pcmData.length) break;
  }
  return chunks;
}

class GroqProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('groq', options);
    this.baseUrl = options.baseUrl || 'https://api.groq.com';
    this.model = options.model || 'whisper-large-v3';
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
    const maxChunkBytes = Number(options.maxChunkBytes) || DEFAULT_GROQ_MAX_BYTES;
    const chunks = splitWavBufferWithOverlap(audioBuffer, maxChunkBytes, Number(options.overlapSec ?? 2.0));

    if (chunks.length === 1) {
      return this._transcribeSingle(chunks[0].buffer, options, 0);
    }

    const mergedSegments = [];
    let lastEndTime = 0;
    let hasAnyRealWords = false;
    const canonicalLang = this.normalizeLanguage(options.language || 'auto');

    for (const chunk of chunks) {
      const res = await this._transcribeSingle(chunk.buffer, options, chunk.offsetSec);
      if (res.timing_source === 'asr_word') hasAnyRealWords = true;
      for (const seg of res.segments) {
        // Deduplicate words/segments falling inside the overlap window
        const filteredWords = (seg.words || []).filter(w => w.start >= lastEndTime - 0.12);
        if (seg.end <= lastEndTime + 0.05 && filteredWords.length === 0) continue;
        const text = filteredWords.length > 0 && filteredWords.length < (seg.words || []).length
          ? filteredWords.map(w => w.word).join(' ').trim()
          : seg.text;
        if (!text) continue;
        const start = filteredWords.length > 0 ? filteredWords[0].start : Math.max(lastEndTime, seg.start);
        const end = filteredWords.length > 0 ? filteredWords[filteredWords.length - 1].end : seg.end;
        const roman = transliterationEngine ? transliterationEngine.toRomanized(text) : '';
        mergedSegments.push({
          ...seg,
          start,
          end: Math.max(start + 0.05, end),
          text,
          textTenglish: roman || seg.textTenglish || '',
          words: filteredWords.length > 0 ? filteredWords : seg.words
        });
        lastEndTime = Math.max(lastEndTime, end);
      }
    }

    return {
      provider: 'groq',
      model: options.model || this.model,
      language: canonicalLang,
      timing_source: hasAnyRealWords ? 'asr_word' : 'estimated',
      chunkCount: chunks.length,
      segments: mergedSegments
    };
  }

  async _transcribeSingle(audioBuffer, options = {}, offsetSec = 0) {
    const mappedLang = this.mapLanguage(options.language || 'auto');

    const fields = [
      { name: 'model', value: options.model || this.model },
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
          .map(w => ({
            word: w.word.trim(),
            start: Number((Number(w.start) + offsetSec).toFixed(3)),
            end: Number((Number(w.end) + offsetSec).toFixed(3)),
            timing_source: 'asr_word'
          }))
      : [];

    const hasRealWords = apiWords.length > 0;
    const rawSegs = Array.isArray(data.segments) && data.segments.length > 0
      ? data.segments
      : [{ start: 0, end: Number(data.duration) || 1, text: data.text }];

    const segments = rawSegs.map((seg) => {
      const sStart = Number(((Number(seg.start) || 0) + offsetSec).toFixed(3));
      const rawEnd = (Number(seg.end) > Number(seg.start) ? Number(seg.end) : (Number(seg.start) || 0) + 0.5) + offsetSec;
      const sEnd = Number(rawEnd.toFixed(3));
      const segWords = hasRealWords
        ? apiWords.filter(w => w.start >= sStart - 0.05 && w.end <= sEnd + 0.05)
        : [];
      const resolvedWords = transliterationEngine.romanizeWords(
        segWords.length > 0 ? segWords : buildEstimatedWords(seg.text || '', sStart, sEnd)
      );
      const source = segWords.length > 0 ? 'asr_word' : 'estimated';
      const segText = String(seg.text || '').trim();
      const roman = transliterationEngine ? transliterationEngine.toRomanized(segText) : '';
      return {
        start: sStart,
        end: sEnd,
        text: segText,
        textTelugu: mappedLang === 'te' ? segText : '',
        textTenglish: roman,
        textEnglish: mappedLang === 'en' ? segText : '',
        timing_source: source,
        words: resolvedWords
      };
    });

    return {
      provider: 'groq',
      model: options.model || this.model,
      language: mappedLang || 'auto',
      timing_source: hasRealWords ? 'asr_word' : 'estimated',
      segments
    };
  }
}

module.exports = { GroqProvider, splitWavBufferWithOverlap };
