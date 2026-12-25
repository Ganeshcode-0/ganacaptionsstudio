(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GanaCaptionAccuracyEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MEASURED_SOURCES = new Set(['asr_word', 'word_timestamp', 'word_timestamps', 'manual']);
  const NON_MEASURED_SOURCES = new Set(['estimated', 'segment_estimated', 'unmatched', 'unknown']);
  const inkCache = new Map();
  const MAX_INK_CACHE = 1800;

  function finite(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function toMilliseconds(seconds) {
    const value = finite(seconds);
    return value === null ? null : Math.round(value * 1000);
  }

  function toSeconds(milliseconds) {
    const value = finite(milliseconds);
    return value === null ? null : value / 1000;
  }

  function normalizeWord(input, index) {
    const source = input && typeof input === 'object' ? input : { text: input };
    const text = String(source.text ?? source.word ?? '').trim();
    const hasMs = finite(source.startMs) !== null && finite(source.endMs) !== null;
    const startMs = hasMs ? Math.round(Number(source.startMs)) : toMilliseconds(source.start);
    const endMs = hasMs ? Math.round(Number(source.endMs)) : toMilliseconds(source.end);
    const validTiming = startMs !== null && endMs !== null && endMs > startMs;
    const suppliedSource = String(source.timing_source || source.timingSource || '').trim().toLowerCase();
    const timingSource = suppliedSource || (validTiming ? 'asr_word' : 'unmatched');
    const measured = validTiming &&
      !NON_MEASURED_SOURCES.has(timingSource) &&
      (MEASURED_SOURCES.has(timingSource) || !suppliedSource);
    return {
      id: String(source.id || 'word_' + index),
      text,
      originalText: String(source.originalText ?? source.asrText ?? text),
      startMs: validTiming ? startMs : null,
      endMs: validTiming ? endMs : null,
      start: validTiming ? toSeconds(startMs) : null,
      end: validTiming ? toSeconds(endMs) : null,
      timing_source: timingSource,
      timingSource,
      hasMeasuredTiming: measured,
      emphasis: Boolean(source.emphasis || source.isKeyword || source.keyword),
      isKeyword: Boolean(source.isKeyword || source.keyword || source.emphasis),
      alignmentStatus: source.alignmentStatus || null,
      confidence: finite(source.confidence)
    };
  }

  function normalizeWords(words) {
    return (Array.isArray(words) ? words : [])
      .map((word, index) => normalizeWord(word, index))
      .filter(word => word.text.length > 0);
  }

  function sameToken(a, b) {
    return normalizeToken(a) === normalizeToken(b);
  }

  function normalizeToken(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLocaleLowerCase()
      .replace(/[\p{P}\p{S}\s]/gu, '')
      .trim();
  }

  function editDistance(a, b) {
    const left = Array.from(a);
    const right = Array.from(b);
    if (!left.length) return right.length;
    if (!right.length) return left.length;
    let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
    for (let i = 1; i <= left.length; i += 1) {
      const current = [i];
      for (let j = 1; j <= right.length; j += 1) {
        current[j] = Math.min(
          current[j - 1] + 1,
          previous[j] + 1,
          previous[j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1)
        );
      }
      previous = current;
    }
    return previous[right.length];
  }

  function tokenSimilarity(a, b, normalizer) {
    const prepare = value => normalizeToken(typeof normalizer === 'function' ? normalizer(value) : value);
    const left = prepare(a);
    const right = prepare(b);
    if (!left || !right) return 0;
    if (left === right) return 1;
    return Math.max(0, 1 - editDistance(left, right) / Math.max(left.length, right.length));
  }

  function alignScriptToTimedWords(script, sourceWords, options) {
    const config = options || {};
    const threshold = Math.max(0.5, Math.min(1, finite(config.matchThreshold) ?? 0.72));
    const normalizer = typeof config.tokenNormalizer === 'function' ? config.tokenNormalizer : null;
    const scriptTokens = String(script == null ? '' : script)
      .split(/\s+/u)
      .map(text => text.trim())
      .filter(Boolean);
    const asrWords = normalizeWords(sourceWords);
    const speechCount = asrWords.length;
    const scriptCount = scriptTokens.length;
    const gapSpeech = 0.92;
    const gapScript = 1.0;
    const rows = Array.from({ length: speechCount + 1 }, () => new Float64Array(scriptCount + 1));
    const trace = Array.from({ length: speechCount + 1 }, () => new Array(scriptCount + 1).fill(''));

    for (let i = 1; i <= speechCount; i += 1) {
      rows[i][0] = i * gapSpeech;
      trace[i][0] = 'speech';
    }
    for (let j = 1; j <= scriptCount; j += 1) {
      rows[0][j] = j * gapScript;
      trace[0][j] = 'script';
    }

    for (let i = 1; i <= speechCount; i += 1) {
      for (let j = 1; j <= scriptCount; j += 1) {
        const speechWord = asrWords[i - 1];
        const similarity = tokenSimilarity(speechWord.text, scriptTokens[j - 1], normalizer);
        const canMatch = speechWord.hasMeasuredTiming && similarity >= threshold;
        const substitute = canMatch ? (1 - similarity) * 0.68 : 2.15;
        const choices = [
          { cost: rows[i - 1][j] + gapSpeech, action: 'speech', order: 1 },
          { cost: rows[i][j - 1] + gapScript, action: 'script', order: 2 },
          { cost: rows[i - 1][j - 1] + substitute, action: canMatch ? 'match' : 'mismatch', order: 0 }
        ].sort((a, b) => a.cost - b.cost || a.order - b.order);
        rows[i][j] = choices[0].cost;
        trace[i][j] = choices[0].action;
      }
    }

    const matches = [];
    const unmatchedSpeech = [];
    const unmatchedScript = [];
    let i = speechCount;
    let j = scriptCount;
    while (i > 0 || j > 0) {
      const action = trace[i][j];
      if (action === 'match' && i > 0 && j > 0) {
        const word = asrWords[i - 1];
        const scriptText = scriptTokens[j - 1];
        matches.push({
          speechIndex: i - 1,
          scriptIndex: j - 1,
          originalText: word.text,
          text: scriptText,
          startMs: word.startMs,
          endMs: word.endMs,
          timing_source: word.timing_source,
          similarity: tokenSimilarity(word.text, scriptText, normalizer)
        });
        i -= 1;
        j -= 1;
      } else if (action === 'speech' && i > 0) {
        unmatchedSpeech.push({ index: i - 1, text: asrWords[i - 1].text });
        i -= 1;
      } else if ((action === 'script' || action === 'mismatch') && j > 0) {
        unmatchedScript.push({
          index: j - 1,
          text: scriptTokens[j - 1],
          reason: action === 'mismatch' ? 'no reliable timed-word match' : 'not found in measured speech'
        });
        if (action === 'mismatch' && i > 0) {
          unmatchedSpeech.push({ index: i - 1, text: asrWords[i - 1].text });
          i -= 1;
        }
        j -= 1;
      } else if (i > 0) {
        unmatchedSpeech.push({ index: i - 1, text: asrWords[i - 1].text });
        i -= 1;
      } else if (j > 0) {
        unmatchedScript.push({ index: j - 1, text: scriptTokens[j - 1], reason: 'not found in measured speech' });
        j -= 1;
      }
    }

    matches.reverse();
    unmatchedSpeech.sort((a, b) => a.index - b.index);
    unmatchedScript.sort((a, b) => a.index - b.index);
    const matchBySpeech = new Map(matches.map(match => [match.speechIndex, match]));
    const alignedWords = asrWords.map((word, index) => {
      const match = matchBySpeech.get(index);
      if (!match) {
        return Object.assign({}, word, {
          originalText: word.text,
          alignmentStatus: 'unmatched_asr'
        });
      }
      return Object.assign({}, word, {
        text: match.text,
        originalText: word.text,
        startMs: word.startMs,
        endMs: word.endMs,
        start: word.start,
        end: word.end,
        timing_source: word.timing_source,
        timingSource: word.timing_source,
        alignmentStatus: 'matched',
        matchSimilarity: match.similarity
      });
    });

    return {
      alignedWords,
      matches,
      unmatchedScriptWords: unmatchedScript,
      unmatchedSpeechWords: unmatchedSpeech,
      matchedCount: matches.length,
      scriptWordCount: scriptCount,
      speechWordCount: speechCount,
      matchRatio: scriptCount ? matches.length / scriptCount : 0
    };
  }

  function parseShadow(shadow) {
    if (typeof shadow !== 'string' || !shadow || shadow === 'none') {
      return { x: 0, y: 0, blur: 0 };
    }
    const numbers = shadow.match(/-?\d+(?:\.\d+)?px/g) || [];
    const values = numbers.map(value => parseFloat(value));
    return {
      x: values.length > 0 ? values[0] : 0,
      y: values.length > 1 ? values[1] : 0,
      blur: values.length > 2 ? Math.max(0, values[2]) : 0
    };
  }

  function makeCanvas(width, height, canvasFactory) {
    if (typeof canvasFactory === 'function') return canvasFactory(width, height);
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
    if (typeof document !== 'undefined' && document.createElement) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      return canvas;
    }
    return null;
  }

  function measureTextInkBounds(text, style, canvasFactory) {
    const value = String(text == null ? '' : text);
    if (!value) return null;
    const config = style || {};
    const fontFamily = String(config.fontFamily || config.font || 'sans-serif');
    const fontWeight = String(config.fontWeight || config.weight || 700);
    const fontStyle = String(config.fontStyle || (config.italic ? 'italic' : 'normal'));
    const fontSize = Math.max(1, finite(config.fontSize) ?? 32);
    const strokeWidth = Math.max(0, finite(config.strokeWidth) ?? 0);
    const shadow = parseShadow(config.textShadow || config.shadow);
    const key = [fontFamily, fontWeight, fontStyle, fontSize, strokeWidth, shadow.x, shadow.y, shadow.blur, value].join('|');
    if (inkCache.has(key)) {
      const cached = inkCache.get(key);
      inkCache.delete(key);
      inkCache.set(key, cached);
      return Object.assign({}, cached, { cached: true });
    }

    const padding = Math.ceil(fontSize * 0.65 + strokeWidth + shadow.blur * 2 + Math.abs(shadow.x) + Math.abs(shadow.y) + 4);
    const initial = makeCanvas(1024, Math.max(128, Math.ceil(fontSize * 3 + padding * 2)), canvasFactory);
    if (!initial || typeof initial.getContext !== 'function') return null;
    let ctx = initial.getContext('2d', { willReadFrequently: true });
    if (!ctx || typeof ctx.measureText !== 'function') return null;
    const font = fontStyle + ' ' + fontWeight + ' ' + fontSize + 'px ' + fontFamily;
    ctx.font = font;
    const measured = ctx.measureText(value);
    const width = Math.max(8, Math.min(8192, Math.ceil((measured.width || fontSize) + padding * 2)));
    const height = Math.max(48, Math.min(2048, Math.ceil(fontSize * 2.2 + padding * 2)));
    const canvas = makeCanvas(width, height, canvasFactory);
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.clearRect(0, 0, width, height);
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = strokeWidth * 2;
    ctx.shadowColor = shadow.blur ? String(config.shadowColor || 'rgba(0,0,0,0.65)') : 'rgba(0,0,0,0)';
    ctx.shadowBlur = shadow.blur;
    ctx.shadowOffsetX = shadow.x;
    ctx.shadowOffsetY = shadow.y;
    const drawX = padding;
    const drawY = height / 2;
    if (strokeWidth > 0 && typeof ctx.strokeText === 'function') {
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText(value, drawX, drawY);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(value, drawX, drawY);

    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    try {
      const pixels = ctx.getImageData(0, 0, width, height).data;
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (pixels[(y * width + x) * 4 + 3] > 10) {
            if (x < left) left = x;
            if (x > right) right = x;
            if (y < top) top = y;
            if (y > bottom) bottom = y;
          }
        }
      }
    } catch (_) {
      const actualLeft = finite(measured.actualBoundingBoxLeft);
      const actualRight = finite(measured.actualBoundingBoxRight);
      const ascent = finite(measured.actualBoundingBoxAscent);
      const descent = finite(measured.actualBoundingBoxDescent);
      if (actualLeft !== null && actualRight !== null) {
        left = Math.max(0, drawX - actualLeft - strokeWidth - shadow.blur);
        right = Math.min(width - 1, drawX + actualRight + strokeWidth + shadow.blur);
        top = Math.max(0, drawY - (ascent || fontSize) - strokeWidth - shadow.blur);
        bottom = Math.min(height - 1, drawY + (descent || fontSize * 0.2) + strokeWidth + shadow.blur);
      }
    }

    if (!Number.isFinite(left) || !Number.isFinite(right) || right < left) return null;
    const inkWidth = right - left + 1;
    const inkHeight = bottom - top + 1;
    const result = {
      inkLeft: left,
      inkRight: right,
      inkTop: top,
      inkBottom: bottom,
      inkWidth,
      inkHeight,
      canvasWidth: width,
      canvasHeight: height,
      opticalShiftX: width / 2 - (left + right) / 2,
      cached: false
    };
    inkCache.set(key, result);
    if (inkCache.size > MAX_INK_CACHE) inkCache.delete(inkCache.keys().next().value);
    return Object.assign({}, result);
  }

  function computeOpticalLayout(lines, style, options) {
    const config = options || {};
    const safeZoneWidth = Math.max(1, finite(config.safeZoneWidth) ?? 900);
    const list = (Array.isArray(lines) ? lines : []).filter(Boolean);
    const measure = typeof config.measure === 'function'
      ? config.measure
      : (text, index) => measureTextInkBounds(text, typeof config.styleForLine === 'function' ? config.styleForLine(text, index) : style);
    const metrics = list.map((line, index) => measure(line, index)).filter(Boolean);
    if (!metrics.length) {
      return { lines: [], maxInkWidth: 0, scale: 1, opticalShiftX: 0, safeZoneWidth };
    }
    const maxInkWidth = Math.max(...metrics.map(metric => Number(metric.inkWidth) || 0));
    const widest = metrics.reduce((current, metric) => (Number(metric.inkWidth) || 0) > (Number(current.inkWidth) || 0) ? metric : current, metrics[0]);
    const scale = maxInkWidth > safeZoneWidth ? safeZoneWidth / maxInkWidth : 1;
    return {
      lines: metrics,
      maxInkWidth,
      scale: Math.max(0.35, Math.min(1, scale)),
      opticalShiftX: Number(widest.opticalShiftX) || 0,
      safeZoneWidth
    };
  }

  function evaluateTemplateFrame(caption, templateSpec, currentMs, metrics) {
    const cue = caption || {};
    const template = templateSpec || {};
    const startMs = finite(cue.startMs) !== null ? Math.round(Number(cue.startMs)) : toMilliseconds(cue.start);
    const endMs = finite(cue.endMs) !== null ? Math.round(Number(cue.endMs)) : toMilliseconds(cue.end);
    const nowMs = Math.max(0, Math.round(finite(currentMs) ?? 0));
    const validRange = startMs !== null && endMs !== null && endMs > startMs;
    const active = validRange && nowMs >= startMs && nowMs <= endMs;
    const animation = template.animation || template.schema?.animation || {};
    const entryMs = Math.max(1, finite(animation.entryMs) ?? 120);
    const exitMs = Math.max(0, finite(animation.exitMs) ?? 90);
    const elapsedMs = startMs === null ? 0 : Math.max(0, nowMs - startMs);
    const remainingMs = endMs === null ? 0 : Math.max(0, endMs - nowMs);
    const words = normalizeWords(cue.words);
    const activeWordIndex = words.findIndex(word =>
      word.startMs !== null && word.endMs !== null && nowMs >= word.startMs && nowMs <= word.endMs
    );
    const activeWord = activeWordIndex >= 0 ? words[activeWordIndex] : null;
    const entryProgress = Math.max(0, Math.min(1, elapsedMs / entryMs));
    const exitProgress = exitMs > 0 ? Math.max(0, Math.min(1, remainingMs / exitMs)) : 1;
    return {
      currentMs: nowMs,
      startMs,
      endMs,
      elapsedMs,
      remainingMs,
      active,
      progress: active ? entryProgress : 0,
      entryProgress,
      exitProgress,
      activeWordIndex,
      activeWord,
      metrics: metrics || null
    };
  }

  function clearInkCache() {
    inkCache.clear();
  }

  function getInkCacheStats() {
    return { size: inkCache.size, max: MAX_INK_CACHE };
  }

  return {
    version: '1.0.0',
    toMilliseconds,
    toSeconds,
    normalizeToken,
    normalizeWord,
    normalizeWords,
    tokenSimilarity,
    alignScriptToTimedWords,
    measureTextInkBounds,
    computeOpticalLayout,
    evaluateTemplateFrame,
    clearInkCache,
    getInkCacheStats
  };
});
