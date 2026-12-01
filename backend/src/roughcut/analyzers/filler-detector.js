/**
 * Analyzer D: Filler Words, Stutters & Disfluency Detector
 *
 * Detects:
 *   1. Always-unambiguous vocal fillers ("um", "umm", "uh", "uhh", "uhm", "erm", "er", "ah")
 *   2. Accidental stutters / immediately repeated single words ("the the", "is is", "నా నా")
 *      while preserving deliberate rhetorical emphasis ("very very", "no no no").
 *   3. Context-dependent disfluencies ("like", "actually", "basically", "literally", "you know", "i mean")
 *      ONLY when structural heuristics indicate disfluency (never deletes meaningful usage such as
 *      "I really like how this works" or "looks like rain").
 *
 * Engineering reference (MIT): amide-init/transcriptcut server/src/lib/ai/filler-words.ts
 */

'use strict';

const { createSuggestion, padCutStart, checkCutBoundaryQuality } = require('../suggestion-schema');

const ALWAYS_FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ah', 'ahh']);

const EMPHASIS_REPEAT_ALLOWLIST = new Set([
  'no', 'yes', 'very', 'so', 'really', 'many', 'long', 'far', 'చాలా', 'బాగా'
]);

const CONTEXT_FILLER_SINGLES = new Set(['like', 'basically', 'actually', 'literally']);
const CONTEXT_FILLER_PHRASES = ['you know', 'i mean', 'kind of', 'sort of'];

function norm(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}']/gu, '');
}

/**
 * Evaluates local structural context so meaningful "like" / "actually" / "basically" are preserved.
 * Returns { isFiller: boolean, confidence: number, reason: string }
 */
function evaluateContextWord(words, index) {
  const w = words[index];
  const token = norm(w.text);
  const prev = index > 0 ? words[index - 1] : null;
  const next = index < words.length - 1 ? words[index + 1] : null;
  const prevNorm = prev ? norm(prev.text) : '';
  const nextNorm = next ? norm(next.text) : '';

  if (token === 'like') {
    // Meaningful uses to PRESERVE:
    //   - Verb after subject/auxiliary/adverb: "I like", "we really like", "you will like", "don't like", "to like"
    //   - Comparison/preposition: "looks like", "feels like", "sounds like", "is like", "like this", "like a", "such like"
    const subjectOrAuxBefore = new Set([
      'i', 'we', 'you', 'they', 'people', 'users', 'creators', 'customers',
      'really', 'also', 'would', 'will', 'do', 'dont', "don't", 'to', 'did',
      'looks', 'look', 'feels', 'feel', 'sounds', 'sound', 'seems', 'seem', 'acts', 'just', 'more', 'something'
    ]);
    if (subjectOrAuxBefore.has(prevNorm)) {
      return { isFiller: false, confidence: 0, reason: '' };
    }
    // Preceded by pronoun/object or followed by determiner "a/this/that/how/it"
    if (['this', 'that', 'it', 'them', 'her', 'him', 'how', 'what'].includes(nextNorm)) {
      return { isFiller: false, confidence: 0, reason: '' };
    }

    // Disfluency indicators: surrounded by pauses > 0.25s, preceded/followed by comma or filler word
    const pauseBefore = prev ? (w.startSec - prev.endSec) > 0.25 : true;
    const pauseAfter = next ? (next.startSec - w.endSec) > 0.25 : false;
    const hasComma = /,$/.test(w.text) || (prev && /,$/.test(prev.text));
    const fillerNeighbor = (prev && ALWAYS_FILLERS.has(prevNorm)) || (next && ALWAYS_FILLERS.has(nextNorm));

    if ((pauseBefore && pauseAfter) || hasComma || fillerNeighbor) {
      return {
        isFiller: true,
        confidence: 0.68,
        reason: `Context-sensitive filler "like" surrounded by pause/hesitation; flagged for creator review.`
      };
    }
    return { isFiller: false, confidence: 0, reason: '' };
  }

  // "actually", "basically", "literally" at clause boundary with hesitation pause/comma
  const pauseBefore = prev ? (w.startSec - prev.endSec) > 0.3 : true;
  const pauseAfter = next ? (next.startSec - w.endSec) > 0.3 : false;
  const hasComma = /,$/.test(w.text) || (prev && /,$/.test(prev.text));
  if (hasComma && (pauseBefore || pauseAfter)) {
    return {
      isFiller: true,
      confidence: 0.64,
      reason: `Hesitation filler "${w.text}" at clause boundary; review before removing to preserve emphasis.`
    };
  }

  return { isFiller: false, confidence: 0, reason: '' };
}

/**
 * Detects fillers, stutters, and context-sensitive disfluencies.
 */
