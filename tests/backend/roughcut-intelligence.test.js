/**
 * Comprehensive Automated Tests — AI Rough Cut Intelligence & Real FFmpeg MP4 Rendering
 *
 * Covers every required behavior deterministically (zero live paid AI calls):
 *   1. Repeated takes (exact + near-exact immediate & adjacent retakes + Best Take recommendation)
 *   2. Semantic repetition with distinct wording -> review_duplicate (never auto-cut) + summary recaps preserved
 *   3. False starts & self-corrections ("First, open the... actually, go to Settings.") + short valid answers preserved
 *   4. Accidental repeated words ("the the") while preserving emphasis ("no no no", "very very")
 *   5. Context-aware fillers ("I really like how...", "looks like rain" preserved; disfluent "like" & "um"/"uh" flagged)
 *   6. Multi-speaker diarization respect (different speakers do not collapse into retakes or stutters)
 *   7. Multilingual & mixed Telugu + Tenglish + English scripts (Unicode safety)
 *   8. Speech-aware pauses preserving natural breath (<0.8s) and dramatic pauses
 *   9. Malformed word timestamps & <50ms boundary cutQualityWarning checks
 *  10. Overlapping suggestions, Undo/Redo stack, Bulk Category Review, and OTIO export
 *  11. Caption coordinate remapping & non-mutating promotion to Caption Studio
 *  12. Provider-independent TranscriptPipeline (explicit 501 TRANSCRIPTION_UNAVAILABLE + SHA-256 cache + invalidation + whisper.cpp parser)
 *  13. Real End-to-End FFmpeg Scene Detection & Playable MP4 Rendering over HTTP (/api/rough-cut/:id/render) + ffprobe validation + temp cleanup + AbortSignal
 */

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { execFile } = require('node:child_process');

const { analyzeRoughCutIntelligence } = require('../../backend/src/roughcut/roughcut-engine');
const {
  checkCutBoundaryQuality,
  computeKeepRanges,
  remapCaptionsToEditedTimeline
} = require('../../backend/src/roughcut/suggestion-schema');
const {
  TranscriptPipeline,
  parseWhisperCppJson
} = require('../../backend/src/roughcut/transcript-pipeline');
const { createProviderRegistry } = require('../../backend/src/providers/provider-registry');
const { RoughCutStudioService, CaptionStudioService, NleBridgeService } = require('../../backend/src/workflows/workflows');
const { InMemoryProjectRepository } = require('../../backend/src/repositories/project-repository');
const { InMemoryJobQueue } = require('../../backend/src/queue/postgres-queue');
const mediaTools = require('../../backend/src/media/ffmpeg-pipeline');
const { createBackendApp } = require('../../backend/src/app');

function makeWordsFromUtterances(utterances) {
  const words = [];
  for (const u of utterances) {
    const tokens = String(u.text).trim().split(/\s+/).filter(Boolean);
    const step = (u.endSec - u.startSec) / Math.max(1, tokens.length);
    tokens.forEach((tok, idx) => {
      words.push({
        wordId: `w_${words.length + 1}`,
        text: tok,
        startSec: Number((u.startSec + idx * step).toFixed(3)),
        endSec: Number((u.startSec + (idx + 1) * step).toFixed(3)),
        confidence: u.confidence ?? 0.92,
        speakerId: u.speakerId || 'speaker_1'
      });
    });
  }
  return { words, durationSec: utterances.reduce((m, u) => Math.max(m, u.endSec), 0) };
}

function makeFakeAuth(defaultUserId = 'user-rc-1') {
  return {
    async authenticateRequest(req) {
      const uid = req.headers['x-test-user'] || defaultUserId;
      return { id: uid, email: `${uid}@gana.studio`, role: 'authenticated' };
    },
    async optionalAuth(req) {
      const uid = req.headers['x-test-user'] || defaultUserId;
      return { id: uid, email: `${uid}@gana.studio`, role: 'authenticated' };
    }
  };
}

function startTestServer(app) {
  const server = http.createServer(app.handleRequest);
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise(res => server.close(res))
      });
    });
  });
}

