'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  deriveProjectRef,
  normalizeDatabaseConnectionString,
  resolveSslOptions,
  resolvePgPoolOptions
} = require('../../backend/src/database/pg-pool');

const PROJECT_REF = 'dkehutmpxhriswpfxnvv';
const SUPABASE_URL = 'https://' + PROJECT_REF + '.supabase.co';
const DIRECT_URL = 'postgresql://postgres:secret-pass@db.' + PROJECT_REF + '.supabase.co:5432/postgres?sslmode=require&application_name=gana';
const POOLER_HOST = 'aws-0-ap-south-1.pooler.supabase.com';

test('derives the Supabase project ref from the configured project URL', () => {
  assert.equal(deriveProjectRef(SUPABASE_URL), PROJECT_REF);
});

test('rewrites direct connection to IPv4 Session Pooler while preserving password', () => {
  const normalized = new URL(normalizeDatabaseConnectionString(DIRECT_URL, {
    poolerHost: POOLER_HOST,
    supabaseUrl: SUPABASE_URL
  }));

  assert.equal(normalized.hostname, POOLER_HOST);
  assert.equal(normalized.port, '5432');
  assert.equal(normalized.username, 'postgres.' + PROJECT_REF);
  assert.equal(normalized.password, 'secret-pass');
  assert.equal(normalized.pathname, '/postgres');
  assert.equal(normalized.searchParams.get('application_name'), 'gana');
  assert.equal(normalized.searchParams.has('sslmode'), false);
});

test('does not rewrite the database host when no pooler host is configured', () => {
  const normalized = new URL(normalizeDatabaseConnectionString(DIRECT_URL, {
    supabaseUrl: SUPABASE_URL
  }));
  assert.equal(normalized.hostname, 'db.' + PROJECT_REF + '.supabase.co');
  assert.equal(normalized.username, 'postgres');
});

test('rejects a non-Supabase or malformed pooler host', () => {
  assert.throws(
    () => normalizeDatabaseConnectionString(DIRECT_URL, {
      poolerHost: 'db.attacker.example',
      supabaseUrl: SUPABASE_URL
    }),
    /exact hostname copied from Supabase Session Pooler/
  );
});

test('uses explicit CA certificate and keeps certificate verification enabled', () => {
  const ca = '-----BEGIN CERTIFICATE-----\nZmFrZQ==\n-----END CERTIFICATE-----';
  const ssl = resolveSslOptions({ ssl: true, sslRejectUnauthorized: true, sslCa: ca });
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(ssl.ca, ca);
});

test('keeps SSL verification enabled when no root CA has been supplied', () => {
  const ssl = resolveSslOptions({ ssl: true, sslRejectUnauthorized: true, sslCa: '' });
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(Object.prototype.hasOwnProperty.call(ssl, 'ca'), false);
});

test('requires the Supabase root CA when Session Pooler mode is enabled', () => {
  assert.throws(
    () => resolveSslOptions({ ssl: true, sslRejectUnauthorized: true, requireCa: true }),
    /configure DATABASE_SSL_CA or DATABASE_SSL_CA_PATH/
  );
});

test('builds safe pg options using the pooler hostname and SSL CA', () => {
  const ca = '-----BEGIN CERTIFICATE-----\nZmFrZQ==\n-----END CERTIFICATE-----';
  const options = resolvePgPoolOptions({
    connectionString: DIRECT_URL,
    supabaseUrl: SUPABASE_URL,
    poolerHost: POOLER_HOST,
    sslCa: ca,
    sslRejectUnauthorized: true
  });
  const connection = new URL(options.connectionString);
  assert.equal(connection.hostname, POOLER_HOST);
  assert.equal(connection.port, '5432');
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.equal(options.ssl.ca, ca);
});
