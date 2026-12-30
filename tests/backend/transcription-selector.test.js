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

test('Every Gana plan uses ElevenLabs Scribe and cannot select or fall back to another ASR provider', async () => {
  const registry = createProviderRegistry({
    providers: {
      groqApiKey:'groq-test',deepgramApiKey:'deepgram-test',cartesiaApiKey:'cartesia-test',
      sarvamApiKey:'sarvam-test',chariotApiKey:'chariot-test',gnaniApiKey:'gnani-test',
      geminiApiKey:'gemini-test',elevenlabsApiKey:'elevenlabs-test'
    },
    maxRetries:0,
    fetchImpl:async()=>jsonResponse({error:'Scribe unavailable'},503)
  });
  for (const planCode of ['free','creator','pro_creator','agency','agency_plus','team','owner_admin']) {
    const options=registry.listTranscriptionOptions({planCode});
    assert.equal(options.length,1);
    assert.equal(options[0].id,'elevenlabs');
    assert.equal(options[0].configured,true);
    assert.equal(options[0].planAllowed,true);
    assert.equal(options[0].defaultModel,'scribe_v1');
    assert.equal(registry.selectForPlan({planCode,requestedProvider:'auto'}).primary.name,'elevenlabs');
    assert.equal(registry.selectForPlan({planCode,requestedProvider:'elevenlabs'}).primary.name,'elevenlabs');
  }
  assert.equal(registry.selectBestForLanguage('te').name,'elevenlabs');
  assert.equal(registry.selectBestForLanguage('en').name,'elevenlabs');
  assert.equal(registry.get('groq').isConfigured(),true);
  assert.throws(()=>registry.selectForPlan({planCode:'free',requestedProvider:'groq'}),ForbiddenError);
  assert.throws(()=>registry.selectForPlan({planCode:'owner_admin',requestedProvider:'chariot'}),ForbiddenError);
  assert.throws(()=>registry.resolveModel('groq','whisper-large-v3'),ForbiddenError);
  assert.throws(()=>registry.resolveModel('elevenlabs','other-model'),ValidationError);
  assert.equal(registry.resolveModel('elevenlabs'),'scribe_v1');
  let calls=0;
  const isolated=createProviderRegistry({
    providers:{elevenlabsApiKey:'el-test',groqApiKey:'g-test',deepgramApiKey:'d-test'},
    maxRetries:0,fetchImpl:async()=>{calls++;return jsonResponse({error:'unavailable'},503);}
  });
  await assert.rejects(isolated.transcribeWithPlanRouting(Buffer.from('audio'),{planCode:'agency',requestedProvider:'auto'}),e=>e instanceof require('../../backend/src/errors/app-errors').ProviderError);
  assert.equal(calls,1,'a failed ElevenLabs call must not trigger another ASR provider');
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

test('Studio V2 fixes Auto Captions to ElevenLabs Scribe and exposes no provider/model selector', () => {
  const fs=require('node:fs'),path=require('node:path');
  const html=fs.readFileSync(path.join(__dirname,'../../studio-v2.html'),'utf8');
  const backend=fs.readFileSync(path.join(__dirname,'../../backend/src/app.js'),'utf8');
  const request=html.match(/async function autoGenerateCaptionsFromVideo\(\)[\s\S]*?document\.getElementById\('btnAutoCaptionsTop'\)/)?.[0]||'';
  assert.match(backend,/providerRegistry\.selectForPlan\(\{ planCode, requestedProvider: rawProviderParam \}\)/);
  assert.match(backend,/providerRegistry\.transcribeWithPlanRouting\(audioBuffer/);
  assert.doesNotMatch(html,/transcriptionProviderSelect|transcriptionModelSelect|transcriptionModelControls|loadTranscriptionProviderOptions/);
  assert.match(html,/Speech recognition[\s\S]*ElevenLabs Scribe/);
  assert.match(request,/Calling ElevenLabs Scribe/);
  assert.match(request,/new URLSearchParams\(\{\s*language: langParam,\s*scriptMode\s*\}\)/);
  assert.doesNotMatch(request,/selectedProvider|selectedModel|transcriptionQuery\.set\('model'/);
  assert.match(request,/proj\.transcriptionProvider = 'elevenlabs'/);
  assert.match(request,/proj\.transcriptionModel = 'scribe_v1'/);
  assert.match(request,/resolvedProvider !== 'elevenlabs' \|\| resolvedModel !== 'scribe_v1'/);
});