async function generateSyntheticMp4WithSceneAndTone(durationSec = 6) {
  const bins = mediaTools.detectBinaries();
  const outPath = path.join(os.tmpdir(), `gana-test-src-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.mp4`);
  // Switch color from blue (0..2s) to red (2..4s) to green (4..6s) via format/geq/lut or overlay, simple color= + testsrc switch
  const filter = [
    `color=c=black:s=320x240:r=24:d=2[v0]`,
    `color=c=white:s=320x240:r=24:d=2[v1]`,
    `color=c=black:s=320x240:r=24:d=${Math.max(1, durationSec - 4)}[v2]`,
    `[v0][v1][v2]concat=n=3:v=1:a=0[vout]`,
    `sine=frequency=440:sample_rate=48000:duration=2[a0]`,
    `sine=frequency=880:sample_rate=48000:duration=2[a1]`,
    `sine=frequency=523:sample_rate=48000:duration=${Math.max(1, durationSec - 4)}[a2]`,
    `[a0][a1][a2]concat=n=3:v=0:a=1[aout]`
  ].join(';');

  const args = [
    '-y',
    '-filter_complex', filter,
    '-map', '[vout]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-ar', '48000',
    outPath
  ];

  await new Promise((resolve, reject) => {
    execFile(bins.ffmpeg, args, { timeout: 30000 }, (err, _stdout, stderr) => {
      if (err) return reject(new Error(`FFmpeg test fixture failed: ${stderr || err.message}`));
      resolve();
    });
  });

  try {
    return await fsp.readFile(outPath);
  } finally {
    await fsp.rm(outPath, { force: true }).catch(() => {});
  }
}

// ─── TEST 1: Repeated Takes + Best Take Recommendation ────────────────────────

test('RoughCut Intelligence: detects exact/near-exact repeated takes and recommends strongest take', () => {
  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 2.2, text: 'Today I will explain how to export.' },
    { startSec: 3.0, endSec: 5.5, text: 'Today I will explain how to export videos fast and cleanly.' },
    { startSec: 6.5, endSec: 9.0, text: 'Now let us check the project panel.' }
  ]);

  const result = analyzeRoughCutIntelligence({
    projectId: 'rc_1',
    transcript,
    sourceDurationSec: 9.5
  });

  const retakes = result.suggestions.filter(s => s.analysisType === 'repeated_take');
  const bestTakes = result.suggestions.filter(s => s.analysisType === 'best_take');
  assert.ok(retakes.length >= 1, 'Expected superseded repeated take suggestion');
  assert.strictEqual(retakes[0].suggestedAction, 'cut');
  assert.ok(retakes[0].sourceStartSec <= 0.2 && retakes[0].sourceEndSec >= 2.0);
  assert.ok(bestTakes.length >= 1, 'Expected best_take recommendation');
  assert.strictEqual(bestTakes[0].suggestedAction, 'keep_best_take');
  assert.ok(bestTakes[0].originalText.includes('fast and cleanly'));
});

// ─── TEST 2: Semantic Repetition (Review-Only) + Preserved Recap ─────────────

test('RoughCut Intelligence: flags semantic repetition as review_duplicate (never auto-cut) and preserves summary recaps', () => {
  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 3.0, text: 'Open the settings page and select the export option.' },
    { startSec: 3.5, endSec: 6.0, text: 'Next check your audio waveform carefully.' },
    { startSec: 6.5, endSec: 9.5, text: 'Go to settings, then choose export.' },
    { startSec: 10.0, endSec: 13.0, text: 'In summary, open the settings page and choose export.' }
  ]);

  const result = analyzeRoughCutIntelligence({
    projectId: 'rc_sem',
    transcript,
    sourceDurationSec: 13.5
  });

  const semSuggestions = result.suggestions.filter(s => s.analysisType === 'semantic_repetition');
  assert.strictEqual(semSuggestions.length, 1, 'Expected only non-recap duplicate flagged');
  assert.strictEqual(semSuggestions[0].suggestedAction, 'review_duplicate');
  assert.strictEqual(semSuggestions[0].reviewStatus, 'pending');
  assert.ok(semSuggestions[0].originalText.includes('Go to settings'));

  // Never auto-cut semantic_repetition even before manual review
  const keepRanges = computeKeepRanges(13.5, result.suggestions);
  assert.strictEqual(keepRanges.length, 1);
  assert.strictEqual(keepRanges[0].durationSec, 13.5);
});

// ─── TEST 3: False Starts & Self-Corrections + Short Valid Answers ──────────

