const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { CentralDriveSyncClient, LocalProjectIdb } = require(path.resolve(__dirname, '..', '..', 'js', 'idb-project-store.js'));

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


test('LocalProjectIdb project deletion removes only that project, its media, and both outboxes', async () => {
  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.readyPromise;
  idb.memFallback.projects.set('p-delete', { id: 'p-delete' });
  idb.memFallback.projects.set('p-keep', { id: 'p-keep' });
  idb.memFallback.outbox.set('p-delete', { projectId: 'p-delete' });
  idb.memFallback.outbox.set('p-keep', { projectId: 'p-keep' });
  idb.memFallback.media.set('asset-delete', { assetId: 'asset-delete', projectId: 'p-delete' });
  idb.memFallback.media.set('asset-keep', { assetId: 'asset-keep', projectId: 'p-keep' });
  idb.memFallback.mediaOutbox.set('asset-delete', { assetId: 'asset-delete', projectId: 'p-delete' });
  idb.memFallback.mediaOutbox.set('asset-keep', { assetId: 'asset-keep', projectId: 'p-keep' });

  await idb.deleteProjectData('p-delete');
  assert.equal(idb.memFallback.projects.has('p-delete'), false);
  assert.equal(idb.memFallback.outbox.has('p-delete'), false);
  assert.equal(idb.memFallback.media.has('asset-delete'), false);
  assert.equal(idb.memFallback.mediaOutbox.has('asset-delete'), false);
  assert.equal(idb.memFallback.projects.has('p-keep'), true);
  assert.equal(idb.memFallback.outbox.has('p-keep'), true);
  assert.equal(idb.memFallback.media.has('asset-keep'), true);
  assert.equal(idb.memFallback.mediaOutbox.has('asset-keep'), true);
});

test('Central Drive delete calls the owner Drive API before clearing local project/media data', async () => {
  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.readyPromise;
  idb.memFallback.projects.set('p-cloud', { id: 'p-cloud' });
  idb.memFallback.outbox.set('p-cloud', { projectId: 'p-cloud' });
  idb.memFallback.media.set('asset-cloud', { assetId: 'asset-cloud', projectId: 'p-cloud' });
  let requestSeen = null;
  const client = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'https://api.example.test',
    getToken: () => 'owner-authorized-user-token',
    isOnlineFn: () => true,
    fetchImpl: async (url, init) => {
      requestSeen = { url: String(url), method: init.method, auth: init.headers.get('Authorization') };
      assert.equal(idb.memFallback.projects.has('p-cloud'), true, 'local project must remain until server confirms deletion');
      return jsonResponse({ success: true, deletedFiles: 1 }, 200);
    }
  });

  const result = await client.deleteProjectFromDrive('p-cloud');
  assert.equal(result.success, true);
  assert.equal(requestSeen.url, 'https://api.example.test/api/drive/projects/p-cloud');
  assert.equal(requestSeen.method, 'DELETE');
  assert.equal(requestSeen.auth, 'Bearer owner-authorized-user-token');
  assert.equal(idb.memFallback.projects.has('p-cloud'), false);
  assert.equal(idb.memFallback.media.has('asset-cloud'), false);
  assert.equal(idb.memFallback.outbox.has('p-cloud'), false);
});

test('Central Drive delete preserves all local project data when the server rejects deletion', async () => {
  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.readyPromise;
  idb.memFallback.projects.set('p-fail', { id: 'p-fail' });
  idb.memFallback.media.set('asset-fail', { assetId: 'asset-fail', projectId: 'p-fail' });
  const client = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'https://api.example.test',
    getToken: () => 'valid-token',
    isOnlineFn: () => true,
    fetchImpl: async () => jsonResponse({ error: { message: 'Drive delete denied' } }, 403)
  });

  await assert.rejects(() => client.deleteProjectFromDrive('p-fail'), /Drive delete denied/);
  assert.equal(idb.memFallback.projects.has('p-fail'), true);
  assert.equal(idb.memFallback.media.has('asset-fail'), true);
});

test('Central Drive delete refuses a project while a media upload is pending', async () => {
  const idb = new LocalProjectIdb({ indexedDB: null });
  await idb.readyPromise;
  idb.memFallback.projects.set('p-uploading', { id: 'p-uploading' });
  idb.memFallback.mediaOutbox.set('asset-uploading', {
    assetId: 'asset-uploading',
    projectId: 'p-uploading',
    status: 'uploading'
  });
  let requests = 0;
  const client = new CentralDriveSyncClient({
    idb,
    apiBaseUrl: 'https://api.example.test',
    getToken: () => 'valid-token',
    isOnlineFn: () => true,
    fetchImpl: async () => { requests += 1; return jsonResponse({ success: true }); }
  });

  await assert.rejects(() => client.deleteProjectFromDrive('p-uploading'), /uploads waiting to sync/);
  assert.equal(requests, 0);
  assert.equal(idb.memFallback.projects.has('p-uploading'), true);
});
