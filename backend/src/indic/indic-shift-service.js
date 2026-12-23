'use strict';

const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const crypto = require('node:crypto');

function codedError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

class IndicShiftService {
  constructor(options = {}) {
    this.spawnImpl = options.spawnImpl || spawn;
    this.pythonPath = options.pythonPath || process.env.INDIC_SHIFT_PYTHON || 'python3';
    this.workerPath = options.workerPath || path.join(__dirname, 'indic_shift_worker.py');
    this.logger = options.logger || console;
    this.requestTimeoutMs = options.requestTimeoutMs || 30_000;
    this.maxCharacters = options.maxCharacters || 12_000;
    this.maxPendingRequests = options.maxPendingRequests || 8;
    this.child = null;
    this.lineReader = null;
    this.pending = new Map();
    this.closed = false;
  }

  _startWorker() {
    if (this.closed) throw codedError('Indic Shift service is shutting down.', 'INDIC_SHIFT_UNAVAILABLE');
    if (this.child) return this.child;

    let child;
    try {
      child = this.spawnImpl(this.pythonPath, [this.workerPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONUNBUFFERED: '1' }
      });
    } catch (error) {
      throw codedError(`Indic Shift runtime could not start: ${error.message}`, 'INDIC_SHIFT_UNAVAILABLE');
    }

    if (!child?.stdin || !child?.stdout) {
      try { child?.kill?.(); } catch (_) {}
      throw codedError('Indic Shift runtime did not expose its input/output streams.', 'INDIC_SHIFT_UNAVAILABLE');
    }

    this.child = child;
    this.lineReader = readline.createInterface({ input: child.stdout });
    this.lineReader.on('line', (line) => this._handleLine(line, child));
    child.stderr?.on('data', (chunk) => {
      // Do not log prompts or input text. Worker diagnostics are truncated.
      this.logger?.warn?.({
        msg: 'Indic Shift worker diagnostic',
        detail: String(chunk).slice(0, 240)
      });
    });
    child.on('error', (error) => this._handleWorkerFailure(child, error));
    child.on('exit', (code, signal) => {
      this._handleWorkerFailure(child, new Error(
        `Indic Shift worker exited (code=${code ?? 'unknown'}, signal=${signal || 'none'}).`
      ));
    });
    return child;
  }

  _handleLine(line, child) {
    let message;
    try {
      message = JSON.parse(line);
    } catch (_) {
      this._handleWorkerFailure(child, new Error('Indic Shift worker returned invalid JSON.'));
      try { child.kill(); } catch (_) {}
      return;
    }

    const entry = this.pending.get(String(message?.id || ''));
    if (!entry) return;
    this.pending.delete(String(message.id));
    clearTimeout(entry.timer);

    if (message.success && message.result && typeof message.result === 'object') {
      entry.resolve(message.result);
    } else {
      entry.reject(codedError(
        String(message?.error || 'Indic Shift could not analyze this text.').slice(0, 240),
        'INDIC_SHIFT_INVALID_REQUEST'
      ));
    }
  }

  _handleWorkerFailure(child, cause) {
    if (this.child !== child) return;
    this.child = null;
    if (this.lineReader) {
      this.lineReader.close();
      this.lineReader = null;
    }
    const message = cause?.message || 'Indic Shift runtime is unavailable.';
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(codedError(message, 'INDIC_SHIFT_UNAVAILABLE'));
      this.pending.delete(id);
    }
    this.logger?.error?.({ msg: 'Indic Shift worker stopped', error: message });
  }

  analyze({ text, model = '262k' } = {}) {
    if (typeof text !== 'string' || !text.trim()) {
      return Promise.reject(codedError('Enter some text to analyze.', 'INVALID_INPUT'));
    }
    if (Array.from(text).length > this.maxCharacters) {
      return Promise.reject(codedError(
        `Text is longer than the ${this.maxCharacters.toLocaleString()}-character limit.`,
        'INVALID_INPUT'
      ));
    }
    if (!['131k', '262k'].includes(model)) {
      return Promise.reject(codedError('Choose either the 131K or 262K tokenizer.', 'INVALID_INPUT'));
    }
    if (this.pending.size >= this.maxPendingRequests) {
      return Promise.reject(codedError('Indic Shift is busy. Try again in a moment.', 'INDIC_SHIFT_BUSY'));
    }

    let child;
    try {
      child = this._startWorker();
    } catch (error) {
      return Promise.reject(error);
    }

    const id = crypto.randomUUID();
    const payload = JSON.stringify({ id, text, model });

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(codedError('Indic Shift analysis timed out. Try a shorter text.', 'INDIC_SHIFT_TIMEOUT'));
      }, this.requestTimeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });

      child.stdin.write(`${payload}\n`, (error) => {
        if (!error) return;
        const entry = this.pending.get(id);
        if (!entry) return;
        this.pending.delete(id);
        clearTimeout(entry.timer);
        entry.reject(codedError('Could not send text to the Indic Shift worker.', 'INDIC_SHIFT_UNAVAILABLE'));
      });
    });
  }

  async close() {
    this.closed = true;
    const child = this.child;
    this.child = null;
    if (this.lineReader) {
      this.lineReader.close();
      this.lineReader = null;
    }
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(codedError('Indic Shift service is shutting down.', 'INDIC_SHIFT_UNAVAILABLE'));
      this.pending.delete(id);
    }
    if (!child || child.killed) return;

    // Close stdin so the JSON-lines worker can finish its input loop normally.
    // Wait for process exit, but force-kill if it does not stop promptly.
    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(killTimer);
        child.removeListener('exit', finish);
        child.removeListener('error', finish);
        resolve();
      };
      child.once('exit', finish);
      child.once('error', finish);
      const killTimer = setTimeout(() => {
        try { child.kill(); } catch (_) { finish(); }
      }, 1500);
      killTimer.unref?.();
      try {
        child.stdin.end();
      } catch (_) {
        try { child.kill(); } catch (_) { finish(); }
      }
    });
  }
}

module.exports = { IndicShiftService };
