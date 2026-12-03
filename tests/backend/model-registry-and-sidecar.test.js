/**
 * Verification Suite: Model Registry, Python Sidecar Bridge, IndicXlit Separation,
 * Hybrid Semantic Rough Cut Intelligence, and Ephemeral / Authenticated HTTP Endpoints.
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const { ModelRegistry, EXCLUDED_MODELS } = require('../../backend/src/models/model-registry');
const { PythonSidecarClient } = require('../../backend/src/models/python-sidecar-client');
const { IndicXlitAdapter, IndicTrans2Adapter } = require('../../backend/src/roughcut/indic-xlit');
const { analyzeRoughCutIntelligenceHybrid } = require('../../backend/src/roughcut/roughcut-engine');
const { createBackendApp } = require('../../backend/src/app');
const mediaToolsPipeline = require('../../backend/src/media/ffmpeg-pipeline');
const { createPlanCatalog } = require('../../backend/src/billing/plans');
const { EntitlementService } = require('../../backend/src/billing/entitlement-service');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { InMemoryJobQueue } = require('../../backend/src/queue/postgres-queue');

async function withServer(app, fn) {
  const handler = typeof app === 'function' ? app : app.handleRequest;
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    return await fn(baseUrl);
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test('ModelRegistry enforces license exclusions, gated terms, SHA-256 checksum, Range resume & cancel cleanup', async () => {
  const tmpCache = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-mdl-test-'));
  try {
    const samplePayload = Buffer.from('{"config":"gana-valid-manifest"}', 'utf8');
    const validSha = crypto.createHash('sha256').update(samplePayload).digest('hex');

    // 1. Excluded non-commercial S-Lab model returns 403 MODEL_LICENSE_EXCLUDED
    const regBasic = new ModelRegistry({ cacheDir: tmpCache });
    assert.ok(EXCLUDED_MODELS.some(e => e.modelId === 'matanyone-2'));
    assert.throws(() => regBasic.getModelDefinition('matanyone-2'), (err) => {
      assert.equal(err.code, 'MODEL_LICENSE_EXCLUDED');
      assert.equal(err.statusCode, 403);
      return true;
    });

    // 2. Uncached models report DOWNLOAD_REQUIRED / ACCESS_TERMS_REQUIRED honestly (never READY)
    const listed = await regBasic.listModels();
    const indicRec = listed.models.find(m => m.modelId === 'indic-conformer-asr');
    const pyannoteRec = listed.models.find(m => m.modelId === 'pyannote-speaker-diarization-community-1');
    assert.equal(indicRec.status, 'DOWNLOAD_REQUIRED');
    assert.equal(indicRec.ready, false);
    assert.equal(pyannoteRec.status, 'ACCESS_TERMS_REQUIRED');
    assert.equal(pyannoteRec.ready, false);

    // 3. Reject pyannote download if license terms not explicitly accepted
    await assert.rejects(
      () => regBasic.downloadModel('pyannote-speaker-diarization-community-1', { acceptLicenseTerms: false }),
      (err) => err.code === 'ACCESS_TERMS_REQUIRED'
    );

    // 4. Reject checksum mismatch and delete corrupt .part artifact
    let corruptFetchCalls = 0;
    const regChecksumFail = new ModelRegistry({
      cacheDir: tmpCache,
      fetchImpl: async () => {
        corruptFetchCalls++;
        return new Response(Buffer.from('corrupted-bytes'), { status: 200 });
      }
    });
    await assert.rejects(
      () => regChecksumFail.downloadModel('indic-xlit', { expectedSha256: validSha }),
      (err) => err.code === 'CHECKSUM_MISMATCH'
    );
    assert.equal(corruptFetchCalls, 1);
    assert.equal(fs.existsSync(regChecksumFail.getCheckpointPath('indic-xlit')), false);

    // 5. Successful download with Range resume on transient error + SHA-256 verification
    const part1 = samplePayload.subarray(0, 12);
    const part2 = samplePayload.subarray(12);
    let rangeAttempt = 0;
    const regResume = new ModelRegistry({
      cacheDir: tmpCache,
      fetchImpl: async (_url, init) => {
        rangeAttempt++;
        if (rangeAttempt === 1) {
          let pulled = 0;
          const stream = new ReadableStream({
            pull(controller) {
              pulled++;
              if (pulled === 1) controller.enqueue(part1);
              else controller.error(new Error('network reset mid-download'));
            }
          });
          return new Response(stream, { status: 200 });
        }
        assert.equal(init.headers.Range, 'bytes=12-');
        return new Response(part2, { status: 206 });
      }
    });

    const verified = await regResume.downloadModel('indic-xlit', { expectedSha256: validSha });
    assert.equal(verified.status, 'READY');
    assert.equal(verified.ready, true);
    assert.equal(verified.verifiedSha256, validSha);
    assert.equal(rangeAttempt, 2);

    // 6. AbortSignal cancellation deletes temporary .part file cleanly
    const regCancel = new ModelRegistry({
      cacheDir: tmpCache,
      fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const e = new Error('Aborted');
          e.name = 'AbortError';
          reject(e);
        });
      })
    });
    const dlPromise = regCancel.downloadModel('indic-conformer-asr');
    setTimeout(() => regCancel.cancelDownload('indic-conformer-asr'), 25);
    await assert.rejects(() => dlPromise);
    assert.equal(fs.existsSync(`${regCancel.getCheckpointPath('indic-conformer-asr')}.part`), false);
  } finally {
    await fsp.rm(tmpCache, { recursive: true, force: true });
  }
});

test('PythonSidecarClient status check and honest MODEL_NOT_DOWNLOADED when offline/uncached', async () => {
  const sidecar = new PythonSidecarClient();
  const status = await sidecar.getStatus();
  assert.equal(status.success, true);
  assert.equal(typeof status.packages.faster_whisper, 'boolean');

  // Calling transcribe with a bogus tiny WAV and allowDownload=false against an uncached model name
  // must NEVER fabricate fake transcript lines.
  const dummyWav = Buffer.from('RIFF$\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x80>\x00\x00\x00}\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00', 'binary');
  await assert.rejects(
    () => sidecar.transcribeBuffer(dummyWav, { model: 'nonexistent-local-checkpoint-xyz', allowDownload: false }),
    (err) => err.code === 'MODEL_NOT_DOWNLOADED' || err.code === 'TRANSCRIPTION_UNAVAILABLE' || err.code === 'DEPENDENCY_MISSING'
  );
});

test('IndicXlitAdapter transliterates without translating & IndicTrans2 stays strictly separate', async () => {
  const xlit = new IndicXlitAdapter();
  const toLatin = xlit.transliterateText('నమస్కారం గణ, andarki welcome!', { targetScript: 'tenglish', language: 'te' });
  assert.equal(toLatin.operation, 'transliteration');
  assert.equal(toLatin.neverTranslated, true);
  assert.match(toLatin.outputText, /namaskaram/i);
  assert.match(toLatin.outputText, /Gana/);
  assert.match(toLatin.outputText, /welcome!/);

  const toNative = xlit.transliterateText('namaskaram andarki!', { targetScript: 'native', language: 'te' });
  assert.match(toNative.outputText, /నమస్కారం/);
  assert.match(toNative.outputText, /అందరికీ!/);

  const reg = new ModelRegistry({ cacheDir: path.join(os.tmpdir(), `gana-xlit-${Date.now()}`) });
  const trans2 = new IndicTrans2Adapter({ modelRegistry: reg });
  await assert.rejects(
    () => trans2.translateExplicit([{ text: 'నమస్కారం' }]),
    (err) => err.code === 'MODEL_NOT_DOWNLOADED'
  );
});

test('analyzeRoughCutIntelligenceHybrid falls back gracefully when model uncached and uses embeddingMatrix when present', async () => {
  const transcript = {
    words: [
      { text: 'First', startSec: 0.1, endSec: 0.4 },
      { text: 'explain', startSec: 0.4, endSec: 0.8 },
      { text: 'video', startSec: 0.8, endSec: 1.2 },
      { text: 'workflows.', startSec: 1.2, endSec: 1.7 },
      { text: 'Now', startSec: 3.0, endSec: 3.3 },
      { text: 'watch', startSec: 3.3, endSec: 3.7 },
      { text: 'different', startSec: 3.7, endSec: 4.1 },
      { text: 'topic.', startSec: 4.1, endSec: 4.5 },
      { text: 'Summary', startSec: 6.0, endSec: 6.5 },
      { text: 'of', startSec: 6.5, endSec: 6.7 },
      { text: 'video', startSec: 6.7, endSec: 7.0 },
      { text: 'flows.', startSec: 7.0, endSec: 7.6 }
    ]
  };

  // Graceful fallback with uncached/throwing sidecar
  const fakeUncachedSidecar = {
    async computeSimilarityMatrix() {
      const err = new Error('Uncached');
      err.code = 'MODEL_NOT_DOWNLOADED';
      throw err;
    }
  };
  const fallbackOut = await analyzeRoughCutIntelligenceHybrid({
    transcript,
    sourceDurationSec: 8,
    sidecarClient: fakeUncachedSidecar
  });
  assert.equal(fallbackOut.embeddingModelStatus, 'lexical_fallback_model_uncached');

  // With sidecar semantic embedding matrix highlighting sentence 0 <-> 2
  const mockHybridSidecar = {
    async computeSimilarityMatrix() {
      return {
        success: true,
        model: 'Horizon-Labs/multilingual-embedding-small',
        similarityMatrix: [
          [1.0, 0.2, 0.91],
          [0.2, 1.0, 0.15],
          [0.91, 0.15, 1.0]
        ]
      };
    }
  };
  const hybridOut = await analyzeRoughCutIntelligenceHybrid({
    transcript,
    sourceDurationSec: 8,
    sidecarClient: mockHybridSidecar
  });
  assert.equal(hybridOut.embeddingModelStatus, 'hybrid:Horizon-Labs/multilingual-embedding-small');
  const semSug = hybridOut.suggestions.filter(s => s.analysisType === 'semantic_repetition');
  assert.ok(semSug.length >= 1, 'Expected hybrid embedding similarity to trigger semantic_repetition review suggestion');
});

test('HTTP routes: /api/models/registry, fail-closed auth check on ephemeral routes, and real FFmpeg /api/rough-cut/render-ephemeral', async () => {
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-http-ephem-'));
  const prevTmp = process.env.GANA_TEMP_DIR;
  process.env.GANA_TEMP_DIR = tmpDir;
  try {
    const mediaTools = mediaToolsPipeline;
    const sharedDeps = {
      projectRepo: { listByUser: async () => [] },
      queue: new InMemoryJobQueue(),
      providerRegistry: createProviderRegistry({}),
      planCatalog: createPlanCatalog(),
      entitlementService: new EntitlementService(),
      modelRegistry: new ModelRegistry({ cacheDir: path.join(tmpDir, 'mdl-cache') }),
      sidecarClient: new PythonSidecarClient(),
      mediaTools
    };

    // 1. Fail-closed check: when Supabase auth IS configured, ephemeral routes MUST reject unauthenticated requests with 401
    const securedApp = createBackendApp({
      ...sharedDeps,
      config: { storageMode: 'local-first', supabase: { url: 'https://proj.supabase.co', jwtSecret: 'secret' } }
    });
    await withServer(securedApp, async (baseUrl) => {
      const r1 = await fetch(`${baseUrl}/api/rough-cut/indic-xlit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'నమస్కారం', targetScript: 'tenglish' })
      });
      assert.equal(r1.status, 401);
    });

    // 2. Local deferred-auth mode: public registry + capabilities + indic-xlit + real FFmpeg render-ephemeral MP4
    const localApp = createBackendApp({
      ...sharedDeps,
      config: { storageMode: 'local-first', supabase: { url: '', jwtSecret: '' } }
    });
    await withServer(localApp, async (baseUrl) => {
      const regRes = await fetch(`${baseUrl}/api/models/registry`);
      assert.equal(regRes.status, 200);
      const regJson = await regRes.json();
      assert.equal(regJson.success, true);
      assert.ok(Array.isArray(regJson.models) && regJson.models.length >= 6);
      assert.ok(regJson.excludedModels.some(e => e.modelId === 'matanyone-2'));

      const capRes = await fetch(`${baseUrl}/api/rough-cut/capabilities`);
      assert.equal(capRes.status, 200);
      const capJson = await capRes.json();
      assert.ok(capJson.transcription['faster-whisper']);
      assert.ok(capJson.transcription['indic-conformer']);

      const xlitRes = await fetch(`${baseUrl}/api/rough-cut/indic-xlit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'నమస్కారం గణ', targetScript: 'tenglish' })
      });
      assert.equal(xlitRes.status, 200);
      const xlitJson = await xlitRes.json();
      assert.equal(xlitJson.neverTranslated, true);
      assert.match(xlitJson.outputText, /namaskaram/i);

      // Generate real 2-second synthetic MP4 fixture with ffmpeg for real render-ephemeral verification
      const fixtureMp4 = path.join(tmpDir, 'src.mp4');
      const gen = spawnSync('ffmpeg', [
        '-y', '-f', 'lavfi', '-i', 'testsrc=duration=2.0:size=320x180:rate=15',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.0',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', fixtureMp4
      ]);
      assert.equal(gen.status, 0, `ffmpeg fixture generation failed: ${gen.stderr?.toString()}`);
      const srcBase64 = (await fsp.readFile(fixtureMp4)).toString('base64');

      // Security rejection of arbitrary path
      const badRender = await fetch(`${baseUrl}/api/rough-cut/render-ephemeral`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath: '/etc/passwd' })
      });
      assert.equal(badRender.status, 400);

      // Real multi-track MP4 render (trim 0.2s..1.4s -> expected ~1.2s)
      const renderRes = await fetch(`${baseUrl}/api/rough-cut/render-ephemeral`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          compositingPlan: {
            durationSec: 1.2,
            videoLayers: [{
              clipId: 'c1',
              trackId: 'V1',
              assetId: 'primary_1',
              sourceInSec: 0.2,
              sourceOutSec: 1.4,
              timelineStartSec: 0,
              durationSec: 1.2,
              overlayMode: 'base',
              transform: { scale: 1.1, x: 0, y: 0, opacity: 1 }
            }],
            audioSegments: [{
              clipId: 'a1',
              trackId: 'A1',
              assetId: 'primary_1',
              sourceInSec: 0.2,
              sourceOutSec: 1.4,
              timelineStartSec: 0,
              durationSec: 1.2,
              muted: false,
              volume: 1.0
            }]
          },
          assets: [{ assetId: 'primary_1', mimeType: 'video/mp4', dataBase64: srcBase64 }]
        })
      });
      assert.equal(renderRes.status, 200);
      assert.equal(renderRes.headers.get('content-type'), 'video/mp4');
      const renderedBuf = Buffer.from(await renderRes.arrayBuffer());
      assert.ok(renderedBuf.length > 1000, 'Rendered MP4 buffer should be non-empty');

      const probed = await mediaTools.probeMedia(renderedBuf);
      assert.ok(probed.durationSec >= 0.9 && probed.durationSec <= 1.5, `Expected trimmed MP4 ~1.2s, got ${probed.durationSec}s`);
    });
  } finally {
    if (prevTmp === undefined) delete process.env.GANA_TEMP_DIR;
    else process.env.GANA_TEMP_DIR = prevTmp;
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
});
