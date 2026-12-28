'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const {
  GnaniProvider,
  splitWavForBatch,
  mergeOverlappingTranscripts
} = require('../../backend/src/providers/gnani/gnani-provider');
const { ForbiddenError, ValidationError } = require('../../backend/src/errors/app-errors');

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(payload)
  };
}

test('transcription model catalogue reports server configuration and enforces plan access', () => {
  const registry = createProviderRegistry({
    providers: {
      groqApiKey: 'groq-test',
      deepgramApiKey: 'deepgram-test',
      cartesiaApiKey: 'cartesia-test',
      sarvamApiKey: 'sarvam-test',
      chariotApiKey: 'chariot-test',
      gnaniApiKey: 'gnani-test',
      geminiApiKey: 'gemini-test',
      elevenlabsApiKey: 'elevenlabs-test'
    }
  });

  const free = registry.listTranscriptionOptions({ planCode: 'free' });
  const pro = registry.listTranscriptionOptions({ planCode: 'pro_creator' });
  const freeById = Object.fromEntries(free.map(item => [item.id, item]));
  const proById = Object.fromEntries(pro.map(item => [item.id, item]));

  assert.equal(freeById.groq.configured, true);
  assert.equal(freeById.groq.planAllowed, true);
  assert.equal(freeById.deepgram.configured, true);
  assert.equal(freeById.deepgram.planAllowed, true);
  assert.equal(freeById.cartesia.configured, true);
  assert.equal(freeById.cartesia.planAllowed, false);
  assert.equal(freeById.gnani.configured, true);
  assert.equal(freeById.gnani.planAllowed, false);
  assert.equal(proById.gnani.planAllowed, true);
  assert.equal(proById.gnani.wordTimestamps, false);
  assert.equal(proById.chariot.configured, true);
  assert.equal(proById.chariot.planAllowed, true);
  assert.equal(proById.chariot.wordTimestamps, false);
  assert.equal(proById.chariot.defaultModel, 'chariot-1-asr-realtime');
  assert.equal(proById.sarvam, undefined);
  assert.equal(registry.resolveModel('chariot', 'chariot-1-asr-realtime'), 'chariot-1-asr-realtime');
  assert.equal(registry.selectForPlan({ planCode: 'pro', requestedProvider: 'chariot' }).primary.name, 'chariot');
  assert.equal(registry.selectForPlan({ planCode: 'pro', requestedProvider: 'auto' }).primary.name, 'chariot');
  const ownerOptions = registry.listTranscriptionOptions({ planCode: 'owner_admin' });
  assert.ok(ownerOptions.length > 0);
  assert.ok(ownerOptions.every(item => item.planAllowed));
  assert.deepEqual(ownerOptions.map(item => item.id).sort(), ['cartesia', 'chariot', 'deepgram', 'elevenlabs', 'gemini', 'gnani', 'groq'].sort());
  assert.throws(() => registry.selectForPlan({ planCode: 'pro', requestedProvider: 'sarvam' }), ForbiddenError);
  assert.equal(registry.resolveModel('groq', 'whisper-large-v3-turbo'), 'whisper-large-v3-turbo');
  assert.throws(() => registry.resolveModel('groq', 'arbitrary-model'), ValidationError);
  assert.throws(
    () => registry.selectForPlan({ planCode: 'free', requestedProvider: 'gnani' }),
    ForbiddenError
  );
  assert.equal(
    registry.selectForPlan({ planCode: 'creator', requestedProvider: 'gnani' }).primary.name,
    'gnani'
  );
});

