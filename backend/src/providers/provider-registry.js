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
    ['elevenlabs', new ElevenLabsProvider({ ...shared, apiKey: providerKeys.elevenlabsApiKey, apiKeys: providerKeys.elevenlabsApiKeys, baseUrl: options.baseUrls?.elevenlabs })],
    ['deepgram', new DeepgramProvider({ ...shared, apiKey: providerKeys.deepgramApiKey, baseUrl: options.baseUrls?.deepgram })]
  ]);

  function selectBestForLanguage() {
    return registry.get('elevenlabs');
  }


  function get(name) {
    const key = String(name || '').toLowerCase();
    const provider = registry.get(key);
    if (!provider) {
      throw new ValidationError(`Unsupported AI provider "${name}". Supported providers: ${[...registry.keys()].join(', ')}.`);
    }
    return provider;
  }

  function allowedProvidersForPlan() {
    return ['elevenlabs'];
  }


  function resolveModel(providerName, requestedModel) {
    const provider = String(providerName || '').toLowerCase();
    if (provider !== 'elevenlabs') {
      throw new ForbiddenError('Only ElevenLabs is enabled for Gana transcription.');
    }
    const model = requestedModel ? String(requestedModel).trim() : 'scribe_v1';
    if (model !== 'scribe_v1') {
      throw new ValidationError('Unsupported ElevenLabs transcription model: ' + model);
    }
    return model;
  }

  function listTranscriptionOptions() {
    const spec = TRANSCRIPTION_MODEL_CATALOG.elevenlabs;
    const provider = registry.get('elevenlabs');
    return [{
      id: 'elevenlabs',
      label: spec.label,
      description: spec.description,
      configured: Boolean(provider?.isConfigured()),
      planAllowed: true,
      wordTimestamps: true,
      defaultModel: 'scribe_v1',
      models: spec.models.map(model => ({ ...model }))
    }];
  }

  function selectForPlan({ requestedProvider = 'auto' } = {}) {
    const requested = String(requestedProvider || 'auto').toLowerCase();
    if (!['auto', 'elevenlabs'].includes(requested)) {
      throw new ForbiddenError('Only ElevenLabs Scribe is enabled for transcription on every Gana plan.');
    }
    return { primary: registry.get('elevenlabs'), fallback: null };
  }

  async function transcribeWithPlanRouting(audioBuffer, options = {}) {
    const { primary } = selectForPlan({ requestedProvider: options.requestedProvider || 'auto' });
    const model = resolveModel('elevenlabs', options.model);
    try {
      primary.requireConfigured();
      return await primary.transcribe(audioBuffer, { ...options, model });
    } catch (error) {
      if (error instanceof ProviderError || error instanceof ForbiddenError || error instanceof ValidationError) {
        throw error;
      }
      throw new ProviderError(error?.message || 'ElevenLabs transcription failed.', {
        code: 'PROVIDER_FAILED',
        statusCode: 502,
        provider: 'elevenlabs'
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
