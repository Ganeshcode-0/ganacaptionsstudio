/**
 * PostgreSQL connection pool with Supabase IPv4 Session Pooler support.
 *
 * DATABASE_POOLER_HOST is the exact host copied from Supabase -> Connect -> Session pooler.
 * DATABASE_SSL_CA or DATABASE_SSL_CA_PATH supplies the Supabase root CA.
 * Certificate verification remains enabled in production. Never log DATABASE_URL.
 */

'use strict';

const fs = require('fs');
const { createLogger } = require('../utils/logger');

let pgModule = null;

function requirePg() {
  if (!pgModule) {
    try {
      pgModule = require('pg');
    } catch (err) {
      throw new Error(
        'The "pg" package is required for PostgreSQL connectivity. ' +
        'Install it: npm install pg   (inside the backend/ directory).'
      );
    }
  }
  return pgModule;
}

function deriveProjectRef(supabaseUrl) {
  if (!supabaseUrl) return '';
  let hostname;
  try {
    hostname = new URL(supabaseUrl).hostname;
  } catch (_) {
    throw new Error('SUPABASE_URL must be a valid URL when DATABASE_POOLER_HOST is set.');
  }
  const ref = hostname.split('.')[0].toLowerCase();
  if (!/^[a-z0-9]{20}$/.test(ref)) {
    throw new Error('Could not derive the Supabase project ref from SUPABASE_URL.');
  }
  return ref;
}

/**
 * Rewrites only the connection target and pooler username. The password in
 * DATABASE_URL is retained, so no password needs to be duplicated.
 */
function normalizeDatabaseConnectionString(connectionString, options = {}) {
  if (!connectionString || typeof connectionString !== 'string') {
    throw new Error('DATABASE_URL is required for PostgreSQL connectivity.');
  }

  let url;
  try {
    url = new URL(connectionString);
  } catch (_) {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URI.');
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must use the postgres or postgresql protocol.');
  }

  const poolerHost = String(options.poolerHost || '').trim().toLowerCase();
  if (poolerHost) {
    if (!/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(poolerHost)) {
      throw new Error(
        'DATABASE_POOLER_HOST must be the exact hostname copied from Supabase Session Pooler; do not include a scheme or port.'
      );
    }
    const projectRef = String(options.projectRef || deriveProjectRef(options.supabaseUrl)).trim().toLowerCase();
    if (!/^[a-z0-9]{20}$/.test(projectRef)) {
      throw new Error('A valid Supabase project ref is required to configure the shared Session Pooler username.');
    }

    url.hostname = poolerHost;
    url.port = '5432';
    url.username = 'postgres.' + projectRef;
  }

  // node-postgres can let connection-string SSL parameters override the
  // programmatic ssl object. Use the configured CA from ssl.ca instead.
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey']) {
    url.searchParams.delete(key);
  }

  return url.toString();
}

function resolveSslOptions(options = {}) {
  if (options.ssl === false) return false;

  let ca = options.sslCa || process.env.DATABASE_SSL_CA || '';
  const caPath = options.sslCaPath || process.env.DATABASE_SSL_CA_PATH || '';
  if (ca) ca = String(ca).replace(/\\n/g, '\n').trim();
  if (!ca && caPath) {
    try {
      ca = fs.readFileSync(caPath, 'utf8');
    } catch (_) {
      throw new Error('DATABASE_SSL_CA_PATH is set but the certificate file could not be read.');
    }
  }
  if (ca && typeof ca !== 'string') {
    throw new Error('DATABASE_SSL_CA must contain a PEM certificate string.');
  }
  if (ca && !/-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/.test(ca)) {
    throw new Error('DATABASE_SSL_CA must contain a valid PEM certificate.');
  }
  if (options.requireCa === true && !ca) {
    throw new Error('DATABASE_POOLER_HOST is set; configure DATABASE_SSL_CA or DATABASE_SSL_CA_PATH with the Supabase root certificate.');
  }

  return {
    rejectUnauthorized: options.sslRejectUnauthorized !== false,
    ...(ca ? { ca } : {})
  };
}

function resolvePgPoolOptions(options = {}) {
  return {
    connectionString: normalizeDatabaseConnectionString(options.connectionString, {
      poolerHost: options.poolerHost || process.env.DATABASE_POOLER_HOST || '',
      projectRef: options.projectRef || process.env.SUPABASE_PROJECT_REF || '',
      supabaseUrl: options.supabaseUrl || process.env.SUPABASE_URL || ''
    }),
    max: options.maxClients ?? 10,
    idleTimeoutMillis: options.idleTimeoutMs ?? 30000,
    connectionTimeoutMillis: options.connectTimeoutMs ?? 10000,
    ssl: resolveSslOptions(options)
  };
}

function createPgPool(options = {}) {
  const { Pool } = requirePg();
  const logger = options.logger || createLogger({ service: 'pg-pool' });
  const pool = new Pool(resolvePgPoolOptions(options));

  pool.on('error', (err) => {
    logger.error({ msg: 'pg pool idle client error', code: err.code });
  });

  pool.on('connect', () => {
    logger.debug({ msg: 'pg pool: new client connected' });
  });

  async function query(text, params) {
    const start = Date.now();
    try {
      const result = await pool.query(text, params);
      logger.debug({ msg: 'pg query', durationMs: Date.now() - start, rows: result.rowCount });
      return result;
    } catch (err) {
      logger.error({ msg: 'pg query error', code: err.code, durationMs: Date.now() - start });
      throw err;
    }
  }

  async function connect() {
    return pool.connect();
  }

  async function withTransaction(fn) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function healthCheck() {
    const start = Date.now();
    try {
      const res = await pool.query('SELECT 1 AS alive');
      return { ok: res.rows[0].alive === 1, latencyMs: Date.now() - start };
    } catch (err) {
      return { ok: false, code: err.code || 'DATABASE_ERROR' };
    }
  }

  async function end() {
    await pool.end();
    logger.info({ msg: 'pg pool: all connections closed' });
  }

  return { query, connect, withTransaction, healthCheck, end, isConfigured: true };
}

function createNoOpPool() {
  async function query() {
    throw new Error('No database configured. Set DATABASE_URL to enable PostgreSQL.');
  }
  async function healthCheck() {
    return { ok: false, code: 'DATABASE_NOT_CONFIGURED', reason: 'No database configured' };
  }
  async function end() {}
  async function withTransaction() {
    throw new Error('No database configured.');
  }
  return { query, healthCheck, end, withTransaction, isConfigured: false };
}

module.exports = {
  createPgPool,
  createNoOpPool,
  deriveProjectRef,
  normalizeDatabaseConnectionString,
  resolveSslOptions,
  resolvePgPoolOptions
};
