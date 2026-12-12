/**
 * Central AI provider registry preventing invalid provider fallback and FFmpeg work before provider validation.
 */

const { ValidationError } = require('../errors/app-errors');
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

  function listStatus() {
    const status = {};
    for (const [name, p] of registry.entries()) {
      status[name] = { configured: p.isConfigured() };
    }
    return status;
  }

  return { get, selectBestForLanguage, listStatus, names: () => [...registry.keys()] };
}

module.exports = { createProviderRegistry };
