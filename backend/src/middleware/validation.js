/**
 * Bounded stream body readers and request validation helpers.
 */

const { PayloadTooLargeError, ValidationError } = require('../errors/app-errors');

/**
 * Reads an HTTP IncomingMessage body up to maxBytes, aborting early on oversize payloads.
 * @param {import('http').IncomingMessage} req
 * @param {{ maxBytes?: number }} [options]
 * @returns {Promise<Buffer>}
 */
function readRawBody(req, options = {}) {
  const maxBytes = Number.isInteger(options.maxBytes) ? options.maxBytes : 1024 * 1024;
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    function finish(err, result) {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      req.removeListener('end', onEnd);
      req.removeListener('error', onError);
      req.removeListener('aborted', onAborted);
      if (err) reject(err);
      else resolve(result);
    }

    function onData(chunk) {
      total += chunk.length;
      if (total > maxBytes) {
        if (typeof req.destroy === 'function') {
          req.destroy();
        }
        return finish(new PayloadTooLargeError(`Request body exceeds ${maxBytes} bytes limit.`, { maxBytes }));
      }
      chunks.push(chunk);
    }

    function onEnd() {
      finish(null, Buffer.concat(chunks));
    }

    function onError(err) {
      finish(err);
    }

    function onAborted() {
      finish(new ValidationError('Request stream was aborted before completion.'));
    }

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);
  });
}

async function readJsonBody(req, options = {}) {
  const raw = await readRawBody(req, { maxBytes: options.maxBytes ?? 64 * 1024 });
  if (raw.length === 0) {
    if (options.allowEmpty) return {};
    throw new ValidationError('Request body must not be empty.');
  }
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch (_) {
    throw new ValidationError('Invalid JSON payload.');
  }
}

module.exports = {
  readRawBody,
  readJsonBody
};
