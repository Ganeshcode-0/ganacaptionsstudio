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

test('DeepgramProvider authenticates with Token header, tests connection, normalizes word timestamps, and fails fast on 401', async () => {
  let seenAuth = '';
  let seenUrl = '';
  const { server, baseUrl } = await startMockServer((req, res) => {
    seenAuth = req.headers.authorization || '';
    seenUrl = req.url;
    if (req.url === '/v1/projects') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ projects: [{ project_id: 'p1', name: 'Default' }] }));
    }
    if (req.url.startsWith('/v1/listen')) {
      if (seenAuth === 'Token bad_key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ err_code: 'INVALID_AUTH', err_msg: 'Invalid credentials.' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        metadata: { duration: 1.8 },
        results: {
          channels: [{
            detected_language: 'te',
            alternatives: [{
              transcript: 'నమస్కారం గణ',
              words: [
                { word: 'నమస్కారం', punctuated_word: 'నమస్కారం', start: 0.1, end: 0.8, confidence: 0.98 },
                { word: 'గణ', punctuated_word: 'గణ', start: 0.9, end: 1.5, confidence: 0.95 }
              ]
            }]
          }],
          utterances: [{
            start: 0.1,
            end: 1.5,
            transcript: 'నమస్కారం గణ',
            words: [
              { word: 'నమస్కారం', punctuated_word: 'నమస్కారం', start: 0.1, end: 0.8, confidence: 0.98 },
              { word: 'గణ', punctuated_word: 'గణ', start: 0.9, end: 1.5, confidence: 0.95 }
            ]
          }]
        }
      }));
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const reg = createProviderRegistry({
      providers: { deepgramApiKey: 'dg_test_key' },
      baseUrls: { deepgram: baseUrl },
      maxRetries: 0
    });

    const ping = await reg.get('deepgram').testConnection();
    assert.equal(ping.success, true);
    assert.equal(ping.configured, true);
    assert.equal(ping.status, 'connected');
    assert.equal(seenAuth, 'Token dg_test_key');

    const res = await reg.get('deepgram').transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'telugu' });
    assert.equal(res.provider, 'deepgram');
    assert.equal(res.model, 'nova-3');
    assert.equal(res.timing_source, 'asr_word');
    assert.ok(seenUrl.includes('model=nova-3'));
    assert.ok(seenUrl.includes('language=te'));
    assert.equal(res.segments.length, 1);
    assert.equal(res.segments[0].textTelugu, 'నమస్కారం గణ');
    assert.equal(res.segments[0].textTenglish.toLowerCase(), 'namaskaram gana');
    assert.equal(res.segments[0].words.length, 2);
    assert.equal(res.segments[0].words[0].timing_source, 'asr_word');
    assert.equal(res.segments[0].words[0].romanized.toLowerCase(), 'namaskaram');

    // English uses nova-3
    const enRes = await reg.get('deepgram').transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'en' });
    assert.equal(enRes.model, 'nova-3');
    assert.ok(seenUrl.includes('model=nova-3'));

    // Auto-detect sets detect_language=true
    await reg.get('deepgram').transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'auto' });
    assert.ok(seenUrl.includes('detect_language=true'));

    // Fail-fast on 401
    const badReg = createProviderRegistry({
      providers: { deepgramApiKey: 'bad_key' },
      baseUrls: { deepgram: baseUrl },
      maxRetries: 2
    });
    await assert.rejects(
      badReg.get('deepgram').transcribe(Buffer.from('RIFF'), { language: 'en' }),
      err => err instanceof ProviderError && err.code === 'PROVIDER_AUTH_FAILED'
    );
  } finally {
    server.close();
  }
});

