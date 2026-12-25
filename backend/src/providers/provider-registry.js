/**
 * Central AI provider registry with plan-aware, owner-gated provider routing.
 * Free-plan provider access is controlled by FREE_ASR_PROVIDER_ALLOWLIST.
 */
'use strict';

const { ValidationError, ForbiddenError, ProviderError } = require('../errors/app-errors');
const { GeminiProvider } = require('./gemini/gemini-provider');
const { Gemini35TranscribeProvider } = require('./gemini35/gemini35-transcribe-provider');
const { SarvamProvider } = require('./sarvam/sarvam-provider');
const { GroqProvider } = require('./groq/groq-provider');
const { ElevenLabsProvider } = require('./elevenlabs/elevenlabs-provider');
const { DeepgramProvider } = require('./deepgram/deepgram-provider');
const { CartesiaProvider } = require('./cartesia/cartesia-provider');
const { ChariotProvider } = require('./chariot/chariot-provider');
const { GnaniProvider } = require('./gnani/gnani-provider');
const { IndicWhisperXProvider } = require('./indic-whisperx/indic-whisperx-provider');

const DEFAULT_FREE_ASR_ALLOWLIST = Object.freeze(['groq', 'deepgram']);
const DEFAULT_FREE_ASR_PRIORITY = Object.freeze(['groq', 'deepgram']);
const PAID_PLAN_CODES = new Set(['pro', 'creator', 'pro_creator', 'studio']);

function normalizeProviderNames(values, fallback) {
  const source = Array.isArray(values) ? values : fallback;
  return Array.from(new Set(source.map(value => String(value || '').trim().toLowerCase()).filter(Boolean)));
}

// The main caption workflow requires individual word boundaries. Gnani's
// published REST response is transcript-only, so keep it explicit-only.
const CAPTION_WORD_TIMING_PROVIDERS = new Set([
  'groq', 'deepgram', 'cartesia', 'chariot', 'gemini35', 'sarvam', 'indic_whisperx', 'elevenlabs'
]);

