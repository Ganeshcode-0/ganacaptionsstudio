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
const { GnaniProvider } = require('./gnani/gnani-provider');
const { ChariotProvider } = require('./chariot/chariot-provider');

const TRANSCRIPTION_MODEL_CATALOG = Object.freeze({
  groq: {
    label: 'Groq',
    description: 'Whisper speech recognition with word-level timestamps.',
    defaultModel: 'whisper-large-v3',
    wordTimestamps: true,
    models: [
      { id: 'whisper-large-v3', label: 'Whisper Large V3', isDefault: true },
      { id: 'whisper-large-v3-turbo', label: 'Whisper Large V3 Turbo' }
    ]
  },
  deepgram: {
    label: 'Deepgram',
    description: 'Nova-3 speech recognition with word-level timing when returned.',
    defaultModel: 'nova-3',
    wordTimestamps: true,
    models: [{ id: 'nova-3', label: 'Nova-3', isDefault: true }]
  },
  chariot: {
    label: 'Chariot',
    description: 'Chariot-1-ASR Realtime for audio/video files. Returned word boundaries are estimated, not measured ASR timings.',
    defaultModel: 'chariot-1-asr-realtime',
    wordTimestamps: false,
    models: [{ id: 'chariot-1-asr-realtime', label: 'Chariot-1-ASR Realtime', isDefault: true }]
  },
  cartesia: {
    label: 'Cartesia',
    description: 'Ink Whisper speech recognition with word-level timing.',
    defaultModel: 'ink-whisper',
    wordTimestamps: true,
    models: [{ id: 'ink-whisper', label: 'Ink Whisper', isDefault: true }]
  },
  gnani: {
    label: 'Gnani AI',
    description: 'Prisma v3.0 for Indian-language and mixed-language transcription. Word timings are estimated.',
    defaultModel: 'prisma-v3.0',
    wordTimestamps: false,
    models: [{ id: 'prisma-v3.0', label: 'Prisma v3.0', isDefault: true }]
  },
  gemini: {
    label: 'Google Gemini',
    description: 'Gemini audio transcription. Returned timestamps are treated as estimated unless verified.',
    defaultModel: 'gemini-2.5-flash',
    wordTimestamps: false,
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', isDefault: true },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite' }
    ]
  },
  elevenlabs: {
    label: 'ElevenLabs',
    description: 'Scribe speech-to-text with word tokens and timings.',
    defaultModel: 'scribe_v1',
    wordTimestamps: true,
    models: [{ id: 'scribe_v1', label: 'Scribe v1', isDefault: true }]
  }
});