test('RoughCut Intelligence: detects false start and preserves valid short standalone answers', () => {
  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 4.5, text: 'First, open the… actually, go to Settings.' },
    { startSec: 5.0, endSec: 5.8, text: 'Yes.' },
    { startSec: 6.2, endSec: 7.0, text: 'Exactly.' }
  ]);

  const result = analyzeRoughCutIntelligence({
    projectId: 'rc_fs',
    transcript,
    sourceDurationSec: 7.5
  });

  const falseStarts = result.suggestions.filter(s => s.analysisType === 'false_start');
  assert.strictEqual(falseStarts.length, 1);
  assert.strictEqual(falseStarts[0].suggestedAction, 'cut');
  assert.ok(falseStarts[0].originalText.toLowerCase().includes('first'));
  assert.ok(falseStarts[0].proposedReplacement.toLowerCase().includes('go to settings'));
  assert.strictEqual(
    result.suggestions.some(s => /yes|exactly/i.test(s.originalText) && s.suggestedAction === 'cut'),
    false,
    'Short valid replies Yes/Exactly must never be cut'
  );
});

// ─── TEST 4 & 5: Stutters & Context-Dependent Fillers ───────────────────────

test('RoughCut Intelligence: cuts stutters & vocal fillers while preserving meaningful "like" and deliberate emphasis', () => {
  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 2.8, text: 'Um, open the the project panel.' },
    { startSec: 3.2, endSec: 5.6, text: 'I really like how this looks like rain.' },
    { startSec: 6.0, endSec: 9.0, text: 'And then, like, we export it, uh, now.' },
    { startSec: 9.4, endSec: 11.2, text: 'No no no it is very very clean.' }
  ]);

  const result = analyzeRoughCutIntelligence({
    projectId: 'rc_fil',
    transcript,
    sourceDurationSec: 11.5
  });

  const fillers = result.suggestions.filter(s => s.analysisType === 'filler_disfluency');
  const texts = fillers.map(f => f.originalText.toLowerCase());

  assert.ok(texts.some(t => t.includes('um')), 'Um flagged');
  assert.ok(texts.some(t => t.includes('uh')), 'Uh flagged');
  assert.ok(texts.some(t => t === 'the' || t.includes('the the')), 'Accidental stutter "the" flagged');
  assert.ok(texts.some(t => t.includes('like,')), 'Disfluent ", like," flagged');

  // Meaningful "really like", "looks like", "no no no", "very very" must NOT be flagged
  const cutRanges = fillers.map(f => `${f.sourceStartSec}-${f.sourceEndSec}:${f.originalText}`);
  assert.strictEqual(
    fillers.some(f => f.sourceStartSec >= 3.2 && f.sourceEndSec <= 5.6),
    false,
    `Expected meaningful "like" preserved, got cuts inside 3.2..5.6: ${JSON.stringify(cutRanges)}`
  );
  assert.strictEqual(
    fillers.some(f => /no|very/i.test(f.originalText)),
    false,
    'Deliberate rhetorical repetition "no no" / "very very" must be preserved'
  );
});

// ─── TEST 6 & 7: Multi-Speaker Respect + Telugu / Tenglish Script ───────────

test('RoughCut Intelligence: respects speaker boundaries and handles Telugu/Tenglish mixed transcripts', () => {
  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 2.0, speakerId: 'speaker_A', text: 'నమస్కారం ఈరోజు మనం క్యాప్షన్స్ గురించి చూద్దాం.' },
    { startSec: 2.1, endSec: 4.1, speakerId: 'speaker_B', text: 'నమస్కారం ఈరోజు మనం క్యాప్షన్స్ గురించి చూద్దాం.' },
    { startSec: 4.5, endSec: 6.5, speakerId: 'speaker_A', text: 'First Gana app లో upload చెయ్యండి.' },
    { startSec: 7.0, endSec: 9.0, speakerId: 'speaker_A', text: 'First Gana app లో upload చెయ్యండి and export.' }
  ]);

  const result = analyzeRoughCutIntelligence({
    projectId: 'rc_multi',
    transcript,
    sourceDurationSec: 9.5
  });

  // Speaker A (0..2s) and Speaker B (2.1..4.1s) are different speakers -> must NOT collapse into repeated_take cut
  const speakerAFirstTakeCut = result.suggestions.some(
    s => s.analysisType === 'repeated_take' && s.sourceStartSec < 2.0
  );
  assert.strictEqual(speakerAFirstTakeCut, false, 'Different speakers repeating a greeting must not be merged as retakes');

  // Same speaker A retaking 4.5..6.5 vs 7.0..9.0 in Tenglish DOES get detected cleanly with intact Telugu characters
  const sameSpeakerRetake = result.suggestions.find(
    s => s.analysisType === 'repeated_take' && s.sourceStartSec >= 4.2 && s.sourceEndSec <= 6.6
  );
  assert.ok(sameSpeakerRetake, 'Same speaker Tenglish retake should be detected');
  assert.ok(sameSpeakerRetake.originalText.includes('లో'), 'Telugu glyphs preserved without corruption');
});

