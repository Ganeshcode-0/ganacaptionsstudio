const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { verifyJwtToken, createAuthMiddleware } = require('../../backend/src/middleware/authentication');
const { requireRole, requireResourceOwnership, isVerifiedOwnerAdmin } = require('../../backend/src/middleware/authorization');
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

test('Supabase owner verification uses the authoritative email_confirmed_at user field when JWT omits email_verified', async () => {
  const secret = 'test-jwt-secret-key-for-owner-check';
  const nowSec = Math.floor(Date.now() / 1000);
  const token = signHs256Jwt({
    sub: 'owner-user-id',
    email: 'ganacaptionsstudio@gmail.com',
    exp: nowSec + 300,
    role: 'authenticated',
    app_metadata: { provider: 'google' },
    user_metadata: { role: 'admin', email_verified: true }
  }, secret);
  let userLookups = 0;
  const auth = createAuthMiddleware({
    jwtSecret: secret,
    supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    supabasePublishableKey: 'sb_publishable_test',
    emailVerificationCacheTtlMs: 30_000,
    fetchImpl: async (url, init) => {
      userLookups += 1;
      assert.match(url, /\/auth\/v1\/user$/);
      assert.equal(init.headers.Authorization, `Bearer ${token}`);
      return new Response(JSON.stringify({
        id: 'owner-user-id',
        email: 'ganacaptionsstudio@gmail.com',
        email_confirmed_at: '2026-01-01T00:00:00.000Z',
        app_metadata: { provider: 'google' },
        user_metadata: { role: 'admin', email_verified: true }
      }), { status: 200 });
    }
  });

  const req = { headers: { authorization: `Bearer ${token}` } };
  const user = await auth.authenticateRequest(req);
  assert.equal(user.emailVerified, true);
  assert.equal(user.email, 'ganacaptionsstudio@gmail.com');
  assert.equal(user.role, 'user', 'User-editable metadata must never grant admin role');
  assert.equal(isVerifiedOwnerAdmin(user), true);

  // Cache prevents an extra GoTrue request during a short request burst.
  const second = await auth.authenticateRequest({ headers: { authorization: `Bearer ${token}` } });
  assert.equal(second.emailVerified, true);
  assert.equal(isVerifiedOwnerAdmin(second), true);
  assert.equal(userLookups, 1);
});

test('Supabase owner verification fails closed when the email is not confirmed', async () => {
  const secret = 'test-jwt-secret-key-for-owner-check';
  const nowSec = Math.floor(Date.now() / 1000);
  const token = signHs256Jwt({
    sub: 'owner-unconfirmed',
    email: 'ganacaptionsstudio@gmail.com',
    exp: nowSec + 300
  }, secret);
  const auth = createAuthMiddleware({
    jwtSecret: secret,
    supabaseUrl: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    supabasePublishableKey: 'sb_publishable_test',
    fetchImpl: async () => new Response(JSON.stringify({
      id: 'owner-unconfirmed',
      email: 'ganacaptionsstudio@gmail.com',
      email_confirmed_at: null,
      confirmed_at: '2026-01-01T00:00:00.000Z'
    }), { status: 200 })
  });

  const user = await auth.authenticateRequest({ headers: { authorization: `Bearer ${token}` } });
  assert.equal(user.emailVerified, false);
  assert.equal(isVerifiedOwnerAdmin(user), false,
    'A phone-only confirmed_at timestamp must not be treated as confirmed email');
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
