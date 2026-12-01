/**
 * Gana Captions Studio — Script Match & Alternate Take Comparison Engine
 *
 * Aligns a creator's planned script (text / imported document) against the recording's
 * time-aligned transcript (words & sentences), never inventing timestamps from script text
 * and never automatically deleting missing script lines or unscripted improvisation.
 *
 * Detects & reports:
 *   - Matched sentences (exact & fuzzy wording equivalence)
 *   - Missing script sentences (info only — never produces cuts)
 *   - Extra / unscripted speech (flagged for review — never auto-deleted)
 *   - Repeated script sections & alternate takes with multi-factor comparison
 *   - Incomplete / abandoned takes relative to the target script sentence
 *   - Out-of-order script paragraphs
 *   - Uncertain matches allowing manual reassignment by the creator
 */

'use strict';

const crypto = require('crypto');
const { ValidationError } = require('../errors/app-errors');
const { scoreSingleTake } = require('./analyzers/best-take-recommender');

const FUZZY_SYNONYM_MAP = new Map([
  ['we', 'we'], ["we're", 'we'], ['were', 'we'],
  ['going', 'go'], ['gonna', 'go'],
  ['wanna', 'want'],
  ['edit', 'edit'], ['editing', 'edit'], ['edited', 'edit'],
  ['video', 'video'], ['videos', 'video'],
  ['caption', 'caption'], ['captions', 'caption'],
  ['export', 'export'], ['exporting', 'export'], ['save', 'export'],
  ['open', 'open'], ['launch', 'open'], ['select', 'choose'], ['pick', 'choose']
]);

function normalizeTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .split(/\s+/)
    .map(tok => tok.replace(/[^\p{L}\p{M}\p{N}]/gu, ''))
    .filter(Boolean)
    .map(tok => FUZZY_SYNONYM_MAP.get(tok) || tok);
}

/**
 * Parses a pasted or imported script document into numbered paragraphs & sentences.
 * Handles SRT/Markdown formatting gracefully without trusting script timing as recording timing.
 */
function parseScriptDocument(rawScript, meta = {}) {
  if (typeof rawScript !== 'string' || !rawScript.trim()) {
    throw new ValidationError('Script text must be a non-empty string.');
  }

  // Strip optional SRT index/timestamp lines or markdown headings/bullets gently
  const cleaned = rawScript
    .replace(/^\d+\r?\n\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*[^\r\n]+\r?\n/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\r\n/g, '\n')
    .trim();

  const rawParagraphs = cleaned
    .split(/\n\s*\n+/)
    .map(p => p.replace(/\n+/g, ' ').trim())
    .filter(Boolean);

  const paragraphs = [];
  const sentences = [];

  rawParagraphs.forEach((paraText, pIdx) => {
    const paragraphId = `para_${pIdx + 1}`;
    // Split on sentence delimiters ., !, ?, । (Danda) while keeping multi-script tokens intact
    const rawSents = paraText
      .split(/(?<=[.!?।])\s+/)
      .map(s => s.trim())
      .filter(Boolean);

    const paraSentenceIds = [];
    rawSents.forEach((sentText) => {
      const sentenceId = `scr_${sentences.length + 1}`;
      paraSentenceIds.push(sentenceId);
      const tokens = normalizeTokens(sentText);
      sentences.push({
        scriptSentenceId: sentenceId,
        paragraphId,
        orderIndex: sentences.length,
        text: sentText,
        tokens
      });
    });

    paragraphs.push({
      paragraphId,
      orderIndex: pIdx,
      text: paraText,
      sentenceIds: paraSentenceIds,
      tokens: normalizeTokens(paraText)
    });
  });

  return {
    scriptId: meta.scriptId || `script_${crypto.randomUUID().slice(0, 8)}`,
    title: meta.title || 'Attached Script',
    rawText: rawScript,
    paragraphs,
    sentences,
    attachedAt: meta.attachedAt || new Date().toISOString()
  };
}

/**
 * Computes token LCS length and directional coverage between script tokens and spoken tokens.
 */
