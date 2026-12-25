/**
 * Base AI provider contract, AbortSignal-linked timeouts, bounded retry logic,
 * multipart encoder, and honest word-timing normalizer.
 */

const crypto = require('crypto');
const { ProviderError, TimeoutError, ValidationError } = require('../errors/app-errors');

const PROVIDER_LANGUAGE_MAP = Object.freeze({
  gemini: { auto: 'auto', te: 'Telugu/English', hi: 'Hindi/English', ta: 'Tamil', ml: 'Malayalam', kn: 'Kannada', bn: 'Bengali', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi', en: 'English' },
  gemini35: { auto: null, te: 'te-IN', hi: 'hi-IN', ta: 'ta-IN', ml: 'ml-IN', kn: 'kn-IN', bn: 'bn-IN', mr: 'mr-IN', gu: 'gu-IN', pa: 'pa-IN', en: 'en-US' },
  sarvam: { auto: 'unknown', te: 'te-IN', hi: 'hi-IN', ta: 'ta-IN', ml: 'ml-IN', kn: 'kn-IN', bn: 'bn-IN', mr: 'mr-IN', gu: 'gu-IN', pa: 'pa-IN', en: 'en-IN' },
  cartesia: Object.fromEntries(['en', 'zh', 'de', 'es', 'ru', 'ko', 'fr', 'ja', 'pt', 'tr', 'pl', 'ca', 'nl', 'ar', 'sv', 'it', 'id', 'hi', 'fi', 'vi', 'he', 'uk', 'el', 'ms', 'cs', 'ro', 'da', 'hu', 'ta', 'no', 'th', 'ur', 'hr', 'bg', 'lt', 'la', 'mi', 'ml', 'cy', 'sk', 'te', 'fa', 'lv', 'bn', 'sr', 'az', 'sl', 'kn', 'et', 'mk', 'br', 'eu', 'is', 'hy', 'ne', 'mn', 'bs', 'kk', 'sq', 'sw', 'gl', 'mr', 'pa', 'si', 'km', 'sn', 'yo', 'so', 'af', 'oc', 'ka', 'be', 'tg', 'sd', 'gu', 'am', 'yi', 'lo', 'uz', 'fo', 'ht', 'ps', 'tk', 'nn', 'mt', 'sa', 'lb', 'my', 'bo', 'tl', 'mg', 'as', 'tt', 'haw', 'ln', 'ha', 'ba', 'jw', 'su', 'yue'].map(code => [code, code]).concat([['auto', null]])),
  chariot: { auto: null, te: 'te', hi: 'hi', ta: 'ta', ml: 'ml', kn: 'kn', bn: 'bn', mr: 'mr', gu: 'gu', pa: 'pa', or: 'or', sa: 'sa', en: 'en' },
  gnani: { auto: 'indic-auto', te: 'te-IN', hi: 'hi-IN', ta: 'ta-IN', ml: 'ml-IN', kn: 'kn-IN', bn: 'bn-IN', mr: 'mr-IN', gu: 'gu-IN', pa: 'pa-IN', en: 'en-IN' },
  groq: { auto: null, te: 'te', hi: 'hi', ta: 'ta', ml: 'ml', kn: 'kn', bn: 'bn', mr: 'mr', gu: 'gu', pa: 'pa', en: 'en' },
  elevenlabs: { auto: null, te: 'tel', hi: 'hin', ta: 'tam', ml: 'mal', kn: 'kan', bn: 'ben', mr: 'mar', gu: 'guj', pa: 'pan', en: 'eng' },
  deepgram: { auto: null, te: 'te', hi: 'hi', ta: 'ta', ml: 'ml', kn: 'kn', bn: 'bn', mr: 'mr', gu: 'gu', pa: 'pa', en: 'en' },
  indic_whisperx: { auto: 'auto', te: 'te', hi: 'hi', ta: 'ta', ml: 'ml', kn: 'kn', bn: 'bn', mr: 'mr', gu: 'gu', pa: 'pa', en: 'en' }
});

const LANGUAGE_ALIASES = Object.freeze({
  auto: 'auto',
  te: 'te',
  telugu: 'te',
  tenglish: 'te',
  hi: 'hi',
  hindi: 'hi',
  hinglish: 'hi',
  ta: 'ta',
  tamil: 'ta',
  tanglish: 'ta',
  ml: 'ml',
  malayalam: 'ml',
  manglish: 'ml',
  kn: 'kn',
  kannada: 'kn',
  kanglish: 'kn',
  bn: 'bn',
  bengali: 'bn',
  banglish: 'bn',
  mr: 'mr',
  marathi: 'mr',
  gu: 'gu',
  gujarati: 'gu',
  pa: 'pa',
  punjabi: 'pa',
  en: 'en',
  english: 'en',
  as: 'as', assamese: 'as',
  or: 'or', odia: 'or', od: 'or',
  ne: 'ne', nepali: 'ne',
  ur: 'ur', urdu: 'ur',
  sa: 'sa', sanskrit: 'sa'
});

function combineSignals(timeoutMs, externalSignal) {
  const controller = new AbortController();
  let timer = null;
  let timedOut = false;

  const onExternalAbort = () => controller.abort(externalSignal.reason || new Error('Cancelled'));
  if (externalSignal) {
    if (externalSignal.aborted) {
      onExternalAbort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort(new TimeoutError(`Provider request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  return {
    signal: controller.signal,
    wasTimedOut: () => timedOut,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    }
  };
}

function buildMultipartBody(fields = [], files = []) {
  const boundary = `----GanaBoundary${crypto.randomBytes(12).toString('hex')}`;
  const parts = [];

  for (const { name, value } of fields) {
    if (value === undefined || value === null) continue;
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${String(value)}\r\n`,
      'utf8'
    ));
  }

  for (const { name, filename, contentType, buffer } of files) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`,
      'utf8'
    ));
    parts.push(buffer);
    parts.push(Buffer.from('\r\n', 'utf8'));
  }

  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(parts)
  };
}

/**
 * Normalizes word timestamps while keeping true ASR timing strictly distinct from
 * character-weighted or uniform estimated word splits.
 */
function buildEstimatedWords(text, startSec, endSec) {
  const tokens = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const start = Number.isFinite(startSec) ? startSec : 0;
  const end = Number.isFinite(endSec) && endSec > start ? endSec : start + Math.max(0.4, tokens.length * 0.35);
  const totalChars = tokens.reduce((sum, w) => sum + w.length, 0) || tokens.length;
  const totalDur = end - start;
  let cursor = start;

  return tokens.map((word, idx) => {
    const share = (word.length / totalChars) * totalDur;
    const wStart = Number(cursor.toFixed(3));
    const wEnd = idx === tokens.length - 1
      ? Number(end.toFixed(3))
      : Number(Math.max(wStart + 0.04, cursor + share).toFixed(3));
    cursor = wEnd;
    return { word, start: wStart, end: wEnd, timing_source: 'estimated' };
  });
}

class BaseTranscriptionProvider {
  constructor(name, options = {}) {
    this.name = name;
    this.apiKey = options.apiKey || '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.timeoutMs = options.timeoutMs || 30_000;
    this.maxRetries = Number.isInteger(options.maxRetries) ? options.maxRetries : 1;
    this.retryBaseDelayMs = Number.isInteger(options.retryBaseDelayMs) ? options.retryBaseDelayMs : 150;
  }

  isConfigured() {
    return Boolean(this.apiKey && String(this.apiKey).trim().length > 0);
  }

  requireConfigured() {
    if (!this.isConfigured()) {
      throw new ProviderError(`${this.name} API key is not configured.`, {
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 400,
        provider: this.name,
        retryable: false
      });
    }
  }

  normalizeLanguage(lang = 'auto') {
    const rawKey = String(lang || 'auto').trim().toLowerCase().replace(/_/g, '-');
    if (LANGUAGE_ALIASES[rawKey]) return LANGUAGE_ALIASES[rawKey];
    // Accept BCP-47 values (for example te-IN, hi-IN, en-US) while preserving
    // language-specific mappings in each provider's own language table.
    const primarySubtag = rawKey.split('-')[0];
    return LANGUAGE_ALIASES[primarySubtag] || primarySubtag || 'auto';
  }

  mapLanguage(lang = 'auto') {
    const key = this.normalizeLanguage(lang);
    const map = PROVIDER_LANGUAGE_MAP[this.name];
    if (!map || !Object.prototype.hasOwnProperty.call(map, key)) {
      throw new ValidationError(`Unsupported language "${lang}" for provider "${this.name}".`);
    }
    return map[key];
  }

  validateAudioInput(audioBuffer) {
    if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
      throw new ValidationError('Audio buffer must be a non-empty Buffer.');
    }
  }

  async requestJsonWithRetry(url, fetchOptions = {}, runtimeOptions = {}) {
    const signal = runtimeOptions.signal;
    const timeoutMs = runtimeOptions.timeoutMs || this.timeoutMs;
    const attempts = 1 + (runtimeOptions.maxRetries ?? this.maxRetries);

    for (let attempt = 1; attempt <= attempts; attempt++) {
      if (signal?.aborted) {
        throw new ProviderError(`${this.name} request cancelled.`, {
          code: 'REQUEST_CANCELLED',
          statusCode: 499,
          provider: this.name,
          retryable: false
        });
      }

      const linked = combineSignals(timeoutMs, signal);
      try {
        const res = await this.fetchImpl(url, { ...fetchOptions, signal: linked.signal });
        const rawText = await res.text();
        let parsed = null;
        if (rawText) {
          try {
            parsed = JSON.parse(rawText);
          } catch (_) {
            if (res.ok) {
              throw new ProviderError(`${this.name} returned malformed JSON response.`, {
                code: 'PROVIDER_MALFORMED_RESPONSE',
                statusCode: 502,
                provider: this.name,
                upstreamStatus: res.status,
                retryable: false
              });
            }
          }
        }

        if (res.ok) {
          return { status: res.status, data: parsed };
        }

        // Authentication / Bad Request errors must fail fast without retrying or masking as 503
        if (res.status === 401 || res.status === 403) {
          throw new ProviderError(`${this.name} authentication rejected (HTTP ${res.status}).`, {
            code: 'PROVIDER_AUTH_FAILED',
            statusCode: res.status,
            provider: this.name,
            upstreamStatus: res.status,
            retryable: false
          });
        }
        if (res.status >= 400 && res.status < 500 && res.status !== 429) {
          const msg = parsed?.error?.message || parsed?.message || `HTTP ${res.status}`;
          throw new ProviderError(`${this.name} rejected request: ${msg}`, {
            code: 'PROVIDER_BAD_REQUEST',
            statusCode: 400,
            provider: this.name,
            upstreamStatus: res.status,
            retryable: false
          });
        }

        const retryable = res.status === 429 || res.status >= 500;
        const upstreamErr = new ProviderError(`${this.name} upstream error (HTTP ${res.status}).`, {
          code: res.status === 429 ? 'PROVIDER_RATE_LIMITED' : 'PROVIDER_UPSTREAM_ERROR',
          statusCode: res.status === 429 ? 429 : 502,
          provider: this.name,
          upstreamStatus: res.status,
          retryable
        });

        if (!retryable || attempt >= attempts) {
          throw upstreamErr;
        }
      } catch (err) {
        if (err instanceof ProviderError && !err.retryable) throw err;
        if (linked.wasTimedOut()) {
          const timeoutErr = new TimeoutError(`${this.name} request timed out after ${timeoutMs}ms`, {
            provider: this.name
          });
          if (attempt >= attempts) throw timeoutErr;
        } else if (signal?.aborted) {
          throw new ProviderError(`${this.name} request cancelled.`, {
            code: 'REQUEST_CANCELLED',
            statusCode: 499,
            provider: this.name,
            retryable: false,
            cause: err
          });
        } else if (attempt >= attempts) {
          if (err instanceof ProviderError || err instanceof TimeoutError) throw err;
          throw new ProviderError(`${this.name} network failure: ${err.message}`, {
            code: 'PROVIDER_NETWORK_ERROR',
            statusCode: 502,
            provider: this.name,
            retryable: true,
            cause: err
          });
        }
      } finally {
        linked.cleanup();
      }

      if (this.retryBaseDelayMs > 0) {
        await new Promise(r => setTimeout(r, this.retryBaseDelayMs * attempt));
      }
    }
  }
}

module.exports = {
  BaseTranscriptionProvider,
  PROVIDER_LANGUAGE_MAP,
  buildMultipartBody,
  buildEstimatedWords
};
