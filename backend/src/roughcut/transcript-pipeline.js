/**
 * Gana Captions Studio — Provider-Independent Rough Cut Transcription Pipeline
 *
 * Supports:
 *   1. Local whisper.cpp executable + model (`WHISPER_CPP_BIN` / `WHISPER_CPP_MODEL`)
 *   2. Owner-configured Gana AI ProviderRegistry adapters (gemini, sarvam, groq, elevenlabs)
 *   3. Canonical normalization (word-level timestamps, sentence segmentation, language ID,
 *      confidence, optional speaker labels)
 *   4. Content-addressed caching tied cleanly to source media SHA-256 + model/provider + language
 *
 * SECURITY & HONESTY RULES:
 *   - Never fabricates transcript output when local binary/model or provider keys are absent.
 *   - Reports explicit unavailable status (`TRANSCRIPTION_UNAVAILABLE`) so callers know why.
 *   - Never makes live paid API calls unless explicitly invoked with configured keys.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const { AppError, ValidationError } = require('../errors/app-errors');

const PAUSE_SENTENCE_SPLIT_SEC = 0.85;
const MAX_SENTENCE_WORDS = 35;

/**
 * Deterministic ID identifying transcript content + source metadata + model.
 */
function computeTranscriptId({ sourceSha256, provider, language, words }) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ sourceSha256: sourceSha256 || '', provider, language, words }))
    .digest('hex')
    .slice(0, 16);
}

/**
 * Groups ordered transcript words into sentence/clause spans.
 */
