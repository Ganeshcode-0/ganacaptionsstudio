/**
 * Analyzer F: Best Take Recommender
 *
 * Groups alternate attempts / takes of the same statement across sentences and scores them on:
 *   1. Completeness (ends cleanly without trailing cutoff; fuller clause coverage)
 *   2. Transcription confidence (average ASR word confidence)
 *   3. Audio clarity (real signal metrics if supplied: RMS level, peak clipping, SNR; omits claim if absent)
 *   4. Fluency & pacing (absence of internal vocal fillers/stutters, balanced speaking WPM)
 *
 * Rules:
 *   - Produces side-by-side comparison metadata and explains WHY a take is recommended.
 *   - Never claims to evaluate visual quality unless real visual sharpness/blur metrics are passed.
 *   - Links alternativeTakeIds so the creator can inspect and compare takes cleanly.
 */

'use strict';

const { createSuggestion } = require('../suggestion-schema');
const { contentTokens, semanticSimilarity } = require('./semantic-repetition-detector');

const FILLER_SET = new Set(['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'ah']);

function scoreSingleTake(sentence, words, audioMetrics = null) {
  const sWords = words.filter(w => w.index >= sentence.startWordIndex && w.index <= sentence.endWordIndex);
  const durSec = Math.max(0.2, sentence.endSec - sentence.startSec);

  // 1. Completeness score (0..1): full ending punctuation + higher relative word length
  const trimmed = String(sentence.text || '').trim();
  const isTruncated = /(?:\.\.\.|…|--|—)$/.test(trimmed);
  const endsCleanly = /[.!?।]$/.test(trimmed);
  let completeness = isTruncated ? 0.3 : (endsCleanly ? 0.95 : 0.72);
  if (sWords.length <= 2 && !endsCleanly) completeness = Math.min(completeness, 0.4);

  // 2. Transcript confidence (0..1)
  const confWords = sWords.filter(w => typeof w.confidence === 'number');
  const avgConfidence = confWords.length > 0
    ? confWords.reduce((sum, w) => sum + w.confidence, 0) / confWords.length
    : 0.75;

  // 3. Fluency score (penalize fillers & repeated adjacent words)
  let disfluencyHits = 0;
  for (let i = 0; i < sWords.length; i++) {
    const clean = sWords[i].text.toLowerCase().replace(/[^a-z']/g, '');
    if (FILLER_SET.has(clean)) disfluencyHits++;
    if (i > 0 && clean && clean === sWords[i - 1].text.toLowerCase().replace(/[^a-z']/g, '')) disfluencyHits++;
  }
  const fluency = Math.max(0.2, 1 - disfluencyHits * 0.22);

  // 4. Pacing score (target energetic creator WPM around 85..260 words/min)
  const wpm = (sWords.length / durSec) * 60;
  let pacing = 0.85;
  if (wpm < 65 || wpm > 270) pacing = 0.6;

  // 5. Real Audio Clarity (if provided via FFmpeg volumedetect / PCM stats)
  let audioClarity = null;
  if (audioMetrics && typeof audioMetrics === 'object') {
    const metric = audioMetrics[sentence.sentenceId] ||
      (Array.isArray(audioMetrics) ? audioMetrics.find(m => m.startSec <= sentence.startSec + 0.1 && m.endSec >= sentence.endSec - 0.1) : null);
    if (metric) {
      let score = 0.85;
      if (metric.clippingRatio && metric.clippingRatio > 0.01) score -= Math.min(0.45, metric.clippingRatio * 5);
      if (typeof metric.snrDb === 'number') {
        if (metric.snrDb < 12) score -= 0.3;
        else if (metric.snrDb > 22) score += 0.1;
      }
      audioClarity = Math.max(0.1, Math.min(1.0, Math.round(score * 1000) / 1000));
    }
  }

  const totalScore = audioClarity !== null
    ? (0.35 * completeness + 0.22 * avgConfidence + 0.20 * fluency + 0.08 * pacing + 0.15 * audioClarity)
    : (0.40 * completeness + 0.25 * avgConfidence + 0.25 * fluency + 0.10 * pacing);

  return {
    sentenceId: sentence.sentenceId,
    startSec: sentence.startSec,
    endSec: sentence.endSec,
    text: sentence.text,
    wordCount: sWords.length,
    isTruncated,
    disfluencyHits,
    wpm: Math.round(wpm),
    avgConfidence: Math.round(avgConfidence * 1000) / 1000,
    completeness: Math.round(completeness * 1000) / 1000,
    fluency: Math.round(fluency * 1000) / 1000,
    ...(audioClarity !== null ? { audioClarity } : {}),
    totalScore: Math.round(totalScore * 1000) / 1000
  };
}

/**
 * Clusters alternative takes (same speaker / adjacent or close sentences sharing meaning/opening)
 * and emits best-take recommendations.
 */
function recommendBestTakes(transcript, options = {}) {
  const projectId = options.projectId || null;
  const sentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
  const words = Array.isArray(transcript?.words) ? transcript.words : [];
  const audioMetrics = options.audioMetrics || null;
  if (sentences.length < 2) return [];

  const tokens = sentences.map(s => contentTokens(s.text));
  const visited = new Set();
  const suggestions = [];

  for (let i = 0; i < sentences.length; i++) {
    if (visited.has(i)) continue;
    const cluster = [i];

    // Look ahead up to 5 sentences for repeated attempts of the same statement (same speaker)
    for (let j = i + 1; j < Math.min(sentences.length, i + 6); j++) {
      if (visited.has(j)) continue;
      if (sentences[i].speakerId && sentences[j].speakerId && sentences[i].speakerId !== sentences[j].speakerId) continue;
      const firstWordI = sentences[i].text.trim().toLowerCase().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
      const firstWordJ = sentences[j].text.trim().toLowerCase().split(/\s+/)[0]?.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
      const sim = semanticSimilarity(tokens[i], tokens[j]);
      const sameOpeningPrefix = firstWordI && firstWordI === firstWordJ && tokens[i].length >= 2 && tokens[j].length >= 2 && tokens[i][0] === tokens[j][0];

      if (sim >= 0.62 || sameOpeningPrefix) {
        cluster.push(j);
      }
    }

    if (cluster.length >= 2) {
      cluster.forEach(idx => visited.add(idx));
      const rawScored = cluster.map((idx, takeNum) => ({
        takeNumber: takeNum + 1,
        ...scoreSingleTake(sentences[idx], words, audioMetrics)
      }));
      const maxWords = Math.max(1, ...rawScored.map(t => t.wordCount));
      const scoredTakes = rawScored.map(t => ({
        ...t,
        totalScore: Math.round((t.totalScore + (!t.isTruncated ? 0.08 * (t.wordCount / maxWords) : 0)) * 1000) / 1000
      }));

      // Sort highest score first; tie-break by later take
      const sorted = [...scoredTakes].sort((a, b) => (b.totalScore - a.totalScore) || (b.startSec - a.startSec));
      const winner = sorted[0];
      const others = sorted.slice(1);

      const reasons = [];
      if (!winner.isTruncated && others.some(o => o.isTruncated)) reasons.push('complete sentence ending');
      if (winner.disfluencyHits < Math.max(...others.map(o => o.disfluencyHits))) reasons.push('fewer filler words/stutters');
      if (winner.avgConfidence > Math.min(...others.map(o => o.avgConfidence)) + 0.03) reasons.push(`higher transcript confidence (${Math.round(winner.avgConfidence * 100)}%)`);
      if (typeof winner.audioClarity === 'number') reasons.push(`audio clarity score ${(winner.audioClarity * 100).toFixed(0)}%`);
      if (reasons.length === 0) reasons.push('strongest overall delivery and completeness');

      const winSent = sentences[cluster[scoredTakes.findIndex(t => t.sentenceId === winner.sentenceId)]];

      suggestions.push(createSuggestion({
        projectId,
        analysisType: 'best_take',
        sourceStartSec: winner.startSec,
        sourceEndSec: winner.endSec,
        transcriptStartWordId: winSent?.startWordId || null,
        transcriptEndWordId: winSent?.endWordId || null,
        originalText: winner.text,
        suggestedAction: 'keep_best_take',
        reason: `Recommended Take #${winner.takeNumber} of ${cluster.length} (score ${(winner.totalScore * 100).toFixed(0)}%): ${reasons.join(', ')}. Note: evaluates speech/transcript quality only (no unverified visual scoring).`,
        confidence: Math.min(0.95, Math.max(0.65, winner.totalScore)),
        severity: 'medium',
        alternativeTakeIds: scoredTakes.map(t => t.sentenceId),
        reviewStatus: 'pending',
        metadata: {
          winnerTakeId: winner.sentenceId,
          comparison: scoredTakes
        }
      }));
    }
  }

  return suggestions;
}

module.exports = {
  recommendBestTakes,
  scoreSingleTake
};
