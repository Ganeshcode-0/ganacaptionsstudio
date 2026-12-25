(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GanaStudioV2Mask = api;
  if (root && root.document) api.install(root);
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function finite(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function containRect(sourceWidth, sourceHeight, frameWidth, frameHeight) {
    const sw = Math.max(1, finite(sourceWidth, 1));
    const sh = Math.max(1, finite(sourceHeight, 1));
    const fw = Math.max(1, finite(frameWidth, 1));
    const fh = Math.max(1, finite(frameHeight, 1));
    const scale = Math.min(fw / sw, fh / sh);
    const width = sw * scale;
    const height = sh * scale;
    return {
      x: (fw - width) / 2,
      y: (fh - height) / 2,
      width,
      height,
      scale
    };
  }

  function intersects(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function adjustCaptionAwayFromFace(caption, faceBox, frameWidth, frameHeight, sourceWidth, sourceHeight) {
    const item = caption && typeof caption === 'object' ? caption : {};
    if (!faceBox || ![faceBox.x, faceBox.y, faceBox.width, faceBox.height].every(value => Number.isFinite(Number(value)))) {
      return Object.assign({}, item);
    }

    const fw = Math.max(1, finite(frameWidth, 1));
    const fh = Math.max(1, finite(frameHeight, 1));
    const fitted = containRect(sourceWidth || fw, sourceHeight || fh, fw, fh);
    const face = {
      left: fitted.x + clamp(Number(faceBox.x), 0, 1) * fitted.width,
      top: fitted.y + clamp(Number(faceBox.y), 0, 1) * fitted.height,
      right: fitted.x + clamp(Number(faceBox.x) + Number(faceBox.width), 0, 1) * fitted.width,
      bottom: fitted.y + clamp(Number(faceBox.y) + Number(faceBox.height), 0, 1) * fitted.height
    };
    const padX = Math.max(4, (face.right - face.left) * 0.15);
    const padY = Math.max(4, (face.bottom - face.top) * 0.15);
    face.left -= padX;
    face.right += padX;
    face.top -= padY;
    face.bottom += padY;

    const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
    const ctx = canvas?.getContext?.('2d');
    const scale = fh / 390 * clamp(finite(item.templateScale, 100) / 100, 0.35, 2);
    const fontSize = Math.max(10, finite(item.fontSize, 32) * scale);
    const fontFamily = String(item.fontFamily || "'Montserrat', sans-serif");
    const fontWeight = String(item.fontWeight || 800);
    const text = String(item.text || item.word || '');
    let textWidth = fontSize * Math.min(12, Math.max(1, text.length)) * 0.58;
    if (ctx && text) {
      ctx.font = fontWeight + ' ' + fontSize + 'px ' + fontFamily;
      textWidth = Math.max(fontSize, ctx.measureText(text).width);
    }
    const boxWidth = Math.min(fw * 0.92, Math.max(fontSize, textWidth));
    const boxHeight = Math.max(fontSize * 1.28, 18);
    const centerX = clamp(finite(item.x, 50) / 100 * fw, boxWidth / 2 + fw * 0.02, fw - boxWidth / 2 - fw * 0.02);
    const currentY = clamp(finite(item.y, 50) / 100 * fh, boxHeight / 2 + fh * 0.08, fh * 0.9 - boxHeight / 2);
    const captionBounds = {
      left: centerX - boxWidth / 2,
      right: centerX + boxWidth / 2,
      top: currentY - boxHeight / 2,
      bottom: currentY + boxHeight / 2
    };
    if (!intersects(captionBounds, face)) return Object.assign({}, item, { x: centerX / fw * 100, y: currentY / fh * 100 });

    const safeMin = Math.max(boxHeight / 2 + fh * 0.06, 0);
    const safeMax = Math.min(fh - boxHeight / 2 - fh * 0.06, fh * 0.9);
    const candidates = [
      face.top - boxHeight / 2 - Math.max(8, fh * 0.015),
      face.bottom + boxHeight / 2 + Math.max(8, fh * 0.015)
    ].map(y => clamp(y, safeMin, safeMax));
    const targetY = candidates.sort((a, b) => Math.abs(a - currentY) - Math.abs(b - currentY))[0];
    return Object.assign({}, item, { x: centerX / fw * 100, y: targetY / fh * 100 });
  }

  function install(rootWindow) {
    const win = rootWindow || (typeof window !== 'undefined' ? window : null);
    if (!win || !win.document || win.__ganaStudioV2MaskInstalled) return false;
    const bridge = win.GanaCaptionStudioBridge;
    const engine = win.personMaskEngine;
    if (!bridge || !engine) return false;
    win.__ganaStudioV2MaskInstalled = true;

    const doc = win.document;
    const video = doc.getElementById('stageVideo');
    const frame = doc.getElementById('videoFrame');
    let loadPromise = null;
    let rafId = 0;
    let lastFrameAt = 0;
    let lastCanvas = null;
    let status = 'idle';
    const intervalMs = 1000 / 15;

    function activeBehindCaptions() {
      const project = bridge.getActiveProject?.();
      const seconds = Number(bridge.state?.currentTime) || 0;
      return (project?.captions || []).filter(caption =>
        caption && caption.behindPerson &&
        seconds >= Number(caption.start || 0) && seconds <= Number(caption.end || 0)
      );
    }

    function needsMask() {
      return Boolean(bridge.state?.maskOn && activeBehindCaptions().length);
    }

    function setLabel(value) {
      const label = doc.getElementById('maskStageLabel');
      if (label) label.textContent = value;
    }

    function fitCanvas() {
      const canvas = doc.getElementById('stagePersonCutoutCanvas');
      if (!canvas || !frame || !video || !video.videoWidth || !video.videoHeight) return null;
      const rect = frame.getBoundingClientRect();
      const cssWidth = Math.max(1, rect.width);
      const cssHeight = Math.max(1, rect.height);
      const dpr = Math.max(1, Math.min(2, finite(win.devicePixelRatio, 1)));
      const width = Math.max(1, Math.round(cssWidth * dpr));
      const height = Math.max(1, Math.round(cssHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      canvas.style.width = '100%';
      canvas.style.height = '100%';
      canvas.style.position = 'absolute';
      canvas.style.inset = '0';
      canvas.style.pointerEvents = 'none';
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      return { canvas, ctx, width: cssWidth, height: cssHeight };
    }

    function drawMaskFrame(force) {
      if (!needsMask() || status !== 'ready' || !engine.isReady(video)) return false;
      const target = fitCanvas();
      if (!target || video.readyState < 2) return false;
      const foreground = engine.extractForeground(video, video.videoWidth, video.videoHeight, Boolean(force));
      if (!foreground) return false;
      const placement = containRect(video.videoWidth, video.videoHeight, target.width, target.height);
      target.ctx.drawImage(foreground, placement.x, placement.y, placement.width, placement.height);
      engine.detectFaceBox?.(video, Boolean(force));
      return true;
    }

    function stopLoop() {
      if (rafId) win.cancelAnimationFrame(rafId);
      rafId = 0;
      lastCanvas = null;
    }

    function tick(now) {
      rafId = 0;
      if (!needsMask()) {
        stopLoop();
        if (bridge.state?.maskOn) setLabel('Depth: ON');
        else setLabel('Depth: OFF');
        return;
      }
      if (now - lastFrameAt >= intervalMs) {
        lastFrameAt = now;
        const canvas = doc.getElementById('stagePersonCutoutCanvas');
        if (canvas !== lastCanvas) lastCanvas = canvas;
        const drawn = drawMaskFrame(false);
        if (drawn) setLabel('Depth: ON');
        else if (status === 'error') setLabel('Depth: Unavailable');
      }
      rafId = win.requestAnimationFrame(tick);
    }

    function startLoop() {
      if (!rafId) rafId = win.requestAnimationFrame(tick);
    }

    function refresh() {
      if (!bridge.state?.maskOn) {
        stopLoop();
        const canvas = doc.getElementById('stagePersonCutoutCanvas');
        const ctx = canvas?.getContext?.('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
        setLabel('Depth: OFF');
        return;
      }
      if (!needsMask()) {
        stopLoop();
        setLabel('Depth: ON');
        return;
      }
      if (!video || !video.src || !video.videoWidth) {
        setLabel('Depth: Add video');
        return;
      }
      if (status === 'ready') {
        drawMaskFrame(true);
        startLoop();
        return;
      }
      if (status === 'error') {
        setLabel('Depth: Unavailable');
        return;
      }
      if (loadPromise) return;
      status = 'loading';
      setLabel('Depth: Loading');
      loadPromise = engine.ensureLoaded((kind) => {
        if (kind === 'ready') status = 'ready';
        else if (kind === 'error') status = 'error';
      }, video).then(ready => {
        loadPromise = null;
        status = ready ? 'ready' : 'error';
        if (ready) {
          engine.resetCache?.();
          drawMaskFrame(true);
          setLabel('Depth: ON');
          startLoop();
        } else {
          setLabel('Depth: Unavailable');
        }
      }).catch(() => {
        loadPromise = null;
        status = 'error';
        setLabel('Depth: Unavailable');
      });
    }

    function faceBox() {
      return engine.lastFaceBox || null;
    }

    function adjustCaption(caption, frameWidth, frameHeight) {
      if (!needsMask() || !caption?.behindPerson) return Object.assign({}, caption);
      const face = faceBox();
      if (!face) return Object.assign({}, caption);
      return adjustCaptionAwayFromFace(
        caption, face, frameWidth, frameHeight,
        video?.videoWidth || frameWidth,
        video?.videoHeight || frameHeight
      );
    }

    ['loadeddata', 'seeked', 'timeupdate', 'play', 'pause'].forEach(eventName => {
      video?.addEventListener(eventName, () => {
        if (eventName === 'seeked' || eventName === 'loadeddata' || eventName === 'pause') {
          engine.resetCache?.();
          drawMaskFrame(true);
        }
        refresh();
      });
    });
    win.addEventListener('resize', () => {
      if (needsMask()) drawMaskFrame(true);
    });

    win.GanaStudioV2Mask = Object.freeze({
      refresh,
      adjustCaption,
      getFaceBox: faceBox,
      containRect,
      get status() { return status; }
    });
    refresh();
    bridge.renderStageCaptions?.(false);
    return true;
  }

  return {
    containRect,
    adjustCaptionAwayFromFace,
    install
  };
});