function detectFillersAndDisfluencies(transcript, options = {}) {
  const projectId = options.projectId || null;
  const words = Array.isArray(transcript?.words) ? transcript.words : [];
  if (words.length === 0) return [];

  const suggestions = [];
  const handledIndices = new Set();

  for (let i = 0; i < words.length; i++) {
    if (handledIndices.has(i)) continue;
    const w = words[i];
    const token = norm(w.text);
    if (!token) continue;

    // 1. Always-filler vocal tics ("um", "uh", "erm", etc.)
    if (ALWAYS_FILLERS.has(token)) {
      const paddedStart = padCutStart(w.startSec, words);
      const warnings = checkCutBoundaryQuality(paddedStart, w.endSec, words.filter((_, idx) => idx !== i));
      handledIndices.add(i);
      suggestions.push(createSuggestion({
        projectId,
        analysisType: 'filler_disfluency',
        sourceStartSec: paddedStart,
        sourceEndSec: w.endSec,
        transcriptStartWordId: w.wordId,
        transcriptEndWordId: w.wordId,
        originalText: w.text,
        suggestedAction: 'cut',
        reason: `Unambiguous vocal filler "${w.text}" detected.`,
        confidence: 0.94,
        severity: 'low',
        reviewStatus: 'pending',
        cutQualityWarning: warnings.length > 0 ? warnings[0] : null
      }));
      continue;
    }

    // 2. Accidental repeated single word / stutter ("the the", "is is", "to to")
    if (i < words.length - 1) {
      const next = words[i + 1];
      const nextToken = norm(next.text);
      if (token === nextToken && !EMPHASIS_REPEAT_ALLOWLIST.has(token)) {
        const paddedStart = padCutStart(w.startSec, words);
        const warnings = checkCutBoundaryQuality(paddedStart, w.endSec, words.filter((_, idx) => idx !== i));
        handledIndices.add(i);
        suggestions.push(createSuggestion({
          projectId,
          analysisType: 'filler_disfluency',
          sourceStartSec: paddedStart,
          sourceEndSec: w.endSec,
          transcriptStartWordId: w.wordId,
          transcriptEndWordId: w.wordId,
          originalText: w.text,
          proposedReplacement: next.text,
          suggestedAction: 'cut',
          reason: `Accidental repeated word / stutter ("${w.text} ${next.text}"). Suggest cutting the duplicate occurrence.`,
          confidence: 0.90,
          severity: 'medium',
          reviewStatus: 'pending',
          cutQualityWarning: warnings.length > 0 ? warnings[0] : null
        }));
        continue;
      }
    }

    // 3. Context-dependent multi-word phrases ("you know", "i mean", "kind of", "sort of")
    let matchedPhrase = false;
    for (const phrase of CONTEXT_FILLER_PHRASES) {
      const pTokens = phrase.split(' ');
      if (i + pTokens.length <= words.length) {
        const slice = words.slice(i, i + pTokens.length);
        const matches = slice.every((sw, idx) => norm(sw.text) === pTokens[idx]);
        if (matches) {
          const prev = i > 0 ? words[i - 1] : null;
          const after = i + pTokens.length < words.length ? words[i + pTokens.length] : null;
          const commaWrapped = (prev && /,$/.test(prev.text)) || /,$/.test(slice[slice.length - 1].text);
          const pauseWrapped = (prev && (slice[0].startSec - prev.endSec) > 0.25) || (after && (after.startSec - slice[slice.length - 1].endSec) > 0.25);
          if (commaWrapped || pauseWrapped) {
            const firstW = slice[0];
            const lastW = slice[slice.length - 1];
            const paddedStart = padCutStart(firstW.startSec, words);
            for (let k = i; k < i + pTokens.length; k++) handledIndices.add(k);
            suggestions.push(createSuggestion({
              projectId,
              analysisType: 'filler_disfluency',
              sourceStartSec: paddedStart,
              sourceEndSec: lastW.endSec,
              transcriptStartWordId: firstW.wordId,
              transcriptEndWordId: lastW.wordId,
              originalText: slice.map(s => s.text).join(' '),
              suggestedAction: 'cut',
              reason: `Context-sensitive filler phrase "${phrase}" surrounded by hesitation/comma; verify context before cutting.`,
              confidence: 0.66,
              severity: 'low',
              reviewStatus: 'pending'
            }));
            matchedPhrase = true;
            break;
          }
        }
      }
    }
    if (matchedPhrase) continue;

    // 4. Context-dependent single words ("like", "actually", "basically", "literally")
    if (CONTEXT_FILLER_SINGLES.has(token)) {
      const evalRes = evaluateContextWord(words, i);
      if (evalRes.isFiller) {
        const paddedStart = padCutStart(w.startSec, words);
        const warnings = checkCutBoundaryQuality(paddedStart, w.endSec, words.filter((_, idx) => idx !== i));
        handledIndices.add(i);
        suggestions.push(createSuggestion({
          projectId,
          analysisType: 'filler_disfluency',
          sourceStartSec: paddedStart,
          sourceEndSec: w.endSec,
          transcriptStartWordId: w.wordId,
          transcriptEndWordId: w.wordId,
          originalText: w.text,
          suggestedAction: 'cut',
          reason: evalRes.reason,
          confidence: evalRes.confidence,
          severity: 'low',
          reviewStatus: 'pending',
          cutQualityWarning: warnings.length > 0 ? warnings[0] : null
        }));
      }
    }
  }

  return suggestions;
}

module.exports = {
  detectFillersAndDisfluencies,
  evaluateContextWord
};