const FREE_TRANSCRIPTION_PROVIDERS = Object.freeze(['groq', 'deepgram']);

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
    ['chariot', new ChariotProvider({ ...shared, apiKey: providerKeys.chariotApiKey, baseUrl: options.baseUrls?.chariot })],
    ['gemini', new GeminiProvider({ ...shared, apiKey: providerKeys.geminiApiKey, baseUrl: options.baseUrls?.gemini })],
    ['sarvam', new SarvamProvider({ ...shared, apiKey: providerKeys.sarvamApiKey, baseUrl: options.baseUrls?.sarvam })],
    ['gnani', new GnaniProvider({ ...shared, apiKey: providerKeys.gnaniApiKey, baseUrl: options.baseUrls?.gnani })],
    ['cartesia', new CartesiaProvider({ ...shared, apiKey: providerKeys.cartesiaApiKey, baseUrl: options.baseUrls?.cartesia })],
    ['groq', new GroqProvider({ ...shared, apiKey: providerKeys.groqApiKey, baseUrl: options.baseUrls?.groq })],
    ['elevenlabs', new ElevenLabsProvider({ ...shared, apiKey: providerKeys.elevenlabsApiKey, baseUrl: options.baseUrls?.elevenlabs })],
    ['deepgram', new DeepgramProvider({ ...shared, apiKey: providerKeys.deepgramApiKey, baseUrl: options.baseUrls?.deepgram })]
  ]);

  function selectBestForLanguage(language = 'auto') {
    const lang = String(language || 'auto').toLowerCase();
    const isIndic = ['te', 'telugu', 'tenglish', 'hi', 'hindi', 'hinglish', 'ta', 'tamil', 'tanglish', 'ml', 'malayalam', 'manglish', 'kn', 'kannada', 'kanglish', 'bn', 'bengali', 'banglish', 'mr', 'marathi', 'gu', 'gujarati', 'pa', 'punjabi'].includes(lang);
    const priority = isIndic
      ? ['indic_whisperx', 'chariot', 'cartesia', 'gemini', 'groq', 'deepgram', 'elevenlabs']
      : ['deepgram', 'cartesia', 'indic_whisperx', 'groq', 'gemini', 'chariot', 'elevenlabs'];
    for (const name of priority) {
      const p = registry.get(name);
      if (p && p.isConfigured()) return p;
    }
    return registry.get(isIndic ? 'groq' : 'deepgram');
  }

  function get(name) {
    const key = String(name || '').toLowerCase();
    const provider = registry.get(key);
    if (!provider) {
      throw new ValidationError(`Unsupported AI provider "${name}". Supported providers: ${[...registry.keys()].join(', ')}.`);
    }
    return provider;
  }

  function isProPlan(planCode) {
    const plan = String(planCode || 'free').toLowerCase();
    return ['pro', 'creator', 'pro_creator', 'studio', 'owner_admin'].includes(plan);
  }

  function allowedProvidersForPlan(planCode) {
    return isProPlan(planCode) ? Object.keys(TRANSCRIPTION_MODEL_CATALOG) : [...FREE_TRANSCRIPTION_PROVIDERS];
  }

  function resolveModel(providerName, requestedModel) {
    const provider = String(providerName || '').toLowerCase();
    const spec = TRANSCRIPTION_MODEL_CATALOG[provider];
    if (!spec) {
      throw new ValidationError(`No user-selectable transcription model is registered for provider "${provider}".`);
    }
    const model = requestedModel ? String(requestedModel).trim() : spec.defaultModel;
    if (!spec.models.some(item => item.id === model)) {
      throw new ValidationError(`Unsupported model "${model}" for provider "${provider}".`);
    }
    return model;
  }

  function listTranscriptionOptions({ planCode = 'free' } = {}) {
    const allowed = new Set(allowedProvidersForPlan(planCode));
    return Object.entries(TRANSCRIPTION_MODEL_CATALOG).map(([id, spec]) => ({
      id,
      label: spec.label,
      description: spec.description,
      configured: Boolean(registry.get(id)?.isConfigured()),
      planAllowed: allowed.has(id),
      wordTimestamps: Boolean(spec.wordTimestamps),
      defaultModel: spec.defaultModel,
      models: spec.models.map(model => ({ ...model }))
    }));
  }

  function selectForPlan({ planCode = 'free', requestedProvider = 'auto' } = {}) {
    const req = String(requestedProvider || 'auto').toLowerCase();
    const allowed = allowedProvidersForPlan(planCode);

    if (req !== 'auto') {
      if (!allowed.includes(req)) {
        throw new ForbiddenError(`Provider "${req}" is not available on the current plan. Free creators can use Groq or Deepgram; other providers require Pro or Creator.`);
      }
      if (!registry.has(req)) {
        throw new ValidationError(`Unsupported AI provider "${req}".`);
      }
      return { primary: registry.get(req), fallback: null };
    }

    if (!isProPlan(planCode)) {
      const groq = registry.get('groq');
      const deepgram = registry.get('deepgram');
      if (groq?.isConfigured()) return { primary: groq, fallback: deepgram?.isConfigured() ? deepgram : null };
      if (deepgram?.isConfigured()) return { primary: deepgram, fallback: null };
      return { primary: groq, fallback: deepgram };
    }

    // Chariot is preferred for paid automatic transcription; fall back to another
    // configured provider. Sarvam is retained internally but is not selectable here.
    const paidPriority = ['chariot', 'cartesia', 'groq', 'deepgram', 'gemini', 'gnani', 'elevenlabs'];
    const primary = paidPriority.map(name => registry.get(name))
      .find(provider => provider && provider.isConfigured()) || registry.get('groq');
    const fallback = primary?.name === 'groq' && registry.get('deepgram')?.isConfigured()
      ? registry.get('deepgram') : null;
    return { primary, fallback };
  }

  async function transcribeWithPlanRouting(audioBuffer, options = {}) {
    const { primary, fallback } = selectForPlan({
      planCode: options.planCode || 'free',
      requestedProvider: options.requestedProvider || 'auto'
    });

    const primaryOptions = {
      ...options,
      model: resolveModel(primary.name, options.model)
    };

    try {
      return await primary.transcribe(audioBuffer, primaryOptions);
    } catch (primaryErr) {
      const recoverable = primaryErr && (
        primaryErr.retryable ||
        primaryErr.statusCode === 429 ||
        primaryErr.statusCode === 402 ||
        primaryErr.statusCode >= 500 ||
        primaryErr.code === 'PROVIDER_NOT_CONFIGURED'
      );
      if (fallback && fallback.isConfigured() && recoverable) {
        return await fallback.transcribe(audioBuffer, { ...options, model: resolveModel(fallback.name) });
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

  return { get, selectBestForLanguage, selectForPlan, transcribeWithPlanRouting, listStatus, listTranscriptionOptions, resolveModel, names: () => [...registry.keys()] };
}

module.exports = { createProviderRegistry };
