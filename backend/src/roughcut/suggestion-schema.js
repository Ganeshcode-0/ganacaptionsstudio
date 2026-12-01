/**
 * Gana Captions Studio — Validated Rough Cut Suggestion Schema & Timeline Helpers
 *
 * Pure schema validation, word-boundary cut quality checks, overlap-safe keep-range
 * calculation, and edited-timeline caption coordinate remapping.
 *
 * Engineering references (MIT):
 *   - Cut padding clamped to previous word end & word-span bounds inspired by amide-init/transcriptcut
 *   - Minimal keep sliver guard & op-log coordinate consistency inspired by MakeMyClip/editor
 */

'use strict';

const crypto = require('crypto');
const { ValidationError } = require('../errors/app-errors');

const ANALYSIS_TYPES = Object.freeze([
  'repeated_take',
  'semantic_repetition',
  'false_start',
  'filler_disfluency',
  'long_pause',
  'best_take',
  'topic_scene',
  'cut_quality_warning'
]);

const SUGGESTED_ACTIONS = Object.freeze([
  'cut',
  'keep_best_take',
  'review_duplicate',
  'section_marker',
  'adjust_boundary'
]);

const SEVERITIES = Object.freeze(['low', 'medium', 'high']);
const REVIEW_STATUSES = Object.freeze(['pending', 'accepted', 'rejected', 'adjusted']);

const CUT_START_PAD_SEC = 0.15;
const WORD_BOUNDARY_GUARD_SEC = 0.05;
const MIN_KEEP_SEC = 0.08;

/**
 * Validates and constructs a canonical Rough Cut suggestion record.
 */
function createSuggestion(input) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('Suggestion payload must be an object.');
  }
  if (!ANALYSIS_TYPES.includes(input.analysisType)) {
    throw new ValidationError(`Invalid analysisType "${input.analysisType}".`);
  }
  if (!SUGGESTED_ACTIONS.includes(input.suggestedAction)) {
    throw new ValidationError(`Invalid suggestedAction "${input.suggestedAction}".`);
  }

  const startSec = Number(input.sourceStartSec);
  const endSec = Number(input.sourceEndSec);
  if (Number.isNaN(startSec) || startSec < 0) {
    throw new ValidationError(`Invalid sourceStartSec (${input.sourceStartSec}).`);
  }
  if (Number.isNaN(endSec) || endSec < startSec) {
    throw new ValidationError(`Invalid sourceEndSec (${input.sourceEndSec}) relative to startSec (${startSec}).`);
  }

  const confidence = Number(input.confidence ?? 0.5);
  if (Number.isNaN(confidence) || confidence < 0 || confidence > 1) {
    throw new ValidationError(`Confidence must be between 0 and 1 (got ${input.confidence}).`);
  }

  const severity = SEVERITIES.includes(input.severity) ? input.severity : 'medium';
  const reviewStatus = REVIEW_STATUSES.includes(input.reviewStatus) ? input.reviewStatus : 'pending';

  return {
    suggestionId: input.suggestionId || `sug_${crypto.randomUUID().slice(0, 10)}`,
    projectId: input.projectId || null,
    analysisType: input.analysisType,
    sourceStartSec: Math.round(startSec * 1000) / 1000,
    sourceEndSec: Math.round(endSec * 1000) / 1000,
    transcriptStartWordId: input.transcriptStartWordId || null,
    transcriptEndWordId: input.transcriptEndWordId || null,
    originalText: String(input.originalText || ''),
    proposedReplacement: input.proposedReplacement !== undefined ? String(input.proposedReplacement) : null,
    suggestedAction: input.suggestedAction,
    reason: String(input.reason || ''),
    confidence: Math.round(confidence * 1000) / 1000,
    severity,
    alternativeTakeIds: Array.isArray(input.alternativeTakeIds) ? [...input.alternativeTakeIds] : [],
    reviewStatus,
    adjustedStartSec: input.adjustedStartSec !== undefined ? Number(input.adjustedStartSec) : null,
    adjustedEndSec: input.adjustedEndSec !== undefined ? Number(input.adjustedEndSec) : null,
    cutQualityWarning: input.cutQualityWarning || null,
    metadata: input.metadata && typeof input.metadata === 'object' ? { ...input.metadata } : undefined,
    createdAt: input.createdAt || new Date().toISOString()
  };
}

/**
 * Validates suggestion array schemas strictly.
 */
function validateSuggestion(sug) {
  return createSuggestion(sug);
}