function createProviderRegistry(options = {}) {
  const providerKeys = options.providers || {};
  const shared = {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxRetries: options.maxRetries,
    retryBaseDelayMs: options.retryBaseDelayMs
  };

  const registry = new Map([
    ['indic_whisperx', new IndicWhisperXProvider({ ...shared, serviceUrl: providerKeys.indicAsrUrl || options.baseUrls?.indic_whisperx, authToken: providerKeys.indicAsrToken })],
    ['gemini', new GeminiProvider({ ...shared, apiKey: providerKeys.geminiApiKey, baseUrl: options.baseUrls?.gemini })],
    ['gemini35', new Gemini35TranscribeProvider({
      ...shared,
      serviceAccountJson: providerKeys.gemini35ServiceAccountJson,
      projectId: providerKeys.gemini35ProjectId,
      location: providerKeys.gemini35Location,
      baseUrl: options.baseUrls?.gemini35
    })],
    ['sarvam', new SarvamProvider({ ...shared, apiKey: providerKeys.sarvamApiKey, baseUrl: options.baseUrls?.sarvam })],
    ['cartesia', new CartesiaProvider({ ...shared, apiKey: providerKeys.cartesiaApiKey, baseUrl: options.baseUrls?.cartesia })],
    ['chariot', new ChariotProvider({ ...shared, apiKey: providerKeys.chariotApiKey, baseUrl: options.baseUrls?.chariot })],
    ['gnani', new GnaniProvider({ ...shared, apiKey: providerKeys.gnaniApiKey, baseUrl: options.baseUrls?.gnani })],
    ['groq', new GroqProvider({ ...shared, apiKey: providerKeys.groqApiKey, baseUrl: options.baseUrls?.groq })],
    ['elevenlabs', new ElevenLabsProvider({ ...shared, apiKey: providerKeys.elevenlabsApiKey, baseUrl: options.baseUrls?.elevenlabs })],
    ['deepgram', new DeepgramProvider({ ...shared, apiKey: providerKeys.deepgramApiKey, baseUrl: options.baseUrls?.deepgram })]
  ]);

  const freeAllowlist = new Set(normalizeProviderNames(
    options.freePlanProviderAllowlist,
    DEFAULT_FREE_ASR_ALLOWLIST
  ));
  const freePriority = normalizeProviderNames(
    options.freePlanProviderPriority,
    Array.from(freeAllowlist).length ? Array.from(freeAllowlist) : DEFAULT_FREE_ASR_PRIORITY
  );

  function isIndicLanguage(language) {
    const lang = String(language || 'auto').toLowerCase();
    return ['te', 'telugu', 'tenglish', 'hi', 'hindi', 'hinglish', 'ta', 'tamil', 'tanglish',
      'ml', 'malayalam', 'manglish', 'kn', 'kannada', 'kanglish', 'bn', 'bengali',
      'banglish', 'mr', 'marathi', 'gu', 'gujarati', 'pa', 'punjabi', 'or', 'odia',
      'as', 'assamese', 'ur', 'urdu', 'sa', 'sanskrit'].includes(lang);
  }

  function providerSupportsLanguage(provider, language) {
    if (!language || String(language).toLowerCase() === 'auto') {
      // Cartesia batch STT defaults to English when language is omitted; never
      // route an unknown-language clip there because that can translate speech.
      return provider.name !== 'cartesia';
    }
    try {
      provider.mapLanguage(language);
      return true;
    } catch (_) {
      return false;
    }
  }

  function selectBestForLanguage(language = 'auto') {
    const indic = isIndicLanguage(language);
    const priority = indic
      ? ['indic_whisperx', 'sarvam', 'cartesia', 'chariot', 'gemini35', 'gnani', 'groq', 'deepgram', 'elevenlabs']
      : ['deepgram', 'gemini35', 'cartesia', 'groq', 'chariot', 'gnani', 'indic_whisperx', 'sarvam', 'elevenlabs'];
    for (const name of priority) {
      const provider = registry.get(name);
      if (provider && provider.isConfigured() && providerSupportsLanguage(provider, language)) return provider;
    }
    return registry.get(indic ? 'sarvam' : 'deepgram');
  }

  function get(name) {
    const key = String(name || '').toLowerCase();
    const provider = registry.get(key);
    if (!provider) {
      throw new ValidationError('Unsupported AI provider "' + name + '". Supported providers: ' + [...registry.keys()].join(', ') + '.');
    }
    return provider;
  }

  function selectForPlan({ planCode = 'free', requestedProvider = 'auto', language = 'auto' } = {}) {
    const plan = String(planCode || 'free').toLowerCase();
    const req = String(requestedProvider || 'auto').toLowerCase();
    const isPaidPlan = PAID_PLAN_CODES.has(plan);

    if (!isPaidPlan) {
      if (req !== 'auto') {
        if (!freeAllowlist.has(req)) {
          throw new ForbiddenError('Provider "' + req + '" is not enabled for the Free plan. Free-plan providers are controlled by the platform budget allowlist.');
        }
        return { primary: get(req), fallback: null, fallbacks: [] };
      }

      const priority = freePriority.filter(name => freeAllowlist.has(name) && registry.has(name));
      const captionPriority = priority.filter(name => CAPTION_WORD_TIMING_PROVIDERS.has(name));
      const configured = captionPriority
        .map(name => registry.get(name))
        .filter(provider => provider.isConfigured() && providerSupportsLanguage(provider, language));
      const candidates = configured.length
        ? configured
        : captionPriority.map(name => registry.get(name)).filter(provider => providerSupportsLanguage(provider, language));
      const primary = candidates[0] || get('groq');
      const fallbacks = candidates.slice(1);
      return { primary, fallback: fallbacks[0] || null, fallbacks };
    }

    // Paid plans use Saaras v4 for supported Indic-language workflows.
    // Global-language premium routing can be configured separately after benchmarking.
    return { primary: get('sarvam'), fallback: null, fallbacks: [] };
  }

  async function transcribeWithPlanRouting(audioBuffer, options = {}) {
    const selection = selectForPlan({
      planCode: options.planCode || 'free',
      requestedProvider: options.requestedProvider || 'auto',
      language: options.language || 'auto'
    });
    const primary = selection.primary;
    const fallbacks = selection.fallbacks || (selection.fallback ? [selection.fallback] : []);
    let lastError;

    for (let index = 0; index <= fallbacks.length; index++) {
      const provider = index === 0 ? primary : fallbacks[index - 1];
      try {
        return await provider.transcribe(audioBuffer, options);
      } catch (error) {
        lastError = error;
        // Only fall back on account/quota/rate-limit/configuration failures.
        // Avoid duplicate paid transcription after ambiguous server/network failures.
        const safeToTryNext = error && (
          error.statusCode === 429 ||
          error.statusCode === 402 ||
          error.code === 'PROVIDER_NOT_CONFIGURED'
        );
        if (!safeToTryNext || index === fallbacks.length) break;
      }
    }

    if (lastError instanceof ProviderError || lastError instanceof ForbiddenError || lastError instanceof ValidationError) {
      throw lastError;
    }
    throw new ProviderError(lastError?.message || 'Transcription failed.', {
      code: 'PROVIDER_FAILED',
      statusCode: 502,
      provider: primary.name
    });
  }

  function listStatus() {
    const status = {};
    for (const [name, provider] of registry.entries()) {
      status[name] = {
        configured: provider.isConfigured(),
        freePlanEnabled: freeAllowlist.has(name)
      };
    }
    return status;
  }

  return {
    get,
    selectBestForLanguage,
    selectForPlan,
    transcribeWithPlanRouting,
    listStatus,
    freePlanAllowlist: () => [...freeAllowlist],
    names: () => [...registry.keys()]
  };
}

module.exports = {
  createProviderRegistry,
  DEFAULT_FREE_ASR_ALLOWLIST,
  DEFAULT_FREE_ASR_PRIORITY,
  CAPTION_WORD_TIMING_PROVIDERS
};