test('CartesiaProvider sends ink-whisper multipart STT with word timestamps, normalizes Hindi/Telugu, and selects best Indic engine', async () => {
  let seenAuth = '';
  let seenCartesiaVersion = '';
  let seenBody = '';
  const { server, baseUrl } = await startMockServer((req, res, rawBody) => {
    seenAuth = req.headers.authorization || '';
    seenCartesiaVersion = req.headers['cartesia-version'] || '';
    seenBody = rawBody ? rawBody.toString('utf8') : '';

    if (req.url.startsWith('/voices')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'v1', name: 'Sample Voice' }] }));
    }
    if (req.url === '/audio/transcriptions') {
      if (seenAuth === 'Bearer bad_cartesia_key') {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Invalid Cartesia API key' } }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        text: 'नमस्ते दोस्त',
        language: 'hi',
        duration: 1.4,
        words: [
          { word: 'नमस्ते', start: 0.1, end: 0.7 },
          { word: 'दोस्त', start: 0.75, end: 1.35 }
        ]
      }));
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const reg = createProviderRegistry({
      providers: { cartesiaApiKey: 'sk_cartesia_test_123' },
      baseUrls: { cartesia: baseUrl },
      maxRetries: 0
    });

    const ping = await reg.get('cartesia').testConnection();
    assert.equal(ping.success, true);
    assert.equal(ping.status, 'connected');

    const res = await reg.get('cartesia').transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'hindi' });
    assert.equal(res.provider, 'cartesia');
    assert.equal(res.model, 'ink-whisper');
    assert.equal(res.timing_source, 'asr_word');
    assert.equal(seenAuth, 'Bearer sk_cartesia_test_123');
    assert.equal(seenCartesiaVersion, '2025-04-16');
    assert.ok(seenBody.includes('ink-whisper'));
    assert.ok(seenBody.includes('timestamp_granularities[]'));
    assert.equal(res.segments[0].words.length, 2);
    assert.equal(res.segments[0].words[0].word, 'नमस्ते');
    assert.equal(res.segments[0].words[0].timing_source, 'asr_word');

    // Language auto-routing prefers Indic engines when configured
    const indicReg = createProviderRegistry({
      providers: { cartesiaApiKey: 'ck', deepgramApiKey: 'dk' },
      maxRetries: 0
    });
    assert.equal(indicReg.selectBestForLanguage('telugu').name, 'cartesia');
    assert.equal(indicReg.selectBestForLanguage('english').name, 'deepgram');

    const badReg = createProviderRegistry({
      providers: { cartesiaApiKey: 'bad_cartesia_key' },
      baseUrls: { cartesia: baseUrl },
      maxRetries: 1
    });
    await assert.rejects(
      badReg.get('cartesia').transcribe(Buffer.from('RIFF'), { language: 'te' }),
      err => err instanceof ProviderError && err.code === 'PROVIDER_AUTH_FAILED'
    );
  } finally {
    server.close();
  }
});

test('IndicWhisperXProvider connects cleanly to sidecar, aligns word timestamps + IndicXlit Romanization, and leads Indic priority when configured', async () => {
  let seenAuth = '';
  const { server, baseUrl } = await startMockServer((req, res) => {
    seenAuth = req.headers.authorization || '';
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, models: ['silero-vad', 'indicconformer', 'whisperx', 'indicxlit'] }));
    }
    if (req.url === '/v1/transcribe-align') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        model: 'indicconformer-whisperx',
        language: 'te',
        segments: [{
          start: 0.12,
          end: 1.48,
          text: 'నమస్కారం గణ',
          textRomanized: 'Namaskaram Gana',
          words: [
            { word: 'నమస్కారం', romanized: 'Namaskaram', start: 0.12, end: 0.88, confidence: 0.99 },
            { word: 'గణ', romanized: 'Gana', start: 0.91, end: 1.48, confidence: 0.97 }
          ]
        }]
      }));
    }
    res.writeHead(404);
    res.end();
  });

  try {
    const reg = createProviderRegistry({
      providers: {
        indicAsrUrl: baseUrl,
        indicAsrToken: 'sidecar_secret_1',
        cartesiaApiKey: 'ck',
        deepgramApiKey: 'dk'
      },
      maxRetries: 0
    });

    assert.equal(reg.selectBestForLanguage('telugu').name, 'indic_whisperx');
    assert.equal(reg.selectBestForLanguage('bengali').name, 'indic_whisperx');
    assert.equal(reg.selectBestForLanguage('english').name, 'deepgram');

    const health = await reg.get('indic_whisperx').testConnection();
    assert.equal(health.success, true);
    assert.equal(health.status, 'connected');
    assert.equal(seenAuth, 'Bearer sidecar_secret_1');

    const out = await reg.get('indic_whisperx').transcribe(Buffer.from('RIFF....WAVEfmt '), { language: 'telugu' });
    assert.equal(out.provider, 'indic_whisperx');
    assert.equal(out.timing_source, 'asr_word');
    assert.equal(out.segments[0].textTenglish, 'Namaskaram Gana');
    assert.equal(out.segments[0].words[0].romanized, 'Namaskaram');
  } finally {
    server.close();
  }
});