/**
 * Extends cut start earlier into preceding silence by up to padSec,
 * clamped to the end of the preceding kept word so its audio is never clipped.
 */
function padCutStart(cutStartSec, allWords = [], padSec = CUT_START_PAD_SEC) {
  let prevEnd = 0;
  for (const w of allWords) {
    if (typeof w.endSec === 'number' && w.endSec <= cutStartSec + 0.001 && w.endSec > prevEnd) {
      prevEnd = w.endSec;
    }
  }
  return Math.round(Math.max(prevEnd, cutStartSec - padSec) * 1000) / 1000;
}

/**
 * Checks whether a cut interval risks clipping the onset/tail of adjacent kept words
 * or relies on malformed word timestamps.
 */
function checkCutBoundaryQuality(cutStartSec, cutEndSec, allWords = []) {
  const warnings = [];
  for (const w of allWords) {
    if (typeof w.startSec !== 'number' || typeof w.endSec !== 'number') continue;

    if (w.endSec <= w.startSec) {
      warnings.push({
        type: 'invalid_word_timestamp',
        wordId: w.wordId || null,
        wordText: w.text,
        message: `Word "${w.text}" has invalid timestamp (${w.startSec}s..${w.endSec}s).`
      });
      continue;
    }

    // Cut boundary lands strictly inside a spoken word (mid-word chop)
    const cutsInsideStart = cutStartSec > w.startSec + 0.01 && cutStartSec < w.endSec - 0.01;
    const cutsInsideEnd = cutEndSec > w.startSec + 0.01 && cutEndSec < w.endSec - 0.01;
    if (cutsInsideStart || cutsInsideEnd) {
      warnings.push({
        type: 'mid_word_cut',
        wordId: w.wordId || null,
        wordText: w.text,
        message: `Proposed cut (${cutStartSec.toFixed(2)}s-${cutEndSec.toFixed(2)}s) cuts inside spoken word "${w.text}" (${w.startSec.toFixed(2)}s-${w.endSec.toFixed(2)}s).`
      });
      continue;
    }

    // Cut edge within < 50ms of an adjacent kept word boundary
    const nearPrevTail = w.endSec <= cutStartSec + 0.001 && (cutStartSec - w.endSec) < WORD_BOUNDARY_GUARD_SEC;
    const nearNextOnset = w.startSec >= cutEndSec - 0.001 && (w.startSec - cutEndSec) < WORD_BOUNDARY_GUARD_SEC;
    if (nearPrevTail || nearNextOnset) {
      warnings.push({
        type: 'tight_speech_margin',
        wordId: w.wordId || null,
        wordText: w.text,
        message: `Cut is within ${Math.round(WORD_BOUNDARY_GUARD_SEC * 1000)}ms of kept word "${w.text}"; syllable clipping possible without padding.`
      });
    }
  }

  return warnings;
}

/**
 * Resolves effective [start, end] for an accepted or adjusted cut suggestion.
 */
function getEffectiveCutRange(sug) {
  const start = (sug.reviewStatus === 'adjusted' && typeof sug.adjustedStartSec === 'number')
    ? sug.adjustedStartSec
    : sug.sourceStartSec;
  const end = (sug.reviewStatus === 'adjusted' && typeof sug.adjustedEndSec === 'number')
    ? sug.adjustedEndSec
    : sug.sourceEndSec;
  return { startSec: start, endSec: end };
}

/**
 * Merges overlapping or abutting cut intervals cleanly.
 */
