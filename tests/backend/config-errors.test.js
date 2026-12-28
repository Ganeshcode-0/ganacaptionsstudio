const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { Readable } = require('node:stream');

const {
  parseEnvContent,
  updateEnvContent,
  writeEnvFileAtomic,
  loadAndValidateEnv,
  summarizeConfigForLog
} = require('../../backend/src/config/env');
const { ValidationError, DatabaseError, PayloadTooLargeError, RateLimitError } = require('../../backend/src/errors/app-errors');
const { createLogger, redactString } = require('../../backend/src/utils/logger');
const { attachRequestId } = require('../../backend/src/middleware/request-id');
const { createRateLimiter } = require('../../backend/src/middleware/rate-limit');
const { readJsonBody } = require('../../backend/src/middleware/validation');
const { sendJsonError } = require('../../backend/src/middleware/error-handler');
const { validateSaveConfigPayload, validatePagination } = require('../../backend/src/schemas/api-schemas');

test('parseEnvContent and updateEnvContent preserve comments, PORT, and unknown custom variables', () => {
  const original = [
    '# Custom comment',
    'CUSTOM_FEATURE_FLAG=true',
    'PORT=3000',
    'GEMINI_API_KEY=old_gemini',
    ''
  ].join('\n');

  const updated = updateEnvContent(original, { GEMINI_API_KEY: 'new_gemini', SARVAM_API_KEY: 'new_sarvam' });
  const parsed = parseEnvContent(updated);

  assert.equal(parsed.CUSTOM_FEATURE_FLAG, 'true');
  assert.equal(parsed.PORT, '3000');
  assert.equal(parsed.GEMINI_API_KEY, 'new_gemini');
  assert.equal(parsed.SARVAM_API_KEY, 'new_sarvam');
  assert.ok(updated.includes('# Custom comment'));
});

test('validateSaveConfigPayload rejects unknown keys, non-strings, and CR/LF/NUL injection', () => {
  assert.throws(() => validateSaveConfigPayload({ PATH: '/tmp' }), ValidationError);
  assert.throws(() => validateSaveConfigPayload({ geminiApiKey: 12345 }), ValidationError);
  assert.throws(() => validateSaveConfigPayload({ geminiApiKey: 'abc\nADMIN=1' }), ValidationError);
  assert.throws(() => validateSaveConfigPayload({ geminiApiKey: 'abc\r\n' }), ValidationError);
  assert.throws(() => validateSaveConfigPayload({ geminiApiKey: 'abc\0def' }), ValidationError);

  const valid = validateSaveConfigPayload({ geminiApiKey: '  test_val  ', chariotApiKey: '  chariot_test  ', sarvamApiKey: undefined });
  assert.deepEqual(valid, { GEMINI_API_KEY: 'test_val', CHARIOT_API_KEY: 'chariot_test' });
});

test('writeEnvFileAtomic serializes concurrent writes and rolls back targetEnv on disk error', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'gana-env-'));
  const envPath = path.join(dir, '.env.local');
  const fakeEnv = { GEMINI_API_KEY: 'initial' };

  await fs.writeFile(envPath, 'CUSTOM=keep_me\nGEMINI_API_KEY=initial\n', 'utf8');

  await Promise.all([
    writeEnvFileAtomic(envPath, { GEMINI_API_KEY: 'key_one' }, { targetEnv: fakeEnv }),
    writeEnvFileAtomic(envPath, { SARVAM_API_KEY: 'sarvam_one' }, { targetEnv: fakeEnv })
  ]);

  const parsed = parseEnvContent(await fs.readFile(envPath, 'utf8'));
  assert.equal(parsed.CUSTOM, 'keep_me');
  assert.equal(parsed.GEMINI_API_KEY, 'key_one');
  assert.equal(parsed.SARVAM_API_KEY, 'sarvam_one');
  assert.equal(fakeEnv.SARVAM_API_KEY, 'sarvam_one');

  // Simulate write error by pointing inside missing nested directory without touching fakeEnv
  const badPath = path.join(dir, 'missing-dir', '.env.local');
  await assert.rejects(
    writeEnvFileAtomic(badPath, { GEMINI_API_KEY: 'should_not_commit' }, { targetEnv: fakeEnv })
  );
  assert.equal(fakeEnv.GEMINI_API_KEY, 'key_one');

  await fs.rm(dir, { recursive: true, force: true });
});

