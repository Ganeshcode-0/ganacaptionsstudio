'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  buildFrontendConfig,
  detectRuntimeEnvironment,
  isProductionEndpointUrl
} = require('../../js/config');

test('detectRuntimeEnvironment separates local, preview, staging, and production hosts', () => {
  assert.equal(detectRuntimeEnvironment({ hostname: 'localhost' }), 'local');
  assert.equal(detectRuntimeEnvironment({ hostname: '127.0.0.1' }), 'local');
  assert.equal(detectRuntimeEnvironment({ hostname: 'qa-phase3-production-readiness.ganacaptionsstudio.pages.dev' }), 'preview');
  assert.equal(detectRuntimeEnvironment({ hostname: 'qa-phase2-release.ganacaptionsstudio.pages.dev' }), 'preview');
  assert.equal(detectRuntimeEnvironment({ hostname: 'staging.ganacaptionsstudio.com' }), 'staging');
  assert.equal(detectRuntimeEnvironment({ hostname: 'ganacaptionsstudio.pages.dev' }), 'production');
  assert.equal(detectRuntimeEnvironment({ hostname: 'ganacaptions.pages.dev' }), 'production');
});

test('preview build blocks production Render and Supabase endpoints when staging endpoints are absent', () => {
  const cfg = buildFrontendConfig({
    location: { hostname: 'qa-phase3-production-readiness.ganacaptionsstudio.pages.dev' },
    metaApiBaseUrl: 'https://ganacaptionsstudio.onrender.com',
    metaSupabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    metaSupabaseKey: 'sb_publishable_GBn6-CQRi-cB0GVMXQQsrA_XViftrMb',
    metaStagingApiBaseUrl: '',
    metaStagingSupabaseUrl: '',
    metaStagingSupabaseKey: ''
  });

  assert.equal(cfg.env, 'preview');
  assert.equal(cfg.isPreviewOrStaging, true);
  assert.equal(cfg.apiBaseUrl, '');
  assert.equal(cfg.supabaseUrl, '');
  assert.equal(cfg.supabasePublishableKey, '');
  assert.equal(cfg.diagnostics.blockedProductionEndpoints, true);
  assert.equal(cfg.diagnostics.stagingConfigured, false);
  assert.ok(cfg.diagnostics.warnings.length >= 2);
});

test('preview and staging environments accept explicit staging endpoints and still block accidental production overrides', () => {
  const validStaging = buildFrontendConfig({
    location: { hostname: 'qa-phase3-production-readiness.ganacaptionsstudio.pages.dev' },
    runtimeConfig: {
      stagingApiBaseUrl: 'https://staging-api.ganacaptionsstudio.example',
      stagingSupabaseUrl: 'https://stagingproj.supabase.co',
      stagingSupabasePublishableKey: 'sb_publishable_staging_example'
    }
  });
  assert.equal(validStaging.apiBaseUrl, 'https://staging-api.ganacaptionsstudio.example');
  assert.equal(validStaging.supabaseUrl, 'https://stagingproj.supabase.co');
  assert.equal(validStaging.diagnostics.stagingConfigured, true);
  assert.equal(validStaging.diagnostics.blockedProductionEndpoints, false);

  const accidentalProdOverride = buildFrontendConfig({
    location: { hostname: 'staging.ganacaptionsstudio.com' },
    runtimeConfig: {
      apiBaseUrl: 'https://ganacaptionsstudio.onrender.com',
      supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co'
    }
  });
  assert.equal(accidentalProdOverride.apiBaseUrl, '');
  assert.equal(accidentalProdOverride.supabaseUrl, '');
  assert.equal(accidentalProdOverride.diagnostics.blockedProductionEndpoints, true);
});

test('production host resolves configured production endpoints with zero server secrets exposed', () => {
  const prod = buildFrontendConfig({
    location: { hostname: 'ganacaptionsstudio.pages.dev' },
    metaApiBaseUrl: 'https://ganacaptionsstudio.onrender.com',
    metaSupabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    metaSupabaseKey: 'sb_publishable_GBn6-CQRi-cB0GVMXQQsrA_XViftrMb'
  });
  assert.equal(prod.env, 'production');
  assert.deepEqual(prod.supportedProviders, ['elevenlabs'], 'customer config must match the approved ElevenLabs-only routing policy');
  assert.equal(prod.apiBaseUrl, 'https://ganacaptionsstudio.onrender.com');
  assert.equal(prod.supabaseUrl, 'https://dkehutmpxhriswpfxnvv.supabase.co');
  assert.equal(isProductionEndpointUrl(prod.apiBaseUrl, 'api'), true);
  assert.equal(isProductionEndpointUrl(prod.supabaseUrl, 'supabase'), true);

  const configSrc = fs.readFileSync(path.resolve(__dirname, '../../js/config.js'), 'utf8');
  assert.doesNotMatch(configSrc, /SERVICE_ROLE|RAZORPAY_KEY_SECRET|GOOGLE_OAUTH_CLIENT_SECRET|TOKEN_ENCRYPTION_KEY/);
});
