const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { ProviderError, TimeoutError, ValidationError } = require('../../backend/src/errors/app-errors');

function startMockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      const chunks = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => handler(req, res, Buffer.concat(chunks)));
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('GeminiProvider sends key via header (not URL), distinguishes asr_word vs estimated, and fails fast on 401', async () => {
  let sawQueryKey = false;
  let sawHeaderKey = null;
  const { server, baseUrl } = await startMockServer((req, res) => {
    if (req.url.includes('key=')) sawQueryKey = true;
    sawHeaderKey = req.headers['x-goog-api-key'];

    if (sawHeaderKey === 'bad-key') {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Invalid API key' } }));
    }
    if (req.url === '/v1beta/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ models: [{ name: 'gemini-2.5-flash' }] }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify([
              { start: 0, end: 1.5, text: 'హలో బ్రో', textTelugu: 'హలో బ్రో', textTenglish: 'Hello bro', textEnglish: 'Hello bro' }
            ])
          }]
        }
      }]
    }));
  });

  try {
    const reg = createProviderRegistry({
      providers: { geminiApiKey: 'good-key' },
      baseUrls: { gemini: baseUrl },
      maxRetries: 2,
      retryBaseDelayMs: 5
    });
    const gemini = reg.get('gemini');
    const conn = await gemini.testConnection();
    assert.equal(conn.success, true);
    assert.equal(sawQueryKey, false);
    assert.equal(sawHeaderKey, 'good-key');

    const res = await gemini.transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'te' });
    assert.equal(res.timing_source, 'estimated');
    assert.equal(res.segments[0].textTelugu, 'హలో బ్రో');
    assert.equal(res.segments[0].words[0].timing_source, 'estimated');

    const badReg = createProviderRegistry({
      providers: { geminiApiKey: 'bad-key' },
      baseUrls: { gemini: baseUrl },
      maxRetries: 2
    });
    await assert.rejects(
      badReg.get('gemini').transcribe(Buffer.from('RIFF'), { language: 'te' }),
      err => err instanceof ProviderError && err.statusCode === 401
    );
  } finally {
    server.close();
  }
});

test('SarvamProvider, GroqProvider, and ElevenLabsProvider normalize language codes and word timing_source accurately', async () => {
  let groqBodyText = '';
  const { server, baseUrl } = await startMockServer((req, res, body) => {
    if (req.url === '/speech-to-text') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        transcript: 'నమస్కారం',
        language_code: 'te-IN',
        timestamps: { words: ['నమస్కారం'], start_time_seconds: [0.1], end_time_seconds: [0.9] }
      }));
    }
    if (req.url === '/openai/v1/audio/transcriptions') {
      groqBodyText = body.toString('utf8');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        text: 'hello world',
        segments: [{ start: 0, end: 1.2, text: 'hello world' }],
        words: [{ word: 'hello', start: 0.0, end: 0.5 }, { word: 'world', start: 0.6, end: 1.1 }]
      }));
    }
    if (req.url === '/v1/speech-to-text') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        text: 'vani test',
        language_code: 'kan',
        words: [{ type: 'word', text: 'vani', start: 0.1, end: 0.4 }]
      }));
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const reg = createProviderRegistry({
      providers: { sarvamApiKey: 's1', groqApiKey: 'g1', elevenlabsApiKey: 'e1' },
      baseUrls: { sarvam: baseUrl, groq: baseUrl, elevenlabs: baseUrl }
    });

    // Sarvam testConnection must not pretend live verification
    const sarvamPing = await reg.get('sarvam').testConnection();
    assert.equal(sarvamPing.configured, true);
    assert.equal(sarvamPing.status, 'configured_unverified');

    const sarvamRes = await reg.get('sarvam').transcribe(Buffer.from('wav'), { language: 'te' });
    assert.equal(sarvamRes.timing_source, 'asr_word');
    assert.equal(sarvamRes.segments[0].textTelugu, 'నమస్కారం');

    const groqRes = await reg.get('groq').transcribe(Buffer.from('wav'), { language: 'ml' });
    assert.equal(groqRes.timing_source, 'asr_word');
    assert.ok(groqBodyText.includes('timestamp_granularities[]'));
    assert.ok(groqBodyText.includes('\r\nml\r\n'));

    const elevenRes = await reg.get('elevenlabs').transcribe(Buffer.from('wav'), { language: 'kn' });
    assert.equal(elevenRes.timing_source, 'asr_word');
    assert.equal(elevenRes.segments[0].words[0].word, 'vani');

    assert.throws(() => reg.get('invalid_provider'), ValidationError);
  } finally {
    server.close();
  }
});

test('Providers handle transient 503 retries, timeouts, malformed JSON, and AbortSignal cancellation', async () => {
  let calls = 0;
  const { server, baseUrl } = await startMockServer((req, res) => {
    calls += 1;
    if (req.url === '/v1/models') {
      if (calls === 1) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end('busy');
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end('{"ok":true}');
    }
    if (req.url.includes(':generateContent')) {
      setTimeout(() => {
        if (!res.writableEnded) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
        }
      }, 250);
    }
  });

  try {
    const reg = createProviderRegistry({
      providers: { elevenlabsApiKey: 'e1', geminiApiKey: 'g1' },
      baseUrls: { elevenlabs: baseUrl, gemini: baseUrl },
      timeoutMs: 60,
      maxRetries: 1,
      retryBaseDelayMs: 5
    });

    // Retry transient 503 once via direct requestJsonWithRetry check
    const eleven = reg.get('elevenlabs');
    const retryRes = await eleven.requestJsonWithRetry(`${baseUrl}/v1/models`, { method: 'GET' }, { maxRetries: 1 });
    assert.equal(retryRes.status, 200);
    assert.equal(calls, 2);

    // Timeout enforcement
    await assert.rejects(
      reg.get('gemini').translate(['hello'], 'te', { timeoutMs: 40, maxRetries: 0 }),
      TimeoutError
    );

    // Caller AbortSignal cancellation
    const ac = new AbortController();
    ac.abort();
    await assert.rejects(
      reg.get('gemini').translate(['hello'], 'te', { signal: ac.signal }),
      err => err instanceof ProviderError && err.code === 'REQUEST_CANCELLED'
    );
  } finally {
    server.close();
  }
});
