const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { CentralDriveSyncClient } = require(path.resolve(__dirname, '..', '..', 'js', 'idb-project-store.js'));

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() { return payload; }
  };
}

test('central Drive JSON requests refresh an expired Supabase session once and retry with the new token', async () => {
  let token = 'expired-token';
  let refreshCalls = 0;
  const seenAuthorization = [];

  global.ganaAuth = {
    async refreshSession() {
      refreshCalls += 1;
      token = 'fresh-token';
    }
  };

  const client = new CentralDriveSyncClient({
    apiBaseUrl: 'https://api.example.test',
    getToken: () => token,
    fetchImpl: async (_url, init) => {
      seenAuthorization.push(init.headers.get('Authorization'));
      if (seenAuthorization.length === 1) {
        return jsonResponse({ error: { code: 'AUTHENTICATION_REQUIRED', message: 'Token expired' } }, 401);
      }
      return jsonResponse({ success: true, projects: [] }, 200);
    }
  });

  try {
    const result = await client._apiJson('/api/drive/projects');
    assert.equal(result.success, true);
    assert.deepEqual(seenAuthorization, ['Bearer expired-token', 'Bearer fresh-token']);
    assert.equal(refreshCalls, 1);
  } finally {
    delete global.ganaAuth;
  }
});

test('central Drive chunk requests also refresh an expired session before retrying the same chunk', async () => {
  let token = 'expired-token';
  let refreshCalls = 0;
  const seenAuthorization = [];

  global.ganaAuth = {
    async refreshSession() {
      refreshCalls += 1;
      token = 'fresh-token';
    }
  };

  const client = new CentralDriveSyncClient({
    apiBaseUrl: 'https://api.example.test',
    getToken: () => token,
    fetchImpl: async (_url, init) => {
      seenAuthorization.push(init.headers.get('Authorization'));
      return seenAuthorization.length === 1
        ? jsonResponse({ error: { message: 'Token expired' } }, 401)
        : jsonResponse({ success: true, uploadedBytes: 4 }, 200);
    }
  });

  try {
    const response = await client._authorizedFetch('https://api.example.test/api/drive/projects/p1/assets/chunk', {
      method: 'PUT',
      headers: { 'Content-Range': 'bytes 0-3/4' },
      body: Buffer.from([1, 2, 3, 4])
    });
    assert.equal(response.status, 200);
    assert.deepEqual(seenAuthorization, ['Bearer expired-token', 'Bearer fresh-token']);
    assert.equal(refreshCalls, 1);
  } finally {
    delete global.ganaAuth;
  }
});

test('central Drive sync reports an actionable error when the expired session cannot be refreshed', async () => {
  global.ganaAuth = {
    async refreshSession() {
      throw new Error('Refresh token expired');
    }
  };

  const client = new CentralDriveSyncClient({
    apiBaseUrl: 'https://api.example.test',
    getToken: () => 'expired-token',
    fetchImpl: async () => jsonResponse({ error: { message: 'Token expired' } }, 401)
  });

  try {
    await assert.rejects(
      () => client._apiJson('/api/drive/projects'),
      (err) => err.status === 401 &&
        err.code === 'AUTHENTICATION_REQUIRED' &&
        /sign out and sign in again/i.test(err.message)
    );
  } finally {
    delete global.ganaAuth;
  }
});
