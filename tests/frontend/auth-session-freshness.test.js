'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { AuthManager, SESSION_STORAGE_KEY } = require('../../js/auth');

function makeJwt(exp, sub = 'user-1') {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub, exp })}.signature`;
}

function createMemoryStorage(seed = {}) {
  const data = new Map(Object.entries(seed));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); }
  };
}

test('getFreshAccessToken refreshes an access token before expiry', async () => {
  const oldToken = makeJwt(Math.floor(Date.now() / 1000) + 10);
  const freshToken = makeJwt(Math.floor(Date.now() / 1000) + 3600);
  const storage = createMemoryStorage({
    [SESSION_STORAGE_KEY]: JSON.stringify({
      accessToken: oldToken,
      refreshToken: 'refresh-old',
      user: { id: 'user-1', email: 'creator@example.com' }
    })
  });
  const calls = [];
  const apiClient = {
    async request(path, options) {
      calls.push({ path, options });
      return {
        access_token: freshToken,
        refresh_token: 'refresh-new',
        user: { id: 'user-1', email: 'creator@example.com' }
      };
    }
  };
  const auth = new AuthManager({ storage, apiClient });

  const token = await auth.getFreshAccessToken(60);
  assert.equal(token, freshToken);
  assert.equal(auth.getState().user.id, 'user-1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/api/auth/refresh');
  assert.equal(calls[0].options.body.refresh_token, 'refresh-old');
});

test('concurrent freshness checks share one refresh request', async () => {
  const oldToken = makeJwt(Math.floor(Date.now() / 1000) + 5);
  const freshToken = makeJwt(Math.floor(Date.now() / 1000) + 3600);
  const storage = createMemoryStorage({
    [SESSION_STORAGE_KEY]: JSON.stringify({
      accessToken: oldToken,
      refreshToken: 'refresh-old',
      user: { id: 'user-1' }
    })
  });
  let calls = 0;
  const apiClient = {
    async request() {
      calls += 1;
      await new Promise(resolve => setTimeout(resolve, 10));
      return { access_token: freshToken, refresh_token: 'refresh-new', user: { id: 'user-1' } };
    }
  };
  const auth = new AuthManager({ storage, apiClient });

  const tokens = await Promise.all([
    auth.getFreshAccessToken(60),
    auth.getFreshAccessToken(60),
    auth.getFreshAccessToken(60)
  ]);
  assert.deepEqual(tokens, [freshToken, freshToken, freshToken]);
  assert.equal(calls, 1);
});

test('fresh access token is reused without unnecessary refresh', async () => {
  const validToken = makeJwt(Math.floor(Date.now() / 1000) + 3600);
  const storage = createMemoryStorage({
    [SESSION_STORAGE_KEY]: JSON.stringify({
      accessToken: validToken,
      refreshToken: 'refresh-old',
      user: { id: 'user-1' }
    })
  });
  let calls = 0;
  const auth = new AuthManager({
    storage,
    apiClient: { async request() { calls += 1; throw new Error('Unexpected refresh'); } }
  });

  assert.equal(await auth.getFreshAccessToken(60), validToken);
  assert.equal(calls, 0);
});

test('failed refresh clears the unusable session instead of returning an expired token', async () => {
  const expiredToken = makeJwt(Math.floor(Date.now() / 1000) - 5);
  const storage = createMemoryStorage({
    [SESSION_STORAGE_KEY]: JSON.stringify({
      accessToken: expiredToken,
      refreshToken: 'refresh-old',
      user: { id: 'user-1' }
    })
  });
  const auth = new AuthManager({
    storage,
    apiClient: { async request() { throw new Error('Refresh rejected'); } }
  });

  assert.equal(await auth.getFreshAccessToken(60), null);
  assert.equal(auth.getState().isAuthenticated, false);
  assert.equal(storage.getItem(SESSION_STORAGE_KEY), null);
});

test('failed refresh for an old account does not clear a replacement account session', async () => {
  const oldToken = makeJwt(Math.floor(Date.now() / 1000) + 5, 'user-1');
  const storage = createMemoryStorage({
    [SESSION_STORAGE_KEY]: JSON.stringify({
      accessToken: oldToken,
      refreshToken: 'refresh-user-1',
      user: { id: 'user-1' }
    })
  });
  let rejectRefresh;
  const auth = new AuthManager({
    storage,
    apiClient: {
      request() {
        return new Promise((resolve, reject) => { rejectRefresh = reject; });
      }
    }
  });

  const pendingToken = auth.getFreshAccessToken(60);
  await Promise.resolve();
  const userTwoToken = makeJwt(Math.floor(Date.now() / 1000) + 3600, 'user-2');
  auth._saveSession({
    accessToken: userTwoToken,
    refreshToken: 'refresh-user-2',
    user: { id: 'user-2' }
  });
  rejectRefresh(new Error('Old account refresh rejected'));

  assert.equal(await pendingToken, userTwoToken);
  assert.equal(auth.getState().user.id, 'user-2');
  assert.equal(auth.getState().isAuthenticated, true);
});
