const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { SupabaseStorageAdapter, PRIVATE_BUCKETS } = require('../../backend/src/storage/supabase.storage');
const { createJwksResolver, verifyJwtToken } = require('../../backend/src/middleware/authentication');
const { GanaCloudClient } = require('../../js/cloud-client');

test('SupabaseStorageAdapter targets private buckets and builds owner-scoped object keys', async () => {
  const requests = [];
  const adapter = new SupabaseStorageAdapter({
    supabaseUrl: 'https://bjclzgplwieezifzvhkl.supabase.co',
    supabaseServiceRoleKey: 'svc_secret_fixture',
    fetchImpl: async (url, init) => {
      requests.push({ url, method: init.method, headers: init.headers });
      if (url.includes('/upload/sign/')) {
        return new Response(JSON.stringify({ url: '/object/upload/sign/source-media/u1/p1/a1_clip.mp4?token=abc', token: 'abc' }), { status: 200 });
      }
      if (url.includes('/object/sign/')) {
        return new Response(JSON.stringify({ signedURL: '/object/sign/exported-videos/u1/p1/out.mp4?token=def' }), { status: 200 });
      }
      return new Response(JSON.stringify({ metadata: { size: 4096, mimetype: 'video/mp4' } }), { status: 200 });
    }
  });

  assert.equal(adapter.resolveBucket('source_video'), PRIVATE_BUCKETS.source_video);
  assert.equal(adapter.resolveBucket('processed_media'), 'processed-media');
  assert.equal(adapter.resolveBucket('export_video'), 'exported-videos');
  assert.equal(adapter.resolveBucket('logo'), 'user-assets');

  const key = adapter.buildUserObjectPath({ userId: 'u1', projectId: 'p1', assetId: 'a1', fileName: '../../clip.mp4' });
  assert.equal(key, 'u1/p1/a1_clip.mp4');

  const up = await adapter.createSignedUploadUrl({ bucket: 'source-media', key });
  assert.ok(up.url.startsWith('https://bjclzgplwieezifzvhkl.supabase.co/storage/v1/object/upload/sign/source-media/'));
  const dl = await adapter.createSignedDownloadUrl({ bucket: 'exported-videos', key: 'u1/p1/out.mp4' });
  assert.ok(dl.url.includes('/object/sign/exported-videos/'));
  const head = await adapter.headObject({ bucket: 'source-media', key });
  assert.equal(head.sizeBytes, 4096);
});

test('JWKS ES256 verifier supports Supabase P-256 EC JWK format cleanly', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'edf4c1b2-d0e2-483d-a92d-bf51e77bb312', alg: 'ES256', use: 'sig' };

  const resolver = createJwksResolver({
    jwksUrl: 'https://bjclzgplwieezifzvhkl.supabase.co/auth/v1/.well-known/jwks.json',
    fetchImpl: async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })
  });

  const resolved = await resolver.resolveKey('edf4c1b2-d0e2-483d-a92d-bf51e77bb312');
  const h = Buffer.from(JSON.stringify({ alg: 'ES256', kid: resolved.kid, typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify({
    sub: 'auth-user-99',
    email: 'creator@example.com',
    user_metadata: { role: 'admin' }, // User-editable metadata MUST NOT grant admin!
    exp: Math.floor(Date.now() / 1000) + 120
  })).toString('base64url');
  const sig = crypto.sign('sha256', Buffer.from(`${h}.${p}`), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');

  const verified = verifyJwtToken(`${h}.${p}.${sig}`, { publicKey: resolved });
  assert.equal(verified.id, 'auth-user-99');
  assert.equal(verified.role, 'user'); // Ignored spoofed user_metadata.role!
});

test('GanaCloudClient handles signup, login, refresh, direct upload, polling, logout, and preserves IndexedDB projects', async () => {
  const memStorage = new Map();
  const fakeStorage = {
    getItem: k => memStorage.get(k) ?? null,
    setItem: (k, v) => memStorage.set(k, v),
    removeItem: k => memStorage.delete(k)
  };

  let failOnce401 = true;
  const fakeFetch = async (url, init) => {
    if (url.endsWith('/api/public-config')) {
      return new Response(JSON.stringify({ supabaseUrl: 'https://bjclzgplwieezifzvhkl.supabase.co', supabasePublishableKey: 'sb_pub' }), { status: 200 });
    }
    if (url.endsWith('/api/auth/login')) {
      return new Response(JSON.stringify({ data: { access_token: 'tok-1', refresh_token: 'ref-1', user: { id: 'u1' } } }), { status: 200 });
    }
    if (url.endsWith('/api/auth/refresh')) {
      return new Response(JSON.stringify({ data: { access_token: 'tok-2', refresh_token: 'ref-2' } }), { status: 200 });
    }
    if (url.startsWith('http://local/api/projects') && init.method === 'GET') {
      if (failOnce401) { failOnce401 = false; return new Response(JSON.stringify({ error: { message: 'expired' } }), { status: 401 }); }
      return new Response(JSON.stringify({ projects: [{ id: 'cloud-p1', title: 'Cloud Clip' }] }), { status: 200 });
    }
    if (url.endsWith('/api/media/upload-url')) {
      return new Response(JSON.stringify({ asset: { id: 'ast-1' }, upload: { url: 'https://upload.signed/target' } }), { status: 201 });
    }
    if (url === 'https://upload.signed/target') {
      return new Response('', { status: 200 });
    }
    if (url.endsWith('/api/media/complete-upload')) {
      return new Response(JSON.stringify({ asset: { id: 'ast-1', status: 'verified' } }), { status: 200 });
    }
    if (url.includes('/api/jobs/')) {
      return new Response(JSON.stringify({ job: { id: 'job-1', status: 'completed', progressPct: 100 } }), { status: 200 });
    }
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };

  const client = new GanaCloudClient({ apiBaseUrl: 'http://local', fetchImpl: fakeFetch, storage: fakeStorage });
  await client.loadPublicConfig();
  await client.login({ email: 'u@example.com', password: 'Password123!' });
  assert.equal(client.isAuthenticated(), true);

  const projRes = await client.listCloudProjects();
  assert.equal(projRes.projects.length, 1);
  assert.equal(client.session.accessToken, 'tok-2'); // Auto-refreshed after 401

  const merged = client.mergeCloudAndLocalProjects([{ id: 'local-p1', name: 'Offline Draft' }], projRes.projects);
  assert.equal(merged.length, 2);

  const uploaded = await client.uploadMediaToSignedUrl({
    projectId: 'cloud-p1',
    file: { name: 'clip.mp4', type: 'video/mp4', size: 100 }
  });
  assert.equal(uploaded.asset.status, 'verified');

  const settled = await client.pollJobUntilSettled('job-1', { intervalMs: 1 });
  assert.equal(settled.status, 'completed');

  await client.logout();
  assert.equal(client.isAuthenticated(), false);

  // Confirm 003 migration & config.toml exist on disk
  const root = path.resolve(__dirname, '../..');
  assert.ok(fs.readFileSync(path.join(root, 'supabase/config.toml'), 'utf8').includes('bjclzgplwieezifzvhkl'));
  const m003 = fs.readFileSync(path.join(root, 'backend/database/migrations/003_supabase_auth_and_storage.sql'), 'utf8');
  for (const b of ['source-media', 'processed-media', 'exported-videos', 'user-assets']) {
    assert.ok(m003.includes(`'${b}'`), `Missing bucket ${b} in 003 migration`);
  }
});