test('Admin-selected automatic provider and fallback settings control Free routing while Pro stays on Sarvam', () => {
  const reg = createProviderRegistry({
    providers: {
      groqApiKey: 'groq-test',
      deepgramApiKey: 'deepgram-test',
      sarvamApiKey: 'sarvam-test'
    }
  });

  const deepgramPrimary = reg.selectForPlan({
    planCode: 'free',
    requestedProvider: 'auto',
    defaultProvider: 'deepgram',
    fallbackEnabled: false
  });
  assert.equal(deepgramPrimary.primary.name, 'deepgram');
  assert.equal(deepgramPrimary.fallback, null);

  const groqWithFallback = reg.selectForPlan({
    planCode: 'free',
    requestedProvider: 'auto',
    defaultProvider: 'groq',
    fallbackEnabled: true
  });
  assert.equal(groqWithFallback.primary.name, 'groq');
  assert.equal(groqWithFallback.fallback.name, 'deepgram');

  const groqWithoutFallback = reg.selectForPlan({
    planCode: 'free',
    requestedProvider: 'auto',
    defaultProvider: 'groq',
    fallbackEnabled: false
  });
  assert.equal(groqWithoutFallback.primary.name, 'groq');
  assert.equal(groqWithoutFallback.fallback, null);

  const creatorKeepsFreeProviderClass = reg.selectForPlan({
    planCode: 'creator',
    requestedProvider: 'auto',
    defaultProvider: 'groq',
    fallbackEnabled: false
  });
  assert.equal(creatorKeepsFreeProviderClass.primary.name, 'groq');

  for (const planCode of ['pro', 'pro_creator', 'studio']) {
    const proPlan = reg.selectForPlan({
      planCode,
      requestedProvider: 'auto',
      defaultProvider: 'deepgram',
      fallbackEnabled: true
    });
    assert.equal(proPlan.primary.name, 'sarvam', `${planCode} must use Sarvam`);
    assert.equal(proPlan.fallback, null);
  }
});

