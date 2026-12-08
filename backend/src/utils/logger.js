/**
 * Structured secret-safe logger with field & query-string credential redaction.
 */

const SENSITIVE_KEY_PATTERN = /(key|secret|token|password|passwd|authorization|signature|cookie|service_role)/i;
const SENSITIVE_STRING_PATTERNS = [
  { regex: /(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1[REDACTED]' },
  { regex: /(Token\s+)[A-Za-z0-9._~+/=-]+/gi, replacement: '$1[REDACTED]' },
  { regex: /([?&](?:key|api_key|token|signature|X-Amz-Signature|X-Amz-Credential)=)[^&\s]+/gi, replacement: '$1[REDACTED]' },
  { regex: /(postgresql:\/\/[^:]+:)[^@]+(@)/gi, replacement: '$1[REDACTED]$2' }
];

function redactString(input) {
  let out = String(input);
  for (const rule of SENSITIVE_STRING_PATTERNS) {
    out = out.replace(rule.regex, rule.replacement);
  }
  return out;
}

function redactValue(value, keyName = '', seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (keyName && SENSITIVE_KEY_PATTERN.test(keyName)) {
    return '[REDACTED]';
  }
  if (typeof value === 'string') {
    return redactString(value);
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      ...(value.code ? { code: value.code } : {})
    };
  }
  if (Array.isArray(value)) {
    return value.map(item => redactValue(item, '', seen));
  }
  const clean = {};
  for (const [k, v] of Object.entries(value)) {
    clean[k] = redactValue(v, k, seen);
  }
  return clean;
}

const LEVEL_WEIGHTS = { debug: 10, info: 20, warn: 30, error: 40 };

function createLogger(options = {}) {
  const service = options.service || 'gana-backend';
  const minLevel = LEVEL_WEIGHTS[options.level || 'info'] || LEVEL_WEIGHTS.info;
  const sink = typeof options.sink === 'function' ? options.sink : (line => console.log(line));

  function write(level, messageOrObj, meta = {}) {
    if ((LEVEL_WEIGHTS[level] || 20) < minLevel) return;
    let cleanMessage = '';
    let mergedMeta = meta && typeof meta === 'object' ? { ...meta } : { detail: meta };
    if (messageOrObj && typeof messageOrObj === 'object' && !(messageOrObj instanceof Error)) {
      const obj = messageOrObj;
      cleanMessage = redactString(obj.msg || obj.message || obj.event || 'log_event');
      mergedMeta = { ...obj, ...mergedMeta };
      delete mergedMeta.msg;
      delete mergedMeta.message;
    } else if (messageOrObj instanceof Error) {
      cleanMessage = redactString(messageOrObj.message || messageOrObj.name);
      mergedMeta = { err: messageOrObj, ...mergedMeta };
    } else {
      cleanMessage = redactString(messageOrObj);
    }

    const entry = {
      ts: new Date().toISOString(),
      level,
      service,
      message: cleanMessage,
      ...redactValue(mergedMeta)
    };
    sink(JSON.stringify(entry));
  }

  return {
    debug: (msg, meta) => write('debug', msg, meta),
    info: (msg, meta) => write('info', msg, meta),
    warn: (msg, meta) => write('warn', msg, meta),
    error: (msg, meta) => write('error', msg, meta)
  };
}

module.exports = {
  createLogger,
  redactValue,
  redactString
};