test('loadAndValidateEnv validates production requirements and rejects wildcard CORS', () => {
  const devCfg = loadAndValidateEnv({}, { mode: 'local-dev' });
  assert.equal(devCfg.host, '127.0.0.1');
  assert.equal(devCfg.port, 3000);

  assert.throws(
    () => loadAndValidateEnv({ ALLOWED_FRONTEND_ORIGINS: '*' }, { mode: 'local-dev' }),
    ValidationError
  );
  assert.throws(
    () => loadAndValidateEnv({ NODE_ENV: 'production' }, { mode: 'production' }),
    ValidationError
  );

  const prodCfg = loadAndValidateEnv({
    NODE_ENV: 'production',
    SUPABASE_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_fixture',
    SUPABASE_SECRET_KEY: 'svc_fixture',
    SUPABASE_JWKS_URL: 'https://dkehutmpxhriswpfxnvv.supabase.co/auth/v1/.well-known/jwks.json',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
    R2_ACCOUNT_ID: 'acc',
    R2_ACCESS_KEY_ID: 'r2id',
    R2_SECRET_ACCESS_KEY: 'r2sec',
    R2_BUCKET_MEDIA: 'm',
    R2_BUCKET_EXPORTS: 'e',
    R2_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
    ALLOWED_FRONTEND_ORIGINS: 'https://ganacaptions.pages.dev'
  }, { mode: 'production' });
  assert.equal(prodCfg.supabase.publishableKey, 'sb_publishable_test_fixture');
  assert.equal(prodCfg.supabase.serviceRoleKey, 'svc_fixture');
  assert.equal(prodCfg.supabase.jwksUrl, 'https://dkehutmpxhriswpfxnvv.supabase.co/auth/v1/.well-known/jwks.json');
  assert.equal(prodCfg.host, '0.0.0.0');

  // The Admin owner and separate central Google Drive account must stay distinct.
  const identityCfg = loadAndValidateEnv({
    OWNER_ADMIN_EMAIL: '  admin-owner@example.com ',
    GOOGLE_DRIVE_OWNER_EMAIL: '  five-tb-storage@example.com '
  }, { mode: 'local-dev' });
  assert.equal(identityCfg.ownerAdminEmail, 'admin-owner@example.com');
  assert.equal(identityCfg.ownerDrive.ownerEmail, 'five-tb-storage@example.com');

  const driveOnlyCfg = loadAndValidateEnv({
    GOOGLE_DRIVE_OWNER_EMAIL: 'five-tb-storage@example.com'
  }, { mode: 'local-dev' });
  assert.equal(driveOnlyCfg.ownerAdminEmail, 'ganacaptionsstudio@gmail.com');
  assert.equal(driveOnlyCfg.ownerDrive.ownerEmail, 'five-tb-storage@example.com');
  const missingDriveOwnerCfg = loadAndValidateEnv({}, { mode: 'local-dev' });
  assert.equal(missingDriveOwnerCfg.ownerAdminEmail, 'ganacaptionsstudio@gmail.com');
  assert.equal(missingDriveOwnerCfg.ownerDrive.ownerEmail, '');
  assert.equal(missingDriveOwnerCfg.ownerDrive.configured, false);

  const providerCfg = loadAndValidateEnv({ GEMINI_API_KEY: 'secret_val_123', CHARIOT_API_KEY: 'chariot_secret_456' }, { mode: 'local-dev' });
  assert.equal(providerCfg.providers.chariotApiKey, 'chariot_secret_456');
  const summary = summarizeConfigForLog(providerCfg);
  assert.equal(summary.providersConfigured.gemini, true);
  assert.equal(summary.providersConfigured.chariot, true);
  assert.ok(!JSON.stringify(summary).includes('secret_val_123'));
  assert.ok(!JSON.stringify(summary).includes('chariot_secret_456'));
});

test('Logger and AppError redact secrets and serialize safe error payloads', () => {
  const lines = [];
  const logger = createLogger({ sink: line => lines.push(line) });
  logger.info('Calling ?key=SUPER_SECRET_123', { authorization: 'Bearer abc.def.ghi', nested: { apiKey: 'xyz' } });

  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes('SUPER_SECRET_123'));
  assert.ok(!lines[0].includes('abc.def.ghi'));
  assert.ok(!lines[0].includes('xyz'));
  assert.equal(redactString('Bearer secret123'), 'Bearer [REDACTED]');

  const dbErr = new DatabaseError('raw postgres internal string', { cause: new Error('pg password leaked') });
  const json = dbErr.toJSON('req-123');
  assert.equal(json.error.message, 'Internal server error');
  assert.ok(!JSON.stringify(json).includes('password leaked'));
});

test('readJsonBody enforces byte size limit and middleware handles requestId, rate limits, and pagination', async () => {
  const req = Readable.from([Buffer.from('x'.repeat(200))]);
  req.destroy = () => {};
  await assert.rejects(readJsonBody(req, { maxBytes: 50 }), PayloadTooLargeError);

  const fakeReq = { headers: {} };
  const fakeRes = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    writeHead(code, h) { this.statusCode = code; Object.assign(this.headers, h); },
    end(b) { this.body = b; this.writableEnded = true; }
  };
  const rid = attachRequestId(fakeReq, fakeRes);
  assert.ok(rid.length >= 8);
  assert.equal(fakeRes.headers['X-Request-Id'], rid);

  const limiter = createRateLimiter({ maxRequests: 2, windowMs: 1000, nowFn: () => 1000 });
  assert.equal(limiter.check('ip1').remaining, 1);
  assert.equal(limiter.check('ip1').remaining, 0);
  assert.throws(() => limiter.check('ip1'), RateLimitError);

  sendJsonError(fakeRes, new RateLimitError('Slow down', 12), { requestId: rid });
  assert.equal(fakeRes.statusCode, 429);
  assert.equal(fakeRes.headers['Retry-After'], '12');

  assert.deepEqual(validatePagination({ limit: '10', offset: '5' }), { limit: 10, offset: 5 });
});
