/**
 * Gana Captions Studio — Runtime Configuration Loader (Static-Host Safe)
 * Supports local development, automated tests, and Cloudflare Pages production
 * without requiring bundler environment variables. Contains ONLY public config.
 */

(function initGanaConfig(globalScope) {
  function readMeta(name) {
    if (typeof document === 'undefined') return '';
    const el = document.querySelector(`meta[name="${name}"]`);
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  function detectRuntimeEnvironment(loc) {
    const injected = globalScope.__GANA_RUNTIME_CONFIG__ || {};
    if (injected.env) return injected.env;
    const hostname = loc?.hostname || '';
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]' || !hostname) {
      return 'local';
    }
    return 'production';
  }

  function buildFrontendConfig(options = {}) {
    const injected = options.runtimeConfig || globalScope.__GANA_RUNTIME_CONFIG__ || {};
    const loc = options.location || (typeof window !== 'undefined' ? window.location : null);
    const env = options.env || injected.env || detectRuntimeEnvironment(loc);

    const metaApiBase = readMeta('gana-api-base-url');
    const metaSupaUrl = readMeta('gana-supabase-url');
    const metaSupaKey = readMeta('gana-supabase-publishable-key');

    const apiBaseUrl = (
      injected.apiBaseUrl !== undefined
        ? injected.apiBaseUrl
        : (metaApiBase || '')
    ).replace(/\/+$/, '');

    const supabaseUrl = (
      injected.supabaseUrl ||
      metaSupaUrl ||
      'https://dkehutmpxhriswpfxnvv.supabase.co'
    ).replace(/\/+$/, '');

    // ONLY public publishable key permitted in browser code — NEVER server secret or service_role keys!
    const supabasePublishableKey =
      injected.supabasePublishableKey ||
      metaSupaKey ||
      'sb_publishable_GBn6-CQRi-cB0GVMXQQsrA_XViftrMb';

    const maxUploadBytes = Number.isFinite(injected.maxUploadBytes)
      ? injected.maxUploadBytes
      : 500 * 1024 * 1024;

    const isLocalLoopback = env === 'local';

    return Object.freeze({
      appName: 'Gana Captions Studio',
      env,
      isLocalLoopback,
      apiBaseUrl,
      supabaseUrl,
      supabasePublishableKey,
      maxUploadBytes,
      allowedUploadExtensions: ['.mp4', '.webm', '.mov', '.wav', '.mp3'],
      supportedProviders: ['gemini', 'deepgram', 'sarvam', 'groq', 'elevenlabs'],
      requestTimeoutMs: 30_000
    });
  }

  const runtimeConfig = buildFrontendConfig();
  globalScope.GANA_CONFIG = runtimeConfig;
  globalScope.buildGanaFrontendConfig = buildFrontendConfig;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildFrontendConfig, detectRuntimeEnvironment };
  }
})(typeof window !== 'undefined' ? window : globalThis);