// ─── TEST 8 & 9: Speech-Aware Pauses + Boundary Warnings ────────────────────

test('RoughCut Intelligence: preserves natural pauses (<0.8s) and emits cutQualityWarning for tight/malformed boundaries', () => {
  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 1.0, text: 'Hello creators' },
    { startSec: 1.5, endSec: 2.5, text: 'dramatic pause before main tip' }, // 0.5s gap -> natural, preserve
    { startSec: 4.8, endSec: 6.0, text: 'after long silence' } // 2.3s gap -> long_pause with breath padding
  ]);

  const result = analyzeRoughCutIntelligence({
    projectId: 'rc_pause',
    transcript,
    silenceRanges: [{ startSec: 1.0, endSec: 1.5 }, { startSec: 2.5, endSec: 4.8 }],
    sourceDurationSec: 6.5
  });

  const pauses = result.suggestions.filter(s => s.analysisType === 'long_pause');
  assert.strictEqual(pauses.length, 1, 'Only the 2.3s pause should be proposed, never the 0.5s breathing gap');
  assert.ok(pauses[0].sourceStartSec >= 2.7, 'Leading speech breath padding applied');
  assert.ok(pauses[0].sourceEndSec <= 4.6, 'Trailing speech breath padding applied');

  // Direct boundary check: mid-word & malformed timestamps & <50ms tight edge
  const malformedAndTight = [
    { wordId: 'bad', text: 'glitched', startSec: 2.0, endSec: 1.5 },
    { wordId: 'adj', text: 'word', startSec: 4.98, endSec: 5.5 }
  ];
  const warnings = checkCutBoundaryQuality(3.0, 4.97, malformedAndTight);
  assert.ok(warnings.some(w => w.type === 'invalid_word_timestamp'));
  assert.ok(warnings.some(w => w.type === 'tight_speech_margin'));
});

// ─── TEST 10 & 11: Service Undo/Redo, Bulk Review, OTIO & Caption Remap ───────