function mergeCutIntervals(cuts = [], totalDurationSec = Infinity) {
  const normalized = cuts
    .map(c => ({
      startSec: Math.max(0, Number(c.startSec) || 0),
      endSec: Math.min(totalDurationSec, Number(c.endSec) || 0)
    }))
    .filter(c => c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  const merged = [];
  for (const cut of normalized) {
    const last = merged[merged.length - 1];
    if (last && cut.startSec <= last.endSec + 0.001) {
      last.endSec = Math.max(last.endSec, cut.endSec);
    } else {
      merged.push({ ...cut });
    }
  }
  return merged;
}

/**
 * Converts accepted/adjusted cut suggestions into surviving playable keep ranges [startSec, endSec].
 * Filters out tiny keep slivers shorter than MIN_KEEP_SEC.
 */
function computeKeepRanges(sourceDurationSec, suggestions = [], options = {}) {
  const duration = Math.max(0, Number(sourceDurationSec) || 0);
  if (duration <= 0) return [];

  const minKeepSec = options.minKeepSec ?? MIN_KEEP_SEC;
  const activeCuts = (suggestions || [])
    .filter(s => (s.reviewStatus === 'accepted' || s.reviewStatus === 'adjusted') && s.suggestedAction === 'cut')
    .map(getEffectiveCutRange);

  const mergedCuts = mergeCutIntervals(activeCuts, duration);
  if (mergedCuts.length === 0) {
    return [{ startSec: 0, endSec: Math.round(duration * 1000) / 1000, durationSec: Math.round(duration * 1000) / 1000 }];
  }

  const keep = [];
  let cursor = 0;
  for (const cut of mergedCuts) {
    if (cut.startSec - cursor >= minKeepSec) {
      const start = Math.round(cursor * 1000) / 1000;
      const end = Math.round(cut.startSec * 1000) / 1000;
      keep.push({ startSec: start, endSec: end, durationSec: Math.round((end - start) * 1000) / 1000 });
    }
    cursor = Math.max(cursor, cut.endSec);
    if (cursor >= duration) break;
  }

  if (duration - cursor >= minKeepSec) {
    const start = Math.round(cursor * 1000) / 1000;
    const end = Math.round(duration * 1000) / 1000;
    keep.push({ startSec: start, endSec: end, durationSec: Math.round((end - start) * 1000) / 1000 });
  }

  return keep;
}

/**
 * Maps a source-media timestamp onto the edited (keep-ranges-concatenated) timeline.
 */
function sourceTimeToEditedTime(sourceTimeSec, keepRanges = []) {
  let elapsed = 0;
  for (const r of keepRanges) {
    if (sourceTimeSec < r.startSec) return Math.round(elapsed * 1000) / 1000;
    if (sourceTimeSec <= r.endSec) {
      return Math.round((elapsed + (sourceTimeSec - r.startSec)) * 1000) / 1000;
    }
    elapsed += (r.endSec - r.startSec);
  }
  return Math.round(elapsed * 1000) / 1000;
}

/**
 * Remaps source captions/subtitles onto the edited timeline defined by keepRanges.
 * Captions falling completely inside cut intervals are dropped; overlapping ones are clipped.
 */
function remapCaptionsToEditedTimeline(captions = [], keepRanges = []) {
  if (!Array.isArray(captions) || !Array.isArray(keepRanges) || keepRanges.length === 0) {
    return [];
  }

  const remapped = [];
  for (const cap of captions) {
    const origStart = Number(cap.startSec ?? cap.start ?? 0);
    const origEnd = Number(cap.endSec ?? cap.end ?? 0);
    if (origEnd <= origStart) continue;

    // Check overlap with surviving keepRanges
    for (const r of keepRanges) {
      const interStart = Math.max(origStart, r.startSec);
      const interEnd = Math.min(origEnd, r.endSec);
      if (interEnd - interStart < 0.04) continue;

      const newStart = sourceTimeToEditedTime(interStart, keepRanges);
      const newEnd = sourceTimeToEditedTime(interEnd, keepRanges);
      if (newEnd <= newStart) continue;

      const mappedWords = Array.isArray(cap.words)
        ? cap.words
            .filter(w => {
              const ws = Number(w.startSec ?? w.start ?? 0);
              const we = Number(w.endSec ?? w.end ?? 0);
              return Math.min(we, r.endSec) - Math.max(ws, r.startSec) > 0.02;
            })
            .map(w => {
              const ws = Math.max(Number(w.startSec ?? w.start ?? 0), r.startSec);
              const we = Math.min(Number(w.endSec ?? w.end ?? 0), r.endSec);
              return {
                ...w,
                startSec: sourceTimeToEditedTime(ws, keepRanges),
                endSec: sourceTimeToEditedTime(we, keepRanges)
              };
            })
        : [];

      remapped.push({
        ...cap,
        startSec: newStart,
        endSec: newEnd,
        start: newStart,
        end: newEnd,
        words: mappedWords
      });
    }
  }

  return remapped;
}

module.exports = {
  ANALYSIS_TYPES,
  SUGGESTED_ACTIONS,
  SEVERITIES,
  REVIEW_STATUSES,
  CUT_START_PAD_SEC,
  WORD_BOUNDARY_GUARD_SEC,
  MIN_KEEP_SEC,
  createSuggestion,
  validateSuggestion,
  padCutStart,
  checkCutBoundaryQuality,
  getEffectiveCutRange,
  mergeCutIntervals,
  computeKeepRanges,
  sourceTimeToEditedTime,
  remapCaptionsToEditedTimeline
};
