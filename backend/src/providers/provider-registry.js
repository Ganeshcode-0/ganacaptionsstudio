/**
 * Central AI provider registry preventing invalid provider fallback and FFmpeg work before provider validation.
 */

const { ValidationError } = require('../errors/app-errors');
const { GeminiProvider } = require('./gemini/gemini-provider');
const { SarvamProvider } = require('./sarvam/sarvam-provider');
const { GroqProvider } = require('./groq/groq-provider');
const { ElevenLabsProvider } = require('./elevenlabs/elevenlabs-provider');
const { DeepgramProvider } = require('./deepgram/deepgram-provider');

function createProviderRegistry(options = {}) {
  const providerKeys = options.providers || {};
  const shared = {
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxRetries: options.maxRetries,
    retryBaseDelayMs: options.retryBaseDelayMs
  };

  const registry = new Map([
    ['gemini', new GeminiProvider({ ...shared, apiKey: providerKeys.geminiApiKey, baseUrl: options.baseUrls?.gemini })],
    ['sarvam', new SarvamProvider({ ...shared, apiKey: providerKeys.sarvamApiKey, baseUrl: options.baseUrls?.sarvam })],
    ['groq', new GroqProvider({ ...shared, apiKey: providerKeys.groqApiKey, baseUrl: options.baseUrls?.groq })],
    ['elevenlabs', new ElevenLabsProvider({ ...shared, apiKey: providerKeys.elevenlabsApiKey, baseUrl: options.baseUrls?.elevenlabs })],
    ['deepgram', new DeepgramProvider({ ...shared, apiKey: providerKeys.deepgramApiKey, baseUrl: options.baseUrls?.deepgram })]
  ]);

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

  return { get, listStatus, names: () => [...registry.keys()] };
}

module.exports = { createProviderRegistry };
