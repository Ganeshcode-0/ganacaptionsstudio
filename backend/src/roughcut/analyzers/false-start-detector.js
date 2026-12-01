/**
 * Analyzer C: False Start & Self-Correction Detector
 *
 * Detects abandoned phrases and mid-thought restarts, e.g.:
 *   "First, open the… actually, go to Settings."
 *   "To create the project, first go to the… wait, open the dashboard."
 *
 * Rules:
 *   - Looks for trailing truncation cues ("...", "…", em-dash) OR explicit self-correction
 *     pivots ("actually", "wait", "no wait", "sorry", "i mean", "let me rephrase", "అంటే", "కాదు")
 *     immediately following an incomplete fragment.
 *   - Preserves valid short standalone answers ("Yes.", "No.", "Exactly.", "Done.")!
 *   - Keeps the corrected completion and suggests cutting only the abandoned fragment.
 */

'use strict';

const { createSuggestion, padCutStart, checkCutBoundaryQuality } = require('../suggestion-schema');

const CORRECTION_PIVOTS = new Set([
  'actually', 'wait', 'sorry', 'oops', 'rephrase', 'mean', 'correction'
]);

const CORRECTION_PHRASES = [
  'i mean', 'no wait', 'let me rephrase', 'or rather', 'rather', 'scratch that', 'hold on'
];

const SHORT_VALID_WORDS = new Set([
  'yes', 'no', 'yeah', 'yep', 'nope', 'sure', 'okay', 'ok', 'right', 'correct',
  'exactly', 'done', 'true', 'false', 'great', 'thanks', 'అవును', 'కాదు', 'సరే'
]);

function clean(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
}

/**
 * Identifies abandoned false starts & self-corrections across sentences and word streams.
 */
function detectFalseStarts(transcript, options = {}) {
  const projectId = options.projectId || null;
  const words = Array.isArray(transcript?.words) ? transcript.words : [];
  const sentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
  const suggestions = [];

  // 1. Word-level inline self-correction inside a single sentence or across tight boundary
  for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
    const sent = sentences[sIdx];
    const sWords = words.filter(w => w.index >= sent.startWordIndex && w.index <= sent.endWordIndex);
    if (sWords.length === 0) continue;

    // Never flag valid standalone 1-2 word answers ("Yes.", "Exactly.")
    const cleanTokens = sWords.map(w => clean(w.text)).filter(Boolean);
    if (cleanTokens.length <= 2 && cleanTokens.every(t => SHORT_VALID_WORDS.has(t))) {
      continue;
    }

    // Check inline correction pivot inside a sentence (e.g. "First open the... actually go to Settings")
    for (let k = 1; k < sWords.length - 1; k++) {
      const w = sWords[k];
      const prev = sWords[k - 1];
      const prevHasEllipsis = /(?:\.\.\.|…|--|—)$/.test(prev.text);
      const wClean = clean(w.text);
      const twoWordClean = `${clean(w.text)} ${clean(sWords[k + 1]?.text)}`;

      const isPivotPhrase = CORRECTION_PHRASES.includes(twoWordClean);
      const isPivotWord = CORRECTION_PIVOTS.has(wClean);

      if ((prevHasEllipsis && (isPivotWord || isPivotPhrase || (sWords[k].startSec - prev.endSec > 0.25))) ||
          (prevHasEllipsis && k <= 8)) {
        const cutStart = padCutStart(sWords[0].startSec, words);
        // Include pivot word if it's purely a correction marker like "wait"/"sorry"/"actually" with trailing comma
        const includePivot = isPivotWord || isPivotPhrase;
        const cutEndWord = includePivot ? (isPivotPhrase ? sWords[k + 1] : w) : prev;
        const cutEnd = cutEndWord.endSec;

        const abandonedText = sWords.slice(0, (includePivot ? (isPivotPhrase ? k + 2 : k + 1) : k)).map(x => x.text).join(' ');
        const keptText = sWords.slice(includePivot ? (isPivotPhrase ? k + 2 : k + 1) : k).map(x => x.text).join(' ');
        if (!keptText.trim()) continue;

        const warnings = checkCutBoundaryQuality(cutStart, cutEnd, words.filter(x => x.index > cutEndWord.index || x.index < sWords[0].index));

        suggestions.push(createSuggestion({
          projectId,
          analysisType: 'false_start',
          sourceStartSec: cutStart,
          sourceEndSec: cutEnd,
          transcriptStartWordId: sWords[0].wordId,
          transcriptEndWordId: cutEndWord.wordId,
          originalText: abandonedText,
          proposedReplacement: keptText,
          suggestedAction: 'cut',
          reason: `Abandoned phrase / self-correction detected before "${keptText}". Suggest keeping the corrected explanation.`,
          confidence: prevHasEllipsis ? 0.91 : 0.80,
          severity: 'high',
          reviewStatus: 'pending',
          cutQualityWarning: warnings.length > 0 ? warnings[0] : null
        }));
        break;
      }
    }

    // Check incomplete sentence ending in ellipsis followed immediately by corrected next sentence
    if (sIdx < sentences.length - 1) {
      const nextSent = sentences[sIdx + 1];
      const endsAbruptly = /(?:\.\.\.|…|--|—)$/.test(sent.text.trim());
      if (endsAbruptly && nextSent && (!sent.speakerId || !nextSent.speakerId || sent.speakerId === nextSent.speakerId)) {
        const already = suggestions.some(sg => sg.sourceStartSec <= sent.startSec + 0.05 && sg.sourceEndSec >= sent.endSec - 0.05);
        if (!already) {
          const cutStart = padCutStart(sent.startSec, words);
          const warnings = checkCutBoundaryQuality(cutStart, sent.endSec, words.filter(w => w.index < sent.startWordIndex || w.index > sent.endWordIndex));
          suggestions.push(createSuggestion({
            projectId,
            analysisType: 'false_start',
            sourceStartSec: cutStart,
            sourceEndSec: sent.endSec,
            transcriptStartWordId: sent.startWordId,
            transcriptEndWordId: sent.endWordId,
            originalText: sent.text,
            proposedReplacement: nextSent.text,
            suggestedAction: 'cut',
            reason: `Incomplete false start ending abruptly before corrected sentence ("${nextSent.text}").`,
            confidence: 0.87,
            severity: 'high',
            alternativeTakeIds: [nextSent.sentenceId].filter(Boolean),
            reviewStatus: 'pending',
            cutQualityWarning: warnings.length > 0 ? warnings[0] : null
          }));
        }
      }
    }
  }

  return suggestions;
}

module.exports = {
  detectFalseStarts
};
