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
        speakerId: w.speakerId || w.speaker || 'speaker_1'
      })).filter(w => w.text) : [];

      let sentences = Array.isArray(rawInput.sentences) ? rawInput.sentences.map((s, idx) => ({
        sentenceId: s.sentenceId || `s_${idx + 1}`,
        text: String(s.text || '').trim(),
        startSec: Math.max(0, Number(s.startSec ?? s.start ?? 0)),
        endSec: Math.max(Number(s.startSec ?? s.start ?? 0) + 0.1, Number(s.endSec ?? s.end ?? 0)),
        speakerId: s.speakerId || s.speaker || 'speaker_1',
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
      return { words, sentences, sourceDurationSec: round3(maxEnd) };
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
      StudioEngine.syncBaseTracksFromKeepRanges(doc, keepRanges, { primaryAssetId: doc.primaryAssetId });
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

    renameSpeaker(projectId, speakerId, newLabel) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj?.transcript) throw new Error('Transcript not found.');
      const cleanLabel = String(newLabel || '').trim();
      if (!cleanLabel) throw new Error('Speaker label cannot be empty.');
      for (const w of proj.transcript.words || []) {
        if (w.speakerId === speakerId) w.speakerLabel = cleanLabel;
      }
      for (const s of proj.transcript.sentences || []) {
        if (s.speakerId === speakerId) s.speakerLabel = cleanLabel;
      }
      proj.updatedAt = new Date().toISOString();
      this._save();
      return proj.transcript;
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

      throw new Error(`Unsupported NLE caption format "${format}". Supported: srt, vtt, fcpxml, premiere_marker_csv.`);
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

  function initDOMBindings() {
    if (typeof document === 'undefined') return;
    const rcController = new RoughCutWorkspaceController();
    const nleController = new NleBridgeWorkspaceController();
    globalScope.roughCutController = rcController;
    globalScope.nleBridgeController = nleController;

    let activeVideoObjectUrl = null;
    let activeRenderedMp4Url = null;
    let currentAbortController = null;
    let currentRenderAbortController = null;
    const blobStore = StudioEngine ? new StudioEngine.RoughCutAssetBlobStore() : null;
    const mediaElementsMap = new Map();
    let compositeRafId = null;

    function arrayBufferToBase64(buf) {
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      }
      return btoa(binary);
    }

    async function hydrateAssetsFromIndexedDB() {
      const proj = rcController.getActiveProject();
      if (!proj || !blobStore || !proj.timelineDocument) return;
      const assets = proj.timelineDocument.mediaLibrary || [];
      let recoveredPrimary = false;
      for (const asset of assets) {
        try {
          const blob = await blobStore.getBlob(asset.assetId);
          if (!blob) {
            asset.storageStatus = 'missing_blob_reselect_required';
            continue;
          }
          asset.storageStatus = 'cached_indexeddb';
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            if (!blobStore.getObjectUrl(asset.assetId)) {
              const objUrl = URL.createObjectURL(blob);
              blobStore.objectUrls.set(asset.assetId, objUrl);
            }
          }
          const objUrl = blobStore.getObjectUrl(asset.assetId);
          if (asset.role === 'primary' || asset.assetId === proj.timelineDocument.primaryAssetId) {
            const videoEl = document.getElementById('rcVideoPlayer');
            if (videoEl && objUrl) {
              activeVideoObjectUrl = objUrl;
              videoEl.src = objUrl;
              mediaElementsMap.set(asset.assetId, videoEl);
              recoveredPrimary = true;
            }
          } else if (asset.mediaType === 'image' && typeof Image !== 'undefined' && objUrl) {
            const img = new Image();
            img.src = objUrl;
            mediaElementsMap.set(asset.assetId, img);
          } else if (asset.mediaType === 'video' && typeof document !== 'undefined' && objUrl) {
            const vid = document.createElement('video');
            vid.muted = true;
            vid.src = objUrl;
            mediaElementsMap.set(asset.assetId, vid);
          }
        } catch (_) {
          asset.storageStatus = 'missing_blob_reselect_required';
        }
      }
      if (recoveredPrimary || assets.length > 0) {
        renderRoughCutWorkspace();
      }
    }

    async function refreshModelRegistryDrawer() {
      const listEl = document.getElementById('rcModelRegistryList');
      if (!listEl || typeof fetch !== 'function') return;
      try {
        const res = await fetch('/api/models/registry');
        if (!res.ok) return;
        const data = await res.json();
        const models = data.models || [];
        const sidecarPkg = data.sidecar?.packages || {};
        const pkgHtml = Object.keys(sidecarPkg).length > 0
          ? `<div style="margin-bottom:6px; color:#94a3b8;">Python Sidecar: ${Object.entries(sidecarPkg).map(([k, v]) => `${escapeHtml(k)}=${v ? 'ok' : 'missing'}`).join(' • ')}</div>`
          : '';
        listEl.innerHTML = pkgHtml + models.map((m) => {
          const badgeColor = m.status === 'READY' ? '#22c55e' : (m.status === 'ACCESS_TERMS_REQUIRED' ? '#f59e0b' : '#94a3b8');
          return `<div style="display:flex; justify-content:space-between; align-items:center; gap:8px; padding:4px 0; border-bottom:1px solid rgba(255,255,255,0.06);">
            <span><strong>${escapeHtml(m.id)}</strong> <span style="color:#94a3b8;">(${escapeHtml(m.task)} • ${escapeHtml(m.weightLicense)})</span></span>
            <span style="font-weight:700; color:${badgeColor};">${escapeHtml(m.status)}</span>
          </div>`;
        }).join('');
      } catch (_) {
        listEl.textContent = 'Model registry unavailable (offline static mode).';
      }
    }

    document.getElementById('rcToggleModelRegistryBtn')?.addEventListener('click', () => {
      const panel = document.getElementById('rcModelRegistryPanel');
      if (!panel) return;
      const opening = panel.style.display === 'none';
      panel.style.display = opening ? 'block' : 'none';
      if (opening) refreshModelRegistryDrawer();
    });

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

    async function refreshBackendCapabilitiesNotice() {
      const textEl = document.getElementById('rcBackendStatusText') || document.getElementById('rcBackendStatusNotice');
      if (!textEl || typeof fetch !== 'function') return;
      try {
        const res = await fetch('/api/rough-cut/capabilities');
        if (!res.ok) return;
        const caps = await res.json();
        const trans = caps.transcription || caps;
        const whisperReady = Boolean(trans['whisper-cpp']?.available || caps.whisperLocal?.available);
        const sidecarReady = Boolean(trans['faster-whisper']?.available);
        const whisperTxt = whisperReady ? 'whisper.cpp READY' : (sidecarReady ? 'faster-whisper sidecar READY' : 'local ASR awaiting checkpoint');
        const configuredClouds = Object.entries(trans)
          .filter(([k, v]) => !['whisper-cpp', 'faster-whisper', 'whisperx', 'indic-conformer'].includes(k) && v && v.configured)
          .map(([k]) => k);
        const cloudTxt = configuredClouds.length > 0
          ? `ASR keys configured: ${configuredClouds.join(', ')}`
          : 'No cloud ASR keys on server';
        textEl.textContent = `Local Browser Audio & Transcript Intelligence active • Server: ${whisperTxt} • ${cloudTxt} (never generates fake transcripts).`;
      } catch (_) {
        // Offline or static file mode; keep default honest notice
      }
    }

    document.querySelectorAll('[data-suite-workspace]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.suiteWorkspace;
        globalScope.switchView?.('editor');
        switchSuiteWorkspace(target);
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

    function renderSpeakerBar(proj) {
      const bar = document.getElementById('rcSpeakerBar');
      if (!bar) return;
      const speakers = new Map();
      for (const s of proj?.transcript?.sentences || []) {
        const sid = s.speakerId || 'SPEAKER_00';
        if (!speakers.has(sid)) speakers.set(sid, s.speakerLabel || sid);
      }
      if (speakers.size === 0) {
        bar.style.display = 'none';
        bar.innerHTML = '';
        return;
      }
      bar.style.display = 'flex';
      bar.innerHTML = `<span style="color:var(--text-secondary); font-weight:600;">Speakers:</span>` +
        Array.from(speakers.entries()).map(([sid, label]) => `
          <span style="display:inline-flex; align-items:center; gap:4px; background:rgba(255,255,255,0.06); padding:2px 6px; border-radius:4px;">
            <input type="text" value="${escapeHtml(label)}" data-rc-speaker-input="${escapeHtml(sid)}" style="width:92px; font-size:0.74rem; padding:2px 4px; background:#0f172a; border:1px solid rgba(255,255,255,0.16); color:#fff; border-radius:3px;">
            <button type="button" class="btn btn-ghost btn-sm" style="padding:1px 5px; font-size:0.7rem;" data-rc-speaker-save="${escapeHtml(sid)}">Rename</button>
          </span>
        `).join('');
      bar.querySelectorAll('[data-rc-speaker-save]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.rcSpeakerSave;
          const inp = bar.querySelector(`[data-rc-speaker-input="${CSS.escape(sid)}"]`);
          const val = inp?.value?.trim();
          if (!val) return;
          rcController.renameSpeaker(proj.id, sid, val);
          renderRoughCutWorkspace();
          globalScope.showToast?.(`Renamed speaker "${sid}" to "${val}".`);
        });
      });
    }

    function renderTranscriptPanel(proj) {
      const panel = document.getElementById('rcTranscriptPanel');
      if (!panel) return;
      renderSpeakerBar(proj);
      const sentences = proj?.transcript?.sentences || [];
      if (sentences.length === 0) {
        panel.innerHTML = '<span style="color:var(--text-muted);">Transcript words and clickable jump-to-time markers will appear here.</span>';
        return;
      }
      const cutIntervals = computeKeepRangesClient(proj.sourceDurationSec, proj).cutIntervals;
      panel.innerHTML = sentences.map((s) => {
        const isCut = cutIntervals.some(c => c.startSec <= s.startSec + 0.05 && c.endSec >= s.endSec - 0.05);
        const spkBadge = s.speakerLabel ? `<span style="color:#a78bfa; font-size:0.72rem; margin-right:5px;">[${escapeHtml(s.speakerLabel)}]</span>` : '';
        return `<div data-rc-seek="${s.startSec}" style="padding:4px 6px; border-radius:4px; cursor:pointer; margin-bottom:4px; ${isCut ? 'text-decoration:line-through; color:#fca5a5; background:rgba(239,68,68,0.08);' : 'color:var(--text-primary);'}">
          <span style="color:var(--accent-cyan); font-family:monospace; font-size:0.75rem; margin-right:6px;">[${s.startSec.toFixed(2)}s]</span>${spkBadge}<span>${escapeHtml(s.text)}</span>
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
      const renderMp4Btn = document.getElementById('rcRenderMp4Btn');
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
        if (renderMp4Btn) renderMp4Btn.disabled = true;
        if (undoBtn) undoBtn.disabled = true;
        if (redoBtn) redoBtn.disabled = true;
        if (bulkAcceptBtn) bulkAcceptBtn.disabled = true;
        if (bulkRejectBtn) bulkRejectBtn.disabled = true;
        renderVisualTimelineBar(null);
        renderTranscriptPanel(null);
        return;
      }

      const { editedDurationSec, cutIntervals } = computeKeepRangesClient(proj.sourceDurationSec, proj);
      const suggestions = proj.suggestions || [];
      const legacyCuts = proj.proposedCuts || [];
      summaryEl.innerHTML = `<span><strong>${escapeHtml(proj.title)}</strong> • ${suggestions.length} AI suggestion(s) • ${cutIntervals.length} cut interval(s)</span><span id="rcDurationStats" style="font-weight:700; color:var(--accent-cyan);">Original: ${proj.sourceDurationSec.toFixed(2)}s • Edited: ${editedDurationSec.toFixed(2)}s</span>`;

      if (edlBtn) edlBtn.disabled = cutIntervals.length === 0;
      if (otioBtn) otioBtn.disabled = false;
      if (promoteBtn) promoteBtn.disabled = false;
      if (renderMp4Btn) renderMp4Btn.disabled = false;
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
          <span><strong>${escapeHtml(a.fileName)}</strong> <span style="color:var(--text-muted);">(${escapeHtml(a.mediaType)}, ${Number(a.durationSec || 0).toFixed(2)}s, ${escapeHtml(a.storageMode)}${a.storageStatus === 'missing_blob_reselect_required' ? ' • ⚠ Missing Blob — Reselect File' : ''})</span></span>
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
            <div data-rc-lane="${escapeHtml(tr.trackId)}" style="position:relative; flex:1; height:30px; background:rgba(255,255,255,0.03); border-radius:4px; border:1px solid rgba(255,255,255,0.06);">
              ${tr.clips.map(c => {
                const leftPct = (c.timelineStartSec / totalDur) * 100;
                const widthPct = Math.max(2, (c.durationSec / totalDur) * 100);
                const isSel = proj.selectedClipId === c.clipId;
                const bg = tr.kind === 'audio' ? 'rgba(16,185,129,0.35)' : (tr.trackId === 'V1' ? 'rgba(59,130,246,0.45)' : 'rgba(168,85,247,0.5)');
                return `<div data-sel-clip="${escapeHtml(c.clipId)}" data-clip-start="${c.timelineStartSec}" data-clip-dur="${c.durationSec}" title="${escapeHtml(c.label)} (${c.durationSec.toFixed(2)}s)" style="position:absolute; left:${leftPct.toFixed(2)}%; width:${widthPct.toFixed(2)}%; top:2px; bottom:2px; background:${bg}; border:1px solid ${isSel ? '#38bdf8' : 'rgba(255,255,255,0.22)'}; border-radius:4px; padding:2px 8px; font-size:0.68rem; overflow:hidden; white-space:nowrap; cursor:grab; user-select:none; touch-action:none;"><span data-trim-left="${escapeHtml(c.clipId)}" title="Drag left edge to trim in" style="position:absolute; left:0; top:0; bottom:0; width:6px; cursor:ew-resize; background:rgba(255,255,255,0.24);"></span>${escapeHtml(c.label)}${c.jumpCutCover?.enabled ? ` (${c.transform.scale.toFixed(2)}x)` : ''}<span data-trim-right="${escapeHtml(c.clipId)}" title="Drag right edge to trim out" style="position:absolute; right:0; top:0; bottom:0; width:6px; cursor:ew-resize; background:rgba(255,255,255,0.24);"></span></div>`;
              }).join('')}
            </div>
          </div>
        `).join('')}
      </div>`;

      container.querySelectorAll('[data-sel-clip]').forEach(el => {
        el.addEventListener('pointerdown', (ev) => {
          const clipId = el.dataset.selClip;
          const trimLeft = ev.target?.dataset?.trimLeft;
          const trimRight = ev.target?.dataset?.trimRight;
          const lane = el.closest('[data-rc-lane]');
          if (!lane) return;
          const rect = lane.getBoundingClientRect();
          const startX = ev.clientX;
          const initStart = Number(el.dataset.clipStart) || 0;
          const initDur = Number(el.dataset.clipDur) || 0.2;
          const mode = trimLeft ? 'trim_left' : (trimRight ? 'trim_right' : 'move');
          let moved = false;

          const onMove = (mv) => {
            const dx = mv.clientX - startX;
            if (Math.abs(dx) > 3) moved = true;
            if (!moved || rect.width <= 0) return;
            const dSec = (dx / rect.width) * totalDur;
            if (mode === 'move') {
              const nextStart = Math.max(0, initStart + dSec);
              el.style.left = `${((nextStart / totalDur) * 100).toFixed(2)}%`;
            } else if (mode === 'trim_left') {
              const clampedStart = Math.max(0, Math.min(initStart + initDur - 0.15, initStart + dSec));
              const nextDur = initStart + initDur - clampedStart;
              el.style.left = `${((clampedStart / totalDur) * 100).toFixed(2)}%`;
              el.style.width = `${Math.max(2, (nextDur / totalDur) * 100).toFixed(2)}%`;
            } else if (mode === 'trim_right') {
              const nextDur = Math.max(0.15, initDur + dSec);
              el.style.width = `${Math.max(2, (nextDur / totalDur) * 100).toFixed(2)}%`;
            }
          };

          const onUp = (up) => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            proj.selectedClipId = clipId;
            if (moved && rect.width > 0) {
              const dSec = ((up.clientX - startX) / rect.width) * totalDur;
              if (mode === 'move') {
                rcController.applyTimelineEdit(proj.id, {
                  type: 'move_clip',
                  clipId,
                  timelineStartSec: Math.max(0, initStart + dSec)
                });
              } else if (mode === 'trim_left') {
                rcController.applyTimelineEdit(proj.id, {
                  type: 'trim_clip',
                  clipId,
                  timelineStartSec: Math.max(0, Math.min(initStart + initDur - 0.15, initStart + dSec))
                });
              } else if (mode === 'trim_right') {
                rcController.applyTimelineEdit(proj.id, {
                  type: 'trim_clip',
                  clipId,
                  timelineEndSec: Math.max(initStart + 0.15, initStart + initDur + dSec)
                });
              }
            }
            renderRoughCutWorkspace();
          };

          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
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
        audio_inspector: 'rcAudioInspector'
      };
      Object.entries(panelMap).forEach(([k, id]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = k === target ? (k === 'suggestions' ? 'flex' : 'block') : 'none';
      });
    });

    // Gallery File Picker (User-Selected Files Only — Real Metadata Probing, No Fake 10s Fallback)
    document.getElementById('rcGalleryImportInput')?.addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;
      let proj = rcController.getActiveProject();
      let importedCount = 0;
      for (const file of files) {
        try {
          const meta = StudioEngine?.probeBrowserMediaMetadata
            ? await StudioEngine.probeBrowserMediaMetadata(file)
            : { mediaType: file.type.startsWith('image/') ? 'image' : (file.type.startsWith('audio/') ? 'audio' : 'video'), durationSec: 5 };
          if (!proj) {
            proj = rcController.createProject({
              title: 'Multi-Track Rough Cut',
              sourceDurationSec: Math.max(1, meta.durationSec || 5)
            });
          }
          const mediaType = meta.mediaType;
          const asset = rcController.registerGalleryMedia(proj.id, {
            fileName: file.name,
            mediaType,
            durationSec: meta.durationSec,
            width: meta.width || 0,
            height: meta.height || 0,
            mimeType: file.type,
            storageMode: 'local-first',
            storageStatus: 'cached_indexeddb'
          });
          if (blobStore) {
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
          }
          importedCount++;
        } catch (err) {
          globalScope.showToast?.(err.message, 'error');
        }
      }
      if (importedCount > 0) {
        renderRoughCutWorkspace();
        globalScope.showToast?.(`Imported ${importedCount} probed gallery asset(s) into local Rough Cut library.`);
      }
    });

    // Local Media Transcription Button (calls /api/rough-cut/transcribe-ephemeral)
    document.getElementById('rcTranscribeMediaBtn')?.addEventListener('click', async () => {
      const proj = rcController.getActiveProject();
      if (!proj) {
        globalScope.showToast?.('Load a video or audio file first.', 'error');
        return;
      }
      const primaryAssetId = proj.timelineDocument?.primaryAssetId || `primary_${proj.id}`;
      const blob = blobStore ? await blobStore.getBlob(primaryAssetId) : null;
      if (!blob) {
        globalScope.showToast?.('Primary media blob is missing from local storage. Reload your file via Load Main Video/Audio.', 'error');
        return;
      }
      const provider = document.getElementById('rcTranscribeProviderSelect')?.value || 'faster-whisper';
      const language = document.getElementById('rcTranscribeLangSelect')?.value || 'auto';
      const btn = document.getElementById('rcTranscribeMediaBtn');
      if (btn) btn.disabled = true;
      try {
        const audioBase64 = arrayBufferToBase64(await blob.arrayBuffer());
        const res = await fetch('/api/rough-cut/transcribe-ephemeral', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64,
            mimeType: blob.type || proj.sourceFileMimeType || 'video/mp4',
            provider,
            language,
            durationSec: proj.sourceDurationSec
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data?.error?.message || `Transcription failed (${res.status})`);
        }
        const tx = data.transcript;
        const inputEl = document.getElementById('rcTranscriptImportInput');
        if (inputEl && Array.isArray(tx.sentences)) {
          inputEl.value = tx.sentences.map(s => `[${Number(s.startSec).toFixed(2)}-${Number(s.endSec).toFixed(2)}] ${s.text}`).join('\n');
        }
        rcController.runTranscriptIntelligence(proj.id, tx);
        renderRoughCutWorkspace();
        globalScope.showToast?.(`Transcribed ${(tx.words || []).length} word(s) via ${tx.provider}.`);
      } catch (err) {
        globalScope.showToast?.(err.message, 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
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
      const file = e.target.files?.[0];
      if (!file) return;
      const cancelBtn = document.getElementById('rcCancelAnalysisBtn');
      currentAbortController = new AbortController();
      if (cancelBtn) cancelBtn.style.display = 'inline-flex';

      try {
        const videoEl = document.getElementById('rcVideoPlayer');
        if (videoEl) {
          if (activeVideoObjectUrl) URL.revokeObjectURL(activeVideoObjectUrl);
          activeVideoObjectUrl = URL.createObjectURL(file);
          videoEl.src = activeVideoObjectUrl;
        }

        const arrayBuf = await file.arrayBuffer();
        if (currentAbortController.signal.aborted) return;

        const AudioCtx = globalScope.AudioContext || globalScope.webkitAudioContext;
        if (!AudioCtx) throw new Error('Web Audio API unavailable in this browser.');
        const ctx = new AudioCtx();
        const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
        if (currentAbortController.signal.aborted) {
          if (typeof ctx.close === 'function') await ctx.close();
          return;
        }
        const channelData = audioBuffer.getChannelData(0);
        const ranges = detectPcmSilenceRanges(channelData, audioBuffer.sampleRate, { thresholdDb: -32, minSilenceSec: 0.5 });
        const proj = rcController.createProject({
          title: file.name.replace(/\.[^.]+$/, ''),
          sourceDurationSec: audioBuffer.duration,
          sourceFileName: file.name
        });
        proj.sourceFileMimeType = file.type || 'video/mp4';
        if (blobStore) {
          const primaryAssetId = proj.timelineDocument?.primaryAssetId || `primary_${proj.id}`;
          try {
            await blobStore.putBlob(primaryAssetId, file);
            const primAsset = (proj.timelineDocument?.mediaLibrary || []).find(a => a.assetId === primaryAssetId);
            if (primAsset) {
              primAsset.mimeType = file.type || 'video/mp4';
              primAsset.storageStatus = 'cached_indexeddb';
            }
          } catch (quotaErr) {
            globalScope.showToast?.(quotaErr.message, 'error');
          }
        }
        rcController.setProposedCuts(proj.id, ranges);
        const rawTranscript = document.getElementById('rcTranscriptImportInput')?.value || '';
        if (rawTranscript.trim()) {
          rcController.runTranscriptIntelligence(proj.id, rawTranscript, { silenceRanges: ranges });
        } else {
          const pauseAnalysis = runLocalTranscriptIntelligence({
            projectId: proj.id,
            transcript: { words: [], sentences: [] },
            silenceRanges: ranges,
            sourceDurationSec: audioBuffer.duration
          });
          rcController.setSuggestions(proj.id, pauseAnalysis.suggestions);
        }
        if (typeof ctx.close === 'function') await ctx.close();
        renderRoughCutWorkspace();
        globalScope.showToast?.(`Analyzed local file "${file.name}": found ${(proj.suggestions || []).length} suggestion(s).`);
      } catch (err) {
        if (!currentAbortController?.signal.aborted) {
          globalScope.showToast?.(`Local audio analysis error: ${err.message}`, 'error');
        }
      } finally {
        currentAbortController = null;
        if (cancelBtn) cancelBtn.style.display = 'none';
      }
    });

    document.getElementById('rcRenderMp4Btn')?.addEventListener('click', async () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const statusEl = document.getElementById('rcRenderStatusText');
      const cancelBtn = document.getElementById('rcCancelRenderBtn');
      const renderBtn = document.getElementById('rcRenderMp4Btn');
      const dlLink = document.getElementById('rcRenderedDownloadLink');

      currentRenderAbortController = new AbortController();
      if (cancelBtn) cancelBtn.style.display = 'inline-flex';
      if (renderBtn) renderBtn.disabled = true;
      if (dlLink) dlLink.style.display = 'none';
      if (statusEl) statusEl.textContent = 'Preparing local media blobs for FFmpeg MP4 render...';

      try {
        const compPlan = rcController.buildCompositingPlan(proj.id);
        const referencedAssetIds = new Set();
        for (const l of compPlan.videoLayers || []) referencedAssetIds.add(l.assetId);
        for (const a of compPlan.audioSegments || []) referencedAssetIds.add(a.assetId);

        const assetsPayload = [];
        for (const aid of referencedAssetIds) {
          const blob = blobStore ? await blobStore.getBlob(aid) : null;
          if (!blob) {
            throw new Error(`Media blob for "${aid}" is missing. Please re-import the media file before rendering.`);
          }
          assetsPayload.push({
            assetId: aid,
            mimeType: blob.type || 'video/mp4',
            dataBase64: arrayBufferToBase64(await blob.arrayBuffer())
          });
        }

        if (statusEl) statusEl.textContent = 'Rendering multi-track MP4 on local FFmpeg server...';
        const res = await fetch('/api/rough-cut/render-ephemeral', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: currentRenderAbortController.signal,
          body: JSON.stringify({
            compositingPlan: compPlan,
            assets: assetsPayload
          })
        });
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}));
          throw new Error(errJson?.error?.message || `Render failed (${res.status})`);
        }
        const mp4Blob = await res.blob();
        if (activeRenderedMp4Url) URL.revokeObjectURL(activeRenderedMp4Url);
        activeRenderedMp4Url = URL.createObjectURL(mp4Blob);
        if (dlLink) {
          dlLink.href = activeRenderedMp4Url;
          dlLink.download = `${(proj.title || 'rough_cut').replace(/[^a-z0-9_-]/gi, '_')}.mp4`;
          dlLink.style.display = 'inline-flex';
        }
        if (statusEl) statusEl.textContent = `Rendered MP4 ready (${(mp4Blob.size / 1024).toFixed(1)} KB)`;
        globalScope.showToast?.('Final multi-track MP4 rendered successfully.');
      } catch (err) {
        if (currentRenderAbortController?.signal.aborted) {
          if (statusEl) statusEl.textContent = 'Render cancelled.';
        } else {
          if (statusEl) statusEl.textContent = `Render error: ${err.message}`;
          globalScope.showToast?.(err.message, 'error');
        }
      } finally {
        currentRenderAbortController = null;
        if (cancelBtn) cancelBtn.style.display = 'none';
        if (renderBtn) renderBtn.disabled = false;
      }
    });

    document.getElementById('rcCancelRenderBtn')?.addEventListener('click', () => {
      if (currentRenderAbortController) currentRenderAbortController.abort();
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
      const extMap = { srt: 'srt', vtt: 'vtt', fcpxml: 'fcpxml', premiere_marker_csv: 'csv' };
      const ext = extMap[format] || 'txt';
      const blob = new Blob([outEl.value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gana_nle_captions.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Hydrate any locally persisted IndexedDB media blobs on page load
    hydrateAssetsFromIndexedDB().catch(() => {});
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
