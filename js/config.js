/**
 * Gana Captions Studio — Runtime Configuration Loader (Static-Host Safe)
 * Supports local development, automated tests, and Cloudflare Pages production
 * without requiring bundler environment variables. Contains ONLY public config.
 */

(function initGanaConfig(globalScope) {
  const PRODUCTION_API_HOSTS = Object.freeze(['ganacaptionsstudio.onrender.com']);
  const PRODUCTION_SUPABASE_HOSTS = Object.freeze(['dkehutmpxhriswpfxnvv.supabase.co']);

  function readMeta(name) {
    if (typeof document === 'undefined') return '';
    const el = document.querySelector(`meta[name="${name}"]`);
    return el ? (el.getAttribute('content') || '').trim() : '';
  }

  function extractHostname(urlOrHost) {
    const raw = String(urlOrHost || '').trim();
    if (!raw) return '';
    try {
      return new URL(raw).hostname.toLowerCase();
    } catch (_) {
      return raw.toLowerCase();
    }
  }

  function isProductionEndpointUrl(url, kind) {
    const host = extractHostname(url);
    if (!host) return false;
    if (kind === 'api') return PRODUCTION_API_HOSTS.includes(host);
    if (kind === 'supabase') return PRODUCTION_SUPABASE_HOSTS.includes(host);
    return PRODUCTION_API_HOSTS.includes(host) || PRODUCTION_SUPABASE_HOSTS.includes(host);
  }

  function detectRuntimeEnvironment(loc, runtimeConfig) {
    const injected = runtimeConfig || globalScope.__GANA_RUNTIME_CONFIG__ || {};
    if (injected.env) return injected.env;
    const hostname = String(loc?.hostname || '').toLowerCase();
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]' || !hostname) {
      return 'local';
    }
    if (hostname.startsWith('staging.') || hostname.includes('-staging.')) {
      return 'staging';
    }
    if (
      (hostname.endsWith('.ganacaptionsstudio.pages.dev') && hostname !== 'ganacaptionsstudio.pages.dev') ||
      (hostname.endsWith('.ganacaptions.pages.dev') && hostname !== 'ganacaptions.pages.dev') ||
      hostname.endsWith('.workers.dev')
    ) {
      return 'preview';
    }
    return 'production';
  }

  function buildFrontendConfig(options = {}) {
    const injected = options.runtimeConfig || globalScope.__GANA_RUNTIME_CONFIG__ || {};
    const loc = options.location || (typeof window !== 'undefined' ? window.location : null);
    const env = options.env || injected.env || detectRuntimeEnvironment(loc, injected);
    const isPreviewOrStaging = env === 'preview' || env === 'staging';

    const metaApiBase = options.metaApiBaseUrl !== undefined ? options.metaApiBaseUrl : readMeta('gana-api-base-url');
    const metaSupaUrl = options.metaSupabaseUrl !== undefined ? options.metaSupabaseUrl : readMeta('gana-supabase-url');
    const metaSupaKey = options.metaSupabaseKey !== undefined ? options.metaSupabaseKey : readMeta('gana-supabase-publishable-key');

    const metaStagingApiBase = options.metaStagingApiBaseUrl !== undefined ? options.metaStagingApiBaseUrl : readMeta('gana-staging-api-base-url');
    const metaStagingSupaUrl = options.metaStagingSupabaseUrl !== undefined ? options.metaStagingSupabaseUrl : readMeta('gana-staging-supabase-url');
    const metaStagingSupaKey = options.metaStagingSupabaseKey !== undefined ? options.metaStagingSupabaseKey : readMeta('gana-staging-supabase-publishable-key');

    const warnings = [];
    let blockedProductionEndpoints = false;

    let apiBaseUrl = '';
    let supabaseUrl = '';
    let supabasePublishableKey = '';

    if (isPreviewOrStaging) {
      const candidateApi = (
        injected.stagingApiBaseUrl !== undefined
          ? injected.stagingApiBaseUrl
          : (injected.apiBaseUrl !== undefined ? injected.apiBaseUrl : metaStagingApiBase)
      ).replace(/\/+$/, '');
      if (isProductionEndpointUrl(candidateApi, 'api') || (!candidateApi && isProductionEndpointUrl(metaApiBase, 'api'))) {
        blockedProductionEndpoints = true;
        warnings.push('Blocked production Render API endpoint in preview/staging environment.');
      }
      apiBaseUrl = isProductionEndpointUrl(candidateApi, 'api') ? '' : candidateApi;

      const candidateSupa = (
        injected.stagingSupabaseUrl ||
        injected.supabaseUrl ||
        metaStagingSupaUrl ||
        ''
      ).replace(/\/+$/, '');
      if (isProductionEndpointUrl(candidateSupa, 'supabase') || (!candidateSupa && isProductionEndpointUrl(metaSupaUrl, 'supabase'))) {
        blockedProductionEndpoints = true;
        warnings.push('Blocked production Supabase endpoint in preview/staging environment.');
      }
      supabaseUrl = isProductionEndpointUrl(candidateSupa, 'supabase') ? '' : candidateSupa;

      supabasePublishableKey = isProductionEndpointUrl(candidateSupa, 'supabase')
        ? ''
        : (injected.stagingSupabasePublishableKey || injected.supabasePublishableKey || metaStagingSupaKey || '');

      if (!apiBaseUrl || !supabaseUrl) {
        warnings.push('Staging backend or Supabase staging project is not configured for this preview.');
      }
    } else {
      apiBaseUrl = (
        injected.apiBaseUrl !== undefined
          ? injected.apiBaseUrl
          : (metaApiBase || '')
      ).replace(/\/+$/, '');

      supabaseUrl = (
        injected.supabaseUrl ||
        metaSupaUrl ||
        'https://dkehutmpxhriswpfxnvv.supabase.co'
      ).replace(/\/+$/, '');

      // ONLY public publishable key permitted in browser code — NEVER server secret or service_role keys!
      supabasePublishableKey =
        injected.supabasePublishableKey ||
        metaSupaKey ||
        'sb_publishable_GBn6-CQRi-cB0GVMXQQsrA_XViftrMb';
    }

    const maxUploadBytes = Number.isFinite(injected.maxUploadBytes)
      ? injected.maxUploadBytes
      : 500 * 1024 * 1024;

    const isLocalLoopback = env === 'local';
    const stagingConfigured = isPreviewOrStaging ? Boolean(apiBaseUrl && supabaseUrl && supabasePublishableKey) : false;

    return Object.freeze({
      appName: 'Gana Captions Studio',
      env,
      isLocalLoopback,
      isPreviewOrStaging,
      apiBaseUrl,
      supabaseUrl,
      supabasePublishableKey,
      maxUploadBytes,
      allowedUploadExtensions: ['.mp4', '.webm', '.mov', '.wav', '.mp3'],
      supportedProviders: ['gemini', 'deepgram', 'sarvam', 'groq', 'elevenlabs'],
      requestTimeoutMs: 30_000,
      diagnostics: Object.freeze({
        env,
        apiConfigured: Boolean(apiBaseUrl),
        supabaseConfigured: Boolean(supabaseUrl && supabasePublishableKey),
        stagingConfigured,
        blockedProductionEndpoints,
        warnings: Object.freeze(warnings)
      })
    });
  }

  const runtimeConfig = buildFrontendConfig();
  globalScope.GANA_CONFIG = runtimeConfig;
  globalScope.buildGanaFrontendConfig = buildFrontendConfig;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildFrontendConfig, detectRuntimeEnvironment, isProductionEndpointUrl };
  }
})(typeof window !== 'undefined' ? window : globalThis);
