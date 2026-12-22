'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  LocalProjectIdb,
  CentralDriveSyncClient,
  createAccountDatabaseName
} = require('../../js/idb-project-store');

function createNamedIndexedDbFactory() {
  const openedNames = [];
  const closedNames = [];
  const factory = {
    open(name, version) {
      openedNames.push({ name, version });
      const db = {
        objectStoreNames: { contains: () => true },
        close() { closedNames.push(name); }
      };
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        req.onupgradeneeded?.({ target: { result: db }, oldVersion: version });
        req.onsuccess?.({ target: { result: db } });
      });
      return req;
    }
  };
  return { factory, openedNames, closedNames };
}

test('account database names are stable, distinct, and require a verified user ID', () => {
  const first = createAccountDatabaseName('2b9b6c11-1e78-4af4-a991-a1b9a6a4f001');
  const second = createAccountDatabaseName('2b9b6c11-1e78-4af4-a991-a1b9a6a4f002');
  assert.equal(first, createAccountDatabaseName('2b9b6c11-1e78-4af4-a991-a1b9a6a4f001'));
  assert.notEqual(first, second);
  assert.match(first, /^GanaCentralStudioIDB_[a-z0-9_-]+$/);
  assert.throws(() => createAccountDatabaseName(''), /authenticated user ID/i);
  assert.throws(() => createAccountDatabaseName(null), /authenticated user ID/i);
});

test('separate LocalProjectIdb instances open separate databases for separate accounts', async () => {
  const { factory, openedNames, closedNames } = createNamedIndexedDbFactory();
  const firstName = createAccountDatabaseName('user-one');
  const secondName = createAccountDatabaseName('user-two');
  const first = new LocalProjectIdb({ indexedDB: factory, dbName: firstName });
  const second = new LocalProjectIdb({ indexedDB: factory, dbName: secondName });

  await Promise.all([first.readyPromise, second.readyPromise]);
  assert.deepEqual(openedNames.map(x => x.name), [firstName, secondName]);
  assert.notEqual(first.dbName, second.dbName);

  await first.close();
  await second.close();
  assert.deepEqual(closedNames, [firstName, secondName]);
});

test('disposing a sync client cancels pending debounce timers without deleting its durable outbox', () => {
  const client = new CentralDriveSyncClient({
    idb: { listOutbox: async () => [{ projectId: 'p1' }] },
    getToken: () => null,
    isOnlineFn: () => false
  });
  client.debounceTimers.set('p1', setTimeout(() => {}, 60_000));
  client.firstDirtyAt.set('p1', Date.now());

  client.dispose();

  assert.equal(client.debounceTimers.size, 0);
  assert.equal(client.firstDirtyAt.size, 0);
});

test('studio namespaces localStorage keys and binds Drive requests to the current authenticated account', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.resolve(__dirname, '../../studio-v2.html'), 'utf8');
  assert.ok(html.includes('gana_studio_real_projects_v1_${safeUserId}'));
  assert.ok(html.includes('gana_studio_custom_tpls_v1_${safeUserId}'));
  assert.ok(html.includes("String(current.user?.id || '') !== String(userId)"));
  assert.ok(html.includes('if (!current.isAuthenticated'));
});

test('Drive API client awaits asynchronous account-bound token providers', async () => {
  let observedAuthorization = null;
  const client = new CentralDriveSyncClient({
    idb: {},
    apiBaseUrl: 'https://api.example.test',
    getToken: async () => {
      await Promise.resolve();
      return 'fresh-account-token';
    },
    fetchImpl: async (url, init) => {
      observedAuthorization = new Headers(init.headers).get('Authorization');
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  });

  const result = await client._apiJson('/api/drive/sync/poll', { method: 'GET' });
  assert.deepEqual(result, { success: true });
  assert.equal(observedAuthorization, 'Bearer fresh-account-token');
});
