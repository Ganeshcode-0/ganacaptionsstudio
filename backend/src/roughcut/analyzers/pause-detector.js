/**
 * Analyzer E: Speech-Aware Long Pause & Silence Detector
 *
 * Combines FFmpeg/PCM silence ranges with word-level transcript timestamps:
 *   - Preserves natural breathing pauses (< 0.8s)
 *   - Preserves intentional dramatic/sentence pauses below threshold
 *   - Leaves configurable trailing breath buffer (`breathPaddingSec`) around adjacent speech
 *   - Never trims inside a spoken word
 */

'use strict';

const { createSuggestion, checkCutBoundaryQuality } = require('../suggestion-schema');

const SENSITIVITY_PRESETS = Object.freeze({
  strict: { minPauseSec: 0.9, breathPaddingSec: 0.15 },
  balanced: { minPauseSec: 1.4, breathPaddingSec: 0.25 },
  relaxed: { minPauseSec: 2.2, breathPaddingSec: 0.35 }
});

/**
 * Detects long pauses from silence intervals + transcript word gaps while protecting speech edges.
 */
function detectLongPauses({ transcript = null, silenceRanges = [], sourceDurationSec = 0 } = {}, options = {}) {
  const projectId = options.projectId || null;
  const sensitivity = SENSITIVITY_PRESETS[options.sensitivity] || SENSITIVITY_PRESETS.balanced;
  const minPauseSec = options.minPauseSec ?? sensitivity.minPauseSec;
  const breathPaddingSec = options.breathPaddingSec ?? sensitivity.breathPaddingSec;
  const words = Array.isArray(transcript?.words) ? transcript.words : [];

  const candidateGaps = [];

  // 1. Gaps measured directly from physical silence detection (FFmpeg silencedetect / Web Audio PCM)
  for (const r of silenceRanges || []) {
    const startSec = Number(r.startSec);
    const endSec = Number(r.endSec);
    if (!Number.isNaN(startSec) && !Number.isNaN(endSec) && (endSec - startSec) >= minPauseSec) {
      candidateGaps.push({
        startSec,
        endSec,
        source: 'audio_silence'
      });
    }
  }

  // 2. Transcript word-level gaps (if physical silence ranges did not cover them)
  for (let i = 0; i < words.length - 1; i++) {
    const wA = words[i];
    const wB = words[i + 1];
    const gap = wB.startSec - wA.endSec;
    if (gap >= minPauseSec) {
      const covered = candidateGaps.some(g => g.startSec <= wA.endSec + 0.2 && g.endSec >= wB.startSec - 0.2);
      if (!covered) {
        candidateGaps.push({
          startSec: wA.endSec,
          endSec: wB.startSec,
          source: 'transcript_gap',
          prevWord: wA,
          nextWord: wB
        });
      }
    }
  }

  const suggestions = [];
  for (const g of candidateGaps) {
    // Protect natural breathing room on both edges so speech never snaps abruptly
    const cutStart = Math.round((g.startSec + breathPaddingSec) * 1000) / 1000;
    const cutEnd = Math.round((g.endSec - breathPaddingSec) * 1000) / 1000;
    if (cutEnd - cutStart < 0.4) continue; // Remaining trim too tiny to merit a cut

    const clampedEnd = sourceDurationSec > 0 ? Math.min(sourceDurationSec, cutEnd) : cutEnd;
    if (clampedEnd <= cutStart) continue;

    // Never propose a pause cut if an active transcript word spans inside [cutStart, clampedEnd]
    const spansSpeech = words.some(w => w.startSec < clampedEnd - 0.05 && w.endSec > cutStart + 0.05);
    if (spansSpeech) continue;

    const warnings = checkCutBoundaryQuality(cutStart, clampedEnd, words);

    suggestions.push(createSuggestion({
      projectId,
      analysisType: 'long_pause',
      sourceStartSec: cutStart,
      sourceEndSec: clampedEnd,
      transcriptStartWordId: g.prevWord?.wordId || null,
      transcriptEndWordId: g.nextWord?.wordId || null,
      originalText: `[Silence / Dead Air ${(g.endSec - g.startSec).toFixed(2)}s]`,
      suggestedAction: 'cut',
      reason: `Long pause (${(g.endSec - g.startSec).toFixed(2)}s) trimmed cleanly while preserving ${(breathPaddingSec * 2).toFixed(2)}s of natural breathing room.`,
      confidence: g.source === 'audio_silence' ? 0.93 : 0.85,
      severity: 'low',
      reviewStatus: 'pending',
      cutQualityWarning: warnings.length > 0 ? warnings[0] : null
    }));
  }

  return suggestions;
}

module.exports = {
  SENSITIVITY_PRESETS,
  detectLongPauses
};
