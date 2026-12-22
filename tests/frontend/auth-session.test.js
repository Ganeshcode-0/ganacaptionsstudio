'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const jsDir = path.resolve(__dirname, '..', '..', 'js');
const { AuthManager } = require(path.join(jsDir, 'auth.js'));
const { CentralDriveSyncClient } = require(path.join(jsDir, 'idb-project-store.js'));

function createStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); }
  };
}

function response(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

test('AuthManager refreshes directly through Supabase when no API client is loaded', async () => {
  const storage = createStorage();
  const requests = [];
  const auth = new AuthManager({
    config: {
      supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
      supabasePublishableKey: 'sb_publishable_test'
    },
    storage,
    sessionStorage: storage,
    fetchImpl: async (url, init) => {
      requests.push({ url, init });
      return response({
        access_token: 'fresh-access-token',
        refresh_token: 'rotated-refresh-token',
        expires_in: 3600,
        user: { id: 'user-1', email: 'creator@example.com' }
      });
    }
  });

  try {
    auth._saveSession({
      accessToken: 'expired-access-token',
      refreshToken: 'previous-refresh-token',
      expiresAt: Date.now() + 120_000,
      user: { id: 'user-1', email: 'creator@example.com' }
    });

    await auth.refreshSession();
    assert.equal(auth.getAccessToken(), 'fresh-access-token');
    assert.equal(auth.session.refreshToken, 'rotated-refresh-token');
    assert.ok(auth.session.expiresAt > Date.now());
    assert.equal(requests.length, 1);
    assert.match(requests[0].url, /\/auth\/v1\/token\?grant_type=refresh_token$/);
    assert.equal(requests[0].init.headers.apikey, 'sb_publishable_test');
    assert.equal(JSON.parse(storage.getItem('gana_auth_session_v1')).accessToken, 'fresh-access-token');
  } finally {
    auth._clearSession();
  }
});

test('CentralDriveSyncClient refreshes an expired token and retries the same request once', async () => {
  const storage = createStorage();
  const refreshRequests = [];
  const auth = new AuthManager({
    config: {
      supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
      supabasePublishableKey: 'sb_publishable_test'
    },
    storage,
    sessionStorage: storage,
    fetchImpl: async (url, init) => {
      refreshRequests.push({ url, init });
      return response({
        access_token: 'fresh-access-token',
        refresh_token: 'new-refresh-token',
        expires_in: 3600
      });
    }
  });

  const previousAuth = globalThis.ganaAuth;
  let cloudRequests = 0;
  const client = new CentralDriveSyncClient({
    idb: {},
    apiBaseUrl: 'https://ganacaptionsstudio.onrender.com',
    getToken: () => auth.getAccessToken(),
    fetchImpl: async (url, init) => {
      cloudRequests += 1;
      const token = new Headers(init.headers).get('Authorization');
      if (token === 'Bearer expired-access-token') {
        return response({ error: { message: 'Expired session' } }, 401);
      }
      assert.equal(token, 'Bearer fresh-access-token');
      return response({ success: true, revision: 2 });
    }
  });

  try {
    globalThis.ganaAuth = auth;
    auth._saveSession({
      accessToken: 'expired-access-token',
      refreshToken: 'previous-refresh-token',
      expiresAt: Date.now() + 120_000
    });

    const result = await client._apiJson('/api/drive/projects/test/manifest', {
      method: 'PUT',
      body: JSON.stringify({ saveSequence: 2 })
    });

    assert.equal(result.success, true);
    assert.equal(cloudRequests, 2);
    assert.equal(refreshRequests.length, 1);
    assert.equal(auth.getAccessToken(), 'fresh-access-token');
  } finally {
    auth._clearSession();
    globalThis.ganaAuth = previousAuth;
  }
});

test('AuthManager rejects email/password registration and login without issuing network requests', async () => {
  let fetchCalls = 0;
  const auth = new AuthManager({
    config: {
      supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
      supabasePublishableKey: 'sb_publishable_test'
    },
    storage: createStorage(),
    fetchImpl: async () => {
      fetchCalls += 1;
      return response({});
    }
  });

  await assert.rejects(auth.signUp({
    email: 'creator@example.com',
    password: 'not-used'
  }), /registration are disabled.*Google/i);

  await assert.rejects(auth.signIn({
    email: 'creator@example.com',
    password: 'not-used'
  }), /login are disabled.*Google/i);

  assert.equal(fetchCalls, 0);
});

