/* Gana Captions Studio — caption accuracy utilities.
 * Pure alignment/timing helpers plus optical glyph metrics shared by preview/export.
 */
(function (root) {
  'use strict';

  function scriptTokens(value) {
    return String(value || '').trim().split(/\s+/u).filter(Boolean);
  }

  function normalizeToken(value) {
    return String(value || '')
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  }

  function levenshtein(a, b) {
    const left = Array.from(a || '');
    const right = Array.from(b || '');
    if (!left.length) return right.length;
    if (!right.length) return left.length;
    let previous = new Array(right.length + 1);
    let current = new Array(right.length + 1);
    for (let j = 0; j <= right.length; j++) previous[j] = j;
    for (let i = 1; i <= left.length; i++) {
      current[0] = i;
      for (let j = 1; j <= right.length; j++) {
        const cost = left[i - 1] === right[j - 1] ? 0 : 1;
        current[j] = Math.min(
          previous[j] + 1,
          current[j - 1] + 1,
          previous[j - 1] + cost
        );
      }
      const swap = previous;
      previous = current;
      current = swap;
    }
    return previous[right.length];
  }

  function tokenSimilarity(left, right) {
    const a = normalizeToken(left);
    const b = normalizeToken(right);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const length = Math.max(Array.from(a).length, Array.from(b).length);
    return Math.max(0, 1 - levenshtein(a, b) / Math.max(1, length));
  }

  /**
   * Aligns a supplied script to existing timed recognition words.
   * It never creates timestamps for script-only tokens. Matches retain the
   * source word index so callers can safely replace spelling without moving time.
   */
  function alignScriptToTimedWords(referenceText, timedWords, options) {
    const opts = options || {};
    const threshold = Number.isFinite(Number(opts.minSimilarity))
      ? Math.max(0.5, Math.min(1, Number(opts.minSimilarity)))
      : 0.58;
    const gapPenalty = Number.isFinite(Number(opts.gapPenalty))
      ? Math.max(0.1, Math.min(2, Number(opts.gapPenalty)))
      : 0.62;
    const reference = scriptTokens(referenceText);
    const source = (Array.isArray(timedWords) ? timedWords : [])
      .map((word, index) => ({
        index,
        text: String(word && (word.text || word.word) || '').trim(),
        start: Number(word && word.start),
        end: Number(word && word.end),
        timing_source: String(word && (word.timing_source || word.timingSource) || '')
      }))
      .filter(word => word.text && Number.isFinite(word.start) && Number.isFinite(word.end) && word.end > word.start);

    const rows = reference.length + 1;
    const cols = source.length + 1;
    const score = Array.from({ length: rows }, () => new Float64Array(cols));
    const trace = Array.from({ length: rows }, () => new Uint8Array(cols));
    for (let i = 1; i < rows; i++) {
      score[i][0] = -gapPenalty * i;
      trace[i][0] = 1; // unmatched reference token
    }
    for (let j = 1; j < cols; j++) {
      score[0][j] = -gapPenalty * j;
      trace[0][j] = 2; // extra recognized word
    }

    for (let i = 1; i < rows; i++) {
      for (let j = 1; j < cols; j++) {
        const similarity = tokenSimilarity(reference[i - 1], source[j - 1].text);
        const pairScore = similarity >= threshold ? 1 + similarity : -1.5;
        const candidates = [
          { value: score[i - 1][j - 1] + pairScore, direction: 3 },
          { value: score[i - 1][j] - gapPenalty, direction: 1 },
          { value: score[i][j - 1] - gapPenalty, direction: 2 }
        ];
        candidates.sort((a, b) => b.value - a.value || b.direction - a.direction);
        score[i][j] = candidates[0].value;
        trace[i][j] = candidates[0].direction;
      }
    }

    const matches = [];
    const unmatchedScript = [];
    const unmatchedTranscript = [];
    let i = reference.length;
    let j = source.length;
    while (i > 0 || j > 0) {
      const direction = trace[i][j];
      if (i > 0 && j > 0 && direction === 3) {
        const similarity = tokenSimilarity(reference[i - 1], source[j - 1].text);
        if (similarity >= threshold) {
          matches.push({
            scriptIndex: i - 1,
            wordIndex: source[j - 1].index,
            scriptText: reference[i - 1],
            recognizedText: source[j - 1].text,
            similarity,
            start: source[j - 1].start,
            end: source[j - 1].end,
            timing_source: source[j - 1].timing_source
          });
        } else {
          unmatchedScript.push({ index: i - 1, text: reference[i - 1] });
          unmatchedTranscript.push({ index: source[j - 1].index, text: source[j - 1].text });
        }
        i--;
        j--;
      } else if (i > 0 && (j === 0 || direction === 1)) {
        unmatchedScript.push({ index: i - 1, text: reference[i - 1] });
        i--;
      } else if (j > 0) {
        unmatchedTranscript.push({ index: source[j - 1].index, text: source[j - 1].text });
        j--;
      } else {
        break;
      }
    }
    matches.reverse();
    unmatchedScript.reverse();
    unmatchedTranscript.reverse();
    return {
      matches,
      unmatchedScript,
      unmatchedTranscript,
      referenceCount: reference.length,
      timedWordCount: source.length,
      matchedCount: matches.length,
      matchRatio: reference.length ? matches.length / reference.length : 0,
      threshold
    };
  }

  function validateWordTiming(input) {
    const value = input || {};
    const startMs = Math.round(Number(value.startMs));
    const endMs = Math.round(Number(value.endMs));
    const durationMs = Number.isFinite(Number(value.durationMs)) ? Number(value.durationMs) : Infinity;
    const previousEndMs = Number.isFinite(Number(value.previousEndMs)) ? Number(value.previousEndMs) : -Infinity;
    const nextStartMs = Number.isFinite(Number(value.nextStartMs)) ? Number(value.nextStartMs) : Infinity;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return { valid: false, reason: 'Enter valid millisecond values.' };
    if (startMs < 0 || endMs > durationMs) return { valid: false, reason: 'Word timing must stay inside the video duration.' };
    if (endMs - startMs < 20) return { valid: false, reason: 'A word must have at least 20 ms duration.' };
    if (startMs < previousEndMs) return { valid: false, reason: 'This word cannot start before the previous word ends.' };
    if (endMs > nextStartMs) return { valid: false, reason: 'This word cannot extend into the next word.' };
    return { valid: true, startMs, endMs };
  }

  function measureInkBounds(context, text, font, strokeWidth, shadow = null) {
    if (!context || typeof context.measureText !== 'function') return null;
    if (font) context.font = String(font);
    const value = String(text || '');
    const metrics = context.measureText(value);
    const number = (input, fallback) => Number.isFinite(Number(input)) ? Number(input) : fallback;
    const metricLeft = number(metrics.actualBoundingBoxLeft, 0);
    const metricRight = number(metrics.actualBoundingBoxRight, number(metrics.width, 0));
    const ascent = number(metrics.actualBoundingBoxAscent, number(metrics.fontBoundingBoxAscent, 0));
    const descent = number(metrics.actualBoundingBoxDescent, number(metrics.fontBoundingBoxDescent, 0));
    const stroke = Math.max(0, Number(strokeWidth) || 0);
    const fontMatch = String(context.font || '').match(/([\d.]+)px/);
    const fontSize = Math.max(8, Number(fontMatch && fontMatch[1]) || ascent + descent || 24);
    const canvas = context.canvas;

    // Browser path: scan the actual rendered glyph alpha, including outline and
    // configured shadow. This captures bearings/combining marks that advance
    // width alone cannot describe. Non-canvas test contexts use metric fallback.
    if (canvas && typeof context.getImageData === 'function' && typeof context.fillText === 'function') {
      const shadowData = shadow && typeof shadow === 'object' ? shadow : {};
      const shadowBlur = Math.max(0, Number(shadowData.blur) || 0);
      const shadowX = Number(shadowData.x) || 0;
      const shadowY = Number(shadowData.y) || 0;
      const padding = Math.ceil(stroke + shadowBlur * 2 + Math.max(Math.abs(shadowX), Math.abs(shadowY)) + 8);
      const width = Math.max(64, Math.min(4096, Math.ceil(number(metrics.width, 0) + fontSize * 2 + padding * 2)));
      const height = Math.max(64, Math.min(1024, Math.ceil(fontSize * 2.8 + padding * 2)));
      canvas.width = width;
      canvas.height = height;
      context.save && context.save();
      try {
        context.font = String(font || context.font);
        context.textAlign = 'center';
        context.textBaseline = 'alphabetic';
        context.lineJoin = 'round';
        context.lineWidth = stroke;
        context.strokeStyle = '#FFFFFF';
        context.fillStyle = '#FFFFFF';
        context.shadowColor = shadowData.color || 'rgba(0,0,0,0)';
        context.shadowBlur = shadowBlur;
        context.shadowOffsetX = shadowX;
        context.shadowOffsetY = shadowY;
        const originX = width / 2;
        const baselineY = padding + fontSize * 1.45;
        if (stroke > 0 && typeof context.strokeText === 'function') context.strokeText(value, originX, baselineY);
        context.fillText(value, originX, baselineY);
        const pixels = context.getImageData(0, 0, width, height).data;
        let minX = width, maxX = -1, minY = height, maxY = -1;
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            if (pixels[(y * width + x) * 4 + 3] <= 10) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
        if (maxX >= minX && maxY >= minY) {
          const inkWidth = maxX - minX + 1;
          const inkHeight = maxY - minY + 1;
          const inkCenterX = (minX + maxX + 1) / 2;
          return {
            left: originX - minX,
            right: maxX + 1 - originX,
            top: baselineY - minY,
            bottom: maxY + 1 - baselineY,
            width: inkWidth,
            height: inkHeight,
            advanceWidth: number(metrics.width, 0),
            inkLeft: minX,
            inkRight: maxX + 1,
            inkTop: minY,
            inkBottom: maxY + 1,
            opticalShiftX: originX - inkCenterX
          };
        }
      } catch (_) {
        // Fall through to metrics if a browser blocks canvas readback.
      } finally {
        context.restore && context.restore();
      }
    }

    const halfStroke = stroke / 2;
    return {
      left: Math.max(0, metricLeft) + halfStroke,
      right: Math.max(0, metricRight) + halfStroke,
      top: Math.max(0, ascent) + halfStroke,
      bottom: Math.max(0, descent) + halfStroke,
      width: Math.max(0, metricLeft + metricRight) + stroke,
      height: Math.max(0, ascent + descent) + stroke,
      advanceWidth: number(metrics.width, 0),
      opticalShiftX: (metricLeft - metricRight) / 2
    };
  }

  function fitScaleForBounds(bounds, limits) {
    if (!bounds) return 1;
    const maxWidth = Math.max(1, Number(limits && limits.maxWidth) || 1);
    const maxHeight = Math.max(1, Number(limits && limits.maxHeight) || 1);
    const width = Math.max(1, Number(bounds.width) || 1);
    const height = Math.max(1, Number(bounds.height) || 1);
    return Math.max(0.25, Math.min(1, maxWidth / width, maxHeight / height));
  }

  const api = {
    scriptTokens,
    normalizeToken,
    tokenSimilarity,
    alignScriptToTimedWords,
    validateWordTiming,
    measureInkBounds,
    fitScaleForBounds
  };
  root.GanaCaptionAccuracy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
