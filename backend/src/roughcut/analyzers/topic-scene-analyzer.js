/**
 * Analyzer G: Topic & Visual Scene Boundary Analyzer
 *
 * Groups the recording into structured sections and identifies where topics or shots shift:
 *   1. Lexical topic shift detection (sliding-window vocabulary overlap drop + transition phrases)
 *   2. Optional visual scene-change integration (from FFmpeg `select=gt(scene,0.35)` timestamps)
 *
 * Emits `analysisType: 'topic_scene'` with `suggestedAction: 'section_marker'`,
 * kept strictly separate from immediate repeated-take cuts.
 */

'use strict';

const { createSuggestion } = require('../suggestion-schema');
const { contentTokens } = require('./semantic-repetition-detector');

const TOPIC_TRANSITION_CUES = /\b(next|secondly|thirdly|moving on|another point|now let's|now let us|step \d+|finally|part \d+|తర్వాత|ఇప్పుడు)\b/i;

/**
 * Analyzes transcript sentences and optional FFmpeg scene-change timestamps to build sections.
 */
function analyzeTopicsAndScenes(transcript, options = {}) {
  const projectId = options.projectId || null;
  const sentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
  const sceneChanges = Array.isArray(options.sceneChanges) ? options.sceneChanges : [];
  if (sentences.length === 0) return [];

  const suggestions = [];
  let sectionStartIdx = 0;

  const pushSection = (startIdx, endIdx, boundaryType, confidence) => {
    const first = sentences[startIdx];
    const last = sentences[endIdx];
    if (!first || !last) return;

    const previewWords = first.text.split(/\s+/).slice(0, 7).join(' ');
    const sectionNum = suggestions.length + 1;

    suggestions.push(createSuggestion({
      projectId,
      analysisType: 'topic_scene',
      sourceStartSec: first.startSec,
      sourceEndSec: last.endSec,
      transcriptStartWordId: first.startWordId,
      transcriptEndWordId: last.endWordId,
      originalText: `Section ${sectionNum}: ${previewWords}${first.text.split(/\s+/).length > 7 ? '…' : ''}`,
      suggestedAction: 'section_marker',
      reason: `Topic/section boundary (${boundaryType}) spanning ${first.startSec.toFixed(2)}s–${last.endSec.toFixed(2)}s (${endIdx - startIdx + 1} sentences).`,
      confidence,
      severity: 'low',
      reviewStatus: 'pending',
      metadata: {
        sectionNumber: sectionNum,
        boundaryType,
        sentenceCount: endIdx - startIdx + 1,
        sectionTitle: previewWords
      }
    }));
  };

  for (let i = 1; i < sentences.length; i++) {
    const prev = sentences[i - 1];
    const curr = sentences[i];
    const prevTokens = new Set(contentTokens(prev.text));
    const currTokens = new Set(contentTokens(curr.text));

    let shared = 0;
    for (const t of currTokens) if (prevTokens.has(t)) shared++;
    const union = prevTokens.size + currTokens.size - shared;
    const overlap = union > 0 ? shared / union : 0;

    const hasTransitionCue = TOPIC_TRANSITION_CUES.test(curr.text);
    const hasLongGap = (curr.startSec - prev.endSec) >= 1.8;
    const nearVisualCut = sceneChanges.some(ts => Math.abs(Number(ts) - curr.startSec) <= 1.2);

    // Trigger section break when sufficient sentences exist OR clear cue/visual cut exists
    const minRun = (i - sectionStartIdx) >= 2;
    if ((minRun && (hasTransitionCue || nearVisualCut || (overlap < 0.08 && hasLongGap))) || (hasTransitionCue && nearVisualCut)) {
      const boundaryType = nearVisualCut && hasTransitionCue
        ? 'topic_and_visual_scene'
        : nearVisualCut
          ? 'visual_scene_change'
          : hasTransitionCue
            ? 'topic_transition_cue'
            : 'lexical_topic_shift';
      const conf = nearVisualCut && hasTransitionCue ? 0.90 : nearVisualCut ? 0.84 : 0.74;
      pushSection(sectionStartIdx, i - 1, boundaryType, conf);
      sectionStartIdx = i;
    }
  }

  pushSection(sectionStartIdx, sentences.length - 1, sectionStartIdx === 0 ? 'full_recording_section' : 'final_topic_section', 0.82);

  return suggestions;
}

module.exports = {
  analyzeTopicsAndScenes
};
