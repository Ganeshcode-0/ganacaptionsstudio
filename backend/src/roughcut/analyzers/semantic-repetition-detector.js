/**
 * Analyzer B: Semantic Repetition Detector
 *
 * Identifies sentences or explanations separated in the recording that express
 * substantially similar ideas using DIFFERENT wording (e.g.
 * "Open the settings page and select the export option." vs
 * "Go to settings, then choose export.").
 *
 * Rules:
 *   - Runs 100% locally (zero paid AI API calls).
 *   - Multilingual Unicode tokenization + lightweight English/creator synonym canonicalization.
 *   - Always emits review suggestions (`suggestedAction: 'review_duplicate'`, `reviewStatus: 'pending'`),
 *     NEVER automatic cuts, because intentional summaries, emphasis, and callbacks should remain.
 *   - Returns both original excerpts and exact source timestamps.
 */

'use strict';

const { createSuggestion } = require('../suggestion-schema');

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'at', 'is', 'are', 'was', 'were',
  'it', 'that', 'this', 'you', 'we', 'i', 'for', 'with', 'as', 'by', 'from', 'then', 'so',
  'page', 'tab', 'button', 'menu', 'option', 'screen', 'here', 'just', 'now', 'please', 'will',
  'can', 'do', 'into', 'your', 'our', 'be'
]);

const SYNONYM_GROUPS = [
  ['open', 'go', 'navigate', 'visit', 'head', 'enter', 'click', 'tap', 'launch'],
  ['select', 'choose', 'pick', 'hit', 'press'],
  ['settings', 'preferences', 'config', 'configuration', 'options'],
  ['export', 'download', 'save', 'render', 'output'],
  ['create', 'make', 'build', 'start', 'generate', 'setup'],
  ['delete', 'remove', 'erase', 'cut', 'drop'],
  ['edit', 'modify', 'update', 'change', 'adjust'],
  ['video', 'clip', 'footage', 'recording', 'reel'],
  ['subtitle', 'subtitles', 'caption', 'captions'],
  ['project', 'workspace', 'draft']
];

const SYNONYM_MAP = new Map();
for (const group of SYNONYM_GROUPS) {
  const canonical = group[0];
  for (const term of group) {
    SYNONYM_MAP.set(term, canonical);
  }
}

function stemAndCanonicalize(rawToken) {
  const cleaned = String(rawToken || '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  if (!cleaned || STOPWORDS.has(cleaned)) return null;
  if (SYNONYM_MAP.has(cleaned)) return SYNONYM_MAP.get(cleaned);
  // Light suffix normalization for English plurals/verb endings without corrupting Unicode words
  if (/^[a-z]{4,}$/.test(cleaned)) {
    const base = cleaned.replace(/(ing|ed|es|s)$/, '');
    if (SYNONYM_MAP.has(base)) return SYNONYM_MAP.get(base);
    return base;
  }
  return cleaned;
}

function contentTokens(text) {
  return String(text || '')
    .split(/\s+/)
    .map(stemAndCanonicalize)
    .filter(Boolean);
}

/**
 * Weighted overlap similarity combining canonical token Jaccard and shared core concepts.
 */
function semanticSimilarity(tokensA, tokensB) {
  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  if (setA.size < 3 || setB.size < 3) return 0;

  let inter = 0;
  for (const t of setA) if (setB.has(t)) inter++;

  const jaccard = inter / (setA.size + setB.size - inter);
  const overlapCoeff = inter / Math.min(setA.size, setB.size);
  return 0.45 * jaccard + 0.55 * overlapCoeff;
}

const SUMMARY_CALLBACK_MARKERS = /\b(in summary|to recap|as i mentioned|remember earlier|to summarize|overall|recapping)\b/i;

/**
 * Detects non-adjacent explanations with substantially similar meaning.
 */
function detectSemanticRepetitions(transcript, options = {}) {
  const projectId = options.projectId || null;
  const threshold = options.similarityThreshold ?? 0.65;
  const embeddingMatrix = Array.isArray(options.embeddingMatrix) ? options.embeddingMatrix : null;
  const sentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
  if (sentences.length < 2) return [];

  const suggestions = [];
  const tokenLists = sentences.map(s => contentTokens(s.text));

  for (let i = 0; i < sentences.length; i++) {
    const sA = sentences[i];
    const tA = tokenLists[i];
    if (tA.length < 3 && !embeddingMatrix) continue;

    for (let j = i + 1; j < sentences.length; j++) {
      const sB = sentences[j];
      const tB = tokenLists[j];
      if (tB.length < 3 && !embeddingMatrix) continue;

      // Skip immediate repeats already handled by Repeated Take Detector
      if (j === i + 1) continue;

      // Respect intentional summaries/recaps
      if (SUMMARY_CALLBACK_MARKERS.test(sB.text)) continue;

      // Respect speaker turns when distinct speakers exist unless cross-speaker enabled
      if (options.sameSpeakerOnly && sA.speakerId && sB.speakerId && sA.speakerId !== sB.speakerId) continue;

      const lexicalSim = (tA.length >= 3 && tB.length >= 3) ? semanticSimilarity(tA, tB) : 0;
      const embSim = (embeddingMatrix && embeddingMatrix[i] && typeof embeddingMatrix[i][j] === 'number')
        ? Math.max(0, Math.min(1, embeddingMatrix[i][j]))
        : null;
      const sim = embSim !== null
        ? Math.max(embSim * 0.88, 0.55 * embSim + 0.45 * lexicalSim)
        : lexicalSim;
      if (sim >= threshold) {
        suggestions.push(createSuggestion({
          projectId,
          analysisType: 'semantic_repetition',
          sourceStartSec: sB.startSec,
          sourceEndSec: sB.endSec,
          transcriptStartWordId: sB.startWordId,
          transcriptEndWordId: sB.endWordId,
          originalText: sB.text,
          proposedReplacement: `Earlier at ${sA.startSec.toFixed(2)}s: "${sA.text}"`,
          suggestedAction: 'review_duplicate',
          reason: `Possible repeated explanation (${Math.round(sim * 100)}% ${embSim !== null ? 'hybrid embedding+lexical' : 'lexical'} overlap with earlier section at ${sA.startSec.toFixed(2)}s–${sA.endSec.toFixed(2)}s: "${sA.text}"). Review before removing in case emphasis is intentional.`,
          confidence: Math.min(0.92, sim),
          severity: 'medium',
          alternativeTakeIds: [sA.sentenceId].filter(Boolean),
          reviewStatus: 'pending',
          metadata: {
            earlierExcerpt: sA.text,
            earlierStartSec: sA.startSec,
            earlierEndSec: sA.endSec,
            laterExcerpt: sB.text,
            laterStartSec: sB.startSec,
            laterEndSec: sB.endSec,
            embeddingSimilarity: embSim,
            lexicalSimilarity: Math.round(lexicalSim * 1000) / 1000
          }
        }));
      }
    }
  }

  return suggestions;
}

module.exports = {
  detectSemanticRepetitions,
  semanticSimilarity,
  contentTokens
};
