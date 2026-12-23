const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { verifyJwtToken, createAuthMiddleware } = require('../../backend/src/middleware/authentication');
const { requireRole, requireResourceOwnership, requireOwnerAdmin, requireVerifiedOwnerOnly } = require('../../backend/src/middleware/authorization');
const { AuthService } = require('../../backend/src/services/auth-service');
const { AuthenticationError, ForbiddenError } = require('../../backend/src/errors/app-errors');

function signHs256Jwt(payload, secret) {
  const b64 = obj => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
  const h = b64({ alg: 'HS256', typ: 'JWT' });
  const p = b64(payload);
  const s = crypto.createHmac('sha256', secret).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${s}`;
}

test('Auth middleware verifies HS256 & RS256 JWTs, rejects expired/tampered tokens, and enforces ownership/RBAC', async () => {
  const secret = 'test-jwt-secret-key';
  const nowSec = Math.floor(Date.now() / 1000);
  const validToken = signHs256Jwt({ sub: 'user-a', email: 'a@example.com', exp: nowSec + 300 }, secret);
  const expiredToken = signHs256Jwt({ sub: 'user-a', exp: nowSec - 10 }, secret);

  const auth = createAuthMiddleware({ jwtSecret: secret });
  const req = { headers: { authorization: `Bearer ${validToken}`, 'x-user-id': 'spoofed-user' } };
  const user = await auth.authenticateRequest(req);
  assert.equal(user.id, 'user-a'); // Never trusts x-user-id header

  await assert.rejects(auth.authenticateRequest({ headers: { authorization: `Bearer ${expiredToken}` } }), AuthenticationError);
  await assert.rejects(auth.authenticateRequest({ headers: {} }), AuthenticationError);
  await assert.rejects(auth.authenticateRequest({ headers: { authorization: `Bearer ${validToken}tamper` } }), AuthenticationError);

  assert.throws(() => requireRole(req, 'admin'), ForbiddenError);
  await assert.rejects(
    requireResourceOwnership(req, async () => ({ id: 'proj-b', userId: 'user-b' })),
    ForbiddenError
  );

  // Verify asymmetric RS256 JWK signature
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rHeader = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const rPayload = Buffer.from(JSON.stringify({ sub: 'rsa-user', exp: nowSec + 300 })).toString('base64url');
  const sig = crypto.sign('sha256', Buffer.from(`${rHeader}.${rPayload}`), privateKey).toString('base64url');
  const rsUser = verifyJwtToken(`${rHeader}.${rPayload}.${sig}`, { publicKey });
  assert.equal(rsUser.id, 'rsa-user');
});

test('AuthService integrates signup, login, and profile deletion via injectable fetch', async () => {
  const seen = [];
  const service = new AuthService({
    supabaseUrl: 'https://demo.supabase.co',
    supabaseAnonKey: 'anon-key',
    supabaseServiceRoleKey: 'svc-role',
    fetchImpl: async (url, init) => {
      seen.push({ url, method: init.method });
      return new Response(JSON.stringify({ user: { id: 'u-123' }, access_token: 'tok-1' }), { status: 200 });
    }
  });

  const reg = await service.register({ email: 'creator@example.com', password: 'Password123!' });
  assert.equal(reg.user.id, 'u-123');
  const del = await service.deleteAccount('u-123');
  assert.equal(del.deleted, true);
  assert.ok(seen.some(c => c.url.endsWith('/auth/v1/admin/users/u-123') && c.method === 'DELETE'));
});


// Supabase's required JWT claims do not include email_verified. The backend
// must read the authenticated user's confirmation timestamp from Supabase Auth
// before granting the fixed owner account access to admin/Drive routes.
test('Supabase owner verification uses the authenticated-user record when JWT has no email_verified claim', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'owner-verification-test';
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: '3ab22cc6-80a2-4bf3-b2f6-28ed0148cd3c',
    email: 'ganacaptionsstudio@gmail.com',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: { provider: 'google', providers: ['google'] },
    exp: nowSec + 300
  };
  const encode = value => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const header = encode({ alg: 'RS256', typ: 'JWT', kid });
  const body = encode(payload);
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${body}`), privateKey).toString('base64url');
  const token = `${header}.${body}.${signature}`;
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };
  const requested = [];

  const auth = createAuthMiddleware({
    supabaseUrl: 'https://demo.supabase.co',
    supabasePublishableKey: 'sb_publishable_test',
    ownerAdminEmail: 'ganacaptionsstudio@gmail.com',
    fetchImpl: async (url, init) => {
      requested.push({ url, init });
      if (String(url).endsWith('/auth/v1/.well-known/jwks.json')) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
      }
      if (String(url).endsWith('/auth/v1/user')) {
        assert.equal(init.headers.Authorization, `Bearer ${token}`);
        assert.equal(init.headers.apikey, 'sb_publishable_test');
        return new Response(JSON.stringify({
          id: payload.sub,
          email: payload.email,
          email_confirmed_at: '2026-12-01T00:00:00.000Z',
          app_metadata: { provider: 'google', providers: ['google'] }
        }), { status: 200 });
      }
      throw new Error(`Unexpected auth request: ${url}`);
    }
  });

  const req = { headers: { authorization: `Bearer ${token}` } };
  const user = await auth.authenticateRequest(req);
  assert.equal(user.emailVerified, true);
  assert.equal(user.claims.email_verified, true);
  assert.equal(requested.filter(item => String(item.url).endsWith('/auth/v1/user')).length, 1);
  assert.equal(requireOwnerAdmin(req).email, payload.email);
  assert.equal(requireVerifiedOwnerOnly(req).email, payload.email);
});

test('Supabase owner is not granted admin access when Auth confirms the email is unverified', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const kid = 'owner-unverified-test';
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    sub: '3ab22cc6-80a2-4bf3-b2f6-28ed0148cd3c',
    email: 'ganacaptionsstudio@gmail.com',
    aud: 'authenticated',
    role: 'authenticated',
    exp: nowSec + 300
  };
  const encode = value => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const header = encode({ alg: 'RS256', typ: 'JWT', kid });
  const body = encode(payload);
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${body}`), privateKey).toString('base64url');
  const token = `${header}.${body}.${signature}`;
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'RS256', use: 'sig' };

  const auth = createAuthMiddleware({
    supabaseUrl: 'https://demo.supabase.co',
    supabasePublishableKey: 'sb_publishable_test',
    ownerAdminEmail: 'ganacaptionsstudio@gmail.com',
    fetchImpl: async url => {
      if (String(url).endsWith('/auth/v1/.well-known/jwks.json')) {
        return new Response(JSON.stringify({ keys: [publicJwk] }), { status: 200 });
      }
      return new Response(JSON.stringify({
        id: payload.sub,
        email: payload.email,
        email_confirmed_at: null,
        confirmed_at: null
      }), { status: 200 });
    }
  });

  const req = { headers: { authorization: `Bearer ${token}` } };
  const user = await auth.authenticateRequest(req);
  assert.equal(user.emailVerified, false);
  assert.throws(() => requireOwnerAdmin(req), ForbiddenError);
  assert.throws(() => requireVerifiedOwnerOnly(req), ForbiddenError);
});
