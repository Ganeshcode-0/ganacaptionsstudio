/* Gana Captions Studio — shared, deterministic caption frame contract.
 * All public timeline times are integer milliseconds. Legacy seconds fields are
 * mirrored for compatibility with older editor/export code.
 */
(function (root) {
  'use strict';

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));

  function secondsToMs(seconds) {
    return finite(seconds) ? Math.round(Number(seconds) * 1000) : 0;
  }

  function toMs(value, fallbackSeconds = 0) {
    if (Number.isInteger(value)) return value;
    if (finite(value)) return Math.round(Number(value));
    return secondsToMs(fallbackSeconds);
  }

  function hasCueTiming(cue) {
    const source = cue || {};
    const hasStart = Number.isInteger(source.startMs) || finite(source.start);
    const hasEnd = Number.isInteger(source.endMs) || finite(source.end);
    if (!hasStart || !hasEnd) return false;
    const startMs = Number.isInteger(source.startMs) ? source.startMs : secondsToMs(source.start);
    const endMs = Number.isInteger(source.endMs) ? source.endMs : secondsToMs(source.end);
    return endMs > startMs;
  }

  function getCueTimingMs(cue) {
    const source = cue || {};
    if (!hasCueTiming(source)) return { startMs: NaN, endMs: NaN };
    const startMs = Number.isInteger(source.startMs) ? source.startMs : secondsToMs(source.start);
    const endMs = Number.isInteger(source.endMs) ? source.endMs : secondsToMs(source.end);
    return { startMs, endMs };
  }

  function syncCueTiming(cue) {
    if (!cue || typeof cue !== 'object' || !hasCueTiming(cue)) return null;
    const startMs = Number.isInteger(cue.startMs) ? cue.startMs : secondsToMs(cue.start);
    const endMs = Number.isInteger(cue.endMs) ? cue.endMs : secondsToMs(cue.end);
    cue.startMs = startMs;
    cue.endMs = endMs;
    cue.start = startMs / 1000;
    cue.end = endMs / 1000;
    return { startMs, endMs };
  }

  function setCueTimingMs(cue, startMs, endMs) {
    if (!cue || typeof cue !== 'object' || !Number.isFinite(Number(startMs)) || !Number.isFinite(Number(endMs))) return null;
    const start = Math.max(0, Math.round(Number(startMs)));
    const end = Math.round(Number(endMs));
    if (end <= start) return null;
    cue.startMs = start;
    cue.endMs = end;
    cue.start = start / 1000;
    cue.end = end / 1000;
    return { startMs: start, endMs: end };
  }

  function hasWordTiming(word) {
    const source = word || {};
    const hasStart = Number.isInteger(source.startMs) || finite(source.start);
    const hasEnd = Number.isInteger(source.endMs) || finite(source.end);
    if (!hasStart || !hasEnd) return false;
    const startMs = Number.isInteger(source.startMs) ? source.startMs : secondsToMs(source.start);
    const endMs = Number.isInteger(source.endMs) ? source.endMs : secondsToMs(source.end);
    return endMs > startMs;
  }

  function getWordTimingMs(word) {
    const source = word || {};
    if (!hasWordTiming(source)) return { startMs: NaN, endMs: NaN };
    const startMs = Number.isInteger(source.startMs) ? source.startMs : secondsToMs(source.start);
    const endMs = Number.isInteger(source.endMs) ? source.endMs : secondsToMs(source.end);
    return { startMs, endMs: Math.max(startMs, endMs) };
  }

  function syncWordTiming(word) {
    if (!word || typeof word !== 'object' || !hasWordTiming(word)) return null;
    const startMs = Number.isInteger(word.startMs) ? word.startMs : secondsToMs(word.start);
    const endMs = Number.isInteger(word.endMs) ? word.endMs : secondsToMs(word.end);
    const safeEndMs = Math.max(startMs, endMs);
    word.startMs = startMs;
    word.endMs = safeEndMs;
    word.start = startMs / 1000;
    word.end = safeEndMs / 1000;
    return { startMs, endMs: safeEndMs };
  }

  function isInClosedInterval(timeMs, startMs, endMs) {
    if (!finite(timeMs) || !finite(startMs) || !finite(endMs) || Number(endMs) < Number(startMs)) return false;
    const time = Math.round(Number(timeMs));
    return time >= Number(startMs) && time <= Number(endMs);
  }

  // Caption cues use half-open intervals so touching cues never render together.
  function isInHalfOpenInterval(timeMs, startMs, endMs) {
    if (!finite(timeMs) || !finite(startMs) || !finite(endMs) || Number(endMs) <= Number(startMs)) return false;
    const time = Math.round(Number(timeMs));
    return time >= Number(startMs) && time < Number(endMs);
  }

  function resolveActiveWords(cue, timeMs) {
    const words = Array.isArray(cue && cue.words) ? cue.words : [];
    let activeIndex = -1;
    let activeStartMs = -Infinity;
    let activeEndMs = NaN;
    let activeProgress = 0;
    let activeDurationMs = 0;
    const t = Math.round(Number(timeMs) || 0);

    const validWords = words.map((word, index) => ({ word, index, timing: getWordTimingMs(word) }))
      .filter(item => Number.isFinite(item.timing.startMs) && Number.isFinite(item.timing.endMs) &&
        item.timing.endMs > item.timing.startMs);
    validWords.forEach((item, validIndex) => {
      const { word, index, timing } = item;
      // Word intervals are half-open [start, end), so a touching boundary
      // activates the next word exactly once. Only the last valid word may
      // include its end boundary to avoid a blank final frame.
      const isFinalWord = validIndex === validWords.length - 1;
      const activeAtTime = t >= timing.startMs &&
        (t < timing.endMs || (isFinalWord && t === timing.endMs));
      if (!activeAtTime) return;
      if (timing.startMs > activeStartMs || (timing.startMs === activeStartMs && index > activeIndex)) {
        activeIndex = index;
        activeStartMs = timing.startMs;
        activeEndMs = timing.endMs;
      }
    });

    if (activeIndex >= 0) {
      activeDurationMs = activeEndMs - activeStartMs;
      activeProgress = clamp((t - activeStartMs) / Math.max(1, activeDurationMs), 0, 1);
    }
    const active = activeIndex >= 0
      ? [{ index: activeIndex, word: words[activeIndex], startMs: activeStartMs, endMs: activeEndMs }]
      : [];
    return { active, activeIndex, activeProgress, activeDurationMs };
  }

  function cubicOut(progress) {
    return 1 - Math.pow(1 - clamp(progress, 0, 1), 3);
  }

  function springPopScale(progress) {
    const p = clamp(progress, 0, 1);
    if (p < 0.68) return 0.82 + (1.08 - 0.82) * cubicOut(p / 0.68);
    return 1.08 - 0.08 * cubicOut((p - 0.68) / 0.32);
  }

  /**
   * Shared pure frame evaluator used by Studio preview and burned-in export.
   * templateSpec is optional; a missing spec yields neutral word/cue state.
   */
  function evaluateTemplateFrame(cue, templateSpec, timeMs, metrics) {
    const timing = getCueTimingMs(cue);
    const t = Math.round(Number(timeMs) || 0);
    const cueHasTiming = Number.isFinite(timing.startMs) && Number.isFinite(timing.endMs);
    const cueActive = cueHasTiming && isInHalfOpenInterval(t, timing.startMs, timing.endMs);
    const words = resolveActiveWords(cue, t);
    const animation = templateSpec && (templateSpec.animation || templateSpec.spec?.animation || templateSpec.animationSpec) || {};
    const entryMs = clamp(Number(animation.entryMs) || 120, 1, 10000);
    const exitMs = clamp(Number(animation.exitMs) || 90, 1, 10000);
    const elapsedMs = cueHasTiming ? t - timing.startMs : 0;
    const remainingMs = cueHasTiming ? timing.endMs - t : 0;
    const cueEntryProgress = clamp(elapsedMs / entryMs, 0, 1);
    const cueExitProgress = clamp(remainingMs / exitMs, 0, 1);
    const activeWord = words.activeIndex >= 0 && cue.words ? cue.words[words.activeIndex] : null;
    const animationType = String(animation.type || '');
    let wordScale = 1;
    if (words.activeIndex >= 0 && (animationType === 'spring_pop_highlight' || animation.scaleMode === 'spring_pop')) {
      wordScale = springPopScale(words.activeProgress);
    }
    const wordOpacity = words.activeIndex >= 0 && animationType === 'word_fade'
      ? cubicOut(clamp(words.activeProgress / 0.22, 0, 1))
      : 1;
    const safeZone = templateSpec && (templateSpec.safeZone || templateSpec.spec?.safeZone) || null;
    return {
      timeMs: t,
      cueStartMs: timing.startMs,
      cueEndMs: timing.endMs,
      cueActive,
      activeWords: words.active,
      // Word boundaries remain queryable through the final word's inclusive
      // endpoint; project-level cue selection is still half-open.
      activeWordIndex: words.activeIndex,
      activeWord,
      wordProgress: cueActive ? words.activeProgress : 0,
      wordScale: cueActive ? wordScale : 1,
      wordOpacity: cueActive ? wordOpacity : 1,
      cueEntryProgress,
      cueExitProgress,
      isEntering: cueActive && elapsedMs >= 0 && elapsedMs < entryMs,
      isExiting: cueActive && remainingMs >= 0 && remainingMs < exitMs,
      maskLayer: cue?.maskLayer || (cue?.behindPerson === true ? 'behind' : (cue?.behindPerson === false
        ? 'front'
        : (animation.defaultMaskLayer || templateSpec?.defaultMaskLayer || templateSpec?.spec?.defaultMaskLayer || 'front'))),
      safeZone,
      metrics: metrics || null
    };
  }

  function resolveSafeZone(safeZone, frameWidth, frameHeight) {
    const width = Math.max(1, Number(frameWidth) || 1);
    const height = Math.max(1, Number(frameHeight) || 1);
    const source = safeZone || {};
    const clampPct = value => clamp(finite(value) ? Number(value) : 0, 0, 45);
    const leftPct = clampPct(source.left);
    const rightPct = clampPct(source.right);
    const topPct = clampPct(source.top);
    const bottomPct = clampPct(source.bottom);
    return {
      left: width * leftPct / 100,
      right: width * rightPct / 100,
      top: height * topPct / 100,
      bottom: height * bottomPct / 100,
      maxWidth: width * Math.max(0.1, 100 - leftPct - rightPct) / 100,
      maxHeight: height * Math.max(0.1, 100 - topPct - bottomPct) / 100
    };
  }

  function clampCenterToSafeZone(centerX, centerY, contentWidth, contentHeight, frameWidth, frameHeight, safeZone) {
    const bounds = resolveSafeZone(safeZone, frameWidth, frameHeight);
    const measuredWidth = Math.max(0, Number(contentWidth) || 0);
    const measuredHeight = Math.max(0, Number(contentHeight) || 0);
    const fitScale = Math.min(
      1,
      bounds.maxWidth / Math.max(1, measuredWidth),
      bounds.maxHeight / Math.max(1, measuredHeight)
    );
    const fittedWidth = measuredWidth * fitScale;
    const fittedHeight = measuredHeight * fitScale;
    const width = Math.max(1, Number(frameWidth) || 1);
    const height = Math.max(1, Number(frameHeight) || 1);
    const requestedX = finite(centerX) ? Number(centerX) : width / 2;
    const requestedY = finite(centerY) ? Number(centerY) : height / 2;
    const x = clamp(requestedX, bounds.left + fittedWidth / 2, width - bounds.right - fittedWidth / 2);
    const y = clamp(requestedY, bounds.top + fittedHeight / 2, height - bounds.bottom - fittedHeight / 2);
    return { x, y, scale: fitScale, ...bounds };
  }

  function getSpeakerLabel(cue) {
    if (!cue || typeof cue !== 'object') return null;
    const explicit = cue.speakerName || cue.speakerLabel || cue.speaker?.name;
    if (explicit != null && String(explicit).trim()) return String(explicit).trim();
    if (cue.speakerId != null && String(cue.speakerId).trim()) {
      const id = String(cue.speakerId).trim();
      return /^speaker\s/i.test(id) ? id : 'Speaker ' + id;
    }
    return null;
  }

  function evaluateProjectFrame(project, timeMs, templateResolver) {
    const captions = Array.isArray(project && project.captions) ? project.captions : [];
    const t = Math.round(Number(timeMs) || 0);
    const active = [];
    captions.forEach(cue => {
      const spec = typeof templateResolver === 'function' ? templateResolver(cue) : null;
      const frame = evaluateTemplateFrame(cue, spec, t);
      if (frame.cueActive) active.push({ cue, frame, templateSpec: spec });
    });
    return {
      timeMs: t,
      active,
      behind: active.filter(entry => entry.frame.maskLayer === 'behind'),
      front: active.filter(entry => entry.frame.maskLayer !== 'behind')
    };
  }

  let templateSpecMap = new Map();
  let templateSpecsLoadPromise = null;

  async function loadTemplateSpecs(url = 'assets/templates/gana-template-catalog.v3.json', fetchImpl = root.fetch) {
    if (templateSpecsLoadPromise) return templateSpecsLoadPromise;
    if (typeof fetchImpl !== 'function') return [];
    templateSpecsLoadPromise = (async () => {
      try {
        const response = await fetchImpl(url, { cache: 'force-cache' });
        if (!response || !response.ok) throw new Error('Template specification catalogue could not be loaded.');
        const document = await response.json();
        const sourceTemplates = Array.isArray(document) ? document : document?.templates;
        if (!Array.isArray(sourceTemplates)) throw new Error('Canonical template catalogue has an invalid schema.');
        // Preserve the canonical adapter registry; the JSON is fallback metadata only.
        const next = new Map(templateSpecMap);
        sourceTemplates.forEach(source => {
          if (!source || typeof source.id !== 'string') return;
          // Accept both the canonical nested spec shape and the earlier
          // older template-spec JSON shape (layout/layers/timing at root).
          const nestedSpec = source.spec && typeof source.spec === 'object'
            ? source.spec
            : {
                layout: source.layout || {},
                layers: source.layers || {},
                timing: source.timing || {},
                telugu: source.telugu || {},
                controls: source.controls || {}
              };
          const normalized = Object.freeze({
            ...source,
            spec: nestedSpec,
            animation: source.animation || nestedSpec.animation || null,
            safeZone: source.safeZone || nestedSpec.safeZone || null
          });
          if (!next.has(source.id)) next.set(source.id, normalized);
        });
        templateSpecMap = next;
        return Array.from(templateSpecMap.values());
      } catch (error) {
        templateSpecsLoadPromise = null;
        throw error;
      }
    })();
    return templateSpecsLoadPromise;
  }

  function getTemplateSpec(id) {
    return templateSpecMap.get(String(id || '')) || null;
  }

  function setTemplateSpecs(specs) {
    const next = new Map();
    (Array.isArray(specs) ? specs : []).forEach(source => {
      if (!source || typeof source.id !== 'string') return;
      const nestedSpec = source.spec && typeof source.spec === 'object'
        ? source.spec
        : { layout: source.layout || {}, layers: source.layers || {}, timing: source.timing || {}, telugu: source.telugu || {} };
      next.set(source.id, Object.freeze({
        ...source,
        spec: nestedSpec,
        animation: source.animation || nestedSpec.animation || null,
        safeZone: source.safeZone || nestedSpec.safeZone || null
      }));
    });
    templateSpecMap = next;
    return Array.from(templateSpecMap.values());
  }

  function frameIndexToMs(frameIndex, fps) {
    const rate = Math.max(1, Number(fps) || 30);
    return Math.round((Math.max(0, Number(frameIndex) || 0) / rate) * 1000);
  }

  function segmentGraphemes(text) {
    const input = String(text || '');
    if (!input) return [];
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      return Array.from(segmenter.segment(input), s => s.segment);
    }
    return input.match(/\X|[\uD800-\uDBFF][\uDC00-\uDFFF]|[^\s]/g) || Array.from(input);
  }

  function computeResponsiveFontSize(baseFontSize, frameWidth, frameHeight) {
    const base = Math.max(12, Number(baseFontSize) || 34);
    const width = Math.max(120, Number(frameWidth) || 540);
    const height = Math.max(120, Number(frameHeight) || 960);
    const scale = Math.min(width / 540, height / 620, 1.35);
    return Math.round(clamp(base * scale, 16, 72));
  }

  function wrapCaptionWords(words, measureFn, maxWidthPx, maxLines = 2) {
    const list = Array.isArray(words) ? words : [];
    const measure = typeof measureFn === 'function' ? measureFn : (s => String(s || '').length * 14);
    const limit = Math.max(40, Number(maxWidthPx) || 320);
    const capLines = Math.max(1, Number(maxLines) || 2);
    if (!list.length) return [];

    const spaceWidth = Math.max(2, Number(measure(' ')) || 6);
    const lines = [];
    let currentWords = [];
    let currentWidth = 0;

    list.forEach((wordObj, index) => {
      const text = typeof wordObj === 'string' ? wordObj : String(wordObj?.text ?? wordObj?.word ?? '');
      if (!text) return;
      const wordWidth = Math.max(1, Number(measure(text)) || 0);
      const nextWidth = currentWords.length ? currentWidth + spaceWidth + wordWidth : wordWidth;
      if (currentWords.length && nextWidth > limit && lines.length + 1 < capLines) {
        lines.push({ words: currentWords, width: currentWidth });
        currentWords = [{ text, width: wordWidth, index, word: wordObj }];
        currentWidth = wordWidth;
      } else {
        currentWords.push({ text, width: wordWidth, index, word: wordObj });
        currentWidth = nextWidth;
      }
    });
    if (currentWords.length) lines.push({ words: currentWords, width: currentWidth });
    return lines;
  }

  const api = {
    secondsToMs,
    toMs,
    hasCueTiming,
    getCueTimingMs,
    syncCueTiming,
    setCueTimingMs,
    hasWordTiming,
    getWordTimingMs,
    syncWordTiming,
    isInClosedInterval,
    isInHalfOpenInterval,
    resolveSafeZone,
    clampCenterToSafeZone,
    getSpeakerLabel,
    resolveActiveWords,
    springPopScale,
    evaluateTemplateFrame,
    evaluateProjectFrame,
    frameIndexToMs,
    segmentGraphemes,
    computeResponsiveFontSize,
    wrapCaptionWords,
    loadTemplateSpecs,
    getTemplateSpec,
    setTemplateSpecs
  };
  root.GanaRenderSpec = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