test('RoughCutStudioService: handles bulk review, undo/redo, OTIO export, and caption coordinate remapping on promotion', async () => {
  const repo = new InMemoryProjectRepository();
  const roughService = new RoughCutStudioService({ projectRepo: repo });
  const proj = await roughService.createRoughCutProject('user-1', {
    title: 'Tutorial Episode 1',
    sourceDurationSec: 12.0
  });

  const transcript = makeWordsFromUtterances([
    { startSec: 0.0, endSec: 1.8, text: 'Um, welcome creators.' },
    { startSec: 2.0, endSec: 4.0, text: 'Uh, here is step one.' },
    { startSec: 7.0, endSec: 10.5, text: 'Now export your captions cleanly.' }
  ]);
  await roughService.analyzeTranscriptIntelligence('user-1', proj.id, {
    transcript,
    silenceRanges: [{ startSec: 4.0, endSec: 7.0 }]
  });

  // Bulk accept all fillers
  const bulkRes = await roughService.bulkReviewByCategory('user-1', proj.id, {
    analysisType: 'filler_disfluency',
    reviewStatus: 'accepted'
  });
  assert.ok(bulkRes.updatedCount >= 2);
  assert.ok(bulkRes.editedDurationSec < 12.0);

  // Undo bulk review -> back to original duration
  const undoRes = await roughService.undo('user-1', proj.id);
  assert.strictEqual(undoRes.undone, true);
  assert.strictEqual(undoRes.editedDurationSec, 12.0);

  // Redo -> fillers re-accepted
  const redoRes = await roughService.redo('user-1', proj.id);
  assert.strictEqual(redoRes.redone, true);
  assert.ok(redoRes.editedDurationSec < 12.0);

  // Also accept pause suggestion (4.0..7.0 padded ~ 4.25..6.75)
  const pauseSug = (await roughService.getOwnedProject('user-1', proj.id)).suggestions.find(s => s.analysisType === 'long_pause');
  await roughService.reviewSuggestion('user-1', proj.id, pauseSug.suggestionId, { reviewStatus: 'accepted' });

  const plan = await roughService.getTimelinePlan('user-1', proj.id, {
    sourceCaptions: [
      { id: 'c1', startSec: 7.0, endSec: 10.5, text: 'Now export your captions cleanly.' }
    ]
  });

  assert.strictEqual(plan.otioTimeline.OTIO_SCHEMA, 'Timeline.1');
  assert.ok(plan.keepRanges.length >= 2);
  assert.strictEqual(plan.remappedCaptions.length, 1);
  assert.ok(plan.remappedCaptions[0].startSec < 7.0, 'Later caption shifted earlier after cutting silence & fillers');

  const promoted = await roughService.promoteToCaptionStudioProject('user-1', proj.id, {
    sourceCaptions: [{ id: 'c1', startSec: 7.0, endSec: 10.5, text: 'Now export your captions cleanly.' }]
  });
  assert.strictEqual(promoted.promoted, true);
  assert.strictEqual(promoted.captionProject.editorState.workflowType, 'caption_studio');
  assert.ok(promoted.remappedCaptions[0].startSec < 7.0);
});

// ─── TEST 12: Provider-Independent TranscriptPipeline (Honest 501 + Cache) ───

test('TranscriptPipeline: requires ElevenLabs Scribe, rejects alternate providers, caches by SHA-256, and preserves whisper.cpp parser utilities', async () => {
  const emptyRegistry = createProviderRegistry({ providers: {} });
  const pipeline = new TranscriptPipeline({ providerRegistry: emptyRegistry, env: {} });

  const caps = pipeline.getCapabilities();
  assert.deepEqual(Object.keys(caps), ['elevenlabs']);
  assert.equal(caps.elevenlabs.model, 'scribe_v1');
  assert.equal(caps.elevenlabs.available, false);
  assert.equal(caps['whisper-cpp'], undefined);
  assert.equal(caps.groq, undefined);

  await assert.rejects(
    () => pipeline.transcribeBuffer(Buffer.from('fake-wav'), { provider: 'whisper-cpp' }),
    err => err.code === 'FORBIDDEN' && err.statusCode === 403
  );
  await assert.rejects(
    () => pipeline.transcribeBuffer(Buffer.from('fake-wav'), { provider: 'gemini' }),
    err => err.code === 'FORBIDDEN' && err.statusCode === 403
  );
  await assert.rejects(
    () => pipeline.transcribeBuffer(Buffer.from('fake-wav')),
    err => err.code === 'TRANSCRIPTION_UNAVAILABLE' && err.statusCode === 501
  );

  // The pure parser remains available for reading legacy diagnostic output;
  // it is not an active customer-facing transcription route.
  const parsed = parseWhisperCppJson({
    result: { language: 'en' },
    transcription: [{
      tokens: [
        { text: '[_BEG_]', offsets: { from: 0, to: 0 } },
        { text: 'Hello', offsets: { from: 100, to: 450 }, p: 0.98 },
        { text: 'world', offsets: { from: 500, to: 900 }, p: 0.95 }
      ]
    }]
  });
  assert.equal(parsed.words.length, 2);
  assert.equal(parsed.words[0].startSec, 0.1);
  assert.equal(parsed.words[1].endSec, 0.9);

  let calls = 0;
  const mockRegistry = {
    get(name) {
      assert.equal(name, 'elevenlabs');
      return {
        isConfigured: () => true,
        async transcribe(_audio, options) {
          assert.equal(options.model, 'scribe_v1');
          calls += 1;
          return {
            provider: 'elevenlabs',
            model: 'scribe_v1',
            language: 'en',
            words: [{ text: `take_${calls}`, startSec: 0, endSec: 0.5, timingSource: 'asr_word' }]
          };
        }
      };
    },
    resolveModel(name, model) {
      assert.equal(name, 'elevenlabs');
      return model || 'scribe_v1';
    }
  };
  const cachedPipe = new TranscriptPipeline({ providerRegistry: mockRegistry, env: {} });
  const bufA = Buffer.from('audio-content-v1');
  const first = await cachedPipe.transcribeBuffer(bufA, { mediaAssetId: 'asset-1', language: 'en' });
  const second = await cachedPipe.transcribeBuffer(bufA, { mediaAssetId: 'asset-1', language: 'en' });
  assert.equal(calls, 1, 'Identical audio SHA-256 must hit cache');
  assert.equal(first.provider, 'elevenlabs');
  assert.equal(first.model, 'scribe_v1');
  assert.equal(first.transcriptId, second.transcriptId);

  await cachedPipe.transcribeBuffer(Buffer.from('audio-content-v2'), { mediaAssetId: 'asset-1', language: 'en' });
  assert.equal(calls, 2, 'A changed audio SHA-256 must invalidate the cached transcript');
});

