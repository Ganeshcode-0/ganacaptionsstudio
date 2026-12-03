/**
 * Gana Captions Studio — Node <-> Python AI Sidecar Bridge
 *
 * Executes local pretrained inference commands safely via execFile (never shell interpolation),
 * cleans up temp WAV / JSON files in finally blocks, enforces AbortSignal & timeouts,
 * and forwards honest MODEL_NOT_DOWNLOADED / ACCESS_TERMS_REQUIRED / SIDECAR_UNAVAILABLE states.
 */

'use strict';

const { execFile } = require('child_process');
const crypto = require('crypto');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { AppError } = require('../errors/app-errors');

const DEFAULT_SCRIPT_PATH = path.resolve(__dirname, '../../ai_sidecar/sidecar_cli.py');

class PythonSidecarClient {
  constructor(options = {}) {
    this.pythonBin = options.pythonBin || process.env.GANA_PYTHON_BIN || 'python';
    this.scriptPath = options.scriptPath || DEFAULT_SCRIPT_PATH;
    this.execFileImpl = options.execFileImpl || execFile;
    this.timeoutMs = options.timeoutMs || 120_000;
  }

  async _runCli(args, { signal, timeoutMs, env } = {}) {
    return new Promise((resolve, reject) => {
      const child = this.execFileImpl(
        this.pythonBin,
        [this.scriptPath, ...args],
        {
          timeout: timeoutMs || this.timeoutMs,
          maxBuffer: 10 * 1024 * 1024,
          signal,
          env: env ? { ...process.env, ...env } : process.env
        },
        (err, stdout, stderr) => {
          const trimmed = String(stdout || '').trim();
          if (trimmed.startsWith('{')) {
            try {
              const parsed = JSON.parse(trimmed);
              return resolve({ exitCode: err ? (err.code || 1) : 0, payload: parsed });
            } catch (_) {}
          }
          if (err) {
            if (err.name === 'AbortError' || signal?.aborted) {
              return reject(new AppError('AI sidecar execution aborted.', { code: 'OPERATION_ABORTED', statusCode: 499 }));
            }
            return reject(new AppError(`AI sidecar unavailable: ${stderr || err.message}`, {
              code: 'SIDECAR_UNAVAILABLE',
              statusCode: 501,
              expose: true
            }));
          }
          reject(new AppError(`Unexpected sidecar output: ${trimmed.slice(0, 200)}`, { code: 'SIDECAR_INVALID_OUTPUT', statusCode: 500 }));
        }
      );
      return child;
    });
  }

  async getStatus(options = {}) {
    try {
      const { payload } = await this._runCli(['status'], { ...options, timeoutMs: options.timeoutMs || 15_000 });
      return payload;
    } catch (err) {
      return { success: false, code: err.code || 'SIDECAR_UNAVAILABLE', message: err.message, packages: {}, cachedCheckpoints: {} };
    }
  }

  async transcribeBuffer(audioBuffer, { model = 'tiny', language = 'auto', allowDownload = false, signal } = {}) {
    const tmpDir = process.env.GANA_TEMP_DIR || path.join(os.tmpdir(), 'gana-captions');
    await fsp.mkdir(tmpDir, { recursive: true });
    const wavPath = path.join(tmpDir, `sidecar-tx-${crypto.randomUUID()}.wav`);
    try {
      await fsp.writeFile(wavPath, audioBuffer);
      const args = ['transcribe', '--input', wavPath, '--model', model, '--language', language];
      if (allowDownload) args.push('--allow-download');

      const { payload } = await this._runCli(args, { signal });
      if (!payload.success) {
        throw new AppError(payload.message || 'Local transcription model unavailable.', {
          code: payload.code || 'TRANSCRIPTION_UNAVAILABLE',
          statusCode: payload.code === 'MODEL_NOT_DOWNLOADED' || payload.code === 'DEPENDENCY_MISSING' ? 501 : 500,
          expose: true
        });
      }
      return payload;
    } finally {
      await fsp.rm(wavPath, { force: true }).catch(() => {});
    }
  }

  async computeSimilarityMatrix(texts, { model = 'Horizon-Labs/multilingual-embedding-small', allowDownload = false, signal } = {}) {
    const tmpDir = process.env.GANA_TEMP_DIR || path.join(os.tmpdir(), 'gana-captions');
    await fsp.mkdir(tmpDir, { recursive: true });
    const jsonPath = path.join(tmpDir, `sidecar-emb-${crypto.randomUUID()}.json`);
    try {
      await fsp.writeFile(jsonPath, JSON.stringify(texts), 'utf8');
      const args = ['embed', '--texts-json', jsonPath, '--model', model];
      if (allowDownload) args.push('--allow-download');

      const { payload } = await this._runCli(args, { signal, timeoutMs: 45_000 });
      if (!payload.success) {
        throw new AppError(payload.message || 'Embedding model unavailable.', {
          code: payload.code || 'EMBEDDINGS_UNAVAILABLE',
          statusCode: 501,
          expose: true
        });
      }
      return payload;
    } finally {
      await fsp.rm(jsonPath, { force: true }).catch(() => {});
    }
  }

  async diarizeBuffer(audioBuffer, { hfToken = '', signal } = {}) {
    const tmpDir = process.env.GANA_TEMP_DIR || path.join(os.tmpdir(), 'gana-captions');
    await fsp.mkdir(tmpDir, { recursive: true });
    const wavPath = path.join(tmpDir, `sidecar-dia-${crypto.randomUUID()}.wav`);
    try {
      await fsp.writeFile(wavPath, audioBuffer);
      const args = ['diarize', '--input', wavPath];
      const { payload } = await this._runCli(args, {
        signal,
        env: hfToken ? { HF_TOKEN: hfToken } : undefined
      });
      if (!payload.success) {
        throw new AppError(payload.message || 'Speaker diarization model requires terms acceptance or checkpoint.', {
          code: payload.code || 'ACCESS_TERMS_REQUIRED',
          statusCode: payload.code === 'ACCESS_TERMS_REQUIRED' ? 403 : 501,
          expose: true
        });
      }
      return payload;
    } finally {
      await fsp.rm(wavPath, { force: true }).catch(() => {});
    }
  }
}

module.exports = {
  PythonSidecarClient,
  DEFAULT_SCRIPT_PATH
};