test('Gnani REST sends the selected Prisma model and reports estimated word boundaries', async () => {
  let requestUrl = '';
  let requestHeaders = {};
  let requestBody = '';
  const provider = new GnaniProvider({
    apiKey: 'gnani-test-secret',
    fetchImpl: async (url, options) => {
      requestUrl = String(url);
      requestHeaders = options.headers || {};
      requestBody = Buffer.isBuffer(options.body) ? options.body.toString('utf8') : String(options.body || '');
      return jsonResponse({
        transcript: 'నమస్కారం bro',
        detected_language_code: 'te-IN'
      });
    }
  });

  const result = await provider.transcribe(Buffer.from('RIFF....WAVEfmt '), {
    language: 'te',
    scriptMode: 'original',
    model: 'prisma-v3.0',
    durationSec: 2
  });

  assert.equal(requestUrl, 'https://api.vachana.ai/stt/v3');
  assert.equal(requestHeaders['X-API-Key-ID'], 'gnani-test-secret');
  assert.match(requestBody, /prisma-v3\.0/);
  assert.match(requestBody, /te-IN/);
  assert.equal(result.provider, 'gnani');
  assert.equal(result.model, 'prisma-v3.0');
  assert.equal(result.timing_source, 'estimated');
  assert.equal(result.segments[0].timing_source, 'estimated');
  assert.ok(result.segments[0].words.length > 1);
  assert.ok(result.segments[0].words.every(word => word.timing_source === 'estimated'));
  assert.match(result.timing_note, /estimates individual word timings/);
});

test('Gnani Batch preserves segment times but marks generated word boundaries as estimated', async () => {
  const requests = [];
  const provider = new GnaniProvider({
    apiKey: 'gnani-test-secret',
    fetchImpl: async (url, options = {}) => {
      const parsed = new URL(String(url));
      requests.push({ url: parsed.toString(), method: options.method || 'GET', headers: options.headers || {}, body: options.body });
      if (parsed.pathname === '/stt/v3/batch/jobs' && options.method === 'POST') {
        return jsonResponse({ job_id: 'job-test-1' });
      }
      if (parsed.pathname === '/stt/v3/batch/jobs/job-test-1/start') {
        return jsonResponse({ success: true });
      }
      if (parsed.pathname === '/stt/v3/batch/jobs/job-test-1') {
        return jsonResponse({ status: 'COMPLETED' });
      }
      if (parsed.pathname === '/stt/v3/batch/jobs/job-test-1/files') {
        assert.equal(parsed.searchParams.get('limit'), '100');
        return jsonResponse({
          data: [{
            original_path: 'audio-000.wav',
            status: 'COMPLETED',
            transcript_url: 'https://signed.gnani.test/transcript.json'
          }]
        });
      }
      if (parsed.hostname === 'signed.gnani.test') {
        return jsonResponse({
          full_transcript: 'నమస్కారం bro',
          segments: [{
            start_time: 1.25,
            end_time: 3.5,
            text: 'నమస్కారం bro',
            speaker_id: 'speaker_1'
          }]
        });
      }
      return jsonResponse({ error: { message: 'Unexpected test request' } }, 404);
    }
  });

  const result = await provider.transcribe(Buffer.from('RIFF....WAVEfmt '), {
    language: 'te',
    scriptMode: 'original',
    model: 'prisma-v3.0',
    durationSec: 35,
    batchPollIntervalMs: 0,
    maxBatchPolls: 2
  });

  assert.equal(result.batch, true);
  assert.equal(result.segments.length, 1);
  assert.equal(result.segments[0].start, 1.25);
  assert.equal(result.segments[0].end, 3.5);
  assert.equal(result.segments[0].speakerId, 'speaker_1');
  assert.equal(result.timing_source, 'estimated');
  assert.ok(result.segments[0].words.every(word => word.timing_source === 'estimated'));
  assert.ok(requests.some(item => item.url.endsWith('/stt/v3/batch/jobs/job-test-1/start')));
  assert.ok(requests.every(item => item.headers['X-API-Key-ID'] !== 'gnani-test-secret' || item.url.includes('api.vachana.ai')));
  assert.ok(requests.some(item => item.url === 'https://signed.gnani.test/transcript.json'));
});

