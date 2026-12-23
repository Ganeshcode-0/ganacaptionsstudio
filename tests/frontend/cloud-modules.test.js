const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const jsDir = path.resolve(__dirname, '..', '..', 'js');

function createMockStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

test('config.js builds public-only runtime config with local/production detection', () => {
  const { buildFrontendConfig, detectRuntimeEnvironment } = require(path.join(jsDir, 'config.js'));
  assert.equal(detectRuntimeEnvironment({ hostname: 'localhost' }), 'local');
  assert.equal(detectRuntimeEnvironment({ hostname: '127.0.0.1' }), 'local');
  assert.equal(detectRuntimeEnvironment({ hostname: 'ganacaptions.pages.dev' }), 'production');

  const cfg = buildFrontendConfig({
    runtimeConfig: {
      env: 'production',
      apiBaseUrl: 'https://api.example.com/',
      supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co/',
      supabasePublishableKey: 'sb_publishable_test'
    }
  });
  assert.equal(cfg.env, 'production');
  assert.equal(cfg.isLocalLoopback, false);
  assert.equal(cfg.apiBaseUrl, 'https://api.example.com');
  assert.equal(cfg.supabaseUrl, 'https://dkehutmpxhriswpfxnvv.supabase.co');
  assert.equal(cfg.supabasePublishableKey, 'sb_publishable_test');
  assert.ok(Array.isArray(cfg.supportedProviders));
  assert.deepEqual(cfg.supportedProviders, ['gemini', 'deepgram', 'sarvam', 'groq', 'elevenlabs']);
  assert.equal(Object.isFrozen(cfg), true);
});

test('ui-state.js switches landing, dashboard, and editor views cleanly and updates listeners', () => {
  const { UIStateManager, VIEWS } = require(path.join(jsDir, 'ui-state.js'));
  assert.deepEqual(VIEWS, {
    landing: 'viewLanding',
    dashboard: 'viewDashboard',
    editor: 'viewEditor'
  });

  const ui = new UIStateManager();
  const seen = [];
  const unsub = ui.onChange((v) => seen.push(v));

  assert.equal(ui.switchView('dashboard', { updateHash: false }), 'dashboard');
  assert.equal(ui.switchView('editor', { updateHash: false }), 'editor');
  assert.equal(ui.switchView('unknown-view', { updateHash: false }), 'editor');
  assert.equal(ui.switchView('landing', { updateHash: false }), 'landing');

  unsub();
  ui.switchView('dashboard', { updateHash: false });
  assert.deepEqual(seen, ['dashboard', 'editor', 'editor', 'landing']);
});

function jsonResponse(payload, status = 200) {
  const body = JSON.stringify(payload);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Map([['content-type', 'application/json']]),
    async text() { return body; },
    async json() { return payload; }
  };
}

