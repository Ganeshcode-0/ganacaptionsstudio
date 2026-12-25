/**
 * Gemini 3.5 Transcribe adapter through Vertex AI.
 * Uses a service-account JWT exchange (no long-lived access token in env).
 * Only VERBATIM mode is used with word timestamps; SMART mode is incompatible.
 */
const crypto = require('crypto');
const { BaseTranscriptionProvider } = require('../base-provider');
const { ProviderError, ValidationError } = require('../../errors/app-errors');

const GEMINI35_MAX_INLINE_AUDIO_BYTES = 18 * 1024 * 1024;
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

function base64url(value) {
  return Buffer.from(value).toString('base64')
    .replace(/=/g, '')
    .replace(/\\+/g, '-')
    .replace(/\\//g, '_');
}

function parseDurationSeconds(value) {
  if (Number.isFinite(Number(value))) return Number(value);
  if (typeof value === 'string') {
    const match = value.trim().match(/^(-?\\d+(?:\\.\\d+)?)s$/);
    if (match) return Number(match[1]);
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : NaN;
  }
  if (value && typeof value === 'object') {
    const seconds = Number(value.seconds || 0);
    const nanos = Number(value.nanos || 0);
    if (Number.isFinite(seconds) && Number.isFinite(nanos)) return seconds + nanos / 1e9;
  }
  return NaN;
}

class Gemini35TranscribeProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('gemini35', { ...options, apiKey: '' });
    this.baseUrl = options.baseUrl || 'https://aiplatform.googleapis.com';
    this.projectId = String(options.projectId || '').trim();
    this.location = String(options.location || 'global').trim();
    this.model = options.model || 'gemini-3.5-transcribe';
    this.serviceAccount = null;
    this.accessToken = '';
    this.accessTokenExpiresAt = 0;

    try {
      this.serviceAccount = typeof options.serviceAccountJson === 'string'
        ? JSON.parse(options.serviceAccountJson)
        : (options.serviceAccountJson || null);
    } catch (_) {
      this.serviceAccount = null;
    }
  }

  isConfigured() {
    return Boolean(
      this.projectId &&
      this.serviceAccount &&
      this.serviceAccount.client_email &&
      this.serviceAccount.private_key
    );
  }

  requireConfigured() {
    if (!this.isConfigured()) {
      throw new ProviderError('Gemini 3.5 Transcribe requires a Vertex AI project ID and service-account JSON.', {
        code: 'PROVIDER_NOT_CONFIGURED',
        statusCode: 400,
        provider: 'gemini35',
        retryable: false
      });
    }
  }

  async testConnection() {
    return {
      success: false,
      configured: this.isConfigured(),
      provider: 'gemini35',
      status: this.isConfigured() ? 'configured_unverified' : 'unconfigured',
      message: 'Vertex credentials are present. No token exchange or transcription was sent.'
    };
  }

  async getAccessToken(options = {}) {
    if (this.accessToken && Date.now() < this.accessTokenExpiresAt - 60_000) {
      return this.accessToken;
    }
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(JSON.stringify({
      iss: this.serviceAccount.client_email,
      scope: GOOGLE_SCOPE,
      aud: GOOGLE_TOKEN_URL,
      iat: now,
      exp: now + 3600
    }));
    const unsigned = header + '.' + claims;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const assertion = unsigned + '.' + signer.sign(this.serviceAccount.private_key, 'base64url');

    const response = await this.fetchImpl(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion
      }).toString(),
      signal: options.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.access_token) {
      throw new ProviderError('Google service-account authentication failed.', {
        code: 'PROVIDER_AUTH_FAILED',
        statusCode: response.status || 502,
        provider: 'gemini35',
        retryable: response.status >= 500
      });
    }
    this.accessToken = payload.access_token;
    this.accessTokenExpiresAt = Date.now() + Math.max(60, Number(payload.expires_in) || 3600) * 1000;
    return this.accessToken;
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    if (audioBuffer.length > GEMINI35_MAX_INLINE_AUDIO_BYTES) {
      throw new ValidationError('Gemini 3.5 Transcribe inline audio exceeds the configured 18 MB limit.');
    }
    if (Number(options.durationSec) > 15 * 60) {
      throw new ValidationError('Gemini 3.5 word-timestamp transcription supports files up to 15 minutes. Split longer audio before routing to this provider.');
    }

    const language = this.normalizeLanguage(options.language || 'auto');
    const mappedLanguage = this.mapLanguage(language);
    const accessToken = await this.getAccessToken(options);
    const endpoint = this.baseUrl + '/v1/projects/' + encodeURIComponent(this.projectId) +
      '/locations/' + encodeURIComponent(this.location) +
      '/publishers/google/models/' + encodeURIComponent(this.model) + ':generateContent';

    const audioTranscriptionConfig = {
      wordTimestamp: true,
      mode: 'VERBATIM'
    };
    if (mappedLanguage) audioTranscriptionConfig.languageCodes = [mappedLanguage];

    const { data } = await this.requestJsonWithRetry(
      endpoint,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + accessToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [{
              inlineData: {
                mimeType: options.mimeType || 'audio/wav',
                data: audioBuffer.toString('base64')
              }
            }]
          }],
          generationConfig: {
            audioTranscriptionConfig
          }
        })
      },
      options
    );

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const transcriptionParts = parts
      .map(part => part?.audioTranscription)
      .filter(Boolean);
    const rawWords = transcriptionParts.flatMap(part => Array.isArray(part.words) ? part.words : []);
    const words = rawWords
      .map(word => {
        const start = parseDurationSeconds(word.startOffset ?? word.start_offset ?? word.start);
        const end = parseDurationSeconds(word.endOffset ?? word.end_offset ?? word.end);
        return {
          word: String(word.word || word.text || '').trim(),
          start,
          end,
          timing_source: 'asr_word'
        };
      })
      .filter(word => word.word && Number.isFinite(word.start) && Number.isFinite(word.end) && word.end >= word.start);

    const transcript = transcriptionParts
      .map(part => String(part.text || ''))
      .filter(Boolean)
      .join(' ')
      .trim() || parts.map(part => String(part.text || '')).filter(Boolean).join(' ').trim();

    if (!transcript && words.length === 0) {
      throw new ProviderError('Gemini 3.5 Transcribe response did not contain transcript text or word timings.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'gemini35'
      });
    }

    const text = transcript || words.map(word => word.word).join(' ');
    const duration = Number(options.durationSec) || (words.length ? words[words.length - 1].end : 0);
    const start = words.length ? words[0].start : 0;
    const end = words.length ? words[words.length - 1].end : duration;
    return {
      provider: 'gemini35',
      model: this.model,
      language: mappedLanguage || language,
      timing_source: words.length ? 'asr_word' : 'none',
      segments: [{ start, end, text, words }]
    };
  }
}

module.exports = {
  Gemini35TranscribeProvider,
  GEMINI35_MAX_INLINE_AUDIO_BYTES,
  parseDurationSeconds
};