test('Gnani Batch refuses partial results and long Tenglish jobs without overwriting existing captions', async () => {
  let callCount = 0;
  const provider = new GnaniProvider({
    apiKey: 'gnani-test-secret',
    fetchImpl: async (url, options = {}) => {
      callCount += 1;
      const parsed = new URL(String(url));
      if (parsed.pathname === '/stt/v3/batch/jobs' && options.method === 'POST') return jsonResponse({ job_id: 'job-partial' });
      if (parsed.pathname.endsWith('/start')) return jsonResponse({ success: true });
      if (parsed.pathname === '/stt/v3/batch/jobs/job-partial') return jsonResponse({ status: 'PARTIAL_FAILURE' });
      if (parsed.pathname === '/stt/v3/batch/jobs/job-partial/files') {
        return jsonResponse({ data: [{ original_path: 'audio-000.wav', status: 'FAILED', error_message: 'mock failed' }] });
      }
      return jsonResponse({});
    }
  });

  await assert.rejects(
    provider.transcribe(Buffer.from('RIFF....WAVEfmt '), {
      language: 'te',
      scriptMode: 'tenglish',
      durationSec: 35,
      batchPollIntervalMs: 0,
      maxBatchPolls: 1
    }),
    /does not support Tenglish\/transliterate output for long recordings/
  );
  assert.equal(callCount, 0);

  await assert.rejects(
    provider.transcribe(Buffer.from('RIFF....WAVEfmt '), {
      language: 'te',
      scriptMode: 'original',
      durationSec: 35,
      batchPollIntervalMs: 0,
      maxBatchPolls: 1
    }),
    /No partial transcript was applied/
  );
});

test('Gnani WAV chunking respects file limits and advances with a bounded overlap', () => {
  const dataBytes = 6000;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);

  const chunks = splitWavForBatch(wav, 2048);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.buffer.length <= 2048));
  assert.equal(chunks[0].offsetSec, 0);
  assert.ok(chunks[1].offsetSec > chunks[0].offsetSec);
  assert.ok(chunks[1].offsetSec < (chunks[0].buffer.length - 44) / 32000);
  assert.ok(chunks.every(chunk => chunk.buffer.toString('ascii', 0, 4) === 'RIFF'));
});

test('Gnani overlap merge avoids duplicated chunk-boundary phrases', () => {
  assert.equal(
    mergeOverlappingTranscripts(['hello there this is', 'this is Gana captions']),
    'hello there this is Gana captions'
  );
});

test('Studio V2 exposes the provider selector and only sends the chosen model on transcription', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  const backend = fs.readFileSync(path.join(__dirname, '../../backend/src/app.js'), 'utf8');

  assert.match(backend, /ownerAdmin:\s*ownerAdmin/);
  assert.match(backend, /providers: ownerAdmin \? providerRegistry\.listTranscriptionOptions\(\{ planCode \}\) : \[\]/);
  assert.match(backend, /if \(!ownerAdmin && \(rawProviderParam !== 'auto' \|\| rawModelParam\)\)/);
  assert.match(html, /id="transcriptionModelControls" class="hidden/);
  assert.match(html, /controls\.classList\.toggle\('hidden', !transcriptionOwnerAdmin\)/);
  assert.match(html, /transcriptionProviderOptions = transcriptionOwnerAdmin \? payload\.providers : \[\]/);
  assert.match(html, /id="transcriptionProviderSelect"/);
  assert.match(html, /id="transcriptionModelSelect"/);
  assert.ok(html.includes("apiClient.request('/api/transcription-options'"));
  assert.match(html, /payload\.ownerAdmin === true/);
  assert.match(html, /auth: true/);
  assert.ok(html.includes("apiClient.request('/api/transcribe?'"));
  assert.match(html, /transcriptionQuery\.set\('model', selectedModel\)/);
  assert.match(html, /provider: selectedProvider/);
  assert.match(html, /\/api\/drive\/projects\/\$\{encodeURIComponent\(proj\.id\)\}\/assets/);
  assert.doesNotMatch(
    html.match(/async function autoGenerateCaptionsFromVideo\(\)[\s\S]*?document\.getElementById\('btnAutoCaptionsTop'\)/)?.[0] || '',
    /provider=auto/
  );
});