function computeTokenAlignment(scriptTokens, spokenTokens) {
  const m = scriptTokens.length;
  const n = spokenTokens.length;
  if (m === 0 || n === 0) {
    return { lcs: 0, scriptCoverage: 0, spokenPrecision: 0, score: 0, isPrefixOnly: false };
  }

  // O(m*n) LCS DP table (sentences are short, <= 60 tokens)
  const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (scriptTokens[i - 1] === spokenTokens[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  const lcs = dp[m][n];
  const scriptCoverage = lcs / m;
  const spokenPrecision = lcs / n;
  const f1 = (scriptCoverage + spokenPrecision) > 0
    ? (2 * scriptCoverage * spokenPrecision) / (scriptCoverage + spokenPrecision)
    : 0;

  // Check how many opening tokens matched contiguously (helps identify truncated prefixes)
  let sharedPrefix = 0;
  for (let k = 0; k < Math.min(m, n); k++) {
    if (scriptTokens[k] === spokenTokens[k]) sharedPrefix++;
    else break;
  }

  const isPrefixOnly = sharedPrefix >= 2 && scriptCoverage < 0.62 && n < m;
  const score = isPrefixOnly
    ? Math.max(f1, 0.45 * (sharedPrefix / Math.max(2, Math.min(m, n))) + 0.35 * spokenPrecision)
    : (0.55 * f1 + 0.30 * scriptCoverage + 0.15 * spokenPrecision);

  return {
    lcs,
    sharedPrefix,
    scriptCoverage: Math.round(scriptCoverage * 1000) / 1000,
    spokenPrecision: Math.round(spokenPrecision * 1000) / 1000,
    score: Math.round(Math.min(1, score) * 1000) / 1000,
    isPrefixOnly
  };
}

/**
 * Aligns a parsed Script against a normalized Transcript and produces:
 *   - scriptMatches (per spoken sentence + merged multi-sentence script match)
 *   - missingScriptSentences (never auto-cut)
 *   - extraSpeechSegments (never auto-deleted)
 *   - alternateTakeGroups (side-by-side comparison, non-last-take-biased scoring)
 *   - outOfOrderSections
 *   - uncertainMatches
 */
function alignScriptToTranscript({
  script,
  transcript,
  audioMetrics = null,
  manualOverrides = {}
} = {}) {
  const parsedScript = script && Array.isArray(script.sentences)
    ? script
    : parseScriptDocument(typeof script === 'string' ? script : script?.rawText || '');

  const spokenSentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
  const words = Array.isArray(transcript?.words) ? transcript.words : [];

  if (parsedScript.sentences.length === 0) {
    throw new ValidationError('Parsed script contains no sentences to align.');
  }

  const matchesBySpoken = [];
  const candidatesPerScript = new Map(); // scriptSentenceId -> array of spoken take evaluations
  const extraSpeech = [];
  const uncertainMatches = [];

  for (let spIdx = 0; spIdx < spokenSentences.length; spIdx++) {
    const sp = spokenSentences[spIdx];
    const spTokens = normalizeTokens(sp.text);
    const manualTargetId = manualOverrides[sp.sentenceId] || null;

    let bestScript = null;
    let bestAlign = { score: 0, scriptCoverage: 0, spokenPrecision: 0, isPrefixOnly: false };
    let isCombinedParagraphMatch = false;

    if (manualTargetId) {
      bestScript = parsedScript.sentences.find(s => s.scriptSentenceId === manualTargetId) || null;
      if (bestScript) {
        bestAlign = computeTokenAlignment(bestScript.tokens, spTokens);
        bestAlign.score = Math.max(0.85, bestAlign.score);
      }
    } else {
      // Score against individual script sentences
      for (const sc of parsedScript.sentences) {
        const align = computeTokenAlignment(sc.tokens, spTokens);
        if (align.score > bestAlign.score) {
          bestAlign = align;
          bestScript = sc;
          isCombinedParagraphMatch = false;
        }
      }
      // Also check paragraph level in case creator spoke two consecutive script sentences in one continuous utterance
      for (const para of parsedScript.paragraphs) {
        if (para.sentenceIds.length < 2) continue;
        const alignPara = computeTokenAlignment(para.tokens, spTokens);
        if (alignPara.score > bestAlign.score + 0.05) {
          bestAlign = alignPara;
          const firstSent = parsedScript.sentences.find(s => s.scriptSentenceId === para.sentenceIds[0]);
          bestScript = {
            ...firstSent,
            text: para.text,
            tokens: para.tokens,
            coveredSentenceIds: para.sentenceIds,
            isParagraphSpan: true
          };
          isCombinedParagraphMatch = true;
        }
      }
    }

    const quality = scoreSingleTake(sp, words, audioMetrics);

    if (bestScript && bestAlign.score >= 0.42) {
      const isTruncated = manualTargetId
        ? Boolean(quality.isTruncated)
        : Boolean(quality.isTruncated || bestAlign.isPrefixOnly || bestAlign.scriptCoverage < 0.58);
      const isUncertain = !manualTargetId && bestAlign.score >= 0.42 && bestAlign.score < 0.62 && !bestAlign.isPrefixOnly;

      const status = isTruncated
        ? 'incomplete_take'
        : (isUncertain ? 'uncertain_match' : 'matched');

      const record = {
        matchId: `sm_${sp.sentenceId}`,
        spokenSentenceId: sp.sentenceId,
        spokenOrderIndex: spIdx,
        sourceStartSec: sp.startSec,
        sourceEndSec: sp.endSec,
        transcriptExcerpt: sp.text,
        scriptSentenceId: bestScript.scriptSentenceId,
        coveredSentenceIds: bestScript.coveredSentenceIds || [bestScript.scriptSentenceId],
        paragraphId: bestScript.paragraphId,
        scriptOrderIndex: bestScript.orderIndex,
        scriptExcerpt: bestScript.text,
        status,
        confidence: bestAlign.score,
        scriptCoverage: bestAlign.scriptCoverage,
        isCombinedParagraphMatch,
        isTruncated,
        quality,
        explanation: isTruncated
          ? `Incomplete attempt covering ${Math.round(bestAlign.scriptCoverage * 100)}% of script line "${bestScript.text}".`
          : (isUncertain
            ? `Low-confidence fuzzy match (${Math.round(bestAlign.score * 100)}%); review or reassign script target manually.`
            : `Matched script line (${Math.round(bestAlign.score * 100)}% correspondence).`),
        suggestedAction: isTruncated ? 'cut' : 'keep',
        reviewStatus: 'pending'
      };

      matchesBySpoken.push(record);
      if (isUncertain) uncertainMatches.push(record);

      for (const coveredId of record.coveredSentenceIds) {
        if (!candidatesPerScript.has(coveredId)) candidatesPerScript.set(coveredId, []);
        candidatesPerScript.get(coveredId).push(record);
      }
    } else {
      // Unscripted / extra speech — NEVER auto-delete
      const extraRecord = {
        matchId: `sm_extra_${sp.sentenceId}`,
        spokenSentenceId: sp.sentenceId,
        spokenOrderIndex: spIdx,
        sourceStartSec: sp.startSec,
        sourceEndSec: sp.endSec,
        transcriptExcerpt: sp.text,
        scriptSentenceId: null,
        coveredSentenceIds: [],
        paragraphId: null,
        scriptOrderIndex: null,
        scriptExcerpt: null,
        status: 'extra_speech',
        confidence: bestAlign.score,
        scriptCoverage: 0,
        isTruncated: false,
        quality,
        explanation: 'Unscripted / extra spoken speech not present in attached script. Flagged for creator review; not auto-deleted.',
        suggestedAction: 'review_extra',
        reviewStatus: 'pending'
      };
      matchesBySpoken.push(extraRecord);
      extraSpeech.push(extraRecord);
    }
  }

  // Identify missing script sentences (NEVER converted to cuts!)
  const missingScriptSentences = parsedScript.sentences
    .filter(sc => !candidatesPerScript.has(sc.scriptSentenceId))
    .map(sc => ({
      scriptSentenceId: sc.scriptSentenceId,
      paragraphId: sc.paragraphId,
      orderIndex: sc.orderIndex,
      scriptExcerpt: sc.text,
      status: 'missing_script',
      suggestedAction: 'info_missing',
      explanation: 'Script line was not found in the recording transcript. Informational notice only (no cut proposed).'
    }));

  // Evaluate Alternate Take Groups cleanly without assuming last take is always best
  const alternateTakeGroups = [];
  const repeatedScriptSections = [];
  const processedGroupSignatures = new Set();

  for (const [scriptSentenceId, takes] of candidatesPerScript.entries()) {
    if (takes.length < 2) continue;
    const sig = takes.map(t => t.spokenSentenceId).join('|');
    if (processedGroupSignatures.has(sig)) continue;
    processedGroupSignatures.add(sig);

    const sc = parsedScript.sentences.find(s => s.scriptSentenceId === scriptSentenceId);
    const ranked = takes.map((t, idx) => {
      // Composite take score: script completeness (40%) + delivery/fluency/confidence/audio (60%)
      // Never blindly adds a bonus solely for being the last take!
      const compositeScore = Math.round(
        (0.40 * t.scriptCoverage + 0.60 * t.quality.totalScore - (t.isTruncated ? 0.25 : 0)) * 1000
      ) / 1000;

      return {
        takeNumber: idx + 1,
        matchId: t.matchId,
        spokenSentenceId: t.spokenSentenceId,
        sourceStartSec: t.sourceStartSec,
        sourceEndSec: t.sourceEndSec,
        transcriptExcerpt: t.transcriptExcerpt,
        scriptCoverage: t.scriptCoverage,
        isTruncated: t.isTruncated,
        avgConfidence: t.quality.avgConfidence,
        disfluencyHits: t.quality.disfluencyHits,
        audioClarity: t.quality.audioClarity ?? null,
        compositeScore
      };
    }).sort((a, b) => b.compositeScore - a.compositeScore);

    const preferred = ranked[0];
    const extraInfoTake = ranked.find(
      t => t.spokenSentenceId !== preferred.spokenSentenceId && !t.isTruncated && t.transcriptExcerpt.split(/\s+/).length >= 4
    );

    // Build reason for preferred take accurately
    const reasonParts = [];
    if (!preferred.isTruncated && ranked.some(r => r.isTruncated)) reasonParts.push('complete delivery vs truncated attempt');
    if (preferred.scriptCoverage > Math.min(...ranked.map(r => r.scriptCoverage)) + 0.1) {
      reasonParts.push(`highest script coverage (${Math.round(preferred.scriptCoverage * 100)}%)`);
    }
    if (preferred.disfluencyHits < Math.max(...ranked.map(r => r.disfluencyHits))) reasonParts.push('fewer fillers/disfluencies');
    if (typeof preferred.audioClarity === 'number') reasonParts.push(`audio clarity ${Math.round(preferred.audioClarity * 100)}%`);
    if (reasonParts.length === 0) reasonParts.push('strongest overall script fidelity and transcript confidence');

    const group = {
      groupId: `alt_${scriptSentenceId}`,
      scriptSentenceId,
      scriptExcerpt: sc?.text || takes[0].scriptExcerpt,
      preferredTakeId: preferred.spokenSentenceId,
      preferredMatchId: preferred.matchId,
      recommendationReason: `Prefer Take #${preferred.takeNumber} (${preferred.sourceStartSec.toFixed(2)}s-${preferred.sourceEndSec.toFixed(2)}s): ${reasonParts.join(', ')}.`,
      possibleComplementaryTakeId: extraInfoTake ? extraInfoTake.spokenSentenceId : null,
      takes: ranked
    };
    alternateTakeGroups.push(group);

    // Mark superseded non-preferred takes clearly
    for (const take of takes) {
      if (take.spokenSentenceId !== preferred.spokenSentenceId) {
        if (!take.isTruncated) {
          // Complete/non-truncated alternate phrasing might add useful nuance — ask creator to compare instead of auto-cutting
          take.status = 'possible_repetition';
          take.suggestedAction = 'review_duplicate';
          take.explanation = `Alternate complete version of script line; compare against preferred Take #${preferred.takeNumber} (${preferred.sourceStartSec.toFixed(2)}s-${preferred.sourceEndSec.toFixed(2)}s) before cutting.`;
          repeatedScriptSections.push(take);
        } else {
          take.status = 'incomplete_take';
          take.suggestedAction = 'cut';
        }
        take.preferredTakeId = preferred.spokenSentenceId;
      } else {
        take.isBestMatchingTake = true;
      }
    }
  }

  // Out-of-order section detection (only evaluate non-superseded primary matches)
  const outOfOrderSections = [];
  let maxSeenScriptOrder = -1;
  for (const m of matchesBySpoken) {
    if (m.scriptOrderIndex === null) continue;
    if (m.status === 'incomplete_take' || m.status === 'possible_repetition') continue;
    if (m.scriptOrderIndex < maxSeenScriptOrder) {
      m.isOutOfOrder = true;
      outOfOrderSections.push({
        matchId: m.matchId,
        spokenSentenceId: m.spokenSentenceId,
        scriptSentenceId: m.scriptSentenceId,
        scriptOrderIndex: m.scriptOrderIndex,
        spokenOrderIndex: m.spokenOrderIndex,
        sourceStartSec: m.sourceStartSec,
        sourceEndSec: m.sourceEndSec,
        scriptExcerpt: m.scriptExcerpt,
        transcriptExcerpt: m.transcriptExcerpt,
        explanation: `Script section #${m.scriptOrderIndex + 1} was spoken after section #${maxSeenScriptOrder + 1} (reordered delivery).`
      });
    } else {
      maxSeenScriptOrder = m.scriptOrderIndex;
    }
  }

  return {
    script: {
      scriptId: parsedScript.scriptId,
      title: parsedScript.title,
      sentenceCount: parsedScript.sentences.length,
      paragraphCount: parsedScript.paragraphs.length,
      sentences: parsedScript.sentences,
      paragraphs: parsedScript.paragraphs,
      rawText: parsedScript.rawText
    },
    matches: matchesBySpoken,
    summary: {
      matchedCount: matchesBySpoken.filter(m => m.status === 'matched').length,
      missingScriptCount: missingScriptSentences.length,
      extraSpeechCount: extraSpeech.length,
      alternateTakeGroupCount: alternateTakeGroups.length,
      incompleteTakeCount: matchesBySpoken.filter(m => m.status === 'incomplete_take').length,
      outOfOrderCount: outOfOrderSections.length,
      uncertainMatchCount: uncertainMatches.length
    },
    missingScriptSentences,
    extraSpeech,
    repeatedScriptSections,
    alternateTakeGroups,
    outOfOrderSections,
    uncertainMatches
  };
}

module.exports = {
  parseScriptDocument,
  normalizeTokens,
  computeTokenAlignment,
  alignScriptToTranscript
};