test('Plan-based routing: Free uses Groq primary -> Deepgram fallback, blocks Sarvam; Pro uses Sarvam Saaras v4 + Batch >30s', async () => {
  const { ForbiddenError } = require('../../backend/src/errors/app-errors');
  let groqCalls = 0;
  let groqFail = false;
  let sarvamBatchStarted = false;
  let seenSarvamMode = '';

  const { server, baseUrl } = await startMockServer((req, res) => {
    if (req.url.includes('/openai/v1/audio/transcriptions')) {
      groqCalls++;
      if (groqFail) {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'rate limited' } }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        text: 'Chunk one two',
        duration: 2.0,
        words: [
          { word: 'Chunk', start: 0.1, end: 0.5 },
          { word: 'one', start: 0.6, end: 1.0 },
          { word: 'two', start: 1.1, end: 1.5 }
        ],
        segments: [{ start: 0.1, end: 1.5, text: 'Chunk one two' }]
      }));
    }
    if (req.url.includes('/v1/listen')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        results: {
          channels: [{ detected_language: 'te', alternatives: [{ transcript: 'Deepgram backup', words: [{ word: 'Deepgram', start: 0.1, end: 0.5 }, { word: 'backup', start: 0.6, end: 1.0 }] }] }]
        }
      }));
    }
    if (req.url === '/speech-to-text/job/v1') {
      sarvamBatchStarted = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ job_id: 'sarvam_job_1' }));
    }
    if (req.url === '/speech-to-text/job/v1/upload-files') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ upload_urls: {} }));
    }
    if (req.url.endsWith('/start')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (req.url.endsWith('/status')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        job_state: 'Completed',
        result: { transcript: 'Batch telugu ok', language_code: 'te-IN', words: [{ text: 'Batch', start: 0.2, end: 0.6 }] }
      }));
    }
    if (req.url === '/speech-to-text') {
      seenSarvamMode = 'sync';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        transcript: 'mana video',
        language_code: 'te-IN',
        words: [{ text: 'mana', start: 0.1, end: 0.4 }, { text: 'video', start: 0.5, end: 0.9 }]
      }));
    }
    res.writeHead(404);
    res.end('{}');
  });

  try {
    const reg = createProviderRegistry({
      providers: { groqApiKey: 'gk', deepgramApiKey: 'dk', sarvamApiKey: 'sk' },
      baseUrls: { groq: baseUrl, deepgram: baseUrl, sarvam: baseUrl },
      maxRetries: 0
    });

    // 1. Free user cannot request Sarvam
    assert.throws(() => reg.selectForPlan({ planCode: 'free', requestedProvider: 'sarvam' }), ForbiddenError);

    // 2. Free user auto uses Groq primary
    const freeAuto = await reg.transcribeWithPlanRouting(Buffer.from('RIFF....WAVEfmt '), { planCode: 'free', requestedProvider: 'auto', language: 'te' });
    assert.equal(freeAuto.provider, 'groq');
    assert.equal(freeAuto.model, 'whisper-large-v3');

    // 3. Groq rate-limit (429) triggers Deepgram fallback for Free user
    groqFail = true;
    const fallbackRes = await reg.transcribeWithPlanRouting(Buffer.from('RIFF....WAVEfmt '), { planCode: 'free', requestedProvider: 'auto', language: 'te' });
    assert.equal(fallbackRes.provider, 'deepgram');
    assert.equal(fallbackRes.model, 'nova-3');

    // 4. Groq chunking (> maxChunkBytes) splits, offsets timestamps, and deduplicates overlap
    groqFail = false;
    groqCalls = 0;
    const bigWav = Buffer.concat([Buffer.from('RIFF0000WAVEfmt '), Buffer.alloc(160000, 1)]);
    const chunkedRes = await reg.get('groq').transcribe(bigWav, { language: 'en', maxChunkBytes: 70000, overlapSec: 0.5 });
    assert.ok(groqCalls >= 2, `Expected multiple Groq chunk calls, got ${groqCalls}`);
    assert.ok(chunkedRes.chunkCount >= 2);

    // 5. Pro user uses Sarvam Saaras v4 (sync <= 30s, Batch > 30s)
    const proSync = await reg.transcribeWithPlanRouting(Buffer.from('RIFF....WAVEfmt '), { planCode: 'pro', language: 'te', mode: 'translit', durationSec: 12 });
    assert.equal(proSync.provider, 'sarvam');
    assert.equal(proSync.model, 'saaras:v4');
    assert.equal(proSync.mode, 'translit');
    assert.equal(seenSarvamMode, 'sync');

    const proBatch = await reg.transcribeWithPlanRouting(Buffer.from('RIFF....WAVEfmt '), { planCode: 'pro', language: 'te', mode: 'codemix', durationSec: 95, batchPollIntervalMs: 1 });
    assert.equal(proBatch.provider, 'sarvam');
    assert.equal(proBatch.batch, true);
    assert.equal(sarvamBatchStarted, true);
  } finally {
    server.close();
  }
});
