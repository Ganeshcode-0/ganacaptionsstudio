/**
 * PostgreSQL connection pool — wraps the `pg` package with safe defaults,
 * connection-failure reporting, graceful shutdown, and health check.
 *
 * NEVER log or expose DATABASE_URL or connection credentials.
 * Service-role operations stay server-side; this module is never imported by frontend code.
 */

'use strict';

const { createLogger } = require('../utils/logger');

let pgModule = null;

/**
 * Lazy-load pg so the backend can run without pg installed in environments
 * that use in-memory repositories (tests, local-dev without a DB).
 */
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

/**
 * Creates a pg Pool with production-safe defaults.
 *
 * @param {object} options
 * @param {string} options.connectionString  - Full PostgreSQL connection URI (never logged)
 * @param {number} [options.maxClients=10]   - Max pool size
 * @param {number} [options.idleTimeoutMs=30000]
 * @param {number} [options.connectTimeoutMs=10000]
 * @param {boolean} [options.ssl=true]       - Supabase requires SSL
 * @param {object} [options.logger]          - Pino-compatible logger
 * @returns {{ query, end, healthCheck }}
 */
function createPgPool(options = {}) {
  const { Pool } = requirePg();
  const logger = options.logger || createLogger({ service: 'pg-pool' });

  if (!options.connectionString) {
    throw new Error('DATABASE_URL is required for PostgreSQL connectivity.');
  }

  const pool = new Pool({
    connectionString: options.connectionString,
    max: options.maxClients ?? 10,
    idleTimeoutMillis: options.idleTimeoutMs ?? 30_000,
    connectionTimeoutMillis: options.connectTimeoutMs ?? 10_000,
    ssl: options.ssl !== false
      ? { rejectUnauthorized: options.sslRejectUnauthorized !== false }
      : false
  });

  pool.on('error', (err) => {
    // Log without exposing connection string
    logger.error({ msg: 'pg pool idle client error', code: err.code });
  });

  pool.on('connect', () => {
    logger.debug({ msg: 'pg pool: new client connected' });
  });

  /**
   * Run a parameterized SQL query.
   * @param {string} text
   * @param {any[]} [params]
   */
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

  /**
   * Acquire a client for multi-statement transactions.
   * Caller must call release() when done.
   */
  async function connect() {
    return pool.connect();
  }

  /**
   * Run a function inside a BEGIN/COMMIT transaction.
   * Automatically rolls back on error.
   * @param {(client: object) => Promise<any>} fn
   */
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

  /**
   * Verify the pool can reach the database.
   * Returns { ok: true } or { ok: false, reason: string }.
   */
  async function healthCheck() {
    try {
      const res = await pool.query('SELECT 1 AS alive');
      return { ok: res.rows[0].alive === 1, latencyMs: 0 };
    } catch (err) {
      return { ok: false, reason: err.message };
    }
  }

  /**
   * Drain the pool and close all connections. Call on SIGTERM.
   */
  async function end() {
    await pool.end();
    logger.info({ msg: 'pg pool: all connections closed' });
  }

  return { query, connect, withTransaction, healthCheck, end, isConfigured: true };
}

/**
 * Creates a lightweight no-op pool stub for test environments where
 * no live database is configured — avoids pg install requirement in CI.
 */
function createNoOpPool() {
  async function query() {
    throw new Error('No database configured. Set DATABASE_URL to enable PostgreSQL.');
  }
  async function healthCheck() {
    return { ok: false, reason: 'No database configured' };
  }
  async function end() {}
  async function withTransaction() {
    throw new Error('No database configured.');
  }
  return { query, healthCheck, end, withTransaction, isConfigured: false };
}

module.exports = { createPgPool, createNoOpPool };
