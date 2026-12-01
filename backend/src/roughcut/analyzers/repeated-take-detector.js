/**
 * Analyzer A: Repeated Take Detector
 *
 * Detects immediately repeated multi-word phrases (exact AND near-exact retakes, e.g.
 * "Today I will explain..." -> "Today I am going to explain...") and restarted takes
 * within a configurable sentence/word window.
 *
 * Rules:
 *   - Supports Unicode scripts (Telugu, Hindi, English, mixed Tenglish) via \p{L}\p{N}.
 *   - Preserves single-word emphasis runs ("no no no", "చాలా చాలా").
 *   - Suggests removing the EARLIER aborted/repeated take and keeping the later complete take
 *     as a reviewable suggestion (reviewStatus: 'pending').
 *
 * Engineering reference (MIT): MakeMyClip/editor src/timeline/transcript.ts (findRetakes pattern)
 */

'use strict';

const { createSuggestion, padCutStart, checkCutBoundaryQuality } = require('../suggestion-schema');

const MAX_PHRASE_WORDS = 16;

function normWord(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

function tokenJaccard(tokensA, tokensB) {
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter++;
  return inter / (setA.size + setB.size - inter);
}

/**
 * Detects exact and near-exact repeated takes across transcript words and sentences.
 */
function detectRepeatedTakes(transcript, options = {}) {
  const projectId = options.projectId || null;
  const words = Array.isArray(transcript?.words) ? transcript.words : [];
  const sentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
  if (words.length < 4) return [];

  const norm = words.map(w => normWord(w.text));
  const suggestions = [];
  const consumedIndices = new Set();

  // Pass 1: Immediate exact or near-exact contiguous phrase repetitions (MakeMyClip longest-first + fuzzy prefix/overlap)
  let i = 0;
  while (i < words.length) {
    if (consumedIndices.has(i)) {
      i++;
      continue;
    }

    let matchedLen = 0;
    let matchMode = 'exact';
    let confidence = 0.92;

    // 1a. Exact contiguous repeat (n words at i..i+n-1 == i+n..i+2n-1, same speaker)
    for (let n = Math.min(MAX_PHRASE_WORDS, Math.floor((words.length - i) / 2)); n >= 2; n--) {
      const spkA = words[i].speakerId;
      const spkB = words[i + n]?.speakerId;
      if (spkA && spkB && spkA !== spkB) continue;

      let same = true;
      for (let k = 0; k < n && same; k++) {
        const wA = words[i + k];
        const wB = words[i + n + k];
        if ((wA.speakerId && spkA && wA.speakerId !== spkA) || (wB.speakerId && wA.speakerId && wB.speakerId !== wA.speakerId)) {
          same = false;
          break;
        }
        same = norm[i + k] !== '' && norm[i + k] === norm[i + n + k];
      }
      // Require > 1 unique token so "no no no" emphasis is preserved
      if (same && new Set(norm.slice(i, i + n)).size > 1) {
        matchedLen = n;
        matchMode = 'exact';
        confidence = n >= 4 ? 0.95 : 0.89;
        break;
      }
    }

    // 1b. Near-exact take with minor wording variance right after (e.g. "Today I will explain how..." -> "Today I am going to explain how...")
    if (matchedLen === 0) {
      for (let lenA = Math.min(12, Math.floor((words.length - i) / 2)); lenA >= 3; lenA--) {
        const spkA = words[i].speakerId;
        const spanA = norm.slice(i, i + lenA).filter(Boolean);
        if (new Set(spanA).size < 2) continue;

        // Require first 2 normalized words to match or high overlap with immediate next window
        for (let lenB = Math.max(3, lenA - 2); lenB <= Math.min(14, lenA + 3) && (i + lenA + lenB <= words.length); lenB++) {
          const spkB = words[i + lenA]?.speakerId;
          if (spkA && spkB && spkA !== spkB) continue;
          const spanB = norm.slice(i + lenA, i + lenA + lenB).filter(Boolean);
          const sameOpening = spanA[0] === spanB[0] && spanA[1] === spanB[1];
          if (!sameOpening) continue;
          const jac = tokenJaccard(spanA, spanB);
          if (jac >= 0.72) {
            matchedLen = lenA;
            matchMode = 'near_exact';
            confidence = Math.min(0.91, 0.72 + jac * 0.2);
            break;
          }
        }
        if (matchedLen > 0) break;
      }
    }

    if (matchedLen > 0) {
      const first = words[i];
      const last = words[i + matchedLen - 1];
      const keptFirst = words[i + matchedLen];
      const keptEndIdx = Math.min(words.length - 1, i + matchedLen * 2 - 1);
      const keptLast = words[keptEndIdx];

      for (let idx = i; idx < i + matchedLen; idx++) consumedIndices.add(idx);

      const paddedStart = padCutStart(first.startSec, words);
      const warnings = checkCutBoundaryQuality(paddedStart, last.endSec, words.filter((_, idx) => idx < i || idx >= i + matchedLen));
      const keptSnippet = words.slice(i + matchedLen, keptEndIdx + 1).map(w => w.text).join(' ');

      suggestions.push(createSuggestion({
        projectId,
        analysisType: 'repeated_take',
        sourceStartSec: paddedStart,
        sourceEndSec: last.endSec,
        transcriptStartWordId: first.wordId,
        transcriptEndWordId: last.wordId,
        originalText: words.slice(i, i + matchedLen).map(w => w.text).join(' '),
        proposedReplacement: keptSnippet,
        suggestedAction: 'cut',
        reason: matchMode === 'exact'
          ? `Exact repeated phrase detected (${matchedLen} words); keeping the later complete take.`
          : `Near-exact repeated take detected; keeping the later version ("${keptSnippet}").`,
        confidence,
        severity: 'high',
        alternativeTakeIds: [keptFirst?.wordId, keptLast?.wordId].filter(Boolean),
        reviewStatus: 'pending',
        cutQualityWarning: warnings.length > 0 ? warnings[0] : null
      }));

      i += matchedLen;
    } else {
      i++;
    }
  }

  // Pass 2: Adjacent sentence-level full/partial take restarts separated by a pause (within 2 sentences)
  for (let s = 0; s < sentences.length - 1; s++) {
    const s1 = sentences[s];
    const s2 = sentences[s + 1];
    if (!s1 || !s2) continue;

    // Skip if already covered in Pass 1
    const alreadyCovered = suggestions.some(
      sg => sg.sourceStartSec <= s1.startSec + 0.1 && sg.sourceEndSec >= s1.endSec - 0.1
    );
    if (alreadyCovered) continue;

    const tok1 = (s1.text || '').split(/\s+/).map(normWord).filter(Boolean);
    const tok2 = (s2.text || '').split(/\s+/).map(normWord).filter(Boolean);
    if (tok1.length < 3 || tok2.length < 3) continue;

    // Compare speaker consistency if speaker labels exist
    if (s1.speakerId && s2.speakerId && s1.speakerId !== s2.speakerId) continue;

    const samePrefix = tok1[0] === tok2[0] && tok1[1] === tok2[1] && tok1[2] === tok2[2];
    const overlap = tokenJaccard(tok1, tok2);
    if (samePrefix || overlap >= 0.78) {
      // Keep the longer / later take unless the first was strictly longer and complete
      const cutEarlier = overlap >= 0.78 || tok2.length >= tok1.length;
      if (cutEarlier) {
        const paddedStart = padCutStart(s1.startSec, words);
        const warnings = checkCutBoundaryQuality(paddedStart, s1.endSec, words.filter(w => w.startSec >= s2.startSec || w.endSec <= s1.startSec));
        suggestions.push(createSuggestion({
          projectId,
          analysisType: 'repeated_take',
          sourceStartSec: paddedStart,
          sourceEndSec: s1.endSec,
          transcriptStartWordId: s1.startWordId,
          transcriptEndWordId: s1.endWordId,
          originalText: s1.text,
          proposedReplacement: s2.text,
          suggestedAction: 'cut',
          reason: `Sentence-level retake detected immediately before "${s2.text}". Suggest keeping the later take.`,
          confidence: Math.min(0.93, Math.max(0.78, overlap)),
          severity: 'high',
          alternativeTakeIds: [s2.sentenceId].filter(Boolean),
          reviewStatus: 'pending',
          cutQualityWarning: warnings.length > 0 ? warnings[0] : null
        }));
      }
    }
  }

  return suggestions;
}

module.exports = {
  detectRepeatedTakes
};
