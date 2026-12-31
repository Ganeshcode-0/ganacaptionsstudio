/**
 * Gana Captions Studio — Independent Frontend Workspaces Controller
 *
 * Enforces strict separation across the three creator products:
 *   1. Caption Studio (#workspaceCaptionStudio) — handled by EditorController / appStore
 *   2. AI Rough Cut Studio (#workspaceRoughCut) — transcript-aware & content-aware first-editing system
 *   3. NLE Bridge (#workspaceNleBridge) — read-only caption interchange export (SRT, VTT, FCPXML, Premiere Marker CSV)
 *
 * Security & Honesty Rules:
 *   - Rough Cut state is completely isolated from Caption Studio projects.
 *   - No provider refresh tokens in localStorage.
 *   - No fake connected BYOS accounts, fake transcripts, or desktop plugin claims.
 *   - Local Browser Audio & Transcript Intelligence operates offline/locally; backend FFmpeg/whisper.cpp
 *     features reflect real server capabilities.
 */

(function initWorkflowsUI(globalScope) {
  const ROUGH_CUT_STORAGE_KEY = 'gana_rough_cut_projects_v2';
  const WORD_BOUNDARY_GUARD_SEC = 0.05;
  const MIN_KEEP_SEC = 0.08;
  const StudioEngine = globalScope.RoughCutStudioEngine ||
    (typeof require === 'function' ? require('./roughcut-studio-engine.js') : null);

  const STRICT_FILLERS = new Set(['um', 'uh', 'uhh', 'umm', 'erm', 'er', 'ah', 'ahh']);
  const PRESERVED_EMPHASIS_WORDS = new Set(['no', 'yes', 'very', 'really', 'so', 'go', 'wait', 'please', 'oka', 'ha']);
  const SHORT_VALID_REPLIES = new Set(['yes', 'no', 'yeah', 'yep', 'nope', 'ok', 'okay', 'sure', 'right', 'fine', 'done', 'అవును', 'కాదు', 'సరే']);
  const RECAP_MARKERS = [
    'as i mentioned', 'like i said', 'in summary', 'to summarize', 'to recap',
    'in conclusion', 'once again', 'remember earlier'
  ];
  const SELF_CORRECTION_CUES = ['actually', 'i mean', 'no wait', 'wait no', 'sorry', 'rather', 'let me rephrase'];
  const FUNCTION_WORDS = new Set([
    'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
    'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as', 'into',
    'and', 'or', 'but', 'if', 'then', 'so', 'that', 'this', 'these', 'those',
    'i', 'you', 'we', 'they', 'he', 'she', 'it', 'my', 'your', 'our', 'their',
    'will', 'would', 'can', 'could', 'should', 'do', 'does', 'did', 'have', 'has', 'had'
  ]);

  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function round3(n) {
    return Math.round((Number(n) || 0) * 1000) / 1000;
  }

  function normalizeToken(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}'-]+/gu, ' ')
      .trim();
  }

  function tokenizeWords(text) {
    const clean = normalizeToken(text);
    return clean ? clean.split(/\s+/).filter(Boolean) : [];
  }

  function jaccardSimilarity(tokensA, tokensB) {
    const a = new Set(tokensA);
    const b = new Set(tokensB);
    if (a.size === 0 || b.size === 0) return 0;
    let intersection = 0;
    for (const item of a) {
      if (b.has(item)) intersection += 1;
    }
    const union = a.size + b.size - intersection;
    return union > 0 ? intersection / union : 0;
  }

  function extractContentTerms(text) {
    return tokenizeWords(text).filter(w => w.length >= 3 && !FUNCTION_WORDS.has(w) && !STRICT_FILLERS.has(w));
  }

  function parseTimestampToken(raw) {
    const str = String(raw || '').trim().replace(',', '.');
    if (!str) return null;
    if (/^\d+(?:\.\d+)?$/.test(str)) return Number(str);
    const parts = str.split(':').map(Number);
    if (parts.some(Number.isNaN)) return null;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return null;
  }

  /**
   * Parses SRT, bracketed timestamp lines ("[0.00-2.50] Text"), or structured JSON into
   * canonical { words, sentences, sourceDurationSec }.
   */
  function parseTimedTranscriptText(rawInput, defaultDurationSec = 0) {
    if (rawInput && typeof rawInput === 'object') {
      const words = Array.isArray(rawInput.words) ? rawInput.words.map((w, idx) => ({
        wordId: w.wordId || `w_${idx + 1}`,
        text: String(w.text || '').trim(),
        normalized: normalizeToken(w.text),
        startSec: Math.max(0, Number(w.startSec ?? w.start ?? 0)),
        endSec: Math.max(Number(w.startSec ?? w.start ?? 0) + 0.05, Number(w.endSec ?? w.end ?? 0)),
        confidence: w.confidence !== undefined ? Number(w.confidence) : 0.9,
        timingSource: w.timingSource || w.timing_source || 'asr_word',
        speakerId: w.speakerId || w.speaker || 'speaker_1'
      })).filter(w => w.text) : [];

      let sentences = Array.isArray(rawInput.sentences) ? rawInput.sentences.map((s, idx) => ({
        sentenceId: s.sentenceId || `s_${idx + 1}`,
        text: String(s.text || '').trim(),
        startSec: Math.max(0, Number(s.startSec ?? s.start ?? 0)),
        endSec: Math.max(Number(s.startSec ?? s.start ?? 0) + 0.1, Number(s.endSec ?? s.end ?? 0)),
        speakerId: s.speakerId || s.speaker || 'speaker_1',
        timingSource: s.timingSource || s.timing_source || 'asr_segment',
        wordIds: Array.isArray(s.wordIds) ? [...s.wordIds] : []
      })) : [];

      if (sentences.length === 0 && words.length > 0) {
        sentences = segmentWordsIntoSentencesClient(words);
      } else if (words.length === 0 && sentences.length > 0) {
        const built = expandSentencesToWords(sentences);
        words.push(...built);
      }

      const maxEnd = Math.max(
        Number(defaultDurationSec) || 0,
        words.reduce((m, w) => Math.max(m, w.endSec), 0),
        sentences.reduce((m, s) => Math.max(m, s.endSec), 0)
      );
      const timingSource = rawInput.timingSource || (
        words.length > 0 && words.every(word => word.timingSource === 'asr_word')
          ? 'asr_word'
          : 'estimated'
      );
      return { words, sentences, sourceDurationSec: round3(maxEnd), timingSource };
    }

    const raw = String(rawInput || '').trim();
    if (!raw) return { words: [], sentences: [], sourceDurationSec: Number(defaultDurationSec) || 0 };

    if (raw.startsWith('{') || raw.startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parseTimedTranscriptText({ sentences: parsed }, defaultDurationSec);
        }
        return parseTimedTranscriptText(parsed, defaultDurationSec);
      } catch (_) {
        // Fall through to line/SRT parsing
      }
    }

    const sentences = [];
    // Try SRT / VTT cue blocks
    const cueRegex = /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3}|\d{1,2}:\d{2}[,.]\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|\s*$)/g;
    let match;
    while ((match = cueRegex.exec(raw)) !== null) {
      const startSec = parseTimestampToken(match[1]);
      const endSec = parseTimestampToken(match[2]);
      const text = match[3].replace(/\r?\n/g, ' ').trim();
      if (startSec !== null && endSec !== null && endSec > startSec && text) {
        sentences.push({
          sentenceId: `s_${sentences.length + 1}`,
          text,
          startSec: round3(startSec),
          endSec: round3(endSec),
          speakerId: 'speaker_1',
          wordIds: []
        });
      }
    }

    // Fallback: bracketed lines like "[0.00-2.50] Speaker 1: Today I will explain..."
    if (sentences.length === 0) {
      const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      for (const line of lines) {
        const lineMatch = line.match(/^\[?\s*([\d:.]+)\s*(?:-|to|–|->)\s*([\d:.]+)\s*\]?\s*(?:([^:]{1,24}):\s*)?(.+)$/i);
        if (lineMatch) {
          const startSec = parseTimestampToken(lineMatch[1]);
          const endSec = parseTimestampToken(lineMatch[2]);
          const speakerId = (lineMatch[3] || 'speaker_1').trim();
          const text = lineMatch[4].trim();
          if (startSec !== null && endSec !== null && endSec > startSec && text) {
            sentences.push({
              sentenceId: `s_${sentences.length + 1}`,
              text,
              startSec: round3(startSec),
              endSec: round3(endSec),
              speakerId,
              wordIds: []
            });
          }
        }
      }
    }

    const words = expandSentencesToWords(sentences);
    const maxEnd = Math.max(
      Number(defaultDurationSec) || 0,
      sentences.reduce((m, s) => Math.max(m, s.endSec), 0)
    );
    return { words, sentences, sourceDurationSec: round3(maxEnd) };
  }

  function expandSentencesToWords(sentences) {
    const words = [];
    for (const sent of sentences) {
      const tokens = String(sent.text || '').trim().split(/\s+/).filter(Boolean);
      const count = tokens.length || 1;
      const dur = Math.max(0.1, sent.endSec - sent.startSec);
      const step = dur / count;
      sent.wordIds = [];
      for (let i = 0; i < tokens.length; i++) {
        const wStart = round3(sent.startSec + i * step);
        const wEnd = round3(Math.max(wStart + 0.03, sent.startSec + (i + 1) * step));
        const wordId = `w_${words.length + 1}`;
        sent.wordIds.push(wordId);
        words.push({
          wordId,
          text: tokens[i],
          normalized: normalizeToken(tokens[i]),
          startSec: wStart,
          endSec: wEnd,
          confidence: 0.9,
          timingSource: 'estimated',
          speakerId: sent.speakerId || 'speaker_1'
        });
      }
    }
    return words;
  }

  function segmentWordsIntoSentencesClient(words) {
    const sentences = [];
    let bucket = [];
    const flush = () => {
      if (bucket.length === 0) return;
      sentences.push({
        sentenceId: `s_${sentences.length + 1}`,
        text: bucket.map(w => w.text).join(' ').trim(),
        startSec: bucket[0].startSec,
        endSec: bucket[bucket.length - 1].endSec,
        speakerId: bucket[0].speakerId || 'speaker_1',
        timingSource: bucket.every(w => w.timingSource === 'asr_word') ? 'asr_word' : 'estimated',
        wordIds: bucket.map(w => w.wordId)
      });
      bucket = [];
    };

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const prev = words[i - 1];
      if (prev && (w.speakerId !== prev.speakerId || (w.startSec - prev.endSec) >= 0.95)) {
        flush();
      }
      bucket.push(w);
      if (/[.!?।]$/.test(w.text)) flush();
    }
    flush();
    return sentences;
  }

  /**
   * Client-side transcript & silence intelligence analyzer mirroring backend schema cleanly.
   */
  function runLocalTranscriptIntelligence({ projectId = null, transcript = { words: [], sentences: [] }, silenceRanges = [], sourceDurationSec = 0 } = {}) {
    const words = transcript.words || [];
    const sentences = transcript.sentences || [];
    const dur = Math.max(
      Number(sourceDurationSec) || 0,
      words.reduce((m, w) => Math.max(m, w.endSec), 0),
      sentences.reduce((m, s) => Math.max(m, s.endSec), 0)
    );
    const suggestions = [];
    const mkId = (prefix) => `${prefix}_${suggestions.length + 1}_${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    const attachBoundaryWarning = (startSec, endSec) => {
      for (const w of words) {
        if (w.endSec <= startSec && (startSec - w.endSec) < WORD_BOUNDARY_GUARD_SEC) {
          return `Cut starts ${(startSec - w.endSec).toFixed(3)}s after word "${w.text}".`;
        }
        if (w.startSec >= endSec && (w.startSec - endSec) < WORD_BOUNDARY_GUARD_SEC) {
          return `Cut ends ${(w.startSec - endSec).toFixed(3)}s before word "${w.text}".`;
        }
      }
      return null;
    };

    // 1. Repeated takes + Best take scoring (adjacent / nearby same-speaker retakes)
    const retakeUsed = new Set();
    for (let i = 0; i < sentences.length; i++) {
      if (retakeUsed.has(i)) continue;
      const group = [i];
      const baseTokens = tokenizeWords(sentences[i].text);
      if (baseTokens.length < 2) continue;

      for (let j = i + 1; j < Math.min(sentences.length, i + 4); j++) {
        if (sentences[j].speakerId !== sentences[i].speakerId) break;
        const candTokens = tokenizeWords(sentences[j].text);
        const sim = jaccardSimilarity(baseTokens, candTokens);
        const prefixLen = Math.min(3, baseTokens.length, candTokens.length);
        let sharedPrefix = 0;
        for (let k = 0; k < prefixLen; k++) {
          if (baseTokens[k] === candTokens[k]) sharedPrefix += 1;
          else break;
        }
        if (sim >= 0.68 || (prefixLen >= 2 && sharedPrefix === prefixLen)) {
          group.push(j);
        }
      }

      if (group.length >= 2) {
        let bestIdx = group[group.length - 1];
        let bestScore = -Infinity;
        for (const idx of group) {
          retakeUsed.add(idx);
          const s = sentences[idx];
          const toks = tokenizeWords(s.text);
          const fillers = toks.filter(t => STRICT_FILLERS.has(t)).length;
          const endedCleanly = /[.!?।]$/.test(s.text.trim()) ? 0.15 : 0;
          const score = Math.min(1, toks.length / 10) * 0.6 - fillers * 0.25 + endedCleanly + (idx === group[group.length - 1] ? 0.08 : 0);
          if (score > bestScore) {
            bestScore = score;
            bestIdx = idx;
          }
        }
        const bestSent = sentences[bestIdx];
        const altIds = [];
        for (const idx of group) {
          if (idx === bestIdx) continue;
          const s = sentences[idx];
          const sid = mkId('retake');
          altIds.push(sid);
          suggestions.push({
            suggestionId: sid,
            projectId,
            analysisType: 'repeated_take',
            sourceStartSec: s.startSec,
            sourceEndSec: s.endSec,
            transcriptStartWordId: s.wordIds?.[0] || null,
            transcriptEndWordId: s.wordIds?.[s.wordIds.length - 1] || null,
            originalText: s.text,
            proposedReplacement: bestSent.text,
            suggestedAction: 'cut',
            reason: `Superseded repeated take (${group.length} attempts); stronger take kept at ${bestSent.startSec.toFixed(2)}s.`,
            confidence: 0.88,
            severity: 'high',
            alternativeTakeIds: [bestSent.sentenceId],
            reviewStatus: 'pending',
            adjustedStartSec: null,
            adjustedEndSec: null,
            cutQualityWarning: attachBoundaryWarning(s.startSec, s.endSec),
            createdAt: now
          });
        }
        suggestions.push({
          suggestionId: mkId('best'),
          projectId,
          analysisType: 'best_take',
          sourceStartSec: bestSent.startSec,
          sourceEndSec: bestSent.endSec,
          transcriptStartWordId: bestSent.wordIds?.[0] || null,
          transcriptEndWordId: bestSent.wordIds?.[bestSent.wordIds.length - 1] || null,
          originalText: bestSent.text,
          proposedReplacement: null,
          suggestedAction: 'keep_best_take',
          reason: `Recommended best take among ${group.length} takes based on completeness and fluency.`,
          confidence: 0.85,
          severity: 'low',
          alternativeTakeIds: altIds,
          reviewStatus: 'pending',
          adjustedStartSec: null,
          adjustedEndSec: null,
          cutQualityWarning: null,
          createdAt: now
        });
      }
    }

    // 2. Semantic repetition (non-adjacent review-only duplicates)
    for (let i = 0; i < sentences.length; i++) {
      if (retakeUsed.has(i)) continue;
      const termsA = extractContentTerms(sentences[i].text);
      if (termsA.length < 3) continue;
      for (let j = i + 2; j < sentences.length; j++) {
        if (retakeUsed.has(j)) continue;
        const lowerB = sentences[j].text.toLowerCase();
        if (RECAP_MARKERS.some(m => lowerB.includes(m))) continue;
        const termsB = extractContentTerms(sentences[j].text);
        if (termsB.length < 3) continue;
        const sim = jaccardSimilarity(termsA, termsB);
        if (sim >= 0.45) {
          suggestions.push({
            suggestionId: mkId('sem'),
            projectId,
            analysisType: 'semantic_repetition',
            sourceStartSec: sentences[j].startSec,
            sourceEndSec: sentences[j].endSec,
            transcriptStartWordId: sentences[j].wordIds?.[0] || null,
            transcriptEndWordId: sentences[j].wordIds?.[sentences[j].wordIds.length - 1] || null,
            originalText: sentences[j].text,
            proposedReplacement: null,
            suggestedAction: 'review_duplicate',
            reason: `Explains a similar concept previously covered at ${sentences[i].startSec.toFixed(2)}s (review-only; not auto-cut).`,
            confidence: round3(Math.min(0.92, sim + 0.15)),
            severity: 'medium',
            alternativeTakeIds: [sentences[i].sentenceId],
            reviewStatus: 'pending',
            adjustedStartSec: null,
            adjustedEndSec: null,
            cutQualityWarning: null,
            createdAt: now
          });
          break;
        }
      }
    }

    // 3. False starts & self-corrections
    for (const s of sentences) {
      const cleanNorm = normalizeToken(s.text);
      if (SHORT_VALID_REPLIES.has(cleanNorm) && tokenizeWords(s.text).length <= 2) continue;
      const lower = s.text.toLowerCase();
      for (const cue of SELF_CORRECTION_CUES) {
        const idx = lower.indexOf(cue);
        if (idx > 2) {
          const beforeText = s.text.slice(0, idx).replace(/[\s,.\-—…]+$/, '').trim();
          const beforeToks = tokenizeWords(beforeText);
          if (beforeToks.length >= 1) {
            const totalToks = Math.max(1, tokenizeWords(s.text).length);
            const ratio = Math.min(0.85, Math.max(0.15, beforeToks.length / totalToks));
            const cutEnd = round3(s.startSec + (s.endSec - s.startSec) * ratio);
            if (cutEnd > s.startSec + 0.1) {
              suggestions.push({
                suggestionId: mkId('fs'),
                projectId,
                analysisType: 'false_start',
                sourceStartSec: s.startSec,
                sourceEndSec: cutEnd,
                transcriptStartWordId: s.wordIds?.[0] || null,
                transcriptEndWordId: null,
                originalText: beforeText,
                proposedReplacement: s.text.slice(idx).trim(),
                suggestedAction: 'cut',
                reason: `Abandoned false start followed by self-correction cue "${cue}".`,
                confidence: 0.84,
                severity: 'medium',
                alternativeTakeIds: [],
                reviewStatus: 'pending',
                adjustedStartSec: null,
                adjustedEndSec: null,
                cutQualityWarning: attachBoundaryWarning(s.startSec, cutEnd),
                createdAt: now
              });
              break;
            }
          }
        }
      }
    }

    // 4. Fillers & stutters
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const norm = w.normalized || normalizeToken(w.text);
      if (STRICT_FILLERS.has(norm)) {
        suggestions.push({
          suggestionId: mkId('fil'),
          projectId,
          analysisType: 'filler_disfluency',
          sourceStartSec: w.startSec,
          sourceEndSec: w.endSec,
          transcriptStartWordId: w.wordId,
          transcriptEndWordId: w.wordId,
          originalText: w.text,
          proposedReplacement: '',
          suggestedAction: 'cut',
          reason: `Vocal filler "${w.text}".`,
          confidence: 0.9,
          severity: 'low',
          alternativeTakeIds: [],
          reviewStatus: 'pending',
          adjustedStartSec: null,
          adjustedEndSec: null,
          cutQualityWarning: attachBoundaryWarning(w.startSec, w.endSec),
          createdAt: now
        });
      } else if (norm === 'like') {
        const prev = words[i - 1]?.normalized || '';
        const next = words[i + 1]?.normalized || '';
        const validVerbPrev = ['really', 'would', 'will', 'do', 'dont', 'did', 'looks', 'look', 'feels', 'sounds', 'seems', 'i', 'you', 'we', 'they'].includes(prev);
        const disfluentCue = /,$/.test(words[i - 1]?.text || '') || /,$/.test(w.text) || ['um', 'uh', 'the', 'to', 'so'].includes(next);
        if (!validVerbPrev && disfluentCue) {
          suggestions.push({
            suggestionId: mkId('fil'),
            projectId,
            analysisType: 'filler_disfluency',
            sourceStartSec: w.startSec,
            sourceEndSec: w.endSec,
            transcriptStartWordId: w.wordId,
            transcriptEndWordId: w.wordId,
            originalText: w.text,
            proposedReplacement: '',
            suggestedAction: 'cut',
            reason: `Disfluent filler "like" without grammatical verb/comparison role.`,
            confidence: 0.72,
            severity: 'low',
            alternativeTakeIds: [],
            reviewStatus: 'pending',
            adjustedStartSec: null,
            adjustedEndSec: null,
            cutQualityWarning: attachBoundaryWarning(w.startSec, w.endSec),
            createdAt: now
          });
        }
      }

      const prevW = words[i - 1];
      if (prevW && prevW.speakerId === w.speakerId && prevW.normalized === norm && norm.length > 0 && !PRESERVED_EMPHASIS_WORDS.has(norm)) {
        suggestions.push({
          suggestionId: mkId('stut'),
          projectId,
          analysisType: 'filler_disfluency',
          sourceStartSec: prevW.startSec,
          sourceEndSec: prevW.endSec,
          transcriptStartWordId: prevW.wordId,
          transcriptEndWordId: prevW.wordId,
          originalText: `${prevW.text} ${w.text}`,
          proposedReplacement: w.text,
          suggestedAction: 'cut',
          reason: `Accidental repeated word ("${prevW.text} ${w.text}").`,
          confidence: 0.89,
          severity: 'medium',
          alternativeTakeIds: [],
          reviewStatus: 'pending',
          adjustedStartSec: null,
          adjustedEndSec: null,
          cutQualityWarning: attachBoundaryWarning(prevW.startSec, prevW.endSec),
          createdAt: now
        });
      }
    }

    // 5. Speech-aware long pauses (breath-padded, preserving natural dramatic pauses < 1.1s)
    const gapCandidates = [];
    for (let i = 1; i < words.length; i++) {
      const gap = words[i].startSec - words[i - 1].endSec;
      if (gap >= 1.1) {
        gapCandidates.push({ startSec: words[i - 1].endSec, endSec: words[i].startSec });
      }
    }
    for (const sr of silenceRanges || []) {
      const sStart = Number(sr.startSec) || 0;
      const sEnd = Number(sr.endSec) || 0;
      if (sEnd - sStart >= 1.1) {
        const overlapsWord = words.some(w => w.startSec < sEnd - 0.1 && w.endSec > sStart + 0.1);
        if (!overlapsWord) gapCandidates.push({ startSec: sStart, endSec: sEnd });
      }
    }
    for (const gp of gapCandidates) {
      const trimmedStart = round3(gp.startSec + 0.22);
      const trimmedEnd = round3(gp.endSec - 0.15);
      if (trimmedEnd - trimmedStart >= 0.45) {
        suggestions.push({
          suggestionId: mkId('pause'),
          projectId,
          analysisType: 'long_pause',
          sourceStartSec: trimmedStart,
          sourceEndSec: trimmedEnd,
          transcriptStartWordId: null,
          transcriptEndWordId: null,
          originalText: `[Silence ${(gp.endSec - gp.startSec).toFixed(2)}s]`,
          proposedReplacement: '[Breath 0.37s]',
          suggestedAction: 'cut',
          reason: `Long pause (${(gp.endSec - gp.startSec).toFixed(2)}s); keeps 0.37s natural breathing room.`,
          confidence: 0.91,
          severity: 'medium',
          alternativeTakeIds: [],
          reviewStatus: 'pending',
          adjustedStartSec: null,
          adjustedEndSec: null,
          cutQualityWarning: attachBoundaryWarning(trimmedStart, trimmedEnd),
          createdAt: now
        });
      }
    }

    // 6. Topic / scene sections
    if (sentences.length > 0) {
      let sectionStart = sentences[0].startSec;
      let sectionIdx = 1;
      for (let i = 1; i < sentences.length; i++) {
        const gap = sentences[i].startSec - sentences[i - 1].endSec;
        const sim = jaccardSimilarity(extractContentTerms(sentences[i - 1].text), extractContentTerms(sentences[i].text));
        if (gap >= 1.8 || (i % 4 === 0 && sim < 0.15)) {
          suggestions.push({
            suggestionId: mkId('topic'),
            projectId,
            analysisType: 'topic_scene',
            sourceStartSec: sectionStart,
            sourceEndSec: sentences[i - 1].endSec,
            transcriptStartWordId: sentences[i - 1].wordIds?.[0] || null,
            transcriptEndWordId: null,
            originalText: `Section ${sectionIdx}: ${sentences[Math.max(0, i - 2)].text.slice(0, 48)}`,
            proposedReplacement: null,
            suggestedAction: 'section_marker',
            reason: `Topic / pause shift detected (${gap.toFixed(2)}s pause).`,
            confidence: 0.74,
            severity: 'low',
            alternativeTakeIds: [],
            reviewStatus: 'pending',
            adjustedStartSec: null,
            adjustedEndSec: null,
            cutQualityWarning: null,
            createdAt: now
          });
          sectionIdx += 1;
          sectionStart = sentences[i].startSec;
        }
      }
      const last = sentences[sentences.length - 1];
      suggestions.push({
        suggestionId: mkId('topic'),
        projectId,
        analysisType: 'topic_scene',
        sourceStartSec: sectionStart,
        sourceEndSec: last.endSec,
        transcriptStartWordId: null,
        transcriptEndWordId: null,
        originalText: `Section ${sectionIdx}: ${last.text.slice(0, 48)}`,
        proposedReplacement: null,
        suggestedAction: 'section_marker',
        reason: 'Final topic section.',
        confidence: 0.74,
        severity: 'low',
        alternativeTakeIds: [],
        reviewStatus: 'pending',
        adjustedStartSec: null,
        adjustedEndSec: null,
        cutQualityWarning: null,
        createdAt: now
      });
    }

    suggestions.sort((a, b) => a.sourceStartSec - b.sourceStartSec);
    return {
      projectId,
      sourceDurationSec: dur,
      transcript: { words, sentences },
      suggestions
    };
  }

  function getEffectiveCutRangeClient(sug) {
    if (sug.reviewStatus === 'adjusted' && sug.adjustedStartSec !== null && sug.adjustedEndSec !== null) {
      return { startSec: Number(sug.adjustedStartSec), endSec: Number(sug.adjustedEndSec) };
    }
    return { startSec: Number(sug.sourceStartSec), endSec: Number(sug.sourceEndSec) };
  }

  function mergeIntervals(intervals, sourceDurationSec) {
    const srcDur = Math.max(0, Number(sourceDurationSec) || 0);
    const cleaned = (intervals || [])
      .map(c => ({
        start: Math.max(0, Number(c.start ?? c.startSec) || 0),
        end: Math.min(srcDur, Number(c.end ?? c.endSec) || 0)
      }))
      .filter(c => c.end > c.start)
      .sort((a, b) => a.start - b.start);

    if (cleaned.length === 0) return [];
    const merged = [{ ...cleaned[0] }];
    for (let i = 1; i < cleaned.length; i++) {
      const last = merged[merged.length - 1];
      if (cleaned[i].start <= last.end + 0.001) {
        last.end = Math.max(last.end, cleaned[i].end);
      } else {
        merged.push({ ...cleaned[i] });
      }
    }
    return merged;
  }

  /**
   * Computes surviving keepRanges from accepted legacy cuts AND accepted/adjusted cut suggestions.
   */
  function computeKeepRangesClient(sourceDurationSec, projectOrSuggestions) {
    const srcDur = Math.max(0, Number(sourceDurationSec) || 0);
    const suggestions = Array.isArray(projectOrSuggestions)
      ? projectOrSuggestions
      : (projectOrSuggestions?.suggestions || []);
    const legacyCuts = Array.isArray(projectOrSuggestions)
      ? []
      : (projectOrSuggestions?.proposedCuts || []);

    const rawCuts = [
      ...suggestions
        .filter(s => (s.reviewStatus === 'accepted' || s.reviewStatus === 'adjusted') && s.suggestedAction === 'cut')
        .map(s => getEffectiveCutRangeClient(s)),
      ...legacyCuts
        .filter(c => c && c.accepted)
        .map(c => ({ startSec: c.startSec, endSec: c.endSec }))
    ];

    const cutIntervals = mergeIntervals(rawCuts, srcDur);
    const keepRanges = [];
    let cursor = 0;
    for (const cut of cutIntervals) {
      if (cut.start - cursor >= MIN_KEEP_SEC) {
        keepRanges.push({
          startSec: round3(cursor),
          endSec: round3(cut.start),
          durationSec: round3(cut.start - cursor)
        });
      }
      cursor = Math.max(cursor, cut.end);
    }
    if (srcDur - cursor >= MIN_KEEP_SEC) {
      keepRanges.push({
        startSec: round3(cursor),
        endSec: round3(srcDur),
        durationSec: round3(srcDur - cursor)
      });
    }

    const editedDurationSec = round3(keepRanges.reduce((sum, r) => sum + r.durationSec, 0));
    return {
      keepRanges,
      cutIntervals: cutIntervals.map(c => ({ startSec: round3(c.start), endSec: round3(c.end) })),
      editedDurationSec,
      removedDurationSec: round3(Math.max(0, srcDur - editedDurationSec))
    };
  }

  function remapCaptionsToKeepRangesClient(captions = [], keepRanges = []) {
    const remapped = [];
    let editedOffset = 0;
    const mappedRanges = (keepRanges || []).map(r => {
      const entry = { ...r, editedStartSec: round3(editedOffset), editedEndSec: round3(editedOffset + (r.endSec - r.startSec)) };
      editedOffset += (r.endSec - r.startSec);
      return entry;
    });

    for (const cap of captions || []) {
      const capStart = Number(cap.startSec ?? cap.start) || 0;
      const capEnd = Number(cap.endSec ?? cap.end) || 0;
      if (capEnd <= capStart) continue;

      for (const seg of mappedRanges) {
        const overlapStart = Math.max(capStart, seg.startSec);
        const overlapEnd = Math.min(capEnd, seg.endSec);
        if (overlapEnd - overlapStart >= 0.05) {
          const newStart = round3(seg.editedStartSec + (overlapStart - seg.startSec));
          const newEnd = round3(seg.editedStartSec + (overlapEnd - seg.startSec));
          remapped.push({
            ...cap,
            start: newStart,
            end: newEnd,
            startSec: newStart,
            endSec: newEnd
          });
        }
      }
    }
    return remapped;
  }

  /**
   * Computes resulting duration after subtracting the union of accepted cut intervals.
   * Matches backend RoughCutStudioService.calculateEditedDuration().
   */
  function calculateIntervalUnionDuration(sourceDurationSec, proposedCuts = []) {
    const srcDur = Math.max(0, Number(sourceDurationSec) || 0);
    const accepted = (proposedCuts || [])
      .filter(c => c && (c.accepted || ((c.reviewStatus === 'accepted' || c.reviewStatus === 'adjusted') && c.suggestedAction === 'cut')))
      .map(c => {
        const r = c.suggestedAction ? getEffectiveCutRangeClient(c) : c;
        return {
          start: Math.max(0, Number(r.startSec) || 0),
          end: Math.min(srcDur, Number(r.endSec) || 0)
        };
      })
      .filter(c => c.end > c.start)
      .sort((a, b) => a.start - b.start);

    if (accepted.length === 0) return srcDur;

    const merged = mergeIntervals(accepted, srcDur);
    const cutSec = merged.reduce((sum, interval) => sum + (interval.end - interval.start), 0);
    return round3(Math.max(0, srcDur - cutSec));
  }

  /**
   * Scans mono/multi-channel PCM samples (from browser Web Audio AudioBuffer) for silent regions.
   */
  function detectPcmSilenceRanges(channelData, sampleRate, { thresholdDb = -30, minSilenceSec = 0.5 } = {}) {
    if (!channelData || !channelData.length || !sampleRate) return [];
    const ampThreshold = Math.pow(10, thresholdDb / 20);
    const windowSize = Math.max(1, Math.floor(sampleRate * 0.05));
    const ranges = [];
    let silenceStartSample = null;

    for (let i = 0; i < channelData.length; i += windowSize) {
      const end = Math.min(channelData.length, i + windowSize);
      let peak = 0;
      for (let j = i; j < end; j++) {
        const abs = Math.abs(channelData[j]);
        if (abs > peak) peak = abs;
      }
      if (peak < ampThreshold) {
        if (silenceStartSample === null) silenceStartSample = i;
      } else if (silenceStartSample !== null) {
        const startSec = silenceStartSample / sampleRate;
        const endSec = i / sampleRate;
        if (endSec - startSec >= minSilenceSec) {
          ranges.push({
            startSec: round3(startSec),
            endSec: round3(endSec),
            durationSec: round3(endSec - startSec),
            reason: 'silence_pause',
            accepted: false
          });
        }
        silenceStartSample = null;
      }
    }

    if (silenceStartSample !== null) {
      const startSec = silenceStartSample / sampleRate;
      const endSec = channelData.length / sampleRate;
      if (endSec - startSec >= minSilenceSec) {
        ranges.push({
          startSec: round3(startSec),
          endSec: round3(endSec),
          durationSec: round3(endSec - startSec),
          reason: 'silence_pause',
          accepted: false
        });
      }
    }

    return ranges;
  }

  class RoughCutWorkspaceController {
    constructor(options = {}) {
      this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.projects = this._load();
      this.activeProjectId = this.projects[0]?.id || null;
      this.activeCategoryFilter = 'all';
      this.previewMode = 'before';
    }

    _load() {
      if (!this.storage) return [];
      try {
        const raw = this.storage.getItem(ROUGH_CUT_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }

    _save() {
      if (!this.storage) return;
      try {
        this.storage.setItem(ROUGH_CUT_STORAGE_KEY, JSON.stringify(this.projects));
      } catch (_) {}
    }

    getActiveProject() {
      return this.projects.find(p => p.id === this.activeProjectId) || null;
    }

    createProject({ title = 'Untitled Rough Cut', sourceDurationSec = 0, sourceFileName = '', primaryAssetMeta = null } = {}) {
      const dur = Number(sourceDurationSec);
      if (!dur || dur <= 0) throw new Error('Valid sourceDurationSec > 0 is required.');
      const id = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const timelineDocument = StudioEngine
        ? StudioEngine.createTimelineDocument({
          sourceDurationSec: dur,
          primaryAssetId: `primary_${id}`,
          primaryAssetMeta: { fileName: sourceFileName || 'primary_video.mp4', durationSec: dur, ...(primaryAssetMeta || {}) }
        })
        : null;

      const project = {
        id,
        workflowType: 'rough_cut',
        title,
        sourceFileName,
        sourceDurationSec: dur,
        proposedCuts: [],
        suggestions: [],
        transcript: { words: [], sentences: [] },
        silenceRanges: [],
        attachedScript: null,
        scriptMatch: null,
        manualScriptOverrides: {},
        timelineDocument,
        selectedClipId: timelineDocument?.tracks?.[0]?.clips?.[0]?.clipId || null,
        undoStack: [],
        redoStack: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      this.projects.unshift(project);
      this.activeProjectId = id;
      this._save();
      return project;
    }

    _ensureTimelineDocument(proj) {
      if (!StudioEngine) return null;
      if (!proj.timelineDocument || !Array.isArray(proj.timelineDocument.tracks)) {
        proj.timelineDocument = StudioEngine.createTimelineDocument({
          sourceDurationSec: proj.sourceDurationSec,
          primaryAssetId: `primary_${proj.id}`,
          primaryAssetMeta: { fileName: proj.sourceFileName || 'primary_video.mp4', durationSec: proj.sourceDurationSec }
        });
      }
      return proj.timelineDocument;
    }

    _syncBaseTimeline(proj) {
      const doc = this._ensureTimelineDocument(proj);
      if (!doc || !StudioEngine) return;
      const { keepRanges } = computeKeepRangesClient(proj.sourceDurationSec, proj);
      const sourceSequence = Array.isArray(proj.sourceSequenceClips) ? proj.sourceSequenceClips : null;
      if (!sourceSequence || sourceSequence.length < 2) {
        StudioEngine.syncBaseTracksFromKeepRanges(doc, keepRanges, { primaryAssetId: doc.primaryAssetId });
        return;
      }

      // Preserve each uploaded source asset while applying keep-ranges in the
      // assembled source-sequence coordinate system. Never collapse a multi-file
      // sequence back into the first uploaded file.
      const baseTrack = (doc.tracks || []).find(track => track.trackId === 'V1');
      if (!baseTrack) return;
      baseTrack.clips = [];
      let outputCursor = 0;
      const orderedSources = sourceSequence.slice().sort((a, b) => a.timelineStartSec - b.timelineStartSec);
      for (const sourceClip of orderedSources) {
        const sourceTimelineStart = Number(sourceClip.timelineStartSec) || 0;
        const sourceTimelineEnd = sourceTimelineStart + (Number(sourceClip.durationSec) || 0);
        for (const range of keepRanges || []) {
          const keepStart = Math.max(sourceTimelineStart, Number(range.startSec) || 0);
          const keepEnd = Math.min(sourceTimelineEnd, Number(range.endSec) || 0);
          if (keepEnd - keepStart < 0.08) continue;
          const sourceInSec = (Number(sourceClip.sourceInSec) || 0) + (keepStart - sourceTimelineStart);
          const sourceOutSec = sourceInSec + (keepEnd - keepStart);
          const created = StudioEngine.applyTimelineOperation(doc, {
            type: 'add_overlay_clip',
            trackId: 'V1',
            assetId: sourceClip.assetId,
            timelineStartSec: outputCursor,
            sourceInSec,
            sourceOutSec,
            durationSec: keepEnd - keepStart,
            overlayMode: 'base',
            muted: Boolean(sourceClip.muted),
            volume: Number(sourceClip.volume ?? 1),
            label: sourceClip.label || 'Recording clip',
            transform: sourceClip.transform || {}
          });
          const clip = created?.clip;
          if (clip) {
            clip.fadeInSec = Number(sourceClip.fadeInSec) || 0;
            clip.fadeOutSec = Number(sourceClip.fadeOutSec) || 0;
            clip.jumpCutCover = JSON.parse(JSON.stringify(sourceClip.jumpCutCover || clip.jumpCutCover));
          }
          outputCursor = round3(outputCursor + (keepEnd - keepStart));
        }
      }
    }

    setProposedCuts(projectId, ranges = []) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      proj.proposedCuts = (ranges || []).map((r, idx) => {
        const startSec = Math.max(0, Number(r.startSec) || 0);
        const endSec = Math.min(proj.sourceDurationSec, Number(r.endSec) || 0);
        if (endSec <= startSec) {
          throw new Error(`Invalid cut range ${startSec}..${endSec}`);
        }
        return {
          cutId: r.cutId || `cut_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
          startSec: round3(startSec),
          endSec: round3(endSec),
          durationSec: round3(endSec - startSec),
          reason: r.reason || 'silence_pause',
          accepted: false
        };
      });
      proj.silenceRanges = proj.proposedCuts.map(c => ({ startSec: c.startSec, endSec: c.endSec }));
      proj.updatedAt = new Date().toISOString();
      this._save();
      return proj;
    }

    setSuggestions(projectId, suggestions = [], { transcript } = {}) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      proj.suggestions = Array.isArray(suggestions) ? suggestions.map(s => ({ ...s, projectId })) : [];
      if (transcript) proj.transcript = transcript;
      proj.undoStack = [];
      proj.redoStack = [];
      this._syncBaseTimeline(proj);
      proj.updatedAt = new Date().toISOString();
      this._save();
      return proj;
    }

    attachAndMatchScript(projectId, scriptText, options = {}) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      if (!StudioEngine) throw new Error('RoughCutStudioEngine is unavailable.');
      if (options.rawTranscript) {
        const parsed = parseTimedTranscriptText(options.rawTranscript, proj.sourceDurationSec);
        if (parsed.sourceDurationSec > proj.sourceDurationSec) proj.sourceDurationSec = parsed.sourceDurationSec;
        proj.transcript = parsed;
      }
      const alignment = StudioEngine.alignScriptToTranscript({
        script: scriptText,
        transcript: proj.transcript,
        manualOverrides: { ...(proj.manualScriptOverrides || {}), ...(options.manualOverrides || {}) }
      });
      proj.attachedScript = alignment.script;
      proj.scriptMatch = alignment;
      proj.updatedAt = new Date().toISOString();
      this._save();
      return alignment;
    }

    correctScriptMatch(projectId, spokenSentenceId, targetScriptSentenceId) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      if (!proj.attachedScript) throw new Error('No script attached.');
      proj.manualScriptOverrides = proj.manualScriptOverrides || {};
      proj.manualScriptOverrides[spokenSentenceId] = targetScriptSentenceId;
      const alignment = StudioEngine.alignScriptToTranscript({
        script: proj.attachedScript,
        transcript: proj.transcript,
        manualOverrides: proj.manualScriptOverrides
      });
      proj.scriptMatch = alignment;
      proj.updatedAt = new Date().toISOString();
      this._save();
      return alignment;
    }

    registerGalleryMedia(projectId, assetMeta) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const doc = this._ensureTimelineDocument(proj);
      const asset = StudioEngine.registerMediaAssetInDocument(doc, assetMeta);
      proj.updatedAt = new Date().toISOString();
      this._save();
      return asset;
    }

    applyTimelineEdit(projectId, op) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const doc = this._ensureTimelineDocument(proj);
      const prevTimeline = JSON.parse(JSON.stringify(doc));
      const result = StudioEngine.applyTimelineOperation(doc, op);
      const nextTimeline = JSON.parse(JSON.stringify(doc));
      proj.undoStack = proj.undoStack || [];
      proj.undoStack.push({ type: 'timeline_op', opType: op.type, prevTimeline, nextTimeline });
      proj.redoStack = [];
      proj.updatedAt = new Date().toISOString();
      this._save();
      return {
        result,
        timelineDocument: doc,
        compositingPlan: StudioEngine.buildCompositingPlan(doc),
        editedDurationSec: StudioEngine.computeTimelineDuration(doc)
      };
    }

    applyJumpCutCover(projectId, { clipId = null, mode = 'medium_punch', scale, x, y } = {}) {
      return this.applyTimelineEdit(projectId, { type: 'apply_jump_cut_cover', clipId, mode, scale, x, y });
    }

    buildCompositingPlan(projectId) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const doc = this._ensureTimelineDocument(proj);
      return StudioEngine.buildCompositingPlan(doc);
    }

    runTranscriptIntelligence(projectId, rawOrStructuredTranscript, options = {}) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const parsed = parseTimedTranscriptText(rawOrStructuredTranscript, proj.sourceDurationSec);
      if (parsed.sourceDurationSec > proj.sourceDurationSec) {
        proj.sourceDurationSec = parsed.sourceDurationSec;
      }
      const analysis = runLocalTranscriptIntelligence({
        projectId: proj.id,
        transcript: parsed,
        silenceRanges: options.silenceRanges || proj.silenceRanges || [],
        sourceDurationSec: proj.sourceDurationSec
      });
      return this.setSuggestions(proj.id, analysis.suggestions, { transcript: analysis.transcript });
    }

    reviewCut(projectId, cutId, accepted) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const cut = proj.proposedCuts.find(c => c.cutId === cutId);
      if (!cut) throw new Error('Cut not found.');
      cut.accepted = Boolean(accepted);
      cut.reviewedAt = new Date().toISOString();
      proj.updatedAt = new Date().toISOString();
      this._save();
      return {
        cut,
        editedDurationSec: calculateIntervalUnionDuration(proj.sourceDurationSec, [...proj.proposedCuts, ...(proj.suggestions || [])])
      };
    }

    reviewSuggestion(projectId, suggestionId, { reviewStatus, adjustedStartSec, adjustedEndSec } = {}) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      if (!['pending', 'accepted', 'rejected', 'adjusted'].includes(reviewStatus)) {
        throw new Error(`Invalid reviewStatus "${reviewStatus}".`);
      }
      const sug = (proj.suggestions || []).find(s => s.suggestionId === suggestionId);
      if (!sug) throw new Error(`Suggestion "${suggestionId}" not found.`);

      let nextAdjStart = sug.adjustedStartSec;
      let nextAdjEnd = sug.adjustedEndSec;
      if (reviewStatus === 'adjusted') {
        const s = Number(adjustedStartSec);
        const e = Number(adjustedEndSec);
        if (Number.isNaN(s) || Number.isNaN(e) || s < 0 || e <= s || e > proj.sourceDurationSec) {
          throw new Error('Adjusted start/end timestamps must satisfy 0 <= start < end <= sourceDurationSec.');
        }
        nextAdjStart = round3(s);
        nextAdjEnd = round3(e);
      }

      const prevTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));
      const changeRecord = {
        suggestionId: sug.suggestionId,
        prevStatus: sug.reviewStatus,
        prevAdjustedStartSec: sug.adjustedStartSec,
        prevAdjustedEndSec: sug.adjustedEndSec,
        nextStatus: reviewStatus,
        nextAdjustedStartSec: nextAdjStart,
        nextAdjustedEndSec: nextAdjEnd
      };

      sug.reviewStatus = reviewStatus;
      sug.adjustedStartSec = nextAdjStart;
      sug.adjustedEndSec = nextAdjEnd;
      sug.reviewedAt = new Date().toISOString();
      this._syncBaseTimeline(proj);
      const nextTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));

      proj.undoStack = proj.undoStack || [];
      proj.undoStack.push({
        type: 'review_single',
        prevTimeline,
        nextTimeline,
        changes: [changeRecord]
      });
      proj.redoStack = [];
      proj.updatedAt = new Date().toISOString();
      this._save();

      return {
        suggestion: sug,
        ...computeKeepRangesClient(proj.sourceDurationSec, proj)
      };
    }

    bulkReviewByCategory(projectId, analysisType, reviewStatus) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      if (!['accepted', 'rejected', 'pending'].includes(reviewStatus)) {
        throw new Error('Bulk reviewStatus must be accepted, rejected, or pending.');
      }
      const prevTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));
      const changes = [];
      for (const s of proj.suggestions || []) {
        const matchesCat = analysisType === 'all' || s.analysisType === analysisType;
        if (matchesCat && s.suggestedAction === 'cut') {
          changes.push({
            suggestionId: s.suggestionId,
            prevStatus: s.reviewStatus,
            prevAdjustedStartSec: s.adjustedStartSec,
            prevAdjustedEndSec: s.adjustedEndSec,
            nextStatus: reviewStatus,
            nextAdjustedStartSec: s.adjustedStartSec,
            nextAdjustedEndSec: s.adjustedEndSec
          });
          s.reviewStatus = reviewStatus;
          s.reviewedAt = new Date().toISOString();
        }
      }
      if (changes.length > 0) {
        this._syncBaseTimeline(proj);
        const nextTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));
        proj.undoStack = proj.undoStack || [];
        proj.undoStack.push({ type: 'review_batch', prevTimeline, nextTimeline, changes });
        proj.redoStack = [];
        proj.updatedAt = new Date().toISOString();
        this._save();
      }
      return {
        updatedCount: changes.length,
        ...computeKeepRangesClient(proj.sourceDurationSec, proj)
      };
    }

    autoApplyConfidentCuts(projectId) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const safeCategories = new Set(['repeated_take', 'false_start', 'filler_disfluency', 'long_pause']);
      const prevTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));
      const changes = [];
      for (const suggestion of proj.suggestions || []) {
        if (!safeCategories.has(suggestion.analysisType) ||
            suggestion.suggestedAction !== 'cut' ||
            suggestion.reviewStatus !== 'pending') continue;
        changes.push({
          suggestionId: suggestion.suggestionId,
          prevStatus: suggestion.reviewStatus,
          prevAdjustedStartSec: suggestion.adjustedStartSec,
          prevAdjustedEndSec: suggestion.adjustedEndSec,
          nextStatus: 'accepted',
          nextAdjustedStartSec: suggestion.adjustedStartSec,
          nextAdjustedEndSec: suggestion.adjustedEndSec
        });
        suggestion.reviewStatus = 'accepted';
        suggestion.reviewedAt = new Date().toISOString();
      }
      if (changes.length > 0) {
        this._syncBaseTimeline(proj);
        const nextTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));
        proj.undoStack = proj.undoStack || [];
        proj.undoStack.push({ type: 'auto_rough_cut', prevTimeline, nextTimeline, changes });
        proj.redoStack = [];
        proj.updatedAt = new Date().toISOString();
        this._save();
      }
      return {
        updatedCount: changes.length,
        autoAcceptedCategories: [...safeCategories],
        ...computeKeepRangesClient(proj.sourceDurationSec, proj)
      };
    }

    undo(projectId) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const op = (proj.undoStack || []).pop();
      if (!op) return { undone: false, ...computeKeepRangesClient(proj.sourceDurationSec, proj) };
      for (const ch of op.changes || []) {
        const sug = (proj.suggestions || []).find(s => s.suggestionId === ch.suggestionId);
        if (sug) {
          sug.reviewStatus = ch.prevStatus;
          sug.adjustedStartSec = ch.prevAdjustedStartSec;
          sug.adjustedEndSec = ch.prevAdjustedEndSec;
        }
      }
      if (op.prevTimeline) {
        op.nextTimeline = op.nextTimeline || JSON.parse(JSON.stringify(this._ensureTimelineDocument(proj)));
        proj.timelineDocument = JSON.parse(JSON.stringify(op.prevTimeline));
      } else {
        this._syncBaseTimeline(proj);
      }
      proj.redoStack = proj.redoStack || [];
      proj.redoStack.push(op);
      proj.updatedAt = new Date().toISOString();
      this._save();
      const dur = op.prevTimeline && StudioEngine ? StudioEngine.computeTimelineDuration(proj.timelineDocument) : null;
      const base = computeKeepRangesClient(proj.sourceDurationSec, proj);
      return { undone: true, ...base, ...(dur !== null ? { editedDurationSec: dur } : {}) };
    }

    redo(projectId) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const op = (proj.redoStack || []).pop();
      if (!op) return { redone: false, ...computeKeepRangesClient(proj.sourceDurationSec, proj) };
      for (const ch of op.changes || []) {
        const sug = (proj.suggestions || []).find(s => s.suggestionId === ch.suggestionId);
        if (sug) {
          sug.reviewStatus = ch.nextStatus;
          sug.adjustedStartSec = ch.nextAdjustedStartSec;
          sug.adjustedEndSec = ch.nextAdjustedEndSec;
        }
      }
      if (op.nextTimeline) {
        proj.timelineDocument = JSON.parse(JSON.stringify(op.nextTimeline));
      } else {
        this._syncBaseTimeline(proj);
      }
      proj.undoStack = proj.undoStack || [];
      proj.undoStack.push(op);
      proj.updatedAt = new Date().toISOString();
      this._save();
      const dur = op.nextTimeline && StudioEngine ? StudioEngine.computeTimelineDuration(proj.timelineDocument) : null;
      const base = computeKeepRangesClient(proj.sourceDurationSec, proj);
      return { redone: true, ...base, ...(dur !== null ? { editedDurationSec: dur } : {}) };
    }

    computeKeepRanges(projectId) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      return computeKeepRangesClient(proj.sourceDurationSec, proj);
    }

    remapCaptions(projectId, captions = []) {
      const { keepRanges } = this.computeKeepRanges(projectId);
      return remapCaptionsToKeepRangesClient(captions, keepRanges);
    }

    generateCmx3600Edl(projectId, fps = 30) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const acceptedLegacy = (proj.proposedCuts || []).filter(c => c.accepted).map(c => ({
        startSec: c.startSec,
        endSec: c.endSec,
        reason: c.reason || 'silence_pause'
      }));
      const acceptedSug = (proj.suggestions || [])
        .filter(s => (s.reviewStatus === 'accepted' || s.reviewStatus === 'adjusted') && s.suggestedAction === 'cut')
        .map(s => ({ ...getEffectiveCutRangeClient(s), reason: `${s.analysisType}: ${s.reason || ''}`.slice(0, 60) }));
      const accepted = [...acceptedLegacy, ...acceptedSug].sort((a, b) => a.startSec - b.startSec);

      const title = (proj.title || 'GANA_ROUGH_CUT').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
      const toTc = (sec) => {
        const totalFrames = Math.round((Number(sec) || 0) * fps);
        const ff = (totalFrames % fps).toString().padStart(2, '0');
        const totalSec = Math.floor(totalFrames / fps);
        const ss = (totalSec % 60).toString().padStart(2, '0');
        const mm = (Math.floor(totalSec / 60) % 60).toString().padStart(2, '0');
        const hh = Math.floor(totalSec / 3600).toString().padStart(2, '0');
        return `${hh}:${mm}:${ss}:${ff}`;
      };

      const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];
      accepted.forEach((c, idx) => {
        const num = (idx + 1).toString().padStart(3, '0');
        lines.push(`${num}  AX       V     C        ${toTc(c.startSec)} ${toTc(c.endSec)} ${toTc(c.startSec)} ${toTc(c.endSec)}`);
        lines.push(`* FROM CLIP NAME: ${proj.sourceFileName || 'SOURCE'}`);
        lines.push(`* COMMENT: ${c.reason || 'cut'}`);
        lines.push('');
      });
      return lines.join('\n');
    }

    generateOtioTimeline(projectId, fps = 30) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const { keepRanges } = computeKeepRangesClient(proj.sourceDurationSec, proj);
      const toRational = (sec) => ({
        OTIO_SCHEMA: 'RationalTime.1',
        rate: fps,
        value: Math.round((Number(sec) || 0) * fps)
      });

      const markers = (proj.suggestions || [])
        .filter(s => s.analysisType === 'topic_scene')
        .map(s => ({
          OTIO_SCHEMA: 'Marker.2',
          name: s.originalText,
          color: 'CYAN',
          marked_range: {
            OTIO_SCHEMA: 'TimeRange.1',
            start_time: toRational(s.sourceStartSec),
            duration: toRational(Math.max(0.1, s.sourceEndSec - s.sourceStartSec))
          },
          metadata: { reason: s.reason }
        }));

      const children = keepRanges.map((r, idx) => ({
        OTIO_SCHEMA: 'Clip.2',
        name: `${proj.title || 'Source'}_Keep_${idx + 1}`,
        media_reference: {
          OTIO_SCHEMA: 'MissingReference.1',
          available_range: {
            OTIO_SCHEMA: 'TimeRange.1',
            start_time: toRational(0),
            duration: toRational(proj.sourceDurationSec)
          }
        },
        source_range: {
          OTIO_SCHEMA: 'TimeRange.1',
          start_time: toRational(r.startSec),
          duration: toRational(r.durationSec)
        }
      }));

      return {
        OTIO_SCHEMA: 'Timeline.1',
        name: proj.title || 'Gana Rough Cut',
        tracks: {
          OTIO_SCHEMA: 'Stack.1',
          name: 'tracks',
          children: [
            {
              OTIO_SCHEMA: 'Track.1',
              name: 'Video Main',
              kind: 'Video',
              markers,
              children
            }
          ]
        }
      };
    }

    async promoteToCaptionStudio(projectId, appStore, options = {}) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      if (!appStore || typeof appStore.createProject !== 'function') {
        throw new Error('Caption Studio store is unavailable.');
      }
      const { keepRanges, editedDurationSec } = computeKeepRangesClient(proj.sourceDurationSec, proj);
      const sourceCaptions = Array.isArray(options.sourceCaptions) ? options.sourceCaptions : [];
      const remappedCaptions = sourceCaptions.length > 0
        ? remapCaptionsToKeepRangesClient(sourceCaptions, keepRanges)
        : [];
      const created = await appStore.createProject({
        title: `${proj.title} (Captions)`,
        aspectRatio: '9:16',
        duration: editedDurationSec,
        captions: remappedCaptions,
        originRoughCutId: proj.id
      });
      return created;
    }
  }

  class NleBridgeWorkspaceController {
    /**
     * Read-only subtitle/caption interchange formatter.
     * Supports srt, vtt, fcpxml, premiere_marker_csv.
     * Strictly rejects CMX 3600 EDL (which belongs to Rough Cut Studio).
     */
    formatCaptionInterchange(format, captions = [], options = {}) {
      const norm = String(format || '').toLowerCase().trim();
      if (norm === 'cmx3600' || norm === 'cmx3600_edl' || norm === 'edl') {
        throw new Error('CMX 3600 EDL is a rough-cut edit decision format, not a caption export format. Use AI Rough Cut Studio for EDL.');
      }

      const list = Array.isArray(captions) ? captions : [];
      if (norm === 'srt') {
        const fmt = (sec) => {
          const s = Math.max(0, Number(sec) || 0);
          const h = Math.floor(s / 3600).toString().padStart(2, '0');
          const m = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
          const sc = Math.floor(s % 60).toString().padStart(2, '0');
          const ms = Math.floor((s % 1) * 1000).toString().padStart(3, '0');
          return `${h}:${m}:${sc},${ms}`;
        };
        return list.map((c, i) => `${i + 1}\n${fmt(c.startSec ?? c.start)} --> ${fmt(c.endSec ?? c.end)}\n${c.text || ''}\n`).join('\n');
      }

      if (norm === 'vtt') {
        const fmt = (sec) => {
          const s = Math.max(0, Number(sec) || 0);
          const h = Math.floor(s / 3600).toString().padStart(2, '0');
          const m = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
          const sc = Math.floor(s % 60).toString().padStart(2, '0');
          const ms = Math.floor((s % 1) * 1000).toString().padStart(3, '0');
          return `${h}:${m}:${sc}.${ms}`;
        };
        const body = list.map((c, i) => `${i + 1}\n${fmt(c.startSec ?? c.start)} --> ${fmt(c.endSec ?? c.end)}\n${c.text || ''}`).join('\n\n');
        return `WEBVTT\n\n${body}\n`;
      }

      if (norm === 'premiere_marker_csv' || norm === 'premiere_csv') {
        const header = 'Marker Name,Description,In,Out,Duration,Marker Type';
        const rows = list.map((c, i) => {
          const start = Number(c.startSec ?? c.start) || 0;
          const end = Number(c.endSec ?? c.end) || 0;
          const dur = Math.max(0, end - start);
          const text = String(c.text || '').replace(/"/g, '""');
          return `"Marker Comment ${i + 1}","${text}",${start.toFixed(3)},${end.toFixed(3)},${dur.toFixed(3)},Comment`;
        });
        return [header, ...rows].join('\n');
      }

      if (norm === 'fcpxml') {
        const fps = Number(options.fps) || 30;
        const title = String(options.title || 'Gana Captions').replace(/[<>&'"]/g, '');
        const cues = list.map((c, i) => {
          const startFrames = Math.round((Number(c.startSec ?? c.start) || 0) * fps);
          const durFrames = Math.max(1, Math.round(((Number(c.endSec ?? c.end) || 0) - (Number(c.startSec ?? c.start) || 0)) * fps));
          const txt = String(c.text || '').replace(/[<>&'"]/g, '');
          return `      <title name="Caption ${i + 1}" offset="${startFrames}/${fps}s" duration="${durFrames}/${fps}s" start="0s">\n        <text>${txt}</text>\n      </title>`;
        }).join('\n');
        return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n  <resources>\n    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="1/${fps}s" width="1920" height="1080"/>\n  </resources>\n  <library>\n    <event name="${title}">\n      <project name="${title}">\n        <sequence format="r1">\n          <spine>\n${cues}\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n`;
      }

      if (norm === 'after_effects_jsx' || norm === 'ae_jsx') {
        const compName = String(options.title || 'Gana Captions').replace(/["\\]/g, '');
        const fps = Number(options.fps) || 30;
        const maxEnd = Math.max(5, ...list.map(c => Number(c.endSec ?? c.end ?? 0) || 0));
        const layers = list.map((c) => {
          const start = Math.max(0, Number(c.startSec ?? c.start ?? 0) || 0);
          const end = Math.max(start + 0.1, Number(c.endSec ?? c.end ?? start + 2) || start + 2);
          return `  var lyr = comp.layers.addText(${JSON.stringify(String(c.text || '').trim())});\n  lyr.inPoint = ${start.toFixed(3)};\n  lyr.outPoint = ${end.toFixed(3)};`;
        }).join('\n');
        return `// Gana Captions Studio — After Effects ExtendScript (.jsx)\n// File -> Scripts -> Run Script File... (Creates editable text layers; custom web effects are not exported)\napp.beginUndoGroup("Import Gana Captions");\nvar comp = app.project.items.addComp(${JSON.stringify(compName)}, 1080, 1920, 1, ${maxEnd.toFixed(2)}, ${fps});\n${layers}\napp.endUndoGroup();\n`;
      }

      throw new Error(`Unsupported NLE caption format "${format}". Supported: srt, vtt, fcpxml, premiere_marker_csv, after_effects_jsx.`);
    }
  }

  function switchSuiteWorkspace(workspaceName) {
    const map = {
      captions: 'workspaceCaptionStudio',
      'rough-cut': 'workspaceRoughCut',
      'nle-bridge': 'workspaceNleBridge'
    };
    const targetName = map[workspaceName] ? workspaceName : 'captions';

    if (typeof document !== 'undefined') {
      Object.entries(map).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = key === targetName ? 'block' : 'none';
      });
      document.querySelectorAll('[data-suite-workspace]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.suiteWorkspace === targetName);
      });
    }
    return targetName;
  }

  async function uploadRoughCutAssetToCentralDrive(projectId, asset, file, onProgress) {
    const api = globalScope.ganaApiClient;
    if (!api || typeof api.request !== 'function') {
      throw new Error('Gana cloud storage client is unavailable.');
    }
    const init = await api.request(`/api/drive/projects/${encodeURIComponent(projectId)}/assets/resumable-init`, {
      method: 'POST',
      auth: true,
      body: {
        role: 'source',
        filename: file.name,
        mimeType: file.type || 'video/mp4',
        sizeBytes: file.size
      }
    });
    if (!init?.uploadSessionId || !init?.assetId) {
      throw new Error('Cloud storage did not create a resumable upload session.');
    }

    const chunkSize = 8 * 1024 * 1024;
    let uploadedBytes = 0;
    while (uploadedBytes < file.size) {
      const end = Math.min(file.size, uploadedBytes + chunkSize);
      const chunk = file.slice(uploadedBytes, end);
      const result = await api.request(`/api/drive/projects/${encodeURIComponent(projectId)}/assets/chunk`, {
        method: 'PUT',
        auth: true,
        rawBody: true,
        body: chunk,
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Upload-Session-Id': init.uploadSessionId,
          'Content-Range': `bytes ${uploadedBytes}-${end - 1}/${file.size}`
        },
        timeoutMs: 120000
      });
      uploadedBytes = end;
      if (onProgress) onProgress(Math.round((uploadedBytes / file.size) * 100));
      if (result?.completed && result?.file?.id) {
        return { fileId: result.file.id, assetId: init.assetId, sizeBytes: file.size };
      }
    }

    const status = await api.request(
      `/api/drive/projects/${encodeURIComponent(projectId)}/assets/session/${encodeURIComponent(init.uploadSessionId)}/status`,
      { auth: true, timeoutMs: 60000 }
    );
    if (!status?.completed || !status?.file?.id) {
      throw new Error('Cloud upload did not reach a verified completed state.');
    }
    return { fileId: status.file.id, assetId: init.assetId, sizeBytes: file.size };
  }

  async function persistRoughCutProjectToCentralDrive(project, prepared, assetIds, statusElement) {
    const api = globalScope.ganaApiClient;
    const mediaLibrary = project.timelineDocument?.mediaLibrary || [];
    const uploadedAssets = {};
    const failures = [];
    for (let index = 0; index < prepared.length; index++) {
      const item = prepared[index];
      const assetId = assetIds[index];
      const libraryAsset = mediaLibrary.find(asset => asset.assetId === assetId);
      try {
        if (statusElement) statusElement.textContent = `Uploading ${index + 1}/${prepared.length} to Gana project storage: ${item.file.name} (0%)`;
        const uploaded = await uploadRoughCutAssetToCentralDrive(project.id, libraryAsset || {}, item.file, (percent) => {
          if (statusElement) statusElement.textContent = `Uploading ${index + 1}/${prepared.length} to Gana project storage: ${item.file.name} (${percent}%)`;
        });
        uploadedAssets[assetId] = {
          fileId: uploaded.fileId,
          assetId: uploaded.assetId,
          fileName: item.file.name,
          mimeType: item.file.type || 'video/mp4',
          sizeBytes: item.file.size,
          durationSec: Number(item.metadata.durationSec) || 0,
          role: 'source'
        };
        if (libraryAsset) {
          libraryAsset.storageMode = 'central-drive';
          libraryAsset.driveFileId = uploaded.fileId;
          libraryAsset.driveAssetId = uploaded.assetId;
        }
      } catch (error) {
        failures.push({ fileName: item.file.name, message: error.message || 'Upload failed.' });
        if (statusElement) statusElement.textContent = `Cloud save failed for ${item.file.name}: ${error.message}. Continuing with the remaining clips…`;
      }
    }

    if (Object.keys(uploadedAssets).length === 0) {
      throw new Error(failures.map(item => item.fileName + ': ' + item.message).join('; ') || 'No media clips were saved to cloud storage.');
    }
    const scriptText = document.getElementById('rcScriptTextarea')?.value || '';
    const manifest = {
      name: project.title || project.name || 'AI Rough Cut',
      durationSec: Number(project.sourceDurationSec) || 0,
      originalTranscript: '',
      roughCutDecisions: { scriptText, workspace: 'rough-cut' },
      timeline: project.timelineDocument || null,
      assets: uploadedAssets,
      archived: false
    };
    await api.request(`/api/drive/projects/${encodeURIComponent(project.id)}/manifest`, {
      method: 'PUT',
      auth: true,
      body: { manifest }
    });
    project.cloudStorage = { provider: 'gana-central', assets: uploadedAssets, syncedAt: new Date().toISOString() };
    project.cloudStorage.failures = failures;
    if (statusElement) statusElement.textContent = failures.length
      ? `Saved ${Object.keys(uploadedAssets).length} clip(s) to Gana cloud storage. ${failures.length} clip(s) still need upload: ${failures.map(item => item.fileName).join(', ')}.`
      : `Saved all ${prepared.length} recording clip(s) and the Rough Cut project to Gana cloud storage.`;
    return project.cloudStorage;
  }

  function initDOMBindings() {
    if (typeof document === 'undefined') return;
    const rcController = new RoughCutWorkspaceController();
    const nleController = new NleBridgeWorkspaceController();
    globalScope.roughCutController = rcController;
    globalScope.nleBridgeController = nleController;

    let activeVideoObjectUrl = null;
    let activePrimaryAssetId = null;
    let currentAbortController = null;
    let currentTranscriptionAbortController = null;
    const activePrimaryFiles = new Map();
    const activeMediaFiles = new Map();
    const primaryRestoreInFlight = new Map();
    const blobStore = StudioEngine ? new StudioEngine.RoughCutAssetBlobStore() : null;
    const mediaElementsMap = new Map();
    let compositeRafId = null;

    function updateCompositeFrame() {
      const proj = rcController.getActiveProject();
      const videoEl = document.getElementById('rcVideoPlayer');
      const canvasEl = document.getElementById('rcCompositeCanvas');
      if (!proj || !canvasEl || !StudioEngine) return;
      if (rcController.previewMode !== 'after') {
        canvasEl.style.display = 'none';
        if (videoEl) videoEl.style.display = 'block';
        return;
      }
      if (videoEl) {
        mediaElementsMap.set(proj.timelineDocument?.primaryAssetId || `primary_${proj.id}`, videoEl);
        videoEl.style.display = 'none';
      }
      canvasEl.style.display = 'block';
      const ctx = canvasEl.getContext?.('2d');
      if (ctx) {
        const plan = rcController.buildCompositingPlan(proj.id);
        StudioEngine.renderCompositePreviewFrame(ctx, canvasEl.width, canvasEl.height, plan, videoEl?.currentTime || 0, mediaElementsMap);
      }
    }

    async function readLocalMediaMetadata(file, signal) {
      const mediaType = String(file?.type || '').startsWith('audio/') ? 'audio' : 'video';
      const probe = document.createElement(mediaType);
      const probeUrl = URL.createObjectURL(file);
      probe.preload = 'metadata';
      try {
        return await new Promise((resolve, reject) => {
          let settled = false;
          const timer = setTimeout(() => finish(new Error('Timed out while reading media metadata.')), 20000);
          const cleanup = () => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            probe.onloadedmetadata = null;
            probe.onerror = null;
          };
          const finish = (error, value) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (error) reject(error);
            else resolve(value);
          };
          const onAbort = () => finish(new DOMException('Media inspection cancelled.', 'AbortError'));
          signal?.addEventListener('abort', onAbort, { once: true });
          probe.onloadedmetadata = () => {
            const durationSec = Number(probe.duration);
            if (!Number.isFinite(durationSec) || durationSec <= 0) {
              finish(new Error('The selected media file has no readable duration.'));
              return;
            }
            finish(null, {
              durationSec,
              width: Number(probe.videoWidth) || null,
              height: Number(probe.videoHeight) || null,
              mediaType
            });
          };
          probe.onerror = () => finish(new Error('The browser could not read this media file. Try MP4, MOV, WebM, WAV, or MP3.'));
          probe.src = probeUrl;
          probe.load?.();
        });
      } finally {
        try { probe.pause?.(); } catch (_) {}
        probe.removeAttribute('src');
        try { probe.load?.(); } catch (_) {}
        URL.revokeObjectURL(probeUrl);
      }
    }

    async function restorePrimaryMediaForProject(project) {
      if (!project) return false;
      const videoEl = document.getElementById('rcVideoPlayer');
      const transcribeButton = document.getElementById('rcTranscribeAnalyzeBtn');
      const status = document.getElementById('rcPrimaryMediaStatus');
      const assetId = project.timelineDocument?.primaryAssetId || `primary_${project.id}`;
      if (!videoEl || !assetId) return false;

      if (activePrimaryAssetId === assetId && videoEl.src) {
        if (transcribeButton) transcribeButton.disabled = false;
        return true;
      }
      if (primaryRestoreInFlight.has(assetId)) return primaryRestoreInFlight.get(assetId);

      const pending = (async () => {
        let sourceBlob = activeMediaFiles.get(assetId) || activePrimaryFiles.get(project.id) || null;
        if (!sourceBlob && blobStore?.getBlob) sourceBlob = await blobStore.getBlob(assetId);
        if (!sourceBlob) {
          if (transcribeButton) transcribeButton.disabled = true;
          if (status) status.textContent = 'Source media is not cached in this browser. Select the original file again to continue.';
          return false;
        }

        const sourceUrl = blobStore?.getObjectUrl?.(assetId) || URL.createObjectURL(sourceBlob);
        try { videoEl.pause(); } catch (_) {}
        videoEl.src = sourceUrl;
        videoEl.load?.();
        activeVideoObjectUrl = sourceUrl;
        activePrimaryAssetId = assetId;
        activePrimaryFiles.set(project.id, sourceBlob);
        mediaElementsMap.set(assetId, videoEl);
        if (transcribeButton) transcribeButton.disabled = false;
        if (status) status.textContent = 'Source media is ready. Generate a transcript to analyze retakes, fillers, repeated takes and pauses.';
        updateCompositeFrame();
        return true;
      })();

      primaryRestoreInFlight.set(assetId, pending);
      try {
        return await pending;
      } finally {
        primaryRestoreInFlight.delete(assetId);
      }
    }

    function updateRoughCutTranscriptionProgress(percent, label) {
      const wrap = document.getElementById('rcTranscriptionProgressWrap');
      const bar = document.getElementById('rcTranscriptionProgressBar');
      const pct = document.getElementById('rcTranscriptionProgressPct');
      const text = document.getElementById('rcTranscriptionProgressLabel');
      if (!wrap || !bar || !pct || !text) return;
      const value = Math.max(0, Math.min(100, Number(percent) || 0));
      wrap.style.display = 'block';
      bar.style.width = `${value}%`;
      pct.textContent = `${Math.round(value)}%`;
      if (label) text.textContent = label;
    }

    function hideRoughCutTranscriptionProgress() {
      const wrap = document.getElementById('rcTranscriptionProgressWrap');
      if (wrap) wrap.style.display = 'none';
      const cancel = document.getElementById('rcCancelTranscriptionBtn');
      if (cancel) cancel.style.display = 'none';
    }

    function derivePauseRangesFromWordTimings(words, minGapSec = 0.65, maxGapSec = 4.5) {
      const sorted = (words || []).slice()
        .filter(word => Number.isFinite(Number(word.startSec)) && Number.isFinite(Number(word.endSec)))
        .sort((a, b) => a.startSec - b.startSec);
      const ranges = [];
      for (let i = 1; i < sorted.length; i++) {
        const startSec = Number(sorted[i - 1].endSec);
        const endSec = Number(sorted[i].startSec);
        const gap = endSec - startSec;
        if (gap >= minGapSec && gap <= maxGapSec) {
          ranges.push({
            startSec: round3(Math.max(0, startSec)),
            endSec: round3(endSec),
            durationSec: round3(gap),
            reason: 'speech_gap'
          });
        }
      }
      return ranges;
    }

    async function refreshBackendCapabilitiesNotice() {
      const noticeEl = document.getElementById('rcBackendStatusNotice');
      if (!noticeEl || typeof fetch !== 'function') return;
      try {
        const res = await fetch('/api/rough-cut/capabilities');
        if (!res.ok) return;
        const caps = await res.json();
        const trans = caps.transcription || caps;
        const whisperReady = Boolean(trans['whisper-cpp']?.available || caps.whisperLocal?.available);
        const whisperTxt = whisperReady ? 'whisper.cpp READY' : 'whisper.cpp not configured on server';
        const configuredClouds = Object.entries(trans)
          .filter(([k, v]) => k !== 'whisper-cpp' && v && v.configured)
          .map(([k]) => k);
        const cloudTxt = configuredClouds.length > 0
          ? `ASR keys configured: ${configuredClouds.join(', ')}`
          : 'No cloud ASR keys on server';
        noticeEl.textContent = `Local Browser Audio & Transcript Intelligence active • Server: ${whisperTxt} • ${cloudTxt} (never generates fake transcripts).`;
      } catch (_) {
        // Offline or static file mode; keep default honest notice
      }
    }

    const wsMenuBtn = document.getElementById('studioWorkspaceMenuBtn');
    const wsSwitcher = document.getElementById('suiteWorkspaceSwitcher');
    if (wsMenuBtn && wsSwitcher) {
      wsMenuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = wsSwitcher.style.display === 'none';
        wsSwitcher.style.display = open ? 'flex' : 'none';
        wsMenuBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      document.addEventListener('click', (e) => {
        if (!wsMenuBtn.contains(e.target) && !wsSwitcher.contains(e.target)) {
          wsSwitcher.style.display = 'none';
          wsMenuBtn.setAttribute('aria-expanded', 'false');
        }
      });
    }

    document.querySelectorAll('[data-suite-workspace]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.suiteWorkspace;
        globalScope.switchView?.('editor');
        switchSuiteWorkspace(target);
        if (wsSwitcher) wsSwitcher.style.display = 'none';
        if (wsMenuBtn) {
          wsMenuBtn.setAttribute('aria-expanded', 'false');
          wsMenuBtn.textContent = target === 'rough-cut' ? 'Rough Cut ▾' : target === 'nle-bridge' ? 'NLE ▾' : 'Studio ▾';
        }
        if (target === 'rough-cut') {
          refreshBackendCapabilitiesNotice();
          renderRoughCutWorkspace();
        }
        if (target === 'nle-bridge') renderNleBridgeWorkspace();
      });
    });

    function seekVideoTo(sec) {
      const videoEl = document.getElementById('rcVideoPlayer');
      if (videoEl && Number.isFinite(sec)) {
        videoEl.currentTime = Math.max(0, sec);
      }
    }

    function renderVisualTimelineBar(proj) {
      const bar = document.getElementById('rcTimelineVisualBar');
      if (!bar) return;
      bar.innerHTML = '';
      if (!proj || !proj.sourceDurationSec) return;

      const dur = proj.sourceDurationSec;
      const { cutIntervals } = computeKeepRangesClient(dur, proj);
      let cursor = 0;
      const appendSeg = (start, end, type) => {
        const span = Math.max(0, end - start);
        if (span <= 0.01) return;
        const segEl = document.createElement('div');
        const pct = (span / dur) * 100;
        segEl.style.width = `${pct.toFixed(3)}%`;
        segEl.style.height = '100%';
        segEl.style.cursor = 'pointer';
        segEl.style.background = type === 'cut' ? '#ef4444' : '#22c55e';
        segEl.title = `${type === 'cut' ? 'Cut' : 'Keep'}: ${start.toFixed(2)}s - ${end.toFixed(2)}s`;
        segEl.addEventListener('click', () => seekVideoTo(start));
        bar.appendChild(segEl);
      };

      for (const cut of cutIntervals) {
        appendSeg(cursor, cut.startSec, 'keep');
        appendSeg(cut.startSec, cut.endSec, 'cut');
        cursor = Math.max(cursor, cut.endSec);
      }
      appendSeg(cursor, dur, 'keep');
    }

    function renderTranscriptPanel(proj) {
      const panel = document.getElementById('rcTranscriptPanel');
      if (!panel) return;
      const sentences = proj?.transcript?.sentences || [];
      if (sentences.length === 0) {
        panel.innerHTML = '<span style="color:var(--text-muted);">Transcript words and clickable jump-to-time markers will appear here.</span>';
        return;
      }
      const cutIntervals = computeKeepRangesClient(proj.sourceDurationSec, proj).cutIntervals;
      const timingSource = proj?.transcript?.timingSource || (
        (proj?.transcript?.words || []).length > 0 && proj.transcript.words.every(word => word.timingSource === 'asr_word')
          ? 'asr_word'
          : 'estimated'
      );
      const timingLabel = timingSource === 'asr_word'
        ? 'Word timings received from speech recognition'
        : 'Individual word timings estimated from transcript segments';
      panel.innerHTML = `<div style="font-size:0.72rem;color:var(--text-muted);padding:3px 6px 7px;">${escapeHtml(timingLabel)}</div>` + sentences.map((s) => {
        const isCut = cutIntervals.some(c => c.startSec <= s.startSec + 0.05 && c.endSec >= s.endSec - 0.05);
        return `<div data-rc-seek="${s.startSec}" style="padding:4px 6px; border-radius:4px; cursor:pointer; margin-bottom:4px; ${isCut ? 'text-decoration:line-through; color:#fca5a5; background:rgba(239,68,68,0.08);' : 'color:var(--text-primary);'}">
          <span style="color:var(--accent-cyan); font-family:monospace; font-size:0.75rem; margin-right:6px;">[${s.startSec.toFixed(2)}s]</span>
          <span>${escapeHtml(s.text)}</span>
        </div>`;
      }).join('');

      panel.querySelectorAll('[data-rc-seek]').forEach((el) => {
        el.addEventListener('click', () => seekVideoTo(Number(el.dataset.rcSeek)));
      });
    }

    function renderRoughCutWorkspace() {
      const proj = rcController.getActiveProject();
      const summaryEl = document.getElementById('rcProjectSummary');
      const listEl = document.getElementById('rcCutsList');
      const edlBtn = document.getElementById('rcExportEdlBtn');
      const otioBtn = document.getElementById('rcExportOtioBtn');
      const promoteBtn = document.getElementById('rcPromoteBtn');
      const undoBtn = document.getElementById('rcUndoBtn');
      const redoBtn = document.getElementById('rcRedoBtn');
      const bulkAcceptBtn = document.getElementById('rcBulkAcceptCategoryBtn');
      const bulkRejectBtn = document.getElementById('rcBulkRejectCategoryBtn');
      if (!summaryEl || !listEl) return;

      if (!proj) {
        summaryEl.innerHTML = '<span>Load a local video/audio file or paste/import a timed transcript (SRT/JSON) to analyze mistakes &amp; retakes.</span><span id="rcDurationStats" style="font-weight:700; color:var(--accent-cyan);">Original: 0.00s • Edited: 0.00s</span>';
        listEl.innerHTML = '<div style="color:var(--text-muted); font-size:0.86rem;">No Rough Cut project loaded yet.</div>';
        if (edlBtn) edlBtn.disabled = true;
        if (otioBtn) otioBtn.disabled = true;
        if (promoteBtn) promoteBtn.disabled = true;
        if (undoBtn) undoBtn.disabled = true;
        if (redoBtn) redoBtn.disabled = true;
        if (bulkAcceptBtn) bulkAcceptBtn.disabled = true;
        if (bulkRejectBtn) bulkRejectBtn.disabled = true;
        renderVisualTimelineBar(null);
        renderTranscriptPanel(null);
        return;
      }

      restorePrimaryMediaForProject(proj).catch(error => {
        const status = document.getElementById('rcPrimaryMediaStatus');
        if (status) status.textContent = error?.message || 'Could not restore the source media.';
      });
      restorePrimaryMediaForProject(proj).catch(error => {
        const status = document.getElementById('rcPrimaryMediaStatus');
        if (status) status.textContent = error?.message || 'Could not restore the source media.';
      });
      const { editedDurationSec, cutIntervals } = computeKeepRangesClient(proj.sourceDurationSec, proj);
      const suggestions = proj.suggestions || [];
      const legacyCuts = proj.proposedCuts || [];
      summaryEl.innerHTML = `<span><strong>${escapeHtml(proj.title)}</strong> • ${suggestions.length} AI suggestion(s) • ${cutIntervals.length} cut interval(s)</span><span id="rcDurationStats" style="font-weight:700; color:var(--accent-cyan);">Original: ${proj.sourceDurationSec.toFixed(2)}s • Edited: ${editedDurationSec.toFixed(2)}s</span>`;

      if (edlBtn) edlBtn.disabled = cutIntervals.length === 0;
      if (otioBtn) otioBtn.disabled = false;
      if (promoteBtn) promoteBtn.disabled = false;
      if (undoBtn) undoBtn.disabled = !(proj.undoStack && proj.undoStack.length > 0);
      if (redoBtn) redoBtn.disabled = !(proj.redoStack && proj.redoStack.length > 0);

      const cat = rcController.activeCategoryFilter || 'all';
      const filteredSuggestions = suggestions.filter(s => cat === 'all' || s.analysisType === cat);
      const hasCuttableInCat = filteredSuggestions.some(s => s.suggestedAction === 'cut');
      if (bulkAcceptBtn) bulkAcceptBtn.disabled = !hasCuttableInCat;
      if (bulkRejectBtn) bulkRejectBtn.disabled = !hasCuttableInCat;

      renderVisualTimelineBar(proj);
      renderTranscriptPanel(proj);
      renderMediaLibrary(proj);
      renderScriptMatchPanel(proj);
      renderMultiTrackTimeline(proj);
      renderInspectors(proj);
      updateCompositeFrame();

      if (filteredSuggestions.length === 0 && legacyCuts.length === 0) {
        listEl.innerHTML = `<div style="color:var(--text-muted); font-size:0.86rem;">No items in category "${escapeHtml(cat)}".</div>`;
        return;
      }

      listEl.innerHTML = '';
      filteredSuggestions.forEach((sug) => {
        const eff = getEffectiveCutRangeClient(sug);
        const row = document.createElement('div');
        row.className = 'rc-cut-row';
        row.style.cssText = 'padding:10px 12px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; margin-bottom:8px; background:rgba(255,255,255,0.03);';
        const warningHtml = sug.cutQualityWarning
          ? `<div style="font-size:0.74rem; color:#fbbf24; margin-top:4px;">⚠ ${escapeHtml(sug.cutQualityWarning)}</div>`
          : '';
        const actionButtons = sug.suggestedAction === 'cut' || sug.suggestedAction === 'review_duplicate'
          ? `
            <button type="button" class="btn btn-sm ${sug.reviewStatus === 'accepted' ? 'btn-primary' : 'btn-ghost'}" data-sug-accept="${sug.suggestionId}">Accept</button>
            <button type="button" class="btn btn-sm ${sug.reviewStatus === 'rejected' ? 'btn-secondary' : 'btn-ghost'}" data-sug-reject="${sug.suggestionId}">Reject</button>
            <button type="button" class="btn btn-sm btn-ghost" data-sug-preview="${sug.suggestionId}">▶ Preview</button>
          `
          : `<button type="button" class="btn btn-sm btn-ghost" data-sug-preview="${sug.suggestionId}">▶ Jump</button>`;

        row.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <span class="badge" style="font-size:0.68rem; margin-right:6px;">${escapeHtml(sug.analysisType)}</span>
              <strong>${eff.startSec.toFixed(2)}s → ${eff.endSec.toFixed(2)}s</strong>
              <span style="font-size:0.75rem; color:var(--text-muted); margin-left:6px;">(${sug.reviewStatus})</span>
              <div style="font-size:0.82rem; margin-top:4px;">"${escapeHtml(sug.originalText)}"</div>
              <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:2px;">${escapeHtml(sug.reason)}</div>
              ${warningHtml}
            </div>
            <div style="display:flex; gap:4px; flex-wrap:wrap; flex-shrink:0;">
              ${actionButtons}
            </div>
          </div>
        `;

        row.querySelector(`[data-sug-accept="${sug.suggestionId}"]`)?.addEventListener('click', () => {
          rcController.reviewSuggestion(proj.id, sug.suggestionId, { reviewStatus: 'accepted' });
          renderRoughCutWorkspace();
        });
        row.querySelector(`[data-sug-reject="${sug.suggestionId}"]`)?.addEventListener('click', () => {
          rcController.reviewSuggestion(proj.id, sug.suggestionId, { reviewStatus: 'rejected' });
          renderRoughCutWorkspace();
        });
        row.querySelector(`[data-sug-preview="${sug.suggestionId}"]`)?.addEventListener('click', () => {
          seekVideoTo(Math.max(0, eff.startSec - 0.5));
        });
        listEl.appendChild(row);
      });

      if (cat === 'all' && suggestions.length === 0 && legacyCuts.length > 0) {
        legacyCuts.forEach((cut) => {
          const row = document.createElement('div');
          row.className = 'rc-cut-row';
          row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; margin-bottom:8px; background:rgba(255,255,255,0.03);';
          row.innerHTML = `
            <div>
              <strong>${cut.startSec.toFixed(2)}s → ${cut.endSec.toFixed(2)}s</strong> (${cut.durationSec.toFixed(2)}s)
              <div style="font-size:0.78rem; color:var(--text-muted);">Reason: ${escapeHtml(cut.reason)} • Status: ${cut.accepted ? 'ACCEPTED FOR CUT' : 'KEPT IN TIMELINE'}</div>
            </div>
            <div style="display:flex; gap:8px;">
              <button type="button" class="btn btn-sm ${cut.accepted ? 'btn-primary' : 'btn-ghost'}" data-rc-accept="${cut.cutId}">Accept Cut</button>
              <button type="button" class="btn btn-sm ${!cut.accepted ? 'btn-secondary' : 'btn-ghost'}" data-rc-reject="${cut.cutId}">Reject</button>
            </div>
          `;
          row.querySelector(`[data-rc-accept="${cut.cutId}"]`)?.addEventListener('click', () => {
            rcController.reviewCut(proj.id, cut.cutId, true);
            renderRoughCutWorkspace();
          });
          row.querySelector(`[data-rc-reject="${cut.cutId}"]`)?.addEventListener('click', () => {
            rcController.reviewCut(proj.id, cut.cutId, false);
            renderRoughCutWorkspace();
          });
          listEl.appendChild(row);
        });
      }
    }

    function renderMediaLibrary(proj) {
      const libEl = document.getElementById('rcMediaLibraryList');
      if (!libEl) return;
      const assets = proj?.timelineDocument?.mediaLibrary || [];
      if (assets.length === 0) {
        libEl.innerHTML = 'No additional B-roll, image, or audio files imported yet.';
        return;
      }
      libEl.innerHTML = assets.map((a) => `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; padding:4px 6px; border-bottom:1px solid rgba(255,255,255,0.06);">
          <span><strong>${escapeHtml(a.fileName)}</strong> <span style="color:var(--text-muted);">(${escapeHtml(a.mediaType)}, ${Number(a.durationSec || 0).toFixed(1)}s, ${escapeHtml(a.storageMode)})</span></span>
          ${a.role !== 'primary' ? `<button type="button" class="btn btn-ghost btn-sm" data-rc-add-broll="${escapeHtml(a.assetId)}">+ Add to V2/A2</button>` : '<span class="badge">Primary</span>'}
        </div>
      `).join('');

      libEl.querySelectorAll('[data-rc-add-broll]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const assetId = btn.dataset.rcAddBroll;
          const asset = (proj.timelineDocument?.mediaLibrary || []).find(a => a.assetId === assetId);
          if (!asset) return;
          const playhead = document.getElementById('rcVideoPlayer')?.currentTime || 0;
          const targetTrack = asset.mediaType === 'audio' ? 'A2' : 'V2';
          const out = rcController.applyTimelineEdit(proj.id, {
            type: 'add_overlay_clip',
            trackId: targetTrack,
            assetId,
            timelineStartSec: playhead,
            durationSec: Math.min(5, asset.durationSec || 4),
            overlayMode: asset.mediaType === 'audio' ? 'base' : (document.getElementById('rcOverlayModeSelect')?.value || 'pip'),
            pipPreset: document.getElementById('rcPipCornerSelect')?.value || 'top_right'
          });
          proj.selectedClipId = out.result?.clip?.clipId || proj.selectedClipId;
          renderRoughCutWorkspace();
          globalScope.showToast?.(`Added "${asset.fileName}" to track ${targetTrack} at ${playhead.toFixed(2)}s.`);
        });
      });
    }

    function renderScriptMatchPanel(proj) {
      const panel = document.getElementById('rcScriptMatchPanel');
      if (!panel) return;
      const sm = proj?.scriptMatch;
      if (!sm) {
        panel.innerHTML = '<div style="color:var(--text-muted);">Paste or import your script and click <strong>Match Script</strong> to align spoken takes, flag missing lines, review unscripted speech, and compare alternate takes.</div>';
        return;
      }
      const scriptOpts = (sm.script?.sentences || []).map(s => `<option value="${escapeHtml(s.scriptSentenceId)}">#${s.orderIndex + 1}: ${escapeHtml(s.text.slice(0, 36))}</option>`).join('');
      const summaryHtml = `<div style="padding:8px; border-radius:6px; background:rgba(255,255,255,0.04); margin-bottom:8px;">
        <strong>Script Summary:</strong> ${sm.summary.matchedCount} matched • ${sm.summary.missingScriptCount} missing (info only) • ${sm.summary.extraSpeechCount} extra (never auto-cut) • ${sm.summary.alternateTakeGroupCount} alternate take group(s) • ${sm.summary.outOfOrderCount} reordered
      </div>`;

      const groupsHtml = (sm.alternateTakeGroups || []).map(g => `
        <div style="padding:8px; border:1px solid rgba(168,85,247,0.3); border-radius:6px; margin-bottom:8px;">
          <div style="font-weight:700; color:#d8b4fe;">Alternate Takes for Script: "${escapeHtml(g.scriptExcerpt)}"</div>
          <div style="font-size:0.76rem; color:var(--text-secondary); margin:4px 0;">${escapeHtml(g.recommendationReason)}</div>
          ${g.takes.map(t => `<div style="display:flex; justify-content:space-between; padding:3px 0; font-size:0.76rem;">
            <span>Take #${t.takeNumber} (${t.sourceStartSec.toFixed(2)}s-${t.sourceEndSec.toFixed(2)}s) ${t.spokenSentenceId === g.preferredTakeId ? '⭐ Preferred' : ''} • "${escapeHtml(t.transcriptExcerpt)}"</span>
            <button type="button" class="btn btn-ghost btn-sm" data-rc-seek="${t.sourceStartSec}">▶</button>
          </div>`).join('')}
        </div>
      `).join('');

      const matchesHtml = (sm.matches || []).map(m => `
        <div style="padding:7px; border:1px solid rgba(255,255,255,0.08); border-radius:6px; margin-bottom:6px;">
          <div style="display:flex; justify-content:space-between; gap:6px;">
            <span class="badge">${escapeHtml(m.status)} (${Math.round((m.confidence || 0) * 100)}%)</span>
            <button type="button" class="btn btn-ghost btn-sm" data-rc-seek="${m.sourceStartSec}">▶ ${m.sourceStartSec.toFixed(2)}s</button>
          </div>
          <div style="margin-top:4px;"><strong>Spoken:</strong> "${escapeHtml(m.transcriptExcerpt)}"</div>
          ${m.scriptExcerpt ? `<div style="color:var(--text-secondary);"><strong>Script:</strong> "${escapeHtml(m.scriptExcerpt)}"</div>` : ''}
          <div style="font-size:0.74rem; color:var(--text-muted);">${escapeHtml(m.explanation)}</div>
          ${m.status === 'uncertain_match' ? `<div style="margin-top:4px;"><select data-rc-override-spoken="${escapeHtml(m.spokenSentenceId)}" class="form-select" style="font-size:0.72rem;"><option value="">Reassign script line...</option>${scriptOpts}</select></div>` : ''}
        </div>
      `).join('');

      const missingHtml = (sm.missingScriptSentences || []).map(ms => `
        <div style="padding:6px; border:1px dashed rgba(251,191,36,0.35); border-radius:6px; margin-bottom:6px; color:#fde68a;">
          <strong>Missing from Recording (No Cut):</strong> "${escapeHtml(ms.scriptExcerpt)}"
        </div>
      `).join('');

      panel.innerHTML = summaryHtml + groupsHtml + matchesHtml + missingHtml;
      panel.querySelectorAll('[data-rc-seek]').forEach(b => b.addEventListener('click', () => seekVideoTo(Number(b.dataset.rcSeek))));
      panel.querySelectorAll('[data-rc-override-spoken]').forEach(sel => {
        sel.addEventListener('change', () => {
          if (!sel.value) return;
          rcController.correctScriptMatch(proj.id, sel.dataset.rcOverrideSpoken, sel.value);
          renderRoughCutWorkspace();
        });
      });
    }

    function renderMultiTrackTimeline(proj) {
      const container = document.getElementById('rcMultiTrackContainer');
      if (!container || !proj?.timelineDocument) return;
      const doc = proj.timelineDocument;
      const totalDur = Math.max(1, proj.sourceDurationSec || 1, StudioEngine?.computeTimelineDuration(doc) || 1);
      const zoom = Number(doc.settings?.zoom || 1);

      container.innerHTML = `<div style="min-width:${Math.round(100 * zoom)}%;">
        ${(doc.tracks || []).map(tr => `
          <div style="display:flex; align-items:center; gap:8px; margin-bottom:6px;">
            <div style="width:150px; flex-shrink:0; font-size:0.74rem; display:flex; align-items:center; justify-content:space-between; gap:4px; background:rgba(255,255,255,0.04); padding:4px 6px; border-radius:4px;">
              <span>${escapeHtml(tr.name)}</span>
              <span>
                <button type="button" class="btn btn-ghost btn-sm" style="padding:1px 4px; font-size:0.68rem;" data-trk-vis="${escapeHtml(tr.trackId)}" title="Toggle Visible">${tr.visible !== false ? '👁' : '🚫'}</button>
                <button type="button" class="btn btn-ghost btn-sm" style="padding:1px 4px; font-size:0.68rem;" data-trk-mute="${escapeHtml(tr.trackId)}" title="Toggle Mute">${tr.muted ? '🔇' : '🔊'}</button>
              </span>
            </div>
            <div style="position:relative; flex:1; height:28px; background:rgba(255,255,255,0.03); border-radius:4px; border:1px solid rgba(255,255,255,0.06);">
              ${tr.clips.map(c => {
                const leftPct = (c.timelineStartSec / totalDur) * 100;
                const widthPct = Math.max(2, (c.durationSec / totalDur) * 100);
                const isSel = proj.selectedClipId === c.clipId;
                const bg = tr.kind === 'audio' ? 'rgba(16,185,129,0.35)' : (tr.trackId === 'V1' ? 'rgba(59,130,246,0.45)' : 'rgba(168,85,247,0.5)');
                const hasFade = Number(c.fadeInSec) > 0.01 || Number(c.fadeOutSec) > 0.01;
                return `<div data-sel-clip="${escapeHtml(c.clipId)}" title="${escapeHtml(c.label)} (${c.durationSec.toFixed(2)}s)${hasFade ? ' · Fade transition' : ''}" style="position:absolute; left:${leftPct.toFixed(2)}%; width:${widthPct.toFixed(2)}%; top:2px; bottom:2px; background:${bg}; border:1px solid ${isSel ? '#38bdf8' : 'rgba(255,255,255,0.22)'}; border-radius:4px; padding:2px 5px; font-size:0.68rem; overflow:hidden; white-space:nowrap; cursor:pointer;">${escapeHtml(c.label)}${c.jumpCutCover?.enabled ? ` (${c.transform.scale.toFixed(2)}x)` : ''}${hasFade ? ' · Fade' : ''}</div>`;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>`;

      container.querySelectorAll('[data-sel-clip]').forEach(el => {
        el.addEventListener('click', () => {
          proj.selectedClipId = el.dataset.selClip;
          renderRoughCutWorkspace();
        });
      });
      container.querySelectorAll('[data-trk-vis]').forEach(btn => {
        btn.addEventListener('click', () => {
          const t = doc.tracks.find(x => x.trackId === btn.dataset.trkVis);
          rcController.applyTimelineEdit(proj.id, { type: 'update_track_state', trackId: btn.dataset.trkVis, visible: !(t?.visible !== false) });
          renderRoughCutWorkspace();
        });
      });
      container.querySelectorAll('[data-trk-mute]').forEach(btn => {
        btn.addEventListener('click', () => {
          const t = doc.tracks.find(x => x.trackId === btn.dataset.trkMute);
          rcController.applyTimelineEdit(proj.id, { type: 'update_track_state', trackId: btn.dataset.trkMute, muted: !t?.muted });
          renderRoughCutWorkspace();
        });
      });
    }

    function renderInspectors(proj) {
      let selected = null;
      for (const tr of proj?.timelineDocument?.tracks || []) {
        selected = tr.clips.find(c => c.clipId === proj.selectedClipId) || null;
        if (selected) break;
      }
      const warnEl = document.getElementById('rcCropWarningNotice');
      if (warnEl) {
        const w = selected?.jumpCutCover?.warning;
        warnEl.style.display = w ? 'block' : 'none';
        if (w) warnEl.textContent = `⚠ ${w}`;
      }
      if (!selected) return;
      const scaleSlider = document.getElementById('rcScaleSlider');
      const scaleLabel = document.getElementById('rcScaleValLabel');
      const panX = document.getElementById('rcPanXSlider');
      const panY = document.getElementById('rcPanYSlider');
      const modeSel = document.getElementById('rcOverlayModeSelect');
      const muteCheck = document.getElementById('rcClipMuteCheckbox');
      const volSlider = document.getElementById('rcClipVolumeSlider');
      const volLabel = document.getElementById('rcVolumeValLabel');
      const transitionSelect = document.getElementById('rcTransitionPresetSelect');
      if (transitionSelect) {
        const fade = Math.max(Number(selected.fadeInSec) || 0, Number(selected.fadeOutSec) || 0);
        const choices = [0, 0.15, 0.3, 0.5];
        transitionSelect.value = String(choices.reduce((best, value) => Math.abs(value - fade) < Math.abs(best - fade) ? value : best, 0));
      }
      if (scaleSlider) scaleSlider.value = String(selected.transform?.scale ?? 1.0);
      if (scaleLabel) scaleLabel.textContent = `${Number(selected.transform?.scale ?? 1.0).toFixed(2)}x`;
      if (panX) panX.value = String(selected.transform?.x ?? 0);
      if (panY) panY.value = String(selected.transform?.y ?? 0);
      if (modeSel) modeSel.value = selected.overlayMode || 'base';
      if (muteCheck) muteCheck.checked = Boolean(selected.muted);
      if (volSlider) volSlider.value = String(selected.volume ?? 1.0);
      if (volLabel) volLabel.textContent = `${Math.round((selected.volume ?? 1.0) * 100)}%`;
    }

    // Right workbench tab switching
    document.getElementById('rcRightWorkbenchTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rc-panel]');
      if (!btn) return;
      const target = btn.dataset.rcPanel;
      document.querySelectorAll('#rcRightWorkbenchTabs [data-rc-panel]').forEach(b => {
        b.classList.toggle('active', b === btn);
        b.classList.toggle('btn-secondary', b === btn);
        b.classList.toggle('btn-ghost', b !== btn);
      });
      const panelMap = {
        suggestions: 'rcPanelSuggestions',
        script_match: 'rcScriptMatchPanel',
        visual_inspector: 'rcVisualInspector',
        audio_inspector: 'rcAudioInspector',
        voiceover: 'rcVoiceoverPanel'
      };
      Object.entries(panelMap).forEach(([k, id]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = k === target ? (k === 'suggestions' ? 'flex' : 'block') : 'none';
      });
    });

    // Gallery File Picker (User-Selected Files Only)
    document.getElementById('rcGalleryImportInput')?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      let proj = rcController.getActiveProject();
      if (!proj) {
        proj = rcController.createProject({ title: 'Multi-Track Rough Cut', sourceDurationSec: 15 });
      }
      for (const file of files) {
        const mediaType = file.type.startsWith('image/') ? 'image' : (file.type.startsWith('audio/') ? 'audio' : 'video');
        const asset = rcController.registerGalleryMedia(proj.id, {
          fileName: file.name,
          mediaType,
          durationSec: mediaType === 'image' ? 5 : 10,
          mimeType: file.type,
          storageMode: 'local-first'
        });
        if (blobStore) {
          try {
            await blobStore.putBlob(asset.assetId, file);
            if (mediaType === 'image' && typeof Image !== 'undefined') {
              const img = new Image();
              img.src = blobStore.getObjectUrl(asset.assetId);
              mediaElementsMap.set(asset.assetId, img);
            } else if (mediaType === 'video' && typeof document !== 'undefined') {
              const vid = document.createElement('video');
              vid.muted = true;
              vid.src = blobStore.getObjectUrl(asset.assetId);
              mediaElementsMap.set(asset.assetId, vid);
            }
          } catch (err) {
            globalScope.showToast?.(err.message, 'error');
          }
        }
      }
      renderRoughCutWorkspace();
      globalScope.showToast?.(`Imported ${files.length} gallery asset(s) into local Rough Cut library.`);
    });

    // Script File Import + Match Script
    document.getElementById('rcScriptImportFileInput')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const text = await file.text();
      const ta = document.getElementById('rcScriptTextarea');
      if (ta) ta.value = text;
    });

    document.getElementById('rcRunScriptMatchBtn')?.addEventListener('click', () => {
      const scriptText = document.getElementById('rcScriptTextarea')?.value || '';
      const rawTranscript = document.getElementById('rcTranscriptImportInput')?.value || '';
      if (!scriptText.trim()) {
        globalScope.showToast?.('Paste or import a planned script first.', 'error');
        return;
      }
      let proj = rcController.getActiveProject();
      const parsed = rawTranscript.trim() ? parseTimedTranscriptText(rawTranscript) : null;
      if (!proj) {
        proj = rcController.createProject({
          title: 'Script Matched Rough Cut',
          sourceDurationSec: Math.max(1, parsed?.sourceDurationSec || 10),
          sourceFileName: 'script_project'
        });
      }
      rcController.attachAndMatchScript(proj.id, scriptText, parsed ? { rawTranscript: parsed } : {});
      document.querySelector('[data-rc-panel="script_match"]')?.click();
      renderRoughCutWorkspace();
      globalScope.showToast?.('Matched planned script against recording transcript.');
    });

    // Transport frame step + Play/Pause
    document.getElementById('rcPlayPauseBtn')?.addEventListener('click', () => {
      const v = document.getElementById('rcVideoPlayer');
      if (v) v.paused ? v.play?.() : v.pause?.();
    });
    document.getElementById('rcStepBackBtn')?.addEventListener('click', () => {
      const v = document.getElementById('rcVideoPlayer');
      if (v) seekVideoTo(v.currentTime - (1 / 30));
      updateCompositeFrame();
    });
    document.getElementById('rcStepFwdBtn')?.addEventListener('click', () => {
      const v = document.getElementById('rcVideoPlayer');
      if (v) seekVideoTo(v.currentTime + (1 / 30));
      updateCompositeFrame();
    });

    // Manual Timeline Controls
    document.getElementById('rcSplitAtPlayheadBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) return;
      const t = document.getElementById('rcVideoPlayer')?.currentTime || 1;
      rcController.applyTimelineEdit(proj.id, { type: 'split_clip', clipId: proj.selectedClipId, timelineSec: t });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcDuplicateClipBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) return;
      rcController.applyTimelineEdit(proj.id, { type: 'duplicate_clip', clipId: proj.selectedClipId });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcDeleteClipBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) return;
      rcController.applyTimelineEdit(proj.id, { type: 'delete_clip', clipId: proj.selectedClipId });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcRippleDeleteClipBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) return;
      rcController.applyTimelineEdit(proj.id, { type: 'ripple_delete_clip', clipId: proj.selectedClipId });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcAddMarkerBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const t = document.getElementById('rcVideoPlayer')?.currentTime || 0;
      rcController.applyTimelineEdit(proj.id, { type: 'add_marker', timeSec: t, label: `Marker @ ${t.toFixed(1)}s` });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcAddTrackBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      rcController.applyTimelineEdit(proj.id, { type: 'add_track', kind: 'video' });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcSnapToggle')?.addEventListener('change', (e) => {
      const proj = rcController.getActiveProject();
      if (proj?.timelineDocument?.settings) proj.timelineDocument.settings.snapping = e.target.checked;
    });
    document.getElementById('rcTimelineZoomSlider')?.addEventListener('input', (e) => {
      const proj = rcController.getActiveProject();
      if (proj?.timelineDocument?.settings) proj.timelineDocument.settings.zoom = Number(e.target.value);
      renderMultiTrackTimeline(proj);
    });

    // Visual & Jump-Cut Inspector + Audio Inspector
    document.getElementById('rcJumpCutPresetSelect')?.addEventListener('change', (e) => {
      const mode = e.target.value;
      const preset = StudioEngine?.JUMP_CUT_PRESETS?.[mode];
      if (preset) {
        const s = document.getElementById('rcScaleSlider');
        const l = document.getElementById('rcScaleValLabel');
        if (s) s.value = String(preset.scale);
        if (l) l.textContent = `${preset.scale.toFixed(2)}x`;
      }
    });
    document.getElementById('rcScaleSlider')?.addEventListener('input', (e) => {
      const l = document.getElementById('rcScaleValLabel');
      if (l) l.textContent = `${Number(e.target.value).toFixed(2)}x`;
    });
    document.getElementById('rcApplyVisualBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) return;
      const mode = document.getElementById('rcJumpCutPresetSelect')?.value || 'medium_punch';
      const scale = Number(document.getElementById('rcScaleSlider')?.value || 1.0);
      const x = Number(document.getElementById('rcPanXSlider')?.value || 0);
      const y = Number(document.getElementById('rcPanYSlider')?.value || 0);
      const overlayMode = document.getElementById('rcOverlayModeSelect')?.value || 'base';
      const pipPreset = document.getElementById('rcPipCornerSelect')?.value || 'top_right';
      rcController.applyTimelineEdit(proj.id, {
        type: 'update_clip_transform',
        clipId: proj.selectedClipId,
        overlayMode,
        pipPreset,
        transform: { scale, x, y }
      });
      rcController.applyJumpCutCover(proj.id, { clipId: proj.selectedClipId, mode, scale, x, y });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcApplyTransitionBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) {
        globalScope.showToast?.('Select a timeline clip before applying a transition.', 'error');
        return;
      }
      const durationSec = Number(document.getElementById('rcTransitionPresetSelect')?.value || 0);
      rcController.applyTimelineEdit(proj.id, {
        type: 'set_clip_fade',
        clipId: proj.selectedClipId,
        durationSec
      });
      renderRoughCutWorkspace();
      globalScope.showToast?.(durationSec > 0 ? 'Fade transition applied to selected clip.' : 'Fade transition removed.');
    });
    document.getElementById('rcApplyAlternateAllBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const scale = Number(document.getElementById('rcScaleSlider')?.value || 1.15);
      rcController.applyJumpCutCover(proj.id, { mode: 'alternate', scale });
      renderRoughCutWorkspace();
    });
    document.getElementById('rcClipVolumeSlider')?.addEventListener('input', (e) => {
      const l = document.getElementById('rcVolumeValLabel');
      if (l) l.textContent = `${Math.round(Number(e.target.value) * 100)}%`;
    });
    document.getElementById('rcApplyAudioBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj?.selectedClipId) return;
      rcController.applyTimelineEdit(proj.id, {
        type: 'update_clip_audio',
        clipId: proj.selectedClipId,
        muted: Boolean(document.getElementById('rcClipMuteCheckbox')?.checked),
        volume: Number(document.getElementById('rcClipVolumeSlider')?.value ?? 1.0)
      });
      renderRoughCutWorkspace();
    });

    // ElevenLabs voice-over: credentials remain on the server; audio is added to A2.
    document.getElementById('rcVoiceoverLoadVoicesBtn')?.addEventListener('click', async () => {
      const button = document.getElementById('rcVoiceoverLoadVoicesBtn');
      const select = document.getElementById('rcVoiceoverVoiceSelect');
      const status = document.getElementById('rcVoiceoverStatus');
      const api = globalScope.ganaApiClient;
      if (!api?.request || !select) return;
      button.disabled = true;
      if (status) status.textContent = 'Loading your available ElevenLabs voices…';
      try {
        const result = await api.request('/api/rough-cut/voiceover/voices', { method: 'GET', auth: true, timeoutMs: 30000 });
        const voices = Array.isArray(result.voices) ? result.voices : [];
        select.innerHTML = '';
        if (!voices.length) {
          select.add(new Option('No voices returned', ''));
          throw new Error('No ElevenLabs voices are available for this account.');
        }
        voices.forEach(voice => {
          const option = new Option(voice.name + (voice.category ? ' · ' + voice.category : ''), voice.voiceId);
          select.add(option);
        });
        if (status) status.textContent = voices.length + ' ElevenLabs voices loaded.';
      } catch (error) {
        if (status) status.textContent = error.message || 'Could not load ElevenLabs voices.';
        globalScope.showToast?.(error.message || 'Could not load ElevenLabs voices.', 'error');
      } finally {
        button.disabled = false;
      }
    });

    document.getElementById('rcVoiceoverGenerateBtn')?.addEventListener('click', async () => {
      const project = rcController.getActiveProject();
      const text = document.getElementById('rcVoiceoverText')?.value?.trim() || '';
      const voiceId = document.getElementById('rcVoiceoverVoiceSelect')?.value || '';
      const modelId = document.getElementById('rcVoiceoverModelSelect')?.value || 'eleven_multilingual_v2';
      const button = document.getElementById('rcVoiceoverGenerateBtn');
      const status = document.getElementById('rcVoiceoverStatus');
      const preview = document.getElementById('rcVoiceoverPreview');
      const api = globalScope.ganaApiClient;
      if (!project) {
        globalScope.showToast?.('Load your Rough Cut project before adding voice-over.', 'error');
        return;
      }
      if (!text) {
        globalScope.showToast?.('Enter the narration script first.', 'error');
        return;
      }
      if (!voiceId) {
        globalScope.showToast?.('Load and select an ElevenLabs voice first.', 'error');
        return;
      }
      if (!api?.getAccessToken || !api?.baseUrl) {
        globalScope.showToast?.('Authenticated Gana API client is unavailable.', 'error');
        return;
      }
      button.disabled = true;
      if (status) status.textContent = 'Generating voice-over with ElevenLabs…';
      try {
        const token = await api.getAccessToken();
        if (!token) throw new Error('Google sign-in is required.');
        const response = await fetch(api.baseUrl + '/api/rough-cut/voiceover', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voiceId, modelId, voiceSettings: { stability: 0.5, similarityBoost: 0.75, style: 0, useSpeakerBoost: true } })
        });
        if (!response.ok) {
          let message = 'ElevenLabs voice-over generation failed.';
          try { const data = await response.json(); message = data?.error?.message || data?.message || message; } catch (_) {}
          throw new Error(message);
        }
        const audioBlob = await response.blob();
        if (!audioBlob.size) throw new Error('ElevenLabs returned an empty audio file.');
        const assetId = 'rc_voiceover_' + project.id + '_' + Date.now();
        const objectUrl = URL.createObjectURL(audioBlob);
        const audioProbe = new Audio();
        audioProbe.preload = 'metadata';
        audioProbe.src = objectUrl;
        const durationSec = await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('Could not read generated voice-over duration.')), 15000);
          audioProbe.onloadedmetadata = () => { clearTimeout(timeout); resolve(Number(audioProbe.duration)); };
          audioProbe.onerror = () => { clearTimeout(timeout); reject(new Error('Generated voice-over audio could not be decoded.')); };
        });
        if (!Number.isFinite(durationSec) || durationSec <= 0) throw new Error('Generated voice-over has invalid duration.');
        const asset = rcController.registerGalleryMedia(project.id, {
          assetId,
          fileName: 'ElevenLabs Voiceover.mp3',
          mediaType: 'audio',
          durationSec,
          mimeType: 'audio/mpeg',
          storageMode: 'local-first',
          role: 'voiceover'
        });
        activeMediaFiles.set(asset.assetId, audioBlob);
        await blobStore?.putBlob?.(asset.assetId, audioBlob);
        rcController.applyTimelineEdit(project.id, {
          type: 'add_overlay_clip',
          trackId: 'A2',
          assetId: asset.assetId,
          timelineStartSec: 0,
          sourceInSec: 0,
          sourceOutSec: durationSec,
          durationSec,
          muted: false,
          volume: 1,
          label: 'ElevenLabs Voiceover'
        });
        mediaElementsMap.set(asset.assetId, audioProbe);
        if (preview) {
          if (preview.dataset.objectUrl) URL.revokeObjectURL(preview.dataset.objectUrl);
          preview.src = objectUrl;
          preview.dataset.objectUrl = objectUrl;
          preview.style.display = 'block';
        }
        renderRoughCutWorkspace();
        if (status) status.textContent = 'Voice-over generated and added to A2 (' + durationSec.toFixed(1) + 's).';
        globalScope.showToast?.('ElevenLabs voice-over added to the A2 audio track.');
      } catch (error) {
        if (status) status.textContent = error.message || 'Voice-over generation failed.';
        globalScope.showToast?.(error.message || 'Voice-over generation failed.', 'error');
      } finally {
        button.disabled = false;
      }
    });

    // Category tab switching
    document.getElementById('rcCategoryTabs')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-rc-cat]');
      if (!btn) return;
      rcController.activeCategoryFilter = btn.dataset.rcCat || 'all';
      document.querySelectorAll('#rcCategoryTabs [data-rc-cat]').forEach((b) => {
        b.classList.toggle('active', b === btn);
        b.classList.toggle('btn-secondary', b === btn);
        b.classList.toggle('btn-ghost', b !== btn);
      });
      renderRoughCutWorkspace();
    });

    // Bulk category review
    document.getElementById('rcBulkAcceptCategoryBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      rcController.bulkReviewByCategory(proj.id, rcController.activeCategoryFilter || 'all', 'accepted');
      renderRoughCutWorkspace();
    });
    document.getElementById('rcBulkRejectCategoryBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      rcController.bulkReviewByCategory(proj.id, rcController.activeCategoryFilter || 'all', 'rejected');
      renderRoughCutWorkspace();
    });

    // Undo / Redo
    document.getElementById('rcUndoBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      rcController.undo(proj.id);
      renderRoughCutWorkspace();
    });
    document.getElementById('rcRedoBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      rcController.redo(proj.id);
      renderRoughCutWorkspace();
    });

    // Before / After Preview Skip-Cuts & Composite Canvas Player
    const setPreviewMode = (mode) => {
      rcController.previewMode = mode;
      document.getElementById('rcPreviewModeBeforeBtn')?.classList.toggle('active', mode === 'before');
      document.getElementById('rcPreviewModeAfterBtn')?.classList.toggle('active', mode === 'after');
      updateCompositeFrame();
    };
    document.getElementById('rcPreviewModeBeforeBtn')?.addEventListener('click', () => setPreviewMode('before'));
    document.getElementById('rcPreviewModeAfterBtn')?.addEventListener('click', () => setPreviewMode('after'));

    document.getElementById('rcVideoPlayer')?.addEventListener('timeupdate', (e) => {
      if (rcController.previewMode !== 'after') return;
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const videoEl = e.target;
      const t = videoEl.currentTime;
      const { cutIntervals } = computeKeepRangesClient(proj.sourceDurationSec, proj);
      const inside = cutIntervals.find(c => t >= c.startSec && t < c.endSec - 0.03);
      if (inside) {
        videoEl.currentTime = inside.endSec + 0.01;
      }
      updateCompositeFrame();
    });

    document.getElementById('rcCancelAnalysisBtn')?.addEventListener('click', () => {
      if (currentAbortController) {
        currentAbortController.abort();
        currentAbortController = null;
      }
      const cancelBtn = document.getElementById('rcCancelAnalysisBtn');
      if (cancelBtn) cancelBtn.style.display = 'none';
      globalScope.showToast?.('Rough cut analysis cancelled.');
    });

    document.getElementById('rcRunTranscriptAnalysisBtn')?.addEventListener('click', () => {
      const rawText = document.getElementById('rcTranscriptImportInput')?.value || '';
      if (!rawText.trim()) {
        globalScope.showToast?.('Paste SRT, JSON, or [start-end] transcript lines first.', 'error');
        return;
      }
      let proj = rcController.getActiveProject();
      const parsed = parseTimedTranscriptText(rawText);
      if (!proj) {
        proj = rcController.createProject({
          title: 'Transcript Rough Cut',
          sourceDurationSec: Math.max(1, parsed.sourceDurationSec || 10),
          sourceFileName: 'transcript_import'
        });
      }
      rcController.runTranscriptIntelligence(proj.id, parsed);
      renderRoughCutWorkspace();
      globalScope.showToast?.(`Analyzed transcript: generated ${(proj.suggestions || []).length} editing intelligence suggestion(s).`);
    });

    function renderNleBridgeWorkspace() {
      const selectEl = document.getElementById('nleSourceProjectSelect');
      if (!selectEl || !globalScope.appStore) return;
      const projects = globalScope.appStore.getAllProjects();
      selectEl.innerHTML = '';
      if (projects.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No Caption Studio projects yet';
        selectEl.appendChild(opt);
      } else {
        projects.forEach((p) => {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = `${p.title} (${(p.captions || []).length} cues)`;
          selectEl.appendChild(opt);
        });
      }
    }

    document.getElementById('rcLocalAnalyzeFileInput')?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []).filter(file => file && (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name || '')));
      e.target.value = '';
      if (!files.length) return;
      if (currentAbortController) currentAbortController.abort();
      const loadController = new AbortController();
      currentAbortController = loadController;
      const signal = loadController.signal;
      const cancelBtn = document.getElementById('rcCancelAnalysisBtn');
      const transcribeBtn = document.getElementById('rcTranscribeAnalyzeBtn');
      const status = document.getElementById('rcPrimaryMediaStatus');
      if (cancelBtn) cancelBtn.style.display = 'inline-flex';
      if (transcribeBtn) transcribeBtn.disabled = true;
      if (status) status.textContent = 'Reading metadata for ' + files.length + ' recording clip(s)…';

      try {
        const prepared = [];
        for (let index = 0; index < files.length; index++) {
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          const file = files[index];
          const metadata = await readLocalMediaMetadata(file, signal);
          prepared.push({ file, metadata });
          if (status) status.textContent = 'Prepared ' + (index + 1) + ' of ' + files.length + ': ' + file.name;
        }
        const totalDuration = prepared.reduce((sum, item) => sum + Number(item.metadata.durationSec || 0), 0);
        if (!(totalDuration > 0)) throw new Error('The selected recordings do not contain valid media duration metadata.');

        const first = prepared[0];
        const project = rcController.createProject({
          title: files.length > 1 ? first.file.name.replace(/\.[^.]+$/, '') + ' — Multi-Clip Rough Cut' : first.file.name.replace(/\.[^.]+$/, ''),
          sourceDurationSec: totalDuration,
          sourceFileName: first.file.name,
          primaryAssetMeta: {
            mediaType: first.metadata.mediaType,
            width: first.metadata.width,
            height: first.metadata.height,
            mimeType: first.file.type || 'application/octet-stream',
            sizeBytes: first.file.size,
            storageMode: 'browser-cache'
          }
        });
        const primaryAssetId = project.timelineDocument?.primaryAssetId || ('primary_' + project.id);
        const importedAssetIds = [];
        const primaryAsset = (project.timelineDocument?.mediaLibrary || []).find(asset => asset.assetId === primaryAssetId);
        const videoTrack = project.timelineDocument?.tracks?.find(track => track.trackId === 'V1');
        // Source footage belongs in the media bin only. The visible timeline remains empty
        // until the creator manually arranges clips or Auto Rough Cut builds a first edit.
        if (videoTrack) videoTrack.clips = [];
        if (primaryAsset) primaryAsset.durationSec = Number(first.metadata.durationSec) || 0;

        for (let index = 0; index < prepared.length; index++) {
          if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
          const item = prepared[index];
          const file = item.file;
          const metadata = item.metadata;
          const durationSec = Number(metadata.durationSec) || 0;
          const assetId = index === 0 ? primaryAssetId : ('rc_asset_' + project.id + '_' + (index + 1));
          activeMediaFiles.set(assetId, file);
          importedAssetIds.push(assetId);

          let cached = false;
          try { cached = Boolean(await blobStore?.putBlob(assetId, file)); }
          catch (cacheError) {
            if (status) status.textContent = 'Clip ' + (index + 1) + ' loaded for this session; browser cache unavailable: ' + cacheError.message;
          }

          if (index > 0) {
            rcController.registerGalleryMedia(project.id, {
              assetId,
              fileName: file.name,
              mediaType: metadata.mediaType,
              durationSec,
              width: metadata.width,
              height: metadata.height,
              mimeType: file.type || 'application/octet-stream',
              sizeBytes: file.size,
              storageMode: cached ? 'browser-cache' : 'session-only'
            });
          } else {
            activePrimaryFiles.set(project.id, file);
            const primaryAsset = (project.timelineDocument?.mediaLibrary || []).find(asset => asset.assetId === primaryAssetId);
            if (primaryAsset) {
              primaryAsset.storageMode = cached ? 'browser-cache' : 'session-only';
              primaryAsset.sizeBytes = file.size;
              primaryAsset.fileName = file.name;
            }
          }

          if (metadata.mediaType === 'video') {
            const mediaEl = document.createElement('video');
            mediaEl.muted = true;
            mediaEl.preload = 'metadata';
            mediaEl.src = blobStore?.getObjectUrl?.(assetId) || URL.createObjectURL(file);
            mediaElementsMap.set(assetId, mediaEl);
          }
          if (status) status.textContent = 'Added ' + (index + 1) + ' of ' + prepared.length + ' clips to the media bin. Timeline remains empty until you arrange footage or run Auto Rough Cut.';
        }

        project.sourceDurationSec = totalDuration;
        if (project.timelineDocument) project.timelineDocument.sourceDurationSec = totalDuration;
        project.sourceSequenceClips = [];
        const primaryUrl = blobStore?.getObjectUrl?.(primaryAssetId) || URL.createObjectURL(first.file);
        const videoEl = document.getElementById('rcVideoPlayer');
        if (videoEl) {
          try { videoEl.pause(); } catch (_) {}
          videoEl.src = primaryUrl;
          videoEl.load?.();
        }
        activeVideoObjectUrl = primaryUrl;
        activePrimaryAssetId = primaryAssetId;
        mediaElementsMap.set(primaryAssetId, videoEl);
        if (transcribeBtn) transcribeBtn.disabled = false;
        if (status) status.textContent = prepared.length + ' recording clip(s) added to the media bin. The timeline is empty until you arrange clips or run Auto Rough Cut.';
        renderRoughCutWorkspace();
        globalScope.showToast?.('Loaded ' + prepared.length + ' recording clip(s) into one editable Rough Cut project.');
        // Persist media asynchronously. Local editing can continue while each clip
        // is uploaded in bounded chunks to the authenticated customer-isolated Drive API.
        project.cloudPersistencePromise = persistRoughCutProjectToCentralDrive(project, prepared, importedAssetIds, status).catch((cloudError) => {
          console.warn('[Gana Rough Cut] Central storage upload failed:', cloudError);
          return null;
        });
      } catch (err) {
        if (!signal.aborted) {
          if (status) status.textContent = err.message || 'Could not load the selected media.';
          globalScope.showToast?.('Media loading error: ' + err.message, 'error');
        }
      } finally {
        if (currentAbortController === loadController) currentAbortController = null;
        if (cancelBtn) cancelBtn.style.display = 'none';
      }
    });

    async function transcribeAndAnalyzeActiveProject() {
      const project = rcController.getActiveProject();
      if (!project) {
        globalScope.showToast?.('Load one or more recording clips first.', 'error');
        return;
      }
      if (currentTranscriptionAbortController) {
        globalScope.showToast?.('A transcription job is already running.', 'error');
        return;
      }

      const doc = project.timelineDocument;
      const clips = (doc?.mediaLibrary || [])
        .filter(asset => asset && asset.mediaType === 'video' && Number(asset.durationSec) > 0)
        .map(asset => ({
          clipId: asset.assetId,
          assetId: asset.assetId,
          label: asset.fileName || 'Recording clip',
          timelineStartSec: 0,
          sourceInSec: 0,
          sourceOutSec: Number(asset.durationSec) || 0,
          durationSec: Number(asset.durationSec) || 0,
          kind: 'video',
          visible: true
        }));
      if (!clips.length) {
        globalScope.showToast?.('The project has no video clips to analyse.', 'error');
        return;
      }

      const service = globalScope.transcriptionService;
      if (!service?.transcribeAudio) {
        globalScope.showToast?.('Transcription service is unavailable. Reload the page and try again.', 'error');
        return;
      }

      const controller = new AbortController();
      currentTranscriptionAbortController = controller;
      const startButton = document.getElementById('rcTranscribeAnalyzeBtn');
      const cancelButton = document.getElementById('rcCancelTranscriptionBtn');
      if (startButton) startButton.disabled = true;
      if (cancelButton) cancelButton.style.display = 'inline-flex';
      updateRoughCutTranscriptionProgress(3, 'Preparing ' + clips.length + ' recording clip(s)…');

      try {
        const language = document.getElementById('rcTranscriptionLanguageSelect')?.value || 'auto';
        const words = [];
        const sentences = [];
        let wordIndex = 0;
        let sentenceIndex = 0;
        let anyEstimated = false;

        for (let clipIndex = 0; clipIndex < clips.length; clipIndex++) {
          if (controller.signal.aborted) throw new DOMException('Transcription cancelled.', 'AbortError');
          const clip = clips[clipIndex];
          const assetId = clip.assetId;
          let mediaBlob = activeMediaFiles.get(assetId) || null;
          if (!mediaBlob && assetId === doc.primaryAssetId) mediaBlob = activePrimaryFiles.get(project.id) || null;
          if (!mediaBlob && blobStore?.getBlob) mediaBlob = await blobStore.getBlob(assetId);
          if (!mediaBlob) throw new Error('Original file for "' + clip.label + '" is not cached. Reselect all clips to continue.');

          const baseProgress = 5 + (clipIndex / clips.length) * 75;
          updateRoughCutTranscriptionProgress(baseProgress, 'Transcribing clip ' + (clipIndex + 1) + ' of ' + clips.length + ': ' + clip.label);
          const captions = await service.transcribeAudio({
            audioBlob: mediaBlob,
            language,
            provider: 'auto',
            signal: controller.signal,
            onProgress: (percent, label) => {
              const clipProgress = baseProgress + (Math.max(0, Math.min(100, Number(percent) || 0)) / 100) * (75 / clips.length);
              updateRoughCutTranscriptionProgress(clipProgress, 'Clip ' + (clipIndex + 1) + '/' + clips.length + ': ' + (label || 'Transcribing…'));
            }
          });
          if (controller.signal.aborted) throw new DOMException('Transcription cancelled.', 'AbortError');
          if (!Array.isArray(captions) || captions.length === 0) throw new Error('No transcript segments were returned for "' + clip.label + '".');

          for (const segment of captions) {
            const segmentWords = [];
            for (const word of (Array.isArray(segment.words) ? segment.words : [])) {
              const text = String(word.text || word.word || '').trim();
              const rawStart = Number(word.start ?? word.startSec);
              const rawEnd = Number(word.end ?? word.endSec);
              if (!text || !Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd <= rawStart) continue;
              if (rawEnd <= clip.sourceInSec || rawStart >= clip.sourceOutSec) continue;
              const startSec = round3(clip.timelineStartSec + Math.max(0, rawStart - clip.sourceInSec));
              const endSec = round3(clip.timelineStartSec + Math.min(clip.durationSec, rawEnd - clip.sourceInSec));
              if (endSec <= startSec) continue;
              const wordId = 'w_' + (++wordIndex);
              const timingSource = word.timingSource || word.timing_source || 'estimated';
              if (timingSource !== 'asr_word') anyEstimated = true;
              const normalizedWord = {
                wordId,
                text,
                startSec,
                endSec,
                confidence: Number.isFinite(Number(word.confidence)) ? Number(word.confidence) : 0.9,
                timingSource,
                speakerId: word.speakerId || 'speaker_1',
                mediaAssetId: assetId,
                sourceClipId: clip.clipId
              };
              words.push(normalizedWord);
              segmentWords.push(normalizedWord);
            }
            const segmentText = String(segment.text || segmentWords.map(word => word.text).join(' ')).trim();
            if (!segmentText || !segmentWords.length) continue;
            sentences.push({
              sentenceId: 's_' + (++sentenceIndex),
              text: segmentText,
              startSec: segmentWords[0].startSec,
              endSec: segmentWords[segmentWords.length - 1].endSec,
              wordIds: segmentWords.map(word => word.wordId),
              timingSource: segmentWords.every(word => word.timingSource === 'asr_word') ? 'asr_word' : 'estimated',
              speakerId: 'speaker_1',
              mediaAssetId: assetId,
              sourceClipId: clip.clipId
            });
          }
        }

        if (!sentences.length) throw new Error('No readable speech was found across the selected clips.');
        words.sort((a, b) => a.startSec - b.startSec);
        sentences.sort((a, b) => a.startSec - b.startSec);
        const timingSource = anyEstimated ? 'estimated' : 'asr_word';
        const silenceRanges = timingSource === 'asr_word' ? derivePauseRangesFromWordTimings(words) : [];
        project.silenceRanges = silenceRanges;
        project.transcriptTimingSource = timingSource;
        rcController.runTranscriptIntelligence(project.id, {
          words,
          sentences,
          sourceDurationSec: project.sourceDurationSec,
          timingSource
        }, { silenceRanges });

        updateRoughCutTranscriptionProgress(88, 'Matching takes and identifying edit opportunities across all clips…');
        const plannedScript = document.getElementById('rcScriptTextarea')?.value?.trim();
        if (plannedScript) rcController.attachAndMatchScript(project.id, plannedScript);

        // Turn transcript dialogue spans into an editable first-pass sequence.
        // Source assets remain in the media library; only selected speech ranges enter V1.
        const videoTrack = project.timelineDocument?.tracks?.find(track => track.trackId === 'V1');
        if (videoTrack) videoTrack.clips = [];
        const assetOrder = new Map((doc.mediaLibrary || []).map((asset, index) => [asset.assetId, index]));
        const sequenceSegments = sentences.slice().sort((a, b) =>
          (assetOrder.get(a.mediaAssetId) ?? 9999) - (assetOrder.get(b.mediaAssetId) ?? 9999) ||
          a.startSec - b.startSec
        );
        let timelineCursor = 0;
        for (const sentence of sequenceSegments) {
          const asset = (doc.mediaLibrary || []).find(item => item.assetId === sentence.mediaAssetId);
          if (!asset) continue;
          const sourceInSec = Math.max(0, Number(sentence.startSec) - 0.12);
          const sourceOutSec = Math.min(Number(asset.durationSec) || Number(sentence.endSec) + 0.12, Number(sentence.endSec) + 0.18);
          const durationSec = round3(Math.max(0.12, sourceOutSec - sourceInSec));
          rcController.applyTimelineEdit(project.id, {
            type: 'add_overlay_clip', trackId: 'V1', assetId: asset.assetId,
            timelineStartSec: timelineCursor, sourceInSec, sourceOutSec,
            durationSec, overlayMode: 'base', muted: false, volume: 1,
            label: asset.fileName || 'Selected dialogue'
          });
          timelineCursor = round3(timelineCursor + durationSec);
        }
        const autoCutResult = rcController.autoApplyConfidentCuts(project.id);

        // Once source uploads finish, refresh the cloud manifest with the actual edited timeline.
        if (project.cloudPersistencePromise) await project.cloudPersistencePromise;
        const cloudAssets = project.cloudStorage?.assets;
        if (cloudAssets && globalScope.ganaApiClient?.request) {
          await globalScope.ganaApiClient.request('/api/drive/projects/' + encodeURIComponent(project.id) + '/manifest', {
            method: 'PUT',
            auth: true,
            body: { manifest: {
              name: project.title || 'AI Rough Cut',
              durationSec: Number(project.sourceDurationSec) || 0,
              originalTranscript: sentences.map(item => item.text).join(' '),
              roughCutDecisions: { scriptText: plannedScript || '', workspace: 'rough-cut', generatedAt: new Date().toISOString() },
              timeline: project.timelineDocument,
              assets: cloudAssets,
              archived: false
            } }
          });
        }

        const textInput = document.getElementById('rcTranscriptImportInput');
        if (textInput) textInput.value = sentences.map(sentence =>
          '[' + sentence.startSec.toFixed(2) + '-' + sentence.endSec.toFixed(2) + '] ' + sentence.text
        ).join('\n');

        const timingMessage = timingSource === 'asr_word'
          ? 'Every returned word timestamp was measured by the speech service.'
          : 'Some word timestamps were estimated by the speech service and are marked for review.';
        updateRoughCutTranscriptionProgress(100, 'All ' + clips.length + ' clips analysed. ' + timingMessage);
        renderRoughCutWorkspace();
        const pendingReview = (project.suggestions || []).filter(item => item.reviewStatus === 'pending').length;
        globalScope.showToast?.('Rough Cut analysed ' + clips.length + ' clips: ' + autoCutResult.updatedCount + ' confident trims applied; ' + pendingReview + ' suggestions left to review. ' + timingMessage);
      } catch (error) {
        if (controller.signal.aborted || error?.name === 'AbortError') {
          updateRoughCutTranscriptionProgress(0, 'Transcription cancelled.');
          globalScope.showToast?.('Transcription cancelled. Existing project edits were kept.');
        } else {
          updateRoughCutTranscriptionProgress(0, 'Transcription failed: ' + (error.message || 'Unknown error'));
          globalScope.showToast?.('Transcription failed: ' + (error.message || 'Check the connection.'), 'error');
        }
      } finally {
        if (currentTranscriptionAbortController === controller) currentTranscriptionAbortController = null;
        if (startButton) startButton.disabled = false;
        if (cancelButton) cancelButton.style.display = 'none';
        setTimeout(hideRoughCutTranscriptionProgress, 1800);
      }
    }

    document.getElementById('rcTranscribeAnalyzeBtn')?.addEventListener('click', transcribeAndAnalyzeActiveProject);
    document.getElementById('rcCancelTranscriptionBtn')?.addEventListener('click', () => {
      currentTranscriptionAbortController?.abort();
    });

    document.getElementById('rcExportEdlBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const edlText = rcController.generateCmx3600Edl(proj.id);
      const preview = document.getElementById('rcEdlPreview');
      if (preview) preview.value = edlText;
      const blob = new Blob([edlText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(proj.title || 'rough_cut').replace(/[^a-z0-9_-]/gi, '_')}.edl`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('rcExportOtioBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const otioJson = JSON.stringify(rcController.generateOtioTimeline(proj.id), null, 2);
      const preview = document.getElementById('rcEdlPreview');
      if (preview) preview.value = otioJson;
      const blob = new Blob([otioJson], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(proj.title || 'rough_cut').replace(/[^a-z0-9_-]/gi, '_')}.otio`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('rcPromoteBtn')?.addEventListener('click', async () => {
      const proj = rcController.getActiveProject();
      if (!proj || !globalScope.appStore) return;
      const created = await rcController.promoteToCaptionStudio(proj.id, globalScope.appStore);
      if (globalScope.editorController) await globalScope.editorController.loadProject(created);
      switchSuiteWorkspace('captions');
      globalScope.showToast?.(`Promoted accepted rough cut to new Caption Studio project "${created.title}".`);
    });

    document.getElementById('nleGenerateExportBtn')?.addEventListener('click', () => {
      const projId = document.getElementById('nleSourceProjectSelect')?.value;
      const format = document.getElementById('nleFormatSelect')?.value || 'srt';
      const outEl = document.getElementById('nleExportOutput');
      const project = globalScope.appStore?.getAllProjects().find(p => p.id === projId);
      const captions = (project?.captions || []).map(c => ({
        startSec: c.start,
        endSec: c.end,
        text: globalScope.transliterationEngine
          ? globalScope.transliterationEngine.getCaptionText(c, project.scriptMode)
          : c.text
      }));
      try {
        const output = nleController.formatCaptionInterchange(format, captions, { title: project?.title || 'Gana Captions' });
        if (outEl) outEl.value = output;
      } catch (err) {
        globalScope.showToast?.(err.message, 'error');
      }
    });

    document.getElementById('nleDownloadExportBtn')?.addEventListener('click', () => {
      const format = document.getElementById('nleFormatSelect')?.value || 'srt';
      const outEl = document.getElementById('nleExportOutput');
      if (!outEl?.value) {
        document.getElementById('nleGenerateExportBtn')?.click();
      }
      if (!outEl?.value) return;
      const extMap = { srt: 'srt', vtt: 'vtt', fcpxml: 'fcpxml', premiere_marker_csv: 'csv', after_effects_jsx: 'jsx' };
      const ext = extMap[format] || 'txt';
      const blob = new Blob([outEl.value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gana_nle_captions.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  globalScope.switchSuiteWorkspace = switchSuiteWorkspace;
  globalScope.RoughCutWorkspaceController = RoughCutWorkspaceController;
  globalScope.NleBridgeWorkspaceController = NleBridgeWorkspaceController;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initDOMBindings);
    } else {
      initDOMBindings();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      RoughCutWorkspaceController,
      NleBridgeWorkspaceController,
      calculateIntervalUnionDuration,
      detectPcmSilenceRanges,
      parseTimedTranscriptText,
      runLocalTranscriptIntelligence,
      computeKeepRangesClient,
      remapCaptionsToKeepRangesClient,
      switchSuiteWorkspace
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
