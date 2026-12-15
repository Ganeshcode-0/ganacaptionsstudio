/**
 * Gana Captions Studio — Dual-Layer Kinetic Typography Engine
 * Preset ID: KINETIC_DUAL_LAYER_REFERENCE_V1 ("Kinetic Dual-Layer — Reference Match")
 *
 * Visually modeled on 240x426, 30fps reference inspection (39.77s reel):
 *   - Layer A (supporting): Light italic off-white phrase captions (#F2F0F0, no box, soft fade)
 *   - Layer B (emphasis): Bold geometric multi-color kinetic words/2-word overlays
 *     with pop entrance or horizontal reveal + optional matching motion streak
 *   - Layer C (callout): Extra-large money/number & CTA headline callouts with optional kicker
 *
 * Source limitation note: fonts & colors are visually matched approximations and remain
 * fully editable per cue without mutating the reusable style profile.
 */

(function (globalScope) {
  'use strict';

  const KINETIC_DUAL_LAYER_PRESET_ID = 'KINETIC_DUAL_LAYER_REFERENCE_V1';
  const KINETIC_DUAL_LAYER_PRESET_NAME = 'Kinetic Dual-Layer — Reference Match';

  const REFERENCE_PALETTE = Object.freeze({
    BLUE: '#66A4E4',
    CYAN: '#66A4E4',
    PINK: '#F76997',
    PURPLE: '#9746C9',
    MAGENTA: '#F06CF0',
    YELLOW: '#F9C33C',
    GOLD: '#F9C33C',
    ORANGE: '#ED7B4A',
    CORAL: '#ED7B4A',
    TEAL: '#51B19C',
    MINT: '#51B19C',
    WHITE: '#F5F5F5',
    RED: '#FF4D6D'
  });

  const KINETIC_ROLE_PRESETS = Object.freeze({
    SUBTITLE_ITALIC: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '300', fontStyle: 'italic', color: '#F5F5F5', shadowColor: 'rgba(0,0,0,0.38)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: false, animation: 'fade_up' },
    KEYWORD_BLUE: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#66A4E4', shadowColor: 'rgba(22,50,92,0.85)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: true, animation: 'slide_up' },
    KEYWORD_PINK: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#F76997', shadowColor: 'rgba(92,16,48,0.85)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: true, animation: 'pop_scale' },
    KEYWORD_PURPLE: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#F06CF0', textGradient: 'linear-gradient(135deg, #9746C9 0%, #F06CF0 100%)', shadowColor: 'rgba(56,18,89,0.85)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: true, animation: 'gradient_reveal' },
    KEYWORD_RED: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#FF4D6D', shadowColor: 'rgba(84,12,28,0.85)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: true, animation: 'pop_scale' },
    KEYWORD_TEAL: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '800', fontStyle: 'normal', color: '#51B19C', shadowColor: 'rgba(12,48,40,0.85)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: true, animation: 'slide_up' },
    PRICE_YELLOW: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#F9C33C', shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 12, shadowY: 5, strokeWidth: 0, behindPerson: true, animation: 'oversized_pop' },
    PRICE_ORANGE: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#ED7B4A', shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 12, shadowY: 5, strokeWidth: 0, behindPerson: true, animation: 'oversized_pop' },
    PRICE_PINK: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#F76997', shadowColor: 'rgba(92,16,48,0.85)', shadowBlur: 12, shadowY: 5, strokeWidth: 0, behindPerson: true, animation: 'oversized_pop' },
    CTA_ORANGE: { fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif", fontWeight: '900', fontStyle: 'normal', color: '#ED7B4A', shadowColor: 'rgba(0,0,0,0.45)', shadowBlur: 10, shadowY: 4, strokeWidth: 0, behindPerson: true, animation: 'wipe_reveal' }
  });

  const KINETIC_DUAL_LAYER_REFERENCE_V1 = Object.freeze({
    schemaVersion: '1.0.0',
    id: KINETIC_DUAL_LAYER_PRESET_ID,
    name: KINETIC_DUAL_LAYER_PRESET_NAME,
    sourceProvenance: 'Reference video 240x426 30fps visual behavior match; editable approximate palette & geometric typography.',
    supportingLayer: {
      trackId: 'C1',
      trackName: 'Supporting Speech',
      fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif",
      fontWeight: '300',
      fontStyle: 'italic',
      color: '#F5F5F5',
      opacity: 0.96,
      baseSize1080: 42,
      previewFontSize: 28,
      textAlign: 'center',
      hasBackgroundBox: false,
      hasOutline: false,
      hasShadow: true,
      shadowColor: 'rgba(0,0,0,0.38)',
      shadowBlur: 10,
      shadowY: 4,
      defaultY: 60,
      minY: 48,
      maxY: 70,
      animation: 'fade_up',
      exitAnimation: 'soft_fade'
    },
    emphasisLayer: {
      trackId: 'T1',
      trackName: 'Kinetic Emphasis',
      fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif",
      fontWeight: '900',
      fontStyle: 'normal',
      singleWordSize1080: 148,
      twoWordSize1080: 108,
      phraseSize1080: 88,
      previewFontSize: 96,
      maxFrameWidthRatio: 0.88,
      maxLines: 2,
      hasBackgroundBox: false,
      hasOutline: false,
      strokeColor: 'rgba(0,0,0,0)',
      strokeWidth: 0,
      hasShadow: true,
      shadowColor: 'rgba(22,50,92,0.72)',
      shadowBlur: 10,
      shadowY: 4,
      animations: ['pop_scale', 'slide_up', 'slide_blur', 'gradient_reveal'],
      exitAnimation: 'soft_fade',
      defaultBehindPerson: true
    },
    calloutLayer: {
      trackId: 'T2',
      trackName: 'Special Callouts',
      fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif",
      fontWeight: '900',
      fontStyle: 'normal',
      displaySize1080: 172,
      kickerSize1080: 34,
      kickerFontWeight: '500',
      previewFontSize: 112,
      maxFrameWidthRatio: 0.88,
      maxLines: 2,
      hasBackgroundBox: false,
      hasOutline: false,
      strokeColor: 'rgba(0,0,0,0)',
      strokeWidth: 0,
      hasShadow: true,
      shadowColor: 'rgba(0,0,0,0.45)',
      shadowBlur: 12,
      shadowY: 5,
      animation: 'oversized_pop',
      exitAnimation: 'soft_fade',
      defaultBehindPerson: true
    },
    accentPalette: { ...REFERENCE_PALETTE },
    semanticColorCategories: {
      money_callout: [REFERENCE_PALETTE.GOLD, REFERENCE_PALETTE.CORAL, REFERENCE_PALETTE.PINK],
      contrast_action: [REFERENCE_PALETTE.PINK, REFERENCE_PALETTE.CORAL],
      concept_luxury: [REFERENCE_PALETTE.PURPLE, REFERENCE_PALETTE.BLUE],
      property_price: [REFERENCE_PALETTE.CYAN, REFERENCE_PALETTE.BLUE],
      event_positive: [REFERENCE_PALETTE.MINT, REFERENCE_PALETTE.CYAN]
    },
    anchors: {
      upper: { min: 20, max: 32, defaultY: 25 },
      upperMiddle: { min: 33, max: 46, defaultY: 39 },
      center: { min: 47, max: 58, defaultY: 52 },
      lowerMiddle: { min: 59, max: 72, defaultY: 64 }
    },
    safeMargins: {
      horizontalPct: 8,
      topPct: 12,
      bottomPct: 14
    },
    timingRules: {
      minEmphasisDurationSec: 0.24,
      naturalGapBreakSec: 0.36,
      maxSupportingWords: 4,
      lowConfidenceThreshold: 0.65
    }
  });

  const CONTRAST_WORDS = new Set([
    'not', 'never', 'no', 'without', 'stop', 'dont', "don't", 'does', 'do',
    'but', 'selling', 'wrong', 'hard', 'fail', 'same', 'only', 'truth',
    'కాదు', 'వద్దు', 'అస్సలు', 'नहीं', 'मत', 'कभी'
  ]);

  const CONCEPT_WORDS = new Set([
    'luxury', 'agent', 'strategic', 'attention', 'exposure', 'brand', 'vision',
    'authority', 'strategy', 'creator', 'studio', 'premium', 'secret', 'system',
    'mindset', 'quality', 'experience', 'focus', 'difference',
    'విజయం', 'రహస్యం', 'వ్యూహం', 'प्रभाव', 'रणनीति'
  ]);

  const PROPERTY_DESCRIPTOR_WORDS = new Set([
    'price', 'home', 'house', 'listing', 'property', 'value', 'market', 'worth',
    'real', 'estate', 'cost', 'rate', 'deal', 'work', 'video', 'caption',
    'captions', 'voice', 'audio', 'script', 'time', 'number', 'numbers',
    'ధర', 'ఇల్లు', 'వీడియో', 'कीमत', 'घर'
  ]);

  const EVENT_POSITIVE_WORDS = new Set([
    'open', 'houses', 'marketing', 'events', 'help', 'honored', 'grow', 'step',
    'launch', 'build', 'connect', 'share', 'results', 'ready', 'today', 'now',
    'సహాయం', 'ప్రారంభం', 'मदद', 'शुरू'
  ]);

  const FUNCTION_STOPWORDS = new Set([
    'a', 'an', 'the', 'of', 'on', 'in', 'to', 'at', 'by', 'for', 'with', 'from',
    'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had',
    'it', 'its', 'that', 'this', 'these', 'those', 'and', 'or', 'as', 'if', 'so',
    'my', 'your', 'our', 'their', 'we', 'i', 'you', 'they', 'he', 'she', "i'd",
    'about', 'into', 'over', 'than', 'then', 'very', 'just', 'can', 'will', 'would',
    'ఒక', 'ఈ', 'ఆ', 'మరియు', 'లో', 'కి', 'కు', 'తో', 'एक', 'यह', 'और', 'में', 'के', 'का', 'को'
  ]);

  const NUMBER_UNIT_WORDS = {
    hundred: 100,
    thousand: 1000,
    k: 1000,
    million: 1000000,
    m: 1000000,
    lakh: 100000,
    lakhs: 100000,
    crore: 10000000,
    crores: 10000000
  };

  function cloneJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function cleanToken(str) {
    return String(str || '')
      .trim()
      .replace(/^[\s"'.,!?;:()[\]{}]+|[\s"'.,!?;:()[\]{}]+$/g, '');
  }

  function isPunctuationOnly(str) {
    return /^[\s.,!?;:\-–—"'()[\]{}।]+$/.test(String(str || ''));
  }

  function normalizeForMatch(str) {
    return cleanToken(str).toLowerCase().replace(/[^a-z0-9\u0900-\u097F\u0C00-\u0C7F]+/g, '');
  }

  function levenshteinDistance(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    const prev = new Array(b.length + 1);
    const curr = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      curr[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      }
      for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
    }
    return prev[b.length];
  }

  function tokenSimilarity(a, b) {
    const na = normalizeForMatch(a);
    const nb = normalizeForMatch(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    const maxLen = Math.max(na.length, nb.length);
    const dist = levenshteinDistance(na, nb);
    return Math.max(0, 1 - dist / maxLen);
  }

  /**
   * Computes a deterministic fingerprint for transcription/alignment caching.
   */
  function fingerprintMediaSource(meta = {}) {
    const name = String(meta.name || meta.fileName || 'media');
    const size = Number(meta.size || meta.byteLength || 0);
    const modified = Number(meta.lastModified || 0);
    const provider = String(meta.provider || 'asr');
    const language = String(meta.language || 'auto');
    return `${name}::${size}::${modified}::${provider}::${language}`;
  }

  /**
   * Aligns an exact user-supplied written script against ASR word timestamps without
   * paraphrasing or rewriting any words in the supplied script.
   * Unmatched spans are interpolated between surrounding verified anchors and flagged
   * with lowConfidence/needsReview so users can review boundaries cleanly.
   */
  function alignScriptToWordTimeline(scriptText, asrWords = [], fallbackDurationSec = null) {
    const rawScriptTokens = String(scriptText || '')
      .trim()
      .split(/\s+/)
      .filter(t => t && !isPunctuationOnly(t));

    if (rawScriptTokens.length === 0) return [];

    const normalizedAsr = Array.isArray(asrWords)
      ? asrWords
          .map((w, idx) => ({
            text: String(w.text || w.word || '').trim(),
            start: Number(w.start !== undefined ? w.start : (w.startSec ?? 0)),
            end: Number(w.end !== undefined ? w.end : (w.endSec ?? 0)),
            confidence: w.confidence !== undefined && w.confidence !== null ? Number(w.confidence) : 0.9,
            timing_source: w.timing_source || w.timingSource || 'asr_word',
            idx
          }))
          .filter(w => w.text && Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start)
      : [];

    if (normalizedAsr.length === 0) {
      return rawScriptTokens.map((tok, i) => ({
        text: tok,
        start: null,
        end: null,
        confidence: 0,
        timing_source: 'unaligned_script',
        needsReview: true,
        orderIndex: i
      }));
    }

    // Dynamic programming alignment maximizing token similarity score
    const n = rawScriptTokens.length;
    const m = normalizedAsr.length;
    const dp = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
    const bt = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));

    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        const sim = tokenSimilarity(rawScriptTokens[i - 1], normalizedAsr[j - 1].text);
        const matchScore = dp[i - 1][j - 1] + (sim >= 0.62 ? (1.2 + sim) : -0.35);
        const skipScript = dp[i - 1][j] - 0.15;
        const skipAsr = dp[i][j - 1] - 0.15;

        if (matchScore >= skipScript && matchScore >= skipAsr) {
          dp[i][j] = matchScore;
          bt[i][j] = 1; // diag
        } else if (skipScript >= skipAsr) {
          dp[i][j] = skipScript;
          bt[i][j] = 2; // up (script token skipped)
        } else {
          dp[i][j] = skipAsr;
          bt[i][j] = 3; // left (asr token skipped)
        }
      }
    }

    const matchedAsrIdx = new Array(n).fill(-1);
    let i = n;
    let j = m;
    while (i > 0 && j > 0) {
      const dir = bt[i][j];
      if (dir === 1) {
        const sim = tokenSimilarity(rawScriptTokens[i - 1], normalizedAsr[j - 1].text);
        if (sim >= 0.62) {
          matchedAsrIdx[i - 1] = j - 1;
        }
        i--;
        j--;
      } else if (dir === 2) {
        i--;
      } else {
        j--;
      }
    }

    const asrMinStart = normalizedAsr[0].start;
    const asrMaxEnd = Math.max(
      normalizedAsr[normalizedAsr.length - 1].end,
      Number.isFinite(Number(fallbackDurationSec)) ? Number(fallbackDurationSec) : 0
    );

    const aligned = new Array(n);
    for (let k = 0; k < n; k++) {
      const aIdx = matchedAsrIdx[k];
      if (aIdx >= 0) {
        const asrW = normalizedAsr[aIdx];
        const conf = Number(asrW.confidence ?? 0.9);
        aligned[k] = {
          text: rawScriptTokens[k], // Exact script token preserved
          start: Number(asrW.start.toFixed(3)),
          end: Number(Math.max(asrW.start + 0.08, asrW.end).toFixed(3)),
          confidence: Number(conf.toFixed(3)),
          timing_source: 'forced_alignment',
          needsReview: conf < KINETIC_DUAL_LAYER_REFERENCE_V1.timingRules.lowConfidenceThreshold
        };
      }
    }

    // Fill bounded spans between verified anchors
    let idx = 0;
    while (idx < n) {
      if (aligned[idx]) {
        idx++;
        continue;
      }
      const gapStartIdx = idx;
      while (idx < n && !aligned[idx]) idx++;
      const gapEndIdx = idx - 1;
      const count = gapEndIdx - gapStartIdx + 1;

      const prevAnchored = gapStartIdx > 0 ? aligned[gapStartIdx - 1] : null;
      const nextAnchored = idx < n ? aligned[idx] : null;
      const spanStart = prevAnchored ? prevAnchored.end : Math.max(0, asrMinStart);
      const spanEnd = nextAnchored
        ? Math.max(spanStart + 0.08 * count, nextAnchored.start)
        : Math.max(spanStart + 0.25 * count, asrMaxEnd);
      const step = (spanEnd - spanStart) / Math.max(1, count);

      for (let g = 0; g < count; g++) {
        const s = spanStart + g * step;
        const e = spanStart + (g + 1) * step;
        aligned[gapStartIdx + g] = {
          text: rawScriptTokens[gapStartIdx + g],
          start: Number(s.toFixed(3)),
          end: Number(Math.max(s + 0.08, e).toFixed(3)),
          confidence: 0.42,
          timing_source: 'forced_alignment_interpolated',
          needsReview: true
        };
      }
    }

    return aligned;
  }

  /**
   * Verifies SRT cues against spoken audio/ASR words when available and expands into
   * validated word-level timeline tokens without blindly trusting drifted ranges.
   */
  function verifySrtAgainstAudio(srtCues = [], asrWords = []) {
    const validCues = [];
    for (let i = 0; i < srtCues.length; i++) {
      const c = srtCues[i];
      if (!c || !String(c.text || '').trim()) continue;
      let start = Math.max(0, Number(c.start ?? c.startSec ?? 0));
      let end = Number(c.end ?? c.endSec ?? start + 0.5);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        end = start + 0.5;
      }
      if (validCues.length > 0 && start < validCues[validCues.length - 1].end) {
        start = validCues[validCues.length - 1].end;
        if (end <= start) end = start + 0.25;
      }
      validCues.push({ ...c, start, end });
    }

    if (Array.isArray(asrWords) && asrWords.length > 0) {
      const fullSrtScript = validCues.map(c => String(c.text || '').trim()).join(' ');
      return alignScriptToWordTimeline(fullSrtScript, asrWords);
    }

    // Verified SRT cues without ASR: preserve exact cue boundaries, flag word timings for review
    const wordsOut = [];
    validCues.forEach((cue) => {
      const toks = String(cue.text || '').trim().split(/\s+/).filter(t => t && !isPunctuationOnly(t));
      const dur = Math.max(0.12, cue.end - cue.start);
      const step = dur / Math.max(1, toks.length);
      toks.forEach((tok, idx) => {
        const s = cue.start + idx * step;
        const e = cue.start + (idx + 1) * step;
        wordsOut.push({
          text: tok,
          start: Number(s.toFixed(3)),
          end: Number(e.toFixed(3)),
          confidence: 0.58,
          timing_source: 'srt_cue_bounded',
          needsReview: toks.length > 2
        });
      });
    });
    return wordsOut;
  }

  /**
   * Detects explicit numeric/money values from spoken words (never invents numbers).
   * Formats spoken quantities like "$300K" or spoken "$1M" cleanly if detected.
   */
  function detectNumericOrCalloutSpan(words, idx) {
    const w = words[idx];
    if (!w) return null;
    const raw = cleanToken(w.text);
    if (!raw) return null;

    // Direct currency/number/percent/metric token e.g. $300K, $1.4M, 345K, ₹25,000, 95%, 10x
    if (/^([$₹€£]\s*\d[\d,.]*[kmbKMB]?|\d[\d,.]*[%xXkKmMbB+]|\d{2,}[\d,.]*)$/.test(raw)) {
      return {
        consumedCount: 1,
        displayText: raw.toUpperCase(),
        kickerText: inferNumericKicker(words, idx),
        semanticCategory: 'money_callout'
      };
    }

    // Compound numeric expression e.g. "300 thousand dollars", "1.4 million"
    if (/^\d+(?:\.\d+)?$/.test(raw) && idx + 1 < words.length) {
      const nextNorm = normalizeForMatch(words[idx + 1].text);
      const thirdNorm = idx + 2 < words.length ? normalizeForMatch(words[idx + 2].text) : '';
      const hasCurrencyWord = thirdNorm === 'dollars' || thirdNorm === 'rupees' || nextNorm === 'dollars';
      if (NUMBER_UNIT_WORDS[nextNorm]) {
        const suffix = nextNorm.startsWith('m') ? 'M' : nextNorm.startsWith('k') || nextNorm === 'thousand' ? 'K' : nextNorm === 'lakh' || nextNorm === 'lakhs' ? 'L' : '';
        const prefix = hasCurrencyWord ? '$' : '';
        const consumedCount = (thirdNorm === 'dollars' || thirdNorm === 'rupees') ? 3 : 2;
        return {
          consumedCount,
          displayText: `${prefix}${raw}${suffix}`,
          kickerText: inferNumericKicker(words, idx),
          semanticCategory: 'money_callout'
        };
      }
    }

    return null;
  }

  function inferNumericKicker(words, idx) {
    for (let lookback = 1; lookback <= 3; lookback++) {
      const prev = words[idx - lookback];
      if (!prev) break;
      const norm = normalizeForMatch(prev.text);
      if (norm === 'home' || norm === 'house') return 'HOME';
      if (norm === 'property' || norm === 'listing') return 'PROPERTY';
      if (norm === 'revenue' || norm === 'income' || norm === 'worth') return norm.toUpperCase();
    }
    return '';
  }

  function classifySemanticToken(token) {
    const norm = normalizeForMatch(token);
    if (!norm) return null;
    if (CONTRAST_WORDS.has(norm)) return { category: 'contrast_action', score: 0.92 };
    if (CONCEPT_WORDS.has(norm)) return { category: 'concept_luxury', score: 0.88 };
    if (PROPERTY_DESCRIPTOR_WORDS.has(norm)) return { category: 'property_price', score: 0.82 };
    if (EVENT_POSITIVE_WORDS.has(norm)) return { category: 'event_positive', score: 0.80 };
    if (!FUNCTION_STOPWORDS.has(norm) && norm.length >= 6) {
      return { category: 'concept_luxury', score: 0.62 };
    }
    return null;
  }

  /**
   * Intelligently picks an accent color from REFERENCE_PALETTE while preventing
   * back-to-back color collisions on consecutive emphasis/callout items.
   */
  function assignSemanticAccent(category, lastColor = null) {
    const candidates = KINETIC_DUAL_LAYER_REFERENCE_V1.semanticColorCategories[category]
      || [REFERENCE_PALETTE.CYAN, REFERENCE_PALETTE.PURPLE, REFERENCE_PALETTE.PINK, REFERENCE_PALETTE.GOLD, REFERENCE_PALETTE.MINT];
    const nonRepeating = candidates.find(c => c !== lastColor);
    if (nonRepeating) return nonRepeating;

    const allPalette = Object.values(REFERENCE_PALETTE);
    return allPalette.find(c => c !== lastColor) || candidates[0];
  }

  /**
   * Computes subject/face-safe normalized coordinates across Upper / Upper-Middle / Center / Lower-Middle.
   */
  function computeKineticPlacement(options = {}) {
    const {
      role = 'supporting',
      index = 0,
      text = '',
      protectedZones = [],
      prevEmphasisY = null
    } = options;

    if (role === 'supporting') {
      const candidates = [62, 66, 54, 70];
      for (const candY of candidates) {
        if (!overlapsProtectedZone(50, candY, 64, 10, protectedZones)) {
          return { x: 50, y: candY, zoneName: 'lowerMiddle' };
        }
      }
      return { x: 50, y: 62, zoneName: 'lowerMiddle' };
    }

    const wordLen = cleanToken(text).length;
    const isShortPunch = wordLen <= 6 || role === 'callout';

    // Editorial alternating candidate anchors across Upper Crown/Behind-Head (21–28%), UpperMiddle (30%), Center (50%)
    const cyclePool = isShortPunch
      ? [
          { y: 22, zoneName: 'upper' },
          { y: 27, zoneName: 'upper' },
          { y: 20, zoneName: 'upper' },
          { y: 50, zoneName: 'center' }
        ]
      : [
          { y: 23, zoneName: 'upper' },
          { y: 28, zoneName: 'upperMiddle' },
          { y: 50, zoneName: 'center' },
          { y: 21, zoneName: 'upper' }
        ];

    const rotated = cyclePool.slice(index % cyclePool.length).concat(cyclePool.slice(0, index % cyclePool.length));

    for (const candidate of rotated) {
      if (prevEmphasisY !== null && Math.abs(candidate.y - prevEmphasisY) < 9) continue;
      if (!overlapsProtectedZone(50, candidate.y, 76, 16, protectedZones)) {
        return { x: 50, y: candidate.y, zoneName: candidate.zoneName };
      }
    }

    const fallback = rotated[0];
    return { x: 50, y: fallback.y, zoneName: fallback.zoneName };
  }

  function overlapsProtectedZone(xPct, yPct, boxWPct, boxHPct, zones = []) {
    if (!Array.isArray(zones) || zones.length === 0) return false;
    const left = xPct - boxWPct / 2;
    const right = xPct + boxWPct / 2;
    const top = yPct - boxHPct / 2;
    const bottom = yPct + boxHPct / 2;
    return zones.some(z => {
      if (!z) return false;
      const zLeft = Number(z.xPct ?? 35);
      const zRight = Number(z.xPct ?? 35) + Number(z.wPct ?? 30);
      const zTop = Number(z.yPct ?? 20);
      const zBottom = Number(z.yPct ?? 20) + Number(z.hPct ?? 22);
      return !(right < zLeft || left > zRight || bottom < zTop || top > zBottom);
    });
  }

  /**
   * Analyzes an extracted foreground person mask canvas (alpha channel > 128) to locate
   * head/face protected regions cleanly in frame percentages without paid vision APIs.
   */
  function analyzeMaskProtectedZones(fgCanvas) {
    if (!fgCanvas || !fgCanvas.width || !fgCanvas.height || typeof fgCanvas.getContext !== 'function') {
      return [];
    }
    try {
      const ctx = fgCanvas.getContext('2d');
      const w = fgCanvas.width;
      const h = fgCanvas.height;
      const img = ctx.getImageData(0, 0, w, h).data;
      let minX = w, maxX = 0, minY = h, maxY = 0, count = 0;

      // Sample every 4th pixel for fast 60fps-friendly geometry lookup
      for (let y = 0; y < h; y += 4) {
        for (let x = 0; x < w; x += 4) {
          const alpha = img[(y * w + x) * 4 + 3];
          if (alpha > 128) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            count++;
          }
        }
      }
      if (count < 16 || maxY <= minY) return [];

      // Head/face occupies top ~26% of the segmented person bounding box
      const personH = maxY - minY;
      const faceHeight = Math.max(12, personH * 0.28);
      return [{
        label: 'speaker_face',
        xPct: Math.max(0, (minX / w) * 100),
        yPct: Math.max(0, (minY / h) * 100),
        wPct: Math.min(100, ((maxX - minX) / w) * 100),
        hPct: Math.min(45, (faceHeight / h) * 100)
      }];
    } catch (_) {
      return [];
    }
  }

  /**
   * Fits text dynamically to <= maxLines inside maxWidthPx without horizontal compression.
   */
  function fitTextToMaxWidth(ctx, rawText, options = {}) {
    const text = String(rawText || '').trim();
    if (!text) return { lines: [], fontSize: Number(options.preferredFontSize || 64) };
    const maxWidthPx = Math.max(40, Number(options.maxWidthPx || 600));
    const maxLines = Math.max(1, Number(options.maxLines || 2));
    const minFontSize = Math.max(14, Number(options.minFontSize || 18));
    const fontWeight = options.fontWeight || '900';
    const fontStyle = options.fontStyle === 'italic' ? 'italic ' : '';
    const fontFamily = options.fontFamily || "'Poppins', 'Montserrat', 'Noto Sans Telugu', sans-serif";

    const measure = (str, size) => {
      if (ctx && typeof ctx.measureText === 'function') {
        ctx.font = `${fontStyle}${fontWeight} ${size}px ${fontFamily}`;
        return ctx.measureText(str).width;
      }
      return str.length * size * 0.56;
    };

    const wrapAtSize = (size) => {
      const words = text.split(/\s+/).filter(Boolean);
      const lines = [];
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (measure(candidate, size) <= maxWidthPx || !line) {
          line = candidate;
        } else {
          lines.push(line);
          line = word;
        }
      }
      if (line) lines.push(line);
      return lines;
    };

    let size = Number(options.preferredFontSize || 80);
    while (size >= minFontSize) {
      const lines = wrapAtSize(size);
      const widest = lines.reduce((m, l) => Math.max(m, measure(l, size)), 0);
      if (lines.length <= maxLines && widest <= maxWidthPx) {
        return { lines, fontSize: size };
      }
      size = Math.max(minFontSize, Math.floor(size * 0.92));
      if (size === minFontSize) {
        return { lines: wrapAtSize(minFontSize).slice(0, maxLines), fontSize: minFontSize };
      }
    }
    return { lines: [text], fontSize: minFontSize };
  }

  /**
   * Analyzes whole transcript words cleanly and generates coordinated 3-layer caption timelines:
   *   - captions[] on C1 (Supporting Speech + integrated timeline cues)
   *   - emphasisItems[] on T1/T2 (or merged cleanly via role metadata without duplication)
   */
  function buildKineticDualLayerTimeline(alignedWords = [], options = {}) {
    const cleanWords = (Array.isArray(alignedWords) ? alignedWords : [])
      .map((w, i) => {
        const start = Number(w.start !== undefined ? w.start : (w.startSec ?? 0));
        const end = Math.max(start + 0.08, Number(w.end !== undefined ? w.end : (w.endSec ?? start + 0.28)));
        return {
          index: i,
          text: String(w.text || w.word || '').trim(),
          textTelugu: w.textTelugu || '',
          textTenglish: w.textTenglish || '',
          textEnglish: w.textEnglish || '',
          start: Number(start.toFixed(3)),
          end: Number(end.toFixed(3)),
          confidence: w.confidence !== undefined && w.confidence !== null ? Number(w.confidence) : 0.9,
          timing_source: w.timing_source || w.timingSource || 'asr_word',
          needsReview: Boolean(w.needsReview) || (w.confidence !== undefined && Number(w.confidence) < 0.65)
        };
      })
      .filter(w => w.text.length > 0 && !isPunctuationOnly(w.text));

    if (cleanWords.length === 0) {
      return {
        presetId: KINETIC_DUAL_LAYER_PRESET_ID,
        presetVersion: KINETIC_DUAL_LAYER_REFERENCE_V1.schemaVersion,
        captions: [],
        emphasisOverlays: [],
        allTimelineItems: []
      };
    }

    const protectedZones = Array.isArray(options.protectedZones) ? options.protectedZones : [];
    const supportingStyle = KINETIC_DUAL_LAYER_REFERENCE_V1.supportingLayer;
    const emphasisStyle = KINETIC_DUAL_LAYER_REFERENCE_V1.emphasisLayer;
    const calloutStyle = KINETIC_DUAL_LAYER_REFERENCE_V1.calloutLayer;

    // 1. Identify emphasis & callout spans across the full transcript without overlap
    const spanTags = new Array(cleanWords.length).fill(null); // null => supporting
    let idx = 0;
    let lastEmphasisWordIdx = -10;
    let lastAccentColor = null;

    while (idx < cleanWords.length) {
      const numericCallout = detectNumericOrCalloutSpan(cleanWords, idx);
      if (numericCallout) {
        const color = assignSemanticAccent('money_callout', lastAccentColor);
        lastAccentColor = color;
        spanTags[idx] = {
          role: 'callout',
          spanLength: numericCallout.consumedCount,
          displayText: numericCallout.displayText,
          kickerText: numericCallout.kickerText,
          semanticCategory: 'money_callout',
          color,
          animation: 'display_callout'
        };
        for (let k = 1; k < numericCallout.consumedCount; k++) {
          spanTags[idx + k] = { role: 'consumed' };
        }
        lastEmphasisWordIdx = idx + numericCallout.consumedCount - 1;
        idx += numericCallout.consumedCount;
        continue;
      }

      // Check 2-word concept phrases like "luxury agent", "open houses", "hard work", "help you"
      if (idx + 1 < cleanWords.length && idx - lastEmphasisWordIdx >= 2) {
        const pairNorm = `${normalizeForMatch(cleanWords[idx].text)} ${normalizeForMatch(cleanWords[idx + 1].text)}`;
        const pairPhrases = {
          'luxury agent': 'concept_luxury',
          'open houses': 'event_positive',
          'hard work': 'contrast_action',
          'help you': 'property_price',
          'take step': 'money_callout'
        };
        if (pairPhrases[pairNorm] && (cleanWords[idx + 1].start - cleanWords[idx].end) <= 0.35) {
          const cat = pairPhrases[pairNorm];
          const color = assignSemanticAccent(cat, lastAccentColor);
          lastAccentColor = color;
          spanTags[idx] = {
            role: 'emphasis',
            spanLength: 2,
            displayText: `${cleanToken(cleanWords[idx].text)} ${cleanToken(cleanWords[idx + 1].text)}`.toUpperCase(),
            kickerText: '',
            semanticCategory: cat,
            color,
            animation: 'pop_entrance'
          };
          spanTags[idx + 1] = { role: 'consumed' };
          lastEmphasisWordIdx = idx + 1;
          idx += 2;
          continue;
        }
      }

      // Check CTA headline at final clause (e.g. "take that step")
      if (idx >= cleanWords.length - 3 && idx + 2 < cleanWords.length) {
        const triNorm = `${normalizeForMatch(cleanWords[idx].text)} ${normalizeForMatch(cleanWords[idx + 1].text)} ${normalizeForMatch(cleanWords[idx + 2].text)}`;
        if (triNorm === 'take that step') {
          const color = assignSemanticAccent('money_callout', lastAccentColor);
          lastAccentColor = color;
          spanTags[idx] = {
            role: 'callout',
            spanLength: 3,
            displayText: 'TAKE THAT STEP',
            kickerText: '',
            semanticCategory: 'money_callout',
            color,
            animation: 'display_callout'
          };
          spanTags[idx + 1] = { role: 'consumed' };
          spanTags[idx + 2] = { role: 'consumed' };
          idx += 3;
          continue;
        }
      }

      const cls = classifySemanticToken(cleanWords[idx].text);
      const endsSentence = /[.!?।]$/.test(cleanWords[idx].text);
      const minSpacing = (cls && cls.score >= 0.85) ? 2 : 3;
      if (cls && (idx - lastEmphasisWordIdx >= minSpacing) && (cls.score >= 0.78 || endsSentence)) {
        const color = assignSemanticAccent(cls.category, lastAccentColor);
        lastAccentColor = color;
        const cleaned = cleanToken(cleanWords[idx].text);
        const useTitleCase = cls.category === 'concept_luxury' && cleaned.length >= 6;
        const displayText = useTitleCase
          ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
          : (cls.score >= 0.88 ? cleaned.toUpperCase() : cleaned.toLowerCase());

        spanTags[idx] = {
          role: 'emphasis',
          spanLength: 1,
          displayText,
          kickerText: '',
          semanticCategory: cls.category,
          color,
          animation: cls.category === 'contrast_action' && idx % 2 === 1 ? 'horizontal_reveal' : 'pop_entrance',
          hasMotionStreak: cls.category === 'contrast_action' && idx % 2 === 1
        };
        lastEmphasisWordIdx = idx;
      }

      idx++;
    }

    // Ensure every narration still gets at least 1 kinetic emphasis anchor even on short scripts
    if (!spanTags.some(t => t && (t.role === 'emphasis' || t.role === 'callout'))) {
      let bestIdx = 0;
      let bestLen = -1;
      cleanWords.forEach((w, i) => {
        const norm = normalizeForMatch(w.text);
        if (!FUNCTION_STOPWORDS.has(norm) && norm.length > bestLen) {
          bestLen = norm.length;
          bestIdx = i;
        }
      });
      const color = assignSemanticAccent('property_price', null);
      spanTags[bestIdx] = {
        role: 'emphasis',
        spanLength: 1,
        displayText: cleanToken(cleanWords[bestIdx].text).toUpperCase(),
        kickerText: '',
        semanticCategory: 'property_price',
        color,
        animation: 'pop_entrance',
        hasMotionStreak: false
      };
    }

    // 2. Materialize Layer A (Supporting chunks), Layer B (Kinetic Emphasis), Layer C (Special Callouts)
    const captions = [];
    const emphasisOverlays = [];
    let supportBuffer = [];
    let prevEmphasisY = null;
    let empCounter = 0;
    let capCounter = 0;

    const flushSupportBuffer = () => {
      if (supportBuffer.length === 0) return;
      const first = supportBuffer[0];
      const last = supportBuffer[supportBuffer.length - 1];
      const start = first.start;
      const end = Number(Math.max(start + 0.25, last.end).toFixed(2));
      const pos = computeKineticPlacement({ role: 'supporting', index: capCounter, protectedZones });
      capCounter++;
      const capText = supportBuffer.map(w => w.text).join(' ');
      const lowConf = supportBuffer.some(w => w.needsReview);
      captions.push({
        id: `kdl_sup_${capCounter}`,
        trackId: supportingStyle.trackId,
        templateId: KINETIC_DUAL_LAYER_PRESET_ID,
        presetVersion: KINETIC_DUAL_LAYER_REFERENCE_V1.schemaVersion,
        kineticRole: 'supporting',
        styleLocked: false,
        needsReview: lowConf,
        start: Number(start.toFixed(2)),
        end,
        text: capText,
        textTenglish: supportBuffer.map(w => w.textTenglish || w.text).join(' '),
        textEnglish: supportBuffer.map(w => w.textEnglish || '').filter(Boolean).join(' '),
        words: supportBuffer.map(w => ({ ...w })),
        x: pos.x,
        y: pos.y,
        fontFamily: supportingStyle.fontFamily,
        fontSize: supportingStyle.previewFontSize,
        fontWeight: supportingStyle.fontWeight,
        fontStyle: supportingStyle.fontStyle,
        textAlign: 'center',
        color: supportingStyle.color,
        opacity: supportingStyle.opacity,
        hasOutline: false,
        strokeWidth: 0,
        hasShadow: true,
        shadowColor: supportingStyle.shadowColor,
        shadowBlur: supportingStyle.shadowBlur,
        shadowY: supportingStyle.shadowY,
        hasBubble: false,
        behindPerson: false,
        animation: supportingStyle.animation,
        exitAnimation: supportingStyle.exitAnimation
      });
      supportBuffer = [];
    };

    for (let k = 0; k < cleanWords.length; k++) {
      const tag = spanTags[k];
      if (!tag) {
        const prev = supportBuffer[supportBuffer.length - 1];
        const longGap = prev && (cleanWords[k].start - prev.end) > KINETIC_DUAL_LAYER_REFERENCE_V1.timingRules.naturalGapBreakSec;
        const punctBreak = prev && /[.!?।]$/.test(prev.text);
        if (longGap || punctBreak || supportBuffer.length >= KINETIC_DUAL_LAYER_REFERENCE_V1.timingRules.maxSupportingWords) {
          flushSupportBuffer();
        }
        supportBuffer.push(cleanWords[k]);
        continue;
      }

      if (tag.role === 'consumed') continue;

      // Flush preceding supporting words cleanly so no word is duplicated
      flushSupportBuffer();

      const spanWords = cleanWords.slice(k, k + (tag.spanLength || 1));
      const start = spanWords[0].start;
      const rawEnd = spanWords[spanWords.length - 1].end;
      const end = Number(Math.max(start + KINETIC_DUAL_LAYER_REFERENCE_V1.timingRules.minEmphasisDurationSec, rawEnd).toFixed(2));
      const isCallout = tag.role === 'callout';
      const baseLayerStyle = isCallout ? calloutStyle : emphasisStyle;

      const pos = computeKineticPlacement({
        role: tag.role,
        index: empCounter,
        text: tag.displayText,
        protectedZones,
        prevEmphasisY
      });
      prevEmphasisY = pos.y;
      empCounter++;

      const previewFontSize = isCallout
        ? 124
        : (tag.spanLength >= 2 ? 84 : 108);

      const matchingShadow = tag.color === REFERENCE_PALETTE.BLUE
        ? 'rgba(22,50,92,0.85)'
        : tag.color === REFERENCE_PALETTE.PINK
          ? 'rgba(92,16,48,0.85)'
          : tag.color === REFERENCE_PALETTE.PURPLE
            ? 'rgba(56,18,89,0.85)'
            : baseLayerStyle.shadowColor;
      const matchingGradient = tag.semanticCategory === 'concept_luxury'
        ? 'linear-gradient(135deg, #9746C9 0%, #F06CF0 100%)'
        : null;

      const overlayItem = {
        id: `kdl_${isCallout ? 'cal' : 'emp'}_${empCounter}`,
        type: 'text',
        trackId: baseLayerStyle.trackId,
        zOrder: isCallout ? 20 + empCounter : 10 + empCounter,
        templateId: KINETIC_DUAL_LAYER_PRESET_ID,
        presetVersion: KINETIC_DUAL_LAYER_REFERENCE_V1.schemaVersion,
        kineticRole: tag.role,
        semanticCategory: tag.semanticCategory,
        styleLocked: false,
        needsReview: spanWords.some(w => w.needsReview),
        start: Number(start.toFixed(2)),
        end,
        text: tag.displayText,
        kickerText: tag.kickerText || '',
        sourceTranscriptText: spanWords.map(w => w.text).join(' '),
        words: spanWords.map(w => ({ ...w })),
        x: pos.x,
        y: pos.y,
        widthPct: 88,
        scale: 1.0,
        rotation: 0,
        opacity: 1.0,
        behindPerson: Boolean(baseLayerStyle.defaultBehindPerson),
        fontFamily: baseLayerStyle.fontFamily,
        fontSize: previewFontSize,
        fontWeight: baseLayerStyle.fontWeight,
        fontStyle: baseLayerStyle.fontStyle,
        textAlign: 'center',
        lineHeight: 0.98,
        color: tag.color,
        textGradient: matchingGradient,
        hasOutline: false,
        strokeColor: baseLayerStyle.strokeColor,
        strokeWidth: 0,
        hasShadow: true,
        shadowColor: matchingShadow,
        shadowBlur: baseLayerStyle.shadowBlur,
        shadowY: baseLayerStyle.shadowY,
        hasBubble: false,
        hasMotionStreak: Boolean(tag.hasMotionStreak),
        animation: tag.animation,
        exitAnimation: baseLayerStyle.exitAnimation
      };

      emphasisOverlays.push(overlayItem);
    }
    flushSupportBuffer();

    // Dual-Layer coexistence: let supporting phrases linger softly beneath non-colliding upper/upper-middle emphasis
    for (let c = 0; c < captions.length; c++) {
      const cap = captions[c];
      const nextCap = captions[c + 1];
      const matchingEmp = emphasisOverlays.find(e => e.start >= cap.end - 0.08 && e.start <= cap.end + 0.16 && Math.abs(e.y - cap.y) >= 16);
      if (matchingEmp) {
        const capCeiling = nextCap ? Math.max(cap.end, nextCap.start - 0.04) : matchingEmp.end;
        cap.end = Number(Math.min(capCeiling, matchingEmp.end, cap.end + 0.65).toFixed(2));
      }
    }

    return {
      presetId: KINETIC_DUAL_LAYER_PRESET_ID,
      presetVersion: KINETIC_DUAL_LAYER_REFERENCE_V1.schemaVersion,
      captions,
      emphasisOverlays,
      allTimelineItems: [...captions, ...emphasisOverlays].sort((a, b) => a.start - b.start)
    };
  }

  /**
   * Re-runs emphasis decisions from preserved words/transcript without touching
   * transcription cache or items explicitly locked (`styleLocked: true`).
   */
  function regenerateEmphasisPreservingTranscript(project, options = {}) {
    if (!project) return null;
    const lockedCaptions = (project.captions || []).filter(c => c.styleLocked);
    const lockedOverlays = (project.textLayers || []).filter(t => t.styleLocked);

    const cachedWords = Array.isArray(project.alignedWords) && project.alignedWords.length > 0
      ? project.alignedWords
      : [
          ...(project.captions || []),
          ...(project.textLayers || []).filter(t => t.templateId === KINETIC_DUAL_LAYER_PRESET_ID || t.kineticRole)
        ]
          .sort((a, b) => (a.start || 0) - (b.start || 0))
          .flatMap(item => {
            if (Array.isArray(item.words) && item.words.length > 0) return item.words;
            return String(item.sourceTranscriptText || item.text || '')
              .trim()
              .split(/\s+/)
              .filter(Boolean)
              .map((tok, i, arr) => {
                const dur = Math.max(0.2, (item.end || 1) - (item.start || 0));
                const step = dur / arr.length;
                return {
                  text: tok,
                  start: (item.start || 0) + i * step,
                  end: (item.start || 0) + (i + 1) * step
                };
              });
          });

    const built = buildKineticDualLayerTimeline(cachedWords, options);
    const mergedCaptions = [
      ...lockedCaptions,
      ...built.captions.filter(c => !lockedCaptions.some(lc => Math.abs(lc.start - c.start) < 0.08))
    ].sort((a, b) => a.start - b.start);

    const nonKineticOverlays = (project.textLayers || []).filter(t => !t.kineticRole && !t.styleLocked);
    const mergedOverlays = [
      ...nonKineticOverlays,
      ...lockedOverlays,
      ...built.emphasisOverlays.filter(e => !lockedOverlays.some(lo => Math.abs(lo.start - e.start) < 0.08))
    ].sort((a, b) => a.start - b.start);

    return {
      captions: mergedCaptions,
      textLayers: mergedOverlays,
      alignedWords: cachedWords
    };
  }

  /**
   * Converts any item cleanly between 'supporting', 'emphasis', and 'callout' roles
   * while preserving its spoken text, timing, and user edits.
   */
  function applyKineticRolePreset(item, targetRole = 'emphasis') {
    if (!item) return item;
    const role = ['supporting', 'emphasis', 'callout'].includes(targetRole) ? targetRole : 'emphasis';
    const next = { ...item, kineticRole: role, templateId: KINETIC_DUAL_LAYER_PRESET_ID };
    if (role === 'supporting') {
      const s = KINETIC_DUAL_LAYER_REFERENCE_V1.supportingLayer;
      next.trackId = s.trackId;
      next.fontFamily = s.fontFamily;
      next.fontSize = s.previewFontSize;
      next.fontWeight = s.fontWeight;
      next.fontStyle = s.fontStyle;
      next.color = s.color;
      next.opacity = s.opacity;
      next.hasOutline = false;
      next.strokeWidth = 0;
      next.behindPerson = false;
      next.animation = s.animation;
      next.hasMotionStreak = false;
    } else if (role === 'emphasis') {
      const e = KINETIC_DUAL_LAYER_REFERENCE_V1.emphasisLayer;
      next.trackId = e.trackId;
      next.fontFamily = e.fontFamily;
      next.fontSize = e.previewFontSize;
      next.fontWeight = e.fontWeight;
      next.fontStyle = 'normal';
      next.color = next.color && next.color !== '#F2F0F0' ? next.color : REFERENCE_PALETTE.CYAN;
      next.opacity = 1;
      next.hasOutline = false;
      next.strokeColor = e.strokeColor;
      next.strokeWidth = 0;
      next.behindPerson = true;
      next.animation = 'pop_entrance';
    } else {
      const c = KINETIC_DUAL_LAYER_REFERENCE_V1.calloutLayer;
      next.trackId = c.trackId;
      next.fontFamily = c.fontFamily;
      next.fontSize = c.previewFontSize;
      next.fontWeight = c.fontWeight;
      next.fontStyle = 'normal';
      next.color = next.color && next.color !== '#F2F0F0' ? next.color : REFERENCE_PALETTE.GOLD;
      next.opacity = 1;
      next.hasOutline = false;
      next.strokeColor = c.strokeColor;
      next.strokeWidth = 0;
      next.behindPerson = true;
      next.animation = 'display_callout';
    }
    return next;
  }

  const exportedApi = {
    KINETIC_DUAL_LAYER_PRESET_ID,
    KINETIC_DUAL_LAYER_PRESET_NAME,
    KINETIC_DUAL_LAYER_REFERENCE_V1,
    KINETIC_ROLE_PRESETS,
    REFERENCE_PALETTE,
    fingerprintMediaSource,
    alignScriptToWordTimeline,
    verifySrtAgainstAudio,
    detectNumericOrCalloutSpan,
    assignSemanticAccent,
    computeKineticPlacement,
    analyzeMaskProtectedZones,
    fitTextToMaxWidth,
    buildKineticDualLayerTimeline,
    regenerateEmphasisPreservingTranscript,
    applyKineticRolePreset
  };

  globalScope.KineticDualLayer = exportedApi;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportedApi;
  }
})(typeof window !== 'undefined' ? window : globalThis);