test('api-client.js attaches X-Request-Id, Bearer token, handles 401 refresh retry, and supports AbortController', async () => {
  const { GanaApiClient, ApiClientError, generateRequestId } = require(path.join(jsDir, 'api-client.js'));
  assert.match(generateRequestId(), /^[a-zA-Z0-9_-]{8,}$/);

  let callCount = 0;
  let token = 'expired-token';
  const calls = [];
  const mockFetch = async (url, opts) => {
    callCount += 1;
    calls.push({ url, opts });
    if (callCount === 1) {
      return jsonResponse({ error: { message: 'Token expired', code: 'TOKEN_EXPIRED' } }, 401);
    }
    return jsonResponse({ ok: true, projects: [] }, 200);
  };

  const client = new GanaApiClient({
    baseUrl: 'https://api.example.com/',
    fetchImpl: mockFetch,
    getAccessToken: () => token,
    onUnauthorized: async () => {
      token = 'fresh-token';
      return true;
    }
  });

  const data = await client.request('/api/projects', { auth: true });
  assert.equal(data.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://api.example.com/api/projects');
  assert.ok(calls[0].opts.headers['X-Request-Id']);
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer expired-token');
  assert.equal(calls[1].opts.headers.Authorization, 'Bearer fresh-token');

  // Pre-aborted and in-flight AbortController cancellation
  const abortController = new AbortController();
  const slowClient = new GanaApiClient({
    baseUrl: 'https://api.example.com',
    timeoutMs: 250,
    fetchImpl: (_url, opts) => new Promise((_resolve, reject) => {
      if (opts.signal.aborted) return reject(new Error('Aborted'));
      opts.signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
    })
  });
  const pendingReq = slowClient.request('/api/slow', { signal: abortController.signal });
  setTimeout(() => abortController.abort(), 10);
  await assert.rejects(
    () => pendingReq,
    (err) => err instanceof ApiClientError && err.code === 'CANCELLED'
  );
  await assert.rejects(
    () => slowClient.request('/api/slow', { signal: abortController.signal }),
    (err) => err instanceof ApiClientError && err.code === 'CANCELLED'
  );
});

test('auth.js enforces Google-only sign-in, requests Drive file scope, exchanges PKCE callbacks, and restores sessions', async () => {
  const { GanaApiClient } = require(path.join(jsDir, 'api-client.js'));
  const { AuthManager, SESSION_STORAGE_KEY } = require(path.join(jsDir, 'auth.js'));
  const storage = createMockStorage();
  const requested = [];

  const mockFetch = async (url, opts = {}) => {
    if (String(url).includes('/auth/v1/token?grant_type=pkce')) {
      requested.push({ url, body: JSON.parse(opts.body) });
      return jsonResponse({
        access_token: 'tok-google',
        refresh_token: 'ref-google',
        expires_in: 3600,
        provider_token: 'google-drive-token',
        user: { id: 'u1', email: 'creator@example.com', app_metadata: { provider: 'google' } }
      }, 200);
    }
    if (String(url).endsWith('/api/users/me')) {
      return jsonResponse({ user: { id: 'u1', displayName: 'Gana Studio' } }, 200);
    }
    if (String(url).endsWith('/api/auth/logout')) {
      return jsonResponse({ ok: true }, 200);
    }
    return jsonResponse({ error: { message: 'Not found' } }, 404);
  };

  const apiClient = new GanaApiClient({ baseUrl: 'https://api.test', fetchImpl: mockFetch });
  const auth = new AuthManager({
    apiClient,
    storage,
    sessionStorage: storage,
    config: { supabaseUrl: 'https://supa.test', supabasePublishableKey: 'sb_publishable_test' },
    fetchImpl: mockFetch
  });

  assert.equal(auth.getState().isAuthenticated, false);
  assert.equal(auth.getState().status, 'signed_out');
  await assert.rejects(() => auth.signUp({ email: 'creator@example.com', password: 'Password123!' }), /disabled.*Google/i);
  await assert.rejects(() => auth.signIn({ email: 'creator@example.com', password: 'Password123!' }), /disabled.*Google/i);

  const oauthUrl = await auth.signInWithGoogle({
    redirectTo: 'https://studio.test/studio-v2',
    requestDriveScope: true,
    dryRun: true
  });
  const parsed = new URL(oauthUrl);
  assert.equal(parsed.origin, auth._getSupabaseCreds().url);
  assert.equal(parsed.pathname, '/auth/v1/authorize');
  assert.equal(parsed.searchParams.get('provider'), 'google');
  assert.equal(parsed.searchParams.get('redirect_to'), 'https://studio.test/studio-v2');
  assert.match(parsed.searchParams.get('scopes') || '', /drive\.file/);
  assert.equal(parsed.searchParams.get('code_challenge_method'), 's256');

  const callback = await auth.handleAuthCallbackFromUrl('https://studio.test/studio-v2?code=google-auth-code');
  assert.equal(callback.isAuthenticated, true);
  assert.equal(callback.user.email, 'creator@example.com');
  assert.equal(callback.hasDriveToken, true);
  assert.equal(auth.getAccessToken(), 'tok-google');
  assert.ok(storage.getItem(SESSION_STORAGE_KEY));
  assert.equal(requested.length, 1);
  assert.equal(requested[0].body.auth_code, 'google-auth-code');
  assert.ok(requested[0].body.code_verifier);

  await auth.updateProfile({ displayName: 'Gana Studio' });
  assert.equal(auth.getState().user.displayName, 'Gana Studio');

  await auth.signOut();
  assert.equal(auth.getState().isAuthenticated, false);
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
});
test('upload-client.js enforces MIME/extension/size limits, computes SHA-256, and executes signed upload flow', async () => {
  const { UploadClient, validateMediaFile, computeFileSha256Hex } = require(path.join(jsDir, 'upload-client.js'));
  const { GanaApiClient } = require(path.join(jsDir, 'api-client.js'));

  assert.throws(() => validateMediaFile({ name: 'evil.exe', size: 100, type: 'application/x-msdownload' }), /Unsupported media file format/);
  assert.throws(() => validateMediaFile({ name: 'huge.mp4', size: 600 * 1024 * 1024, type: 'video/mp4' }, 500 * 1024 * 1024), /exceeds maximum supported upload size/);
  assert.equal(validateMediaFile({ name: 'clip.mp4', size: 1024, type: 'video/mp4' }), true);

  const fakeFile = {
    name: 'reel.mp4',
    type: 'video/mp4',
    size: 4,
    async arrayBuffer() { return new Uint8Array([1, 2, 3, 4]).buffer; }
  };
  const sha = await computeFileSha256Hex(fakeFile);
  assert.match(sha, /^[a-f0-9]{64}$/);

  const putCalls = [];
  const apiFetch = async (url, opts) => {
    if (url.endsWith('/api/media/upload-url')) {
      return jsonResponse({
        asset: { id: 'asset-1', status: 'pending' },
        upload: { url: 'https://r2.signed.example/put-object' }
      }, 200);
    }
    if (url.endsWith('/api/media/complete-upload')) {
      const body = JSON.parse(opts.body);
      assert.equal(body.assetId, 'asset-1');
      assert.equal(body.checksumSha256, sha);
      return jsonResponse({ asset: { id: 'asset-1', status: 'uploaded' } }, 200);
    }
    throw new Error(`Unexpected API URL: ${url}`);
  };

  const client = new UploadClient({
    apiClient: new GanaApiClient({ baseUrl: 'https://api.test', fetchImpl: apiFetch, getAccessToken: () => 'tok-1' }),
    fetchImpl: async (url, opts) => {
      putCalls.push({ url, method: opts.method, headers: opts.headers });
      return { ok: true, status: 200 };
    }
  });

  const milestones = [];
  const asset = await client.uploadDirect({
    projectId: 'proj-1',
    file: fakeFile,
    onProgress: (pct) => milestones.push(pct)
  });

  assert.equal(asset.status, 'uploaded');
  assert.equal(putCalls.length, 1);
  assert.equal(putCalls[0].method, 'PUT');
  assert.equal(putCalls[0].url, 'https://r2.signed.example/put-object');
  assert.deepEqual(milestones, [5, 15, 35, 85, 100]);
});

test('project-sync.js and dashboard.js preserve local IndexedDB drafts alongside cloud sync and filter correctly', async () => {
  const { ProjectSyncManager } = require(path.join(jsDir, 'project-sync.js'));
  const { filterProjectsList } = require(path.join(jsDir, 'dashboard.js'));

  const syncSignedOut = new ProjectSyncManager({
    authManager: { getState: () => ({ isAuthenticated: false }) }
  });
  const offlineRes = await syncSignedOut.fetchCloudProjects();
  assert.equal(offlineRes.synced, false);
  assert.equal(offlineRes.reason, 'signed_out');
  assert.equal(syncSignedOut.getProjectSyncBadge({ id: 'p1' }).status, 'local_draft');

  const syncSignedIn = new ProjectSyncManager({
    authManager: { getState: () => ({ isAuthenticated: true }) },
    apiClient: {
      async request() {
        return {
          projects: [
            { id: 'c1', title: 'Cloud Reel', language: 'te', created_at: '2026-11-29T01:00:00Z', updated_at: '2026-11-29T02:00:00Z' }
          ]
        };
      }
    }
  });
  const merged = syncSignedIn.mergeLocalAndCloud(
    [{ id: 'l1', title: 'Local Telugu Draft', updatedAt: '2026-11-29T03:00:00Z' }],
    [{ id: 'c1', title: 'Cloud Reel', language: 'te', updated_at: '2026-11-29T02:00:00Z' }]
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'l1');
  assert.equal(merged[1].cloudSyncStatus, 'cloud_synced');

  const onlyCloud = filterProjectsList(merged, { filter: 'cloud', syncManager: syncSignedIn });
  const onlyLocal = filterProjectsList(merged, { filter: 'local', syncManager: syncSignedIn });
  const searchMatch = filterProjectsList(merged, { query: 'telugu', syncManager: syncSignedIn });
  assert.equal(onlyCloud.length, 1);
  assert.equal(onlyLocal.length, 1);
  assert.equal(searchMatch[0].id, 'l1');
});

test('auth.js builds Google OAuth PKCE URL with optional Drive consent and handles callback tokens', async () => {
  const { AuthManager } = require(path.join(jsDir, 'auth.js'));
  const { GanaApiClient } = require(path.join(jsDir, 'api-client.js'));

  const storage = createMockStorage();
  const sessionStorage = createMockStorage();
  const apiClient = new GanaApiClient({
    baseUrl: 'https://api.test',
    fetchImpl: async () => jsonResponse({ ok: true }, 200)
  });

  const auth = new AuthManager({
    apiClient,
    storage,
    sessionStorage,
    supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    supabasePublishableKey: 'sb_publishable_test'
  });

  const googleUrl = await auth.buildGoogleOAuthUrl({
    redirectTo: 'http://localhost:3000/studio',
    requestDriveScope: true
  });
  const parsed = new URL(googleUrl);
  assert.equal(parsed.origin, 'https://dkehutmpxhriswpfxnvv.supabase.co');
  assert.equal(parsed.pathname, '/auth/v1/authorize');
  assert.equal(parsed.searchParams.get('provider'), 'google');
  assert.equal(parsed.searchParams.get('code_challenge_method'), 's256');
  assert.ok(parsed.searchParams.get('code_challenge').length >= 16);
  assert.ok((parsed.searchParams.get('scopes') || '').includes('drive.file'));
  assert.ok(sessionStorage.getItem('gana_pkce_verifier_v1'));

  const hashAuth = new AuthManager({
    apiClient,
    storage: createMockStorage(),
    supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    supabasePublishableKey: 'sb_publishable_test',
    fetchImpl: async (url) => {
      if (url.endsWith('/auth/v1/user')) {
        return jsonResponse({ id: 'google-u1', email: 'creator@gmail.com', user_metadata: { full_name: 'Creator Google' } }, 200);
      }
      return jsonResponse({}, 404);
    }
  });
  const restored = await hashAuth.handleAuthCallbackFromUrl('http://localhost:3000/#access_token=goog_jwt_1&refresh_token=goog_ref_1&provider_token=goog_drive_tok_1');
  assert.equal(restored.isAuthenticated, true);
  assert.equal(restored.hasDriveToken, true);
  assert.equal(hashAuth.getProviderToken(), 'goog_drive_tok_1');
  assert.equal(restored.user.email, 'creator@gmail.com');
});

test('gdrive-byos.js creates app folder, uploads project backup without blobs, and lists backups using user OAuth token', async () => {
  const { GanaDriveBYOS } = require(path.join(jsDir, 'gdrive-byos.js'));
  const unauthDrive = new GanaDriveBYOS({ authManager: { getState: () => ({ isAuthenticated: false }), getProviderToken: () => null } });
  assert.equal(unauthDrive.isAuthorized(), false);
  assert.equal(unauthDrive.getStatusSummary().code, 'SIGN_IN_REQUIRED');

  const seenRequests = [];
  const drive = new GanaDriveBYOS({
    authManager: {
      getState: () => ({ isAuthenticated: true, user: { email: 'creator@gmail.com' } }),
      getProviderToken: () => 'goog_drive_tok_1'
    },
    fetchImpl: async (url, init) => {
      seenRequests.push({ url, method: init?.method || 'GET', auth: init?.headers?.get?.('Authorization') });
      if (url.includes('/drive/v3/files?q=') && !url.includes('in%20parents')) {
        return jsonResponse({ files: [{ id: 'folder_1', name: 'Gana Captions Studio' }] }, 200);
      }
      if (url.includes('/upload/drive/v3/files')) {
        return jsonResponse({ id: 'file_backup_1', name: 'My_Reel.gana.json' }, 200);
      }
      if (url.includes('folder_1')) {
        return jsonResponse({ files: [{ id: 'file_backup_1', name: 'My_Reel.gana.json' }] }, 200);
      }
      return jsonResponse({}, 404);
    }
  });

  assert.equal(drive.isAuthorized(), true);
  assert.equal(drive.getStatusSummary().code, 'CONNECTED');
  const uploaded = await drive.saveProjectBackup({ id: 'p1', title: 'My Reel', videoBlob: { fake: true }, captions: [{ text: 'Hi' }] });
  assert.equal(uploaded.id, 'file_backup_1');
  const listed = await drive.listAppFiles();
  assert.equal(listed.length, 1);
  assert.ok(seenRequests.every(r => r.auth === 'Bearer goog_drive_tok_1'));
});

test('transliteration.js Romanizes Hindi (Hinglish), Tamil (Tanglish), and Telugu cleanly and transcription.js normalizes Cartesia timestamps', () => {
  const translitMod = require(path.join(jsDir, 'transliteration.js'));
  const engine = translitMod.transliterationEngine || new translitMod.TransliterationEngine();

  const hindiRoman = engine.toRomanized('नमस्ते');
  assert.ok(hindiRoman.length >= 4 && !/[\u0900-\u097F]/.test(hindiRoman), `Expected Romanized Hindi, got: ${hindiRoman}`);

  const tamilRoman = engine.toRomanized('வணக்கம்');
  assert.ok(tamilRoman.length >= 4 && !/[\u0B80-\u0BFF]/.test(tamilRoman), `Expected Romanized Tamil, got: ${tamilRoman}`);

  const bengaliRoman = engine.toRomanized('নমস্কার');
  assert.ok(bengaliRoman.length >= 4 && !/[\u0980-\u09FF]/.test(bengaliRoman), `Expected Romanized Bengali, got: ${bengaliRoman}`);
  const gujaratiRoman = engine.toRomanized('નમસ્તે');
  assert.ok(gujaratiRoman.length >= 4 && !/[\u0A80-\u0AFF]/.test(gujaratiRoman), `Expected Romanized Gujarati, got: ${gujaratiRoman}`);
  const punjabiRoman = engine.toRomanized('ਨਮਸਤੇ');
  assert.ok(punjabiRoman.length >= 4 && !/[\u0A00-\u0A7F]/.test(punjabiRoman), `Expected Romanized Punjabi, got: ${punjabiRoman}`);

  assert.equal(engine.getRomanizedLabelForLanguage('hindi'), 'Hinglish');
  assert.equal(engine.getRomanizedLabelForLanguage('tamil'), 'Tanglish');
  assert.equal(engine.getRomanizedLabelForLanguage('bengali'), 'Banglish');

  const teluguRoman = engine.toTenglish('నమస్కారం');
  assert.equal(teluguRoman.toLowerCase(), 'namaskaram');
  // Verify natural contextual nasalization, word-ending inherent vowels, and colloquial Tenglish/Hinglish
  assert.equal(engine.toTenglish('మన మంచి వీడియో ఉంది వస్తుంది చెప్పండి తెలుగు').toLowerCase(), 'mana manchi video undi vasthundi cheppandi telugu');
  assert.equal(engine.toRomanized('हम करते हैं').toLowerCase(), 'hum karte hain');
  assert.equal(engine.toRomanized('मुंबई').toLowerCase(), 'mumbai');

  const { TranscriptionService } = require(path.join(jsDir, 'transcription.js'));
  const svc = new TranscriptionService();
  const normalized = svc.normalizeCartesia({
    provider: 'cartesia',
    segments: [{
      text: 'నమస్కారం గణ',
      start: 0.2,
      end: 1.5,
      timing_source: 'asr_word',
      words: [
        { word: 'నమస్కారం', start: 0.2, end: 0.85 },
        { word: 'గణ', start: 0.9, end: 1.5 }
      ]
    }]
  });
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].words.length, 2);
  assert.equal(normalized[0].words[0].textTenglish.toLowerCase(), 'namaskaram');
});
