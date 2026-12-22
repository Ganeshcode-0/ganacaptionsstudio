/**
 * Central AI provider registry preventing invalid provider fallback and FFmpeg work before provider validation.
 */

const { ValidationError, ForbiddenError, ProviderError } = require('../errors/app-errors');
const { GeminiProvider } = require('./gemini/gemini-provider');
const { SarvamProvider } = require('./sarvam/sarvam-provider');
const { GroqProvider } = require('./groq/groq-provider');
const { ElevenLabsProvider } = require('./elevenlabs/elevenlabs-provider');
const { DeepgramProvider } = require('./deepgram/deepgram-provider');
const { CartesiaProvider } = require('./cartesia/cartesia-provider');
const { IndicWhisperXProvider } = require('./indic-whisperx/indic-whisperx-provider');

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
    ['sarvam', new SarvamProvider({ ...shared, apiKey: providerKeys.sarvamApiKey, baseUrl: options.baseUrls?.sarvam })],
    ['cartesia', new CartesiaProvider({ ...shared, apiKey: providerKeys.cartesiaApiKey, baseUrl: options.baseUrls?.cartesia })],
    ['groq', new GroqProvider({ ...shared, apiKey: providerKeys.groqApiKey, baseUrl: options.baseUrls?.groq })],
    ['elevenlabs', new ElevenLabsProvider({ ...shared, apiKey: providerKeys.elevenlabsApiKey, baseUrl: options.baseUrls?.elevenlabs })],
    ['deepgram', new DeepgramProvider({ ...shared, apiKey: providerKeys.deepgramApiKey, baseUrl: options.baseUrls?.deepgram })]
  ]);

  function selectBestForLanguage(language = 'auto') {
    const lang = String(language || 'auto').toLowerCase();
    const isIndic = ['te', 'telugu', 'tenglish', 'hi', 'hindi', 'hinglish', 'ta', 'tamil', 'tanglish', 'ml', 'malayalam', 'manglish', 'kn', 'kannada', 'kanglish', 'bn', 'bengali', 'banglish', 'mr', 'marathi', 'gu', 'gujarati', 'pa', 'punjabi'].includes(lang);
    const priority = isIndic
      ? ['indic_whisperx', 'sarvam', 'cartesia', 'gemini', 'groq', 'deepgram', 'elevenlabs']
      : ['deepgram', 'cartesia', 'indic_whisperx', 'groq', 'gemini', 'sarvam', 'elevenlabs'];
    for (const name of priority) {
      const p = registry.get(name);
      if (p && p.isConfigured()) return p;
    }
    return registry.get(isIndic ? 'sarvam' : 'deepgram');
  }

  function get(name) {
    const key = String(name || '').toLowerCase();
    const provider = registry.get(key);
    if (!provider) {
      throw new ValidationError(`Unsupported AI provider "${name}". Supported providers: ${[...registry.keys()].join(', ')}.`);
    }
    return provider;
  }

  function selectForPlan({
    planCode = 'free',
    requestedProvider = 'auto',
    defaultProvider = 'groq',
    fallbackEnabled = true
  } = {}) {
    const plan = String(planCode || 'free').toLowerCase();
    const req = String(requestedProvider || 'auto').toLowerCase();
    const preferred = String(defaultProvider || 'groq').toLowerCase();
    const isPro = ['pro', 'pro_creator', 'studio'].includes(plan);

    if (!isPro) {
      if (req !== 'auto' && req !== 'groq' && req !== 'deepgram') {
        throw new ForbiddenError(`Provider "${req}" requires a Pro plan. Free creators can use Groq Whisper Large-v3 or Deepgram Nova-3.`);
      }
      const groq = registry.get('groq');
      const deepgram = registry.get('deepgram');
      if (req === 'groq') return { primary: groq, fallback: null };
      if (req === 'deepgram') return { primary: deepgram, fallback: null };

      // The owner-selected default controls automatic Free-plan routing.
      // Fallback is independently controlled by the Admin setting.
      if (preferred === 'deepgram') {
        if (deepgram?.isConfigured()) {
          return { primary: deepgram, fallback: fallbackEnabled && groq?.isConfigured() ? groq : null };
        }
        if (groq?.isConfigured()) return { primary: groq, fallback: null };
        return { primary: deepgram, fallback: null };
      }

      if (groq?.isConfigured()) {
        return { primary: groq, fallback: fallbackEnabled && deepgram?.isConfigured() ? deepgram : null };
      }
      if (deepgram?.isConfigured()) return { primary: deepgram, fallback: null };
      return { primary: groq, fallback: null };
    }

    // Pro / Creator plan -> Sarvam Saaras v4 (no silent fallback to other paid providers)
    return { primary: registry.get('sarvam'), fallback: null };
  }

  async function transcribeWithPlanRouting(audioBuffer, options = {}) {
    const { primary, fallback } = selectForPlan({
      planCode: options.planCode || 'free',
      requestedProvider: options.requestedProvider || 'auto',
      defaultProvider: options.defaultProvider || 'groq',
      fallbackEnabled: options.fallbackEnabled !== false
    });

    try {
      return await primary.transcribe(audioBuffer, options);
    } catch (primaryErr) {
      const recoverable = primaryErr && (
        primaryErr.retryable ||
        primaryErr.statusCode === 429 ||
        primaryErr.statusCode === 402 ||
        primaryErr.statusCode >= 500 ||
        primaryErr.code === 'PROVIDER_NOT_CONFIGURED'
      );
      if (fallback && fallback.isConfigured() && recoverable) {
        return await fallback.transcribe(audioBuffer, options);
      }
      if (primaryErr instanceof ProviderError || primaryErr instanceof ForbiddenError || primaryErr instanceof ValidationError) {
        throw primaryErr;
      }
      throw new ProviderError(primaryErr?.message || 'Transcription failed.', {
        code: 'PROVIDER_FAILED',
        statusCode: 502,
        provider: primary.name
      });
    }
  }

  function listStatus() {
    const status = {};
    for (const [name, p] of registry.entries()) {
      status[name] = { configured: p.isConfigured() };
    }
    return status;
  }

  return { get, selectBestForLanguage, selectForPlan, transcribeWithPlanRouting, listStatus, names: () => [...registry.keys()] };
}

module.exports = { createProviderRegistry };