test('End-to-End FFmpeg MP4 Render: detects scene changes, renders trimmed playable MP4 via HTTP API, validates via ffprobe, cleans temp files & handles AbortSignal', async () => {
  // Isolate scratch directory for parallel test worker safety against os.tmpdir()/gana-captions
  const prevTmpEnv = process.env.GANA_TEMP_DIR;
  const isolatedTmpDir = path.join(os.tmpdir(), `gana-captions-rc-e2e-${process.pid}`);
  process.env.GANA_TEMP_DIR = isolatedTmpDir;

  const sourceMp4Buffer = await generateSyntheticMp4WithSceneAndTone(6);
  const srcProbe = await mediaTools.probeMedia(sourceMp4Buffer);
  assert.strictEqual(srcProbe.hasVideo, true);
  assert.strictEqual(srcProbe.hasAudio, true);
  assert.ok(srcProbe.durationSec >= 5.5 && srcProbe.durationSec <= 6.5);

  // Verify scene detection finds color changes at ~2s and ~4s
  const scenes = await mediaTools.detectSceneChanges(sourceMp4Buffer, { sceneThreshold: 0.25 });
  assert.ok(scenes.length >= 2, `Expected >=2 visual scene changes across 3 colors, got: ${JSON.stringify(scenes)}`);

  // Setup real backend app with owned R2 asset containing the MP4
  const repo = new InMemoryProjectRepository();
  const objectKey = 'users/user-rc-1/uploads/raw_take.mp4';

  const mockR2Storage = {
    async getObject(arg) {
      const key = typeof arg === 'string' ? arg : arg?.key;
      if (key !== objectKey) throw new Error(`Missing mock object ${key}`);
      return sourceMp4Buffer;
    }
  };

  const roughCutService = new RoughCutStudioService({
    projectRepo: repo,
    storage: mockR2Storage,
    mediaTools
  });

  const app = createBackendApp({
    env: {
      nodeEnv: 'test',
      corsAllowedOrigins: ['https://studio.ganacaptions.com'],
      rateLimitMaxRequests: 100
    },
    authMiddleware: makeFakeAuth('user-rc-1'),
    projectRepo: repo,
    captionService: new CaptionStudioService({ projectRepo: repo }),
    roughCutService,
    jobQueue: new InMemoryJobQueue(),
    storage: mockR2Storage,
    mediaTools,
    providerRegistry: createProviderRegistry({ env: {} })
  });

  const { baseUrl, close } = await startTestServer(app);
  try {
    // 1. Check honest capabilities endpoint
    const capsRes = await fetch(`${baseUrl}/api/rough-cut/capabilities`, {
      headers: { Authorization: 'Bearer fake', 'x-test-user': 'user-rc-1' }
    });
    assert.strictEqual(capsRes.status, 200);
    const capsJson = await capsRes.json();
    assert.strictEqual(capsJson.success, true);

    // 2. Create project first, then attach owned R2 asset & analyze transcript
    const createRes = await fetch(`${baseUrl}/api/rough-cut/projects`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake', 'Content-Type': 'application/json', 'x-test-user': 'user-rc-1' },
      body: JSON.stringify({ title: 'E2E MP4 Render Test', sourceDurationSec: srcProbe.durationSec })
    });
    assert.strictEqual(createRes.status, 201);
    const { project } = await createRes.json();

    const storedAsset = await repo.registerMediaAsset('user-rc-1', {
      projectId: project.id,
      storageProvider: 'r2',
      r2ObjectKey: objectKey,
      mimeType: 'video/mp4',
      sizeBytes: sourceMp4Buffer.length
    });

    const transcript = makeWordsFromUtterances([
      { startSec: 0.2, endSec: 1.8, text: 'Today I explain rough cuts cleanly.' },
      { startSec: 2.1, endSec: 3.9, text: 'Today I explain rough cuts cleanly.' },
      { startSec: 4.2, endSec: 5.8, text: 'Now let us render the final MP4.' }
    ]);

    const analyzeRes = await fetch(`${baseUrl}/api/rough-cut/analyze-intelligence`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake', 'Content-Type': 'application/json', 'x-test-user': 'user-rc-1' },
      body: JSON.stringify({
        roughCutId: project.id,
        transcript,
        sceneChanges: scenes
      })
    });
    assert.strictEqual(analyzeRes.status, 200);
    const analyzeData = await analyzeRes.json();
    const retakeSug = analyzeData.project.suggestions.find(s => s.analysisType === 'repeated_take');
    assert.ok(retakeSug, 'Expected repeated_take suggestion in HTTP analyze-intelligence');

    // Accept the repeated-take cut (~1.6..1.9s long) via HTTP
    const reviewRes = await fetch(`${baseUrl}/api/rough-cut/${project.id}/suggestions/${retakeSug.suggestionId}/review`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake', 'Content-Type': 'application/json', 'x-test-user': 'user-rc-1' },
      body: JSON.stringify({ reviewStatus: 'accepted' })
    });
    assert.strictEqual(reviewRes.status, 200);

    // Trigger real FFmpeg MP4 render over HTTP
    const renderRes = await fetch(`${baseUrl}/api/rough-cut/${project.id}/render`, {
      method: 'POST',
      headers: { Authorization: 'Bearer fake', 'Content-Type': 'application/json', 'x-test-user': 'user-rc-1' },
      body: JSON.stringify({ assetId: storedAsset.id })
    });
    assert.strictEqual(renderRes.status, 200);
    assert.strictEqual(renderRes.headers.get('content-type'), 'video/mp4');

    const renderedBytes = Buffer.from(await renderRes.arrayBuffer());
    assert.ok(renderedBytes.length > 2000, 'Rendered MP4 should contain real video/audio frames');

    // Probe rendered MP4 with real ffprobe to verify trimmed duration & intact A/V streams
    const outProbe = await mediaTools.probeMedia(renderedBytes);
    assert.strictEqual(outProbe.hasVideo, true);
    assert.strictEqual(outProbe.hasAudio, true);
    assert.ok(outProbe.durationSec < srcProbe.durationSec - 1.0, `Expected trimmed duration < ${srcProbe.durationSec - 1.0}s, got ${outProbe.durationSec}s`);

    // Verify zero lingering temporary render/stage/input files in isolated temp directory
    const isLeak = (f) => f.startsWith('roughcut-') || f.startsWith('stage-') || f.startsWith('input-');
    const leftover = fs.existsSync(isolatedTmpDir) ? fs.readdirSync(isolatedTmpDir).filter(isLeak) : [];
    assert.strictEqual(leftover.length, 0, `Temporary FFmpeg files must be cleaned up, found: ${leftover.join(', ')}`);

    // Verify AbortSignal cleanly aborts render and leaves zero leaked temp files
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await assert.rejects(
      () => mediaTools.renderRoughCut(sourceMp4Buffer, [{ startSec: 0, endSec: 2 }], { signal: abortCtrl.signal })
    );
    const leftoverAfterAbort = fs.existsSync(isolatedTmpDir) ? fs.readdirSync(isolatedTmpDir).filter(isLeak) : [];
    assert.strictEqual(leftoverAfterAbort.length, 0, 'Aborted render must not leak temporary files');
  } finally {
    if (prevTmpEnv === undefined) delete process.env.GANA_TEMP_DIR;
    else process.env.GANA_TEMP_DIR = prevTmpEnv;
    await fsp.rm(isolatedTmpDir, { recursive: true, force: true }).catch(() => {});
    await close();
  }
});
