/**
 * Gana Captions Studio — Central AI Rough Cut Intelligence Engine
 *
 * Orchestrates all independent analyzers cleanly against a normalized Transcript,
 * physical silence/scene data, and audio clarity metrics:
 *   1. Repeated Take Detector (exact + near-exact immediate & adjacent retakes)
 *   2. Semantic Repetition Detector (non-adjacent paraphrased explanations -> review_duplicate)
 *   3. False Start Detector (abandoned restarts + self-corrections)
 *   4. Filler & Disfluency Detector (vocal tics, stutters, context-aware fillers)
 *   5. Speech-Aware Long Pause Detector (protects natural breath & speech onsets)
 *   6. Best Take Recommender (multi-attempt comparison)
 *   7. Topic & Visual Scene Analyzer (structured section markers)
 */

'use strict';

const { normalizeTranscript } = require('./transcript-pipeline');
const { computeKeepRanges, remapCaptionsToEditedTimeline } = require('./suggestion-schema');
const { detectRepeatedTakes } = require('./analyzers/repeated-take-detector');
const { detectSemanticRepetitions } = require('./analyzers/semantic-repetition-detector');
const { detectFalseStarts } = require('./analyzers/false-start-detector');
const { detectFillersAndDisfluencies } = require('./analyzers/filler-detector');
const { detectLongPauses } = require('./analyzers/pause-detector');
const { recommendBestTakes } = require('./analyzers/best-take-recommender');
const { analyzeTopicsAndScenes } = require('./analyzers/topic-scene-analyzer');

/**
 * Runs the complete suite of intelligence detectors and returns structured suggestions + stats.
 */
function analyzeRoughCutIntelligence({
  projectId = null,
  transcript: rawTranscript = null,
  silenceRanges = [],
  sceneChanges = [],
  audioMetrics = null,
  sourceDurationSec = 0,
  options = {}
} = {}) {
  const transcript = rawTranscript ? normalizeTranscript(rawTranscript, { mediaAssetId: options.mediaAssetId }) : null;
  const effectiveDuration = Math.max(
    Number(sourceDurationSec) || 0,
    Number(transcript?.durationSec) || 0
  );

  const suggestions = [];

  if (transcript) {
    suggestions.push(
      ...detectRepeatedTakes(transcript, { projectId, ...options.repeatedTake }),
      ...detectSemanticRepetitions(transcript, { projectId, embeddingMatrix: options.embeddingMatrix, ...options.semanticRepetition }),
      ...detectFalseStarts(transcript, { projectId, ...options.falseStart }),
      ...detectFillersAndDisfluencies(transcript, { projectId, ...options.filler }),
      ...recommendBestTakes(transcript, { projectId, audioMetrics, ...options.bestTake }),
      ...analyzeTopicsAndScenes(transcript, { projectId, sceneChanges, ...options.topicScene })
    );
  }

  suggestions.push(
    ...detectLongPauses(
      { transcript, silenceRanges, sourceDurationSec: effectiveDuration },
      { projectId, ...options.pause }
    )
  );

  // Deterministic chronological ordering
  suggestions.sort((a, b) => (a.sourceStartSec - b.sourceStartSec) || (a.sourceEndSec - b.sourceEndSec));

  const categoryCounts = {};
  for (const s of suggestions) {
    categoryCounts[s.analysisType] = (categoryCounts[s.analysisType] || 0) + 1;
  }

  return {
    transcript,
    sourceDurationSec: effectiveDuration,
    suggestions,
    categoryCounts
  };
}

/**
 * Optional hybrid semantic pass: queries Horizon-Labs/multilingual-embedding-small via PythonSidecarClient
 * if cached on disk; falls back gracefully to deterministic lexical+synonym rules when absent.
 */
async function analyzeRoughCutIntelligenceHybrid(params = {}) {
  const { transcript: rawTranscript, sidecarClient, options = {} } = params;
  const transcript = rawTranscript ? normalizeTranscript(rawTranscript, { mediaAssetId: options.mediaAssetId }) : null;
  let embeddingMatrix = options.embeddingMatrix || null;
  let embeddingModelStatus = 'lexical_fallback';

  if (!embeddingMatrix && sidecarClient && transcript?.sentences?.length >= 2 && transcript.sentences.length <= 120) {
    try {
      const texts = transcript.sentences.map(s => s.text);
      const embRes = await sidecarClient.computeSimilarityMatrix(texts, { signal: options.signal });
      if (embRes?.success && Array.isArray(embRes.similarityMatrix)) {
        embeddingMatrix = embRes.similarityMatrix;
        embeddingModelStatus = `hybrid:${embRes.model}`;
      }
    } catch (_) {
      embeddingModelStatus = 'lexical_fallback_model_uncached';
    }
  }

  const out = analyzeRoughCutIntelligence({
    ...params,
    options: { ...options, embeddingMatrix }
  });
  return { ...out, embeddingModelStatus };
}

module.exports = {
  analyzeRoughCutIntelligence,
  analyzeRoughCutIntelligenceHybrid,
  computeKeepRanges,
  remapCaptionsToEditedTimeline
};