function segmentWordsIntoSentences(words = []) {
  const sentences = [];
  let bucket = [];

  const flush = () => {
    if (bucket.length === 0) return;
    const first = bucket[0];
    const last = bucket[bucket.length - 1];
    sentences.push({
      sentenceId: `sent_${sentences.length + 1}`,
      startSec: first.startSec,
      endSec: last.endSec,
      startWordId: first.wordId,
      endWordId: last.wordId,
      startWordIndex: first.index,
      endWordIndex: last.index,
      speakerId: first.speakerId || null,
      text: bucket.map(w => w.text).join(' ').replace(/\s+([,.!?;:])/g, '$1').trim()
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = bucket[bucket.length - 1];
    if (prev) {
      const endsPunct = /[.!?।]$/.test(prev.text);
      const longGap = (w.startSec - prev.endSec) > PAUSE_SENTENCE_SPLIT_SEC;
      const speakerChanged = (w.speakerId && prev.speakerId && w.speakerId !== prev.speakerId);
      if (endsPunct || longGap || speakerChanged || bucket.length >= MAX_SENTENCE_WORDS) {
        flush();
      }
    }
    bucket.push(w);
  }
  flush();
  return sentences;
}

/**
 * Normalizes any provider or whisper.cpp JSON output into Gana's canonical Transcript model.
 */
function normalizeTranscript(rawInput, meta = {}) {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new ValidationError('Raw transcript payload must be an object.');
  }

  let rawWords = [];
  if (Array.isArray(rawInput.words)) {
    rawWords = rawInput.words;
  } else if (Array.isArray(rawInput.segments)) {
    for (const seg of rawInput.segments) {
      if (Array.isArray(seg.words) && seg.words.length > 0) {
        for (const w of seg.words) {
          rawWords.push({
            ...w,
            speakerId: w.speakerId || w.speaker || seg.speakerId || seg.speaker || null
          });
        }
      } else if (seg.text) {
        const tokens = String(seg.text).trim().split(/\s+/).filter(Boolean);
        const segStart = Number(seg.startSec ?? seg.start ?? 0);
        const segEnd = Math.max(segStart + 0.1, Number(seg.endSec ?? seg.end ?? segStart + tokens.length * 0.35));
        const step = tokens.length > 0 ? (segEnd - segStart) / tokens.length : 0;
        tokens.forEach((tok, idx) => {
          rawWords.push({
            text: tok,
            startSec: segStart + idx * step,
            endSec: segStart + (idx + 1) * step,
            confidence: Number(seg.confidence ?? 0.65),
            timingSource: 'estimated',
            speakerId: seg.speakerId || seg.speaker || null
          });
        });
      }
    }
  } else {
    throw new ValidationError('Transcript must include words[] or segments[].');
  }

  const words = rawWords.map((w, idx) => {
    const start = Math.max(0, Number(w.startSec ?? w.start ?? 0));
    const endRaw = Number(w.endSec ?? w.end ?? start + 0.1);
    const end = Math.round(Math.max(start, endRaw) * 1000) / 1000;
    return {
      wordId: w.wordId || w.id || `w_${idx + 1}`,
      index: idx,
      text: String(w.text ?? w.word ?? '').trim(),
      startSec: Math.round(start * 1000) / 1000,
      endSec: end,
      confidence: w.confidence !== undefined && w.confidence !== null ? Number(w.confidence) : null,
      timingSource: w.timingSource || w.timing_source || (w.estimated ? 'estimated' : 'asr_word'),
      speakerId: w.speakerId || w.speaker || null
    };
  }).filter(w => w.text.length > 0);

  // Re-index sequentially after empty token filtering
  words.forEach((w, idx) => {
    w.index = idx;
    if (!w.wordId) w.wordId = `w_${idx + 1}`;
  });

  const sentences = Array.isArray(rawInput.sentences) && rawInput.sentences.length > 0
    ? rawInput.sentences
    : segmentWordsIntoSentences(words);

  const language = rawInput.language || meta.language || 'auto';
  const provider = rawInput.provider || meta.provider || 'supplied';
  const sourceSha256 = rawInput.sourceSha256 || meta.sourceSha256 || null;

  return {
    version: 1,
    transcriptId: rawInput.transcriptId || computeTranscriptId({ sourceSha256, provider, language, words }),
    mediaAssetId: rawInput.mediaAssetId || meta.mediaAssetId || null,
    sourceSha256,
    language,
    provider,
    modelKey: rawInput.modelKey || meta.modelKey || provider,
    durationSec: Number(rawInput.durationSec ?? meta.durationSec ?? (words.length ? words[words.length - 1].endSec : 0)),
    text: words.map(w => w.text).join(' '),
    words,
    sentences,
    createdAt: rawInput.createdAt || new Date().toISOString()
  };
}

/**
 * Checks whether local whisper.cpp binary and model file are present on disk.
 */
function checkLocalWhisperAvailability(env = process.env) {
  const binPath = env.WHISPER_CPP_BIN || '';
  const modelPath = env.WHISPER_CPP_MODEL || '';
  if (!binPath || !modelPath) {
    return {
      available: false,
      reason: 'WHISPER_CPP_BIN and WHISPER_CPP_MODEL environment variables are not configured.'
    };
  }
  if (!fs.existsSync(binPath)) {
    return { available: false, reason: `whisper.cpp binary not found at "${binPath}".` };
  }
  if (!fs.existsSync(modelPath)) {
    return { available: false, reason: `whisper.cpp model file not found at "${modelPath}".` };
  }
  return { available: true, binPath, modelPath };
}

class TranscriptPipeline {
  constructor(options = {}) {
    this.providerRegistry = options.providerRegistry || null;
    this.modelRegistry = options.modelRegistry || null;
    this.sidecarClient = options.sidecarClient || null;
    this.cache = new Map(); // Keyed by `${mediaAssetId}:${sourceSha256}:${provider}:${language}`
    this.env = options.env || process.env;
    this.spawnImpl = options.spawnImpl || spawn;
  }

  getCacheKey({ mediaAssetId, sourceSha256, provider, language }) {
    return `${mediaAssetId || 'local'}:${sourceSha256 || 'nohash'}:${provider || 'auto'}:${language || 'auto'}`;
  }

  getCached({ mediaAssetId, sourceSha256, provider, language }) {
    const key = this.getCacheKey({ mediaAssetId, sourceSha256, provider, language });
    return this.cache.get(key) || null;
  }

  setCached(transcript) {
    const key = this.getCacheKey({
      mediaAssetId: transcript.mediaAssetId,
      sourceSha256: transcript.sourceSha256,
      provider: transcript.provider,
      language: transcript.language
    });
    this.cache.set(key, transcript);
    return transcript;
  }

  /**
   * Lists honest availability for all supported transcription backends.
   */
  getCapabilities() {
    const localWhisper = checkLocalWhisperAvailability(this.env);
    const cloudProviders = this.providerRegistry ? this.providerRegistry.listStatus() : {};
    return {
      'whisper-cpp': localWhisper,
      'faster-whisper': {
        available: Boolean(this.sidecarClient),
        mode: 'local_python_sidecar',
        reason: this.sidecarClient
          ? 'Python faster-whisper sidecar bridge available (requires downloaded checkpoint or allowDownload=true).'
          : 'Python sidecar client is not initialized.'
      },
      whisperx: {
        available: Boolean(this.sidecarClient),
        mode: 'local_python_sidecar',
        reason: this.sidecarClient
          ? 'Local WhisperX-compatible word-timestamp pipeline via faster-whisper + pyannote.'
          : 'Python sidecar client is not initialized.'
      },
      'indic-conformer': {
        available: Boolean(this.modelRegistry),
        mode: 'local_checkpoint_gated',
        reason: 'Requires IndicConformerASR checkpoint downloaded via Model Registry.'
      },
      ...cloudProviders
    };
  }

  /**
   * Transcribes an audio Buffer via the requested backend or returns an honest
   * TRANSCRIPTION_UNAVAILABLE error if the backend/binary/key is missing.
   */
  async transcribeBuffer(audioBuffer, options = {}) {
    if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length === 0) {
      throw new ValidationError('Non-empty audio Buffer is required for transcription.');
    }

    const providerName = String(options.provider || 'whisper-cpp').toLowerCase();
    const language = String(options.language || 'auto').toLowerCase();
    const sourceSha256 = options.sourceSha256 || crypto.createHash('sha256').update(audioBuffer).digest('hex');

    const cached = this.getCached({
      mediaAssetId: options.mediaAssetId,
      sourceSha256,
      provider: providerName,
      language
    });
    if (cached) return { ...cached, cacheHit: true };

    if (providerName === 'whisper-cpp') {
      const avail = checkLocalWhisperAvailability(this.env);
      if (!avail.available) {
        throw new AppError(`Local whisper.cpp transcription unavailable: ${avail.reason}`, {
          code: 'TRANSCRIPTION_UNAVAILABLE',
          statusCode: 501,
          expose: true
        });
      }

      const rawWhisper = await this._runLocalWhisper(audioBuffer, avail, {
        language,
        signal: options.signal,
        timeoutMs: options.timeoutMs || 180_000
      });
      const normalized = normalizeTranscript(rawWhisper, {
        mediaAssetId: options.mediaAssetId,
        sourceSha256,
        provider: 'whisper-cpp',
        modelKey: path.basename(avail.modelPath),
        language: rawWhisper.language || language
      });
      return this.setCached(normalized);
    }

    if (providerName === 'faster-whisper' || providerName === 'whisperx') {
      if (!this.sidecarClient) {
        throw new AppError(`Local sidecar transcription unavailable for "${providerName}".`, {
          code: 'TRANSCRIPTION_UNAVAILABLE',
          statusCode: 501,
          expose: true
        });
      }
      const rawSidecar = await this.sidecarClient.transcribeBuffer(audioBuffer, {
        model: options.model || 'tiny',
        language,
        allowDownload: Boolean(options.allowDownload),
        signal: options.signal
      });
      const normalized = normalizeTranscript(rawSidecar, {
        mediaAssetId: options.mediaAssetId,
        sourceSha256,
        provider: providerName,
        modelKey: rawSidecar.model || providerName,
        language: rawSidecar.language || language,
        durationSec: options.durationSec
      });
      return this.setCached(normalized);
    }

    if (providerName === 'indic-conformer') {
      if (this.modelRegistry) {
        const rec = await this.modelRegistry.verifyModel('indic-conformer-asr');
        if (!rec.ready) {
          throw new AppError(`IndicConformerASR checkpoint not cached on disk (${rec.status}). Download checkpoint via Model Registry first.`, {
            code: 'MODEL_NOT_DOWNLOADED',
            statusCode: 501,
            expose: true
          });
        }
      }
      throw new AppError('IndicConformerASR local NeMo/ONNX checkpoint is not loaded in active runtime.', {
        code: 'TRANSCRIPTION_UNAVAILABLE',
        statusCode: 501,
        expose: true
      });
    }

    // Cloud provider via injected registry (only runs if owner configured API key)
    if (!this.providerRegistry) {
      throw new AppError(`Transcription provider "${providerName}" is unavailable (no provider registry).`, {
        code: 'TRANSCRIPTION_UNAVAILABLE',
        statusCode: 501,
        expose: true
      });
    }
    const provider = this.providerRegistry.get(providerName);
    if (!provider.isConfigured()) {
      throw new AppError(`Provider "${providerName}" is not configured with an API key.`, {
        code: 'TRANSCRIPTION_UNAVAILABLE',
        statusCode: 501,
        expose: true
      });
    }

    const rawCloud = await provider.transcribe(audioBuffer, {
      language,
      durationSec: options.durationSec,
      signal: options.signal
    });
    const normalized = normalizeTranscript(rawCloud, {
      mediaAssetId: options.mediaAssetId,
      sourceSha256,
      provider: providerName,
      language,
      durationSec: options.durationSec
    });
    return this.setCached(normalized);
  }

  async _runLocalWhisper(audioBuffer, avail, { language, signal, timeoutMs }) {
    const os = require('os');
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'gana-whisper-'));
    const wavPath = path.join(tmpDir, 'input.wav');
    const outBase = path.join(tmpDir, 'out');
    try {
      await fsp.writeFile(wavPath, audioBuffer);
      const args = [
        '-m', avail.modelPath,
        '-f', wavPath,
        '-ojf', // JSON full word timestamps
        '-of', outBase
      ];
      if (language && language !== 'auto') {
        args.push('-l', language);
      }

      await new Promise((resolve, reject) => {
        const proc = this.spawnImpl(avail.binPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let stderr = '';
        const timer = setTimeout(() => {
          try { proc.kill('SIGTERM'); } catch (_) {}
          reject(new AppError('Local whisper.cpp timed out.', { code: 'TRANSCRIPTION_TIMEOUT', statusCode: 504 }));
        }, timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();

        if (signal) {
          if (signal.aborted) {
            clearTimeout(timer);
            try { proc.kill('SIGTERM'); } catch (_) {}
            return reject(new AppError('Transcription aborted.', { code: 'OPERATION_ABORTED', statusCode: 499 }));
          }
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            try { proc.kill('SIGTERM'); } catch (_) {}
            reject(new AppError('Transcription aborted.', { code: 'OPERATION_ABORTED', statusCode: 499 }));
          }, { once: true });
        }

        proc.stderr?.on('data', d => { stderr += d.toString(); });
        proc.on('error', err => { clearTimeout(timer); reject(err); });
        proc.on('close', code => {
          clearTimeout(timer);
          if (code === 0) resolve();
          else reject(new AppError(`whisper.cpp exited with code ${code}: ${stderr.slice(0, 300)}`, { code: 'TRANSCRIPTION_FAILED', statusCode: 500 }));
        });
      });

      const jsonRaw = JSON.parse(await fsp.readFile(`${outBase}.json`, 'utf8'));
      return parseWhisperCppJson(jsonRaw);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/**
 * Parses whisper.cpp JSON output into normalized segments/words.
 */
function parseWhisperCppJson(json) {
  const words = [];
  const transcription = Array.isArray(json?.transcription) ? json.transcription : [];
  for (const item of transcription) {
    if (Array.isArray(item.tokens) && item.tokens.length > 0) {
      for (const tok of item.tokens) {
        const txt = String(tok.text || '').trim();
        if (!txt || txt.startsWith('[_')) continue;
        const startSec = Number(tok.offsets?.from ?? 0) / 1000;
        const endSec = Number(tok.offsets?.to ?? 0) / 1000;
        words.push({
          text: txt,
          startSec,
          endSec: Math.max(startSec, endSec),
          confidence: tok.p !== undefined ? Number(tok.p) : null,
          timingSource: 'asr_word'
        });
      }
    } else if (item.text) {
      const startSec = Number(item.offsets?.from ?? 0) / 1000;
      const endSec = Number(item.offsets?.to ?? 0) / 1000;
      const parts = String(item.text).trim().split(/\s+/).filter(Boolean);
      const step = parts.length > 0 ? Math.max(0.05, (endSec - startSec) / parts.length) : 0;
      parts.forEach((p, idx) => {
        words.push({
          text: p,
          startSec: startSec + idx * step,
          endSec: startSec + (idx + 1) * step,
          confidence: null,
          timingSource: 'estimated'
        });
      });
    }
  }
  return {
    language: json?.result?.language || 'auto',
    words
  };
}

function renameSpeakerInTranscript(transcript, oldSpeakerId, newSpeakerLabel) {
  if (!transcript || !oldSpeakerId || !newSpeakerLabel) return transcript;
  const label = String(newSpeakerLabel).trim();
  for (const w of transcript.words || []) {
    if (w.speakerId === oldSpeakerId) w.speakerLabel = label;
  }
  for (const s of transcript.sentences || []) {
    if (s.speakerId === oldSpeakerId) s.speakerLabel = label;
  }
  return transcript;
}

function reassignSentenceSpeaker(transcript, sentenceId, speakerId, speakerLabel = null) {
  if (!transcript || !sentenceId) return transcript;
  const sent = (transcript.sentences || []).find(s => s.sentenceId === sentenceId);
  if (!sent) return transcript;
  sent.speakerId = speakerId;
  sent.speakerLabel = speakerLabel || speakerId;
  for (const w of transcript.words || []) {
    if (w.index >= sent.startWordIndex && w.index <= sent.endWordIndex) {
      w.speakerId = speakerId;
      w.speakerLabel = speakerLabel || speakerId;
    }
  }
  return transcript;
}

function excludeUncertainSpeakerBoundaries(transcript, minConfidence = 0.6) {
  if (!transcript) return transcript;
  for (const s of transcript.sentences || []) {
    const sWords = (transcript.words || []).filter(w => w.index >= s.startWordIndex && w.index <= s.endWordIndex);
    const avg = sWords.length > 0
      ? sWords.reduce((sum, w) => sum + (Number(w.confidence) || 0.8), 0) / sWords.length
      : 0.8;
    if (avg < minConfidence) {
      s.speakerUncertain = true;
    }
  }
  return transcript;
}

module.exports = {
  computeTranscriptId,
  segmentWordsIntoSentences,
  normalizeTranscript,
  checkLocalWhisperAvailability,
  parseWhisperCppJson,
  renameSpeakerInTranscript,
  reassignSentenceSpeaker,
  excludeUncertainSpeakerBoundaries,
  TranscriptPipeline
};
