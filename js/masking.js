/**
 * Gana Caption Studio - Advanced 3-Layer Subject / Person Masking Engine
 *
 * Layering Model:
 *   Layer 1: Original Background Video
 *   Layer 2: Animated Captions (`behindPerson: true`)
 *   Layer 3: Subject Foreground Cutout (alpha-refined + temporal smoothed + spill-suppressed matte)
 *   Layer 4: Front Captions (`behindPerson: false`)
 *
 * Features:
 *   - Real-time MediaPipe ImageSegmenter (WebGL GPU delegate with automatic CPU fallback)
 *   - Quality Presets ('fast', 'balanced', 'refined')
 *   - Edge feathering, confidence threshold & edge spill suppression
 *   - Temporal frame-to-frame mask smoothing to suppress flicker
 *   - Multi-person click-to-select & component tracking across frames
 *   - Manual mask brush correction strokes (keep / erase) synced across Preview & Export
 *   - Clean license compliance: uses Apache-2.0 MediaPipe / SAM 2 tracking prompts (no S-Lab non-commercial MatAnyone code)
 */

(function initMaskingModule(globalScope) {
  'use strict';

  const QUALITY_PRESETS = Object.freeze({
    fast: { featherPx: 0.8, threshold: 0.42, spillSuppression: 0.0, temporalSmoothing: 0.15 },
    balanced: { featherPx: 1.5, threshold: 0.36, spillSuppression: 0.30, temporalSmoothing: 0.38 },
    refined: { featherPx: 2.2, threshold: 0.34, spillSuppression: 0.60, temporalSmoothing: 0.55 }
  });

  class PersonMaskEngine {
    constructor() {
      this.segmenter = null;
      this.customMaskEvaluator = null;
      this.loadingPromise = null;
      this.ready = false;
      this.enabled = false;
      this.activeDelegate = 'GPU';
      this.lastTimestamp = 0;
      this.lastProcessedVideoTime = -1;
      this.lastSignature = '';
      this.personLabelIndex = -1;
      this.error = null;

      // Configurable matte & tracking settings (shared identically across Live Preview & VideoExporter)
      this.settings = {
        quality: 'balanced',
        featherPx: 1.5,
        threshold: 0.36,
        spillSuppression: 0.30,
        temporalSmoothing: 0.38,
        selectedSubjectPoint: null, // { xNorm, yNorm } or null for all subjects
        brushStrokes: [] // { xNorm, yNorm, radiusNorm, mode: 'keep'|'erase' }
      };

      this.prevAlphaBuffer = null;
      this.prevMaskDims = '';

      if (typeof document !== 'undefined') {
        this.maskCanvas = document.createElement('canvas');
        this.maskCtx = this.maskCanvas.getContext('2d');
        this.fgCanvas = document.createElement('canvas');
        this.fgCtx = this.fgCanvas.getContext('2d');
      } else {
        this.maskCanvas = null;
        this.maskCtx = null;
        this.fgCanvas = null;
        this.fgCtx = null;
      }
      this.maskImageData = null;
    }

    isReady() {
      return this.ready && (Boolean(this.segmenter) || typeof this.customMaskEvaluator === 'function');
    }

    configure(partial = {}) {
      if (partial.quality && QUALITY_PRESETS[partial.quality]) {
        const preset = QUALITY_PRESETS[partial.quality];
        this.settings.quality = partial.quality;
        if (partial.featherPx === undefined) this.settings.featherPx = preset.featherPx;
        if (partial.threshold === undefined) this.settings.threshold = preset.threshold;
        if (partial.spillSuppression === undefined) this.settings.spillSuppression = preset.spillSuppression;
        if (partial.temporalSmoothing === undefined) this.settings.temporalSmoothing = preset.temporalSmoothing;
      }
      if (partial.featherPx !== undefined) this.settings.featherPx = Math.max(0, Math.min(8, Number(partial.featherPx) || 0));
      if (partial.threshold !== undefined) this.settings.threshold = Math.max(0.1, Math.min(0.85, Number(partial.threshold) || 0.36));
      if (partial.spillSuppression !== undefined) this.settings.spillSuppression = Math.max(0, Math.min(1, Number(partial.spillSuppression) || 0));
      if (partial.temporalSmoothing !== undefined) this.settings.temporalSmoothing = Math.max(0, Math.min(0.85, Number(partial.temporalSmoothing) || 0));
      if (partial.selectedSubjectPoint !== undefined) this.settings.selectedSubjectPoint = partial.selectedSubjectPoint;
      if (Array.isArray(partial.brushStrokes)) this.settings.brushStrokes = [...partial.brushStrokes];
      this.resetCache();
      return this.settings;
    }

    selectSubjectAtNormalizedPoint(xNorm, yNorm) {
      this.settings.selectedSubjectPoint = {
        xNorm: Math.max(0, Math.min(1, Number(xNorm) || 0.5)),
        yNorm: Math.max(0, Math.min(1, Number(yNorm) || 0.5))
      };
      this.resetCache();
      return this.settings.selectedSubjectPoint;
    }

    clearSubjectSelection() {
      this.settings.selectedSubjectPoint = null;
      this.resetCache();
    }

    addBrushStroke(xNorm, yNorm, radiusNorm = 0.04, mode = 'keep') {
      this.settings.brushStrokes.push({
        xNorm: Math.max(0, Math.min(1, Number(xNorm))),
        yNorm: Math.max(0, Math.min(1, Number(yNorm))),
        radiusNorm: Math.max(0.01, Math.min(0.25, Number(radiusNorm) || 0.04)),
        mode: mode === 'erase' ? 'erase' : 'keep'
      });
      this.resetCache();
      return this.settings.brushStrokes.length;
    }

    clearBrushStrokes() {
      this.settings.brushStrokes = [];
      this.resetCache();
    }

    /**
     * Allows deterministic confidence masks (e.g., SAM 2 server mask frames or unit/E2E testing).
     */
    setCustomMaskEvaluator(fn) {
      this.customMaskEvaluator = typeof fn === 'function' ? fn : null;
      if (this.customMaskEvaluator) {
        this.ready = true;
        this.activeDelegate = 'CUSTOM_OR_SAM2';
        this.error = null;
      }
      this.resetCache();
    }

    async ensureLoaded(onStatus) {
      if (this.isReady()) return true;
      if (this.loadingPromise) return this.loadingPromise;

      this.loadingPromise = (async () => {
        try {
          this.error = null;
          if (onStatus) onStatus('loading', 'Loading AI Subject Masking model...');

          const visionPkg = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
          const { FilesetResolver, ImageSegmenter } = visionPkg;
          const vision = await FilesetResolver.forVisionTasks(
            'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
          );
          const modelUrl = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

          const createWithDelegate = async (delegate) => {
            return await ImageSegmenter.createFromOptions(vision, {
              baseOptions: { modelAssetPath: modelUrl, delegate },
              runningMode: 'VIDEO',
              outputCategoryMask: false,
              outputConfidenceMasks: true
            });
          };

          try {
            this.segmenter = await createWithDelegate('GPU');
            this.activeDelegate = 'GPU';
          } catch (gpuErr) {
            console.warn('[PersonMask] GPU delegate unavailable, falling back to CPU:', gpuErr);
            this.segmenter = await createWithDelegate('CPU');
            this.activeDelegate = 'CPU';
          }

          const labels = typeof this.segmenter.getLabels === 'function' ? this.segmenter.getLabels() : [];
          const pIdx = labels.findIndex(l => /person|foreground|selfie/i.test(l));
          this.personLabelIndex = pIdx >= 0 ? pIdx : (labels.length > 1 ? 1 : 0);

          this.ready = true;
          if (onStatus) onStatus('ready', `AI Subject Mask Ready (${this.activeDelegate}) ✨`);
          return true;
        } catch (err) {
          this.error = err.message || 'Failed to load AI Subject Masking';
          this.ready = false;
          this.loadingPromise = null;
          console.error('[PersonMask] Initialization failed:', err);
          if (onStatus) onStatus('error', this.error);
          return false;
        }
      })();

      return this.loadingPromise;
    }

    /**
     * Connected-component filter keeping ONLY the foreground subject intersecting (xNorm, yNorm).
     * Automatically updates tracked point centroid gently as person moves slightly between frames.
     */
    _isolateSelectedComponent(floatData, mW, mH, pt, threshold) {
      const len = mW * mH;
      const keep = new Uint8Array(len);
      const startX = Math.max(0, Math.min(mW - 1, Math.round(pt.xNorm * (mW - 1))));
      const startY = Math.max(0, Math.min(mH - 1, Math.round(pt.yNorm * (mH - 1))));

      // Find nearest active person pixel within small search radius
      let seedIdx = startY * mW + startX;
      if (floatData[seedIdx] < threshold) {
        let bestDist = Infinity;
        let found = -1;
        for (let dy = -16; dy <= 16; dy++) {
          for (let dx = -16; dx <= 16; dx++) {
            const nx = startX + dx;
            const ny = startY + dy;
            if (nx < 0 || ny < 0 || nx >= mW || ny >= mH) continue;
            const idx = ny * mW + nx;
            if (floatData[idx] >= threshold) {
              const d = dx * dx + dy * dy;
              if (d < bestDist) { bestDist = d; found = idx; }
            }
          }
        }
        if (found < 0) return floatData; // Subject temporarily missed; keep unfiltered gracefully
        seedIdx = found;
      }

      const queue = [seedIdx];
      keep[seedIdx] = 1;
      let sumX = 0;
      let sumY = 0;
      let count = 0;
      let head = 0;

      while (head < queue.length) {
        const cur = queue[head++];
        const cx = cur % mW;
        const cy = (cur / mW) | 0;
        sumX += cx;
        sumY += cy;
        count += 1;

        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx < mW - 1 ? cur + 1 : -1,
          cy > 0 ? cur - mW : -1,
          cy < mH - 1 ? cur + mW : -1
        ];
        for (const n of neighbors) {
          if (n >= 0 && !keep[n] && floatData[n] >= threshold * 0.85) {
            keep[n] = 1;
            queue.push(n);
          }
        }
      }

      if (count > 10) {
        // Gentle centroid track update for smooth subject following
        pt.xNorm = (sumX / count) / Math.max(1, mW - 1);
        pt.yNorm = (sumY / count) / Math.max(1, mH - 1);
      }

      const filtered = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        filtered[i] = keep[i] ? floatData[i] : 0;
      }
      return filtered;
    }

    /**
     * Extracts transparent refined person foreground onto fgCanvas with identical parameters
     * in both Editor Live Preview and VideoExporter MP4/WebM render.
     */
    extractForeground(videoEl, targetWidth, targetHeight, forceRefresh = false) {
      if (!this.isReady() || !this.fgCanvas || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
        return null;
      }

      const w = Math.max(1, Math.round(targetWidth || videoEl.videoWidth));
      const h = Math.max(1, Math.round(targetHeight || videoEl.videoHeight));
      const sig = `${w}x${h}:${this.settings.quality}:${this.settings.featherPx}:${this.settings.brushStrokes.length}`;

      if (this.fgCanvas.width !== w || this.fgCanvas.height !== h || sig !== this.lastSignature) {
        this.fgCanvas.width = w;
        this.fgCanvas.height = h;
        this.lastSignature = sig;
        forceRefresh = true;
      }

      if (!forceRefresh && Math.abs((videoEl.currentTime || 0) - this.lastProcessedVideoTime) < 0.005) {
        return this.fgCanvas;
      }

      this.lastProcessedVideoTime = videoEl.currentTime || 0;
      const nowMs = Math.max(this.lastTimestamp + 1, Math.round(performance.now()));
      this.lastTimestamp = nowMs;

      let result = null;
      try {
        let mW = 256;
        let mH = 256;
        let rawFloat = null;

        if (typeof this.customMaskEvaluator === 'function') {
          const custom = this.customMaskEvaluator(videoEl, w, h);
          if (!custom || !custom.data) return null;
          mW = custom.width;
          mH = custom.height;
          rawFloat = custom.data;
        } else {
          result = this.segmenter.segmentForVideo(videoEl, nowMs);
          const masks = result && result.confidenceMasks;
          if (!masks || masks.length === 0) return null;
          const maskIdx = Math.min(this.personLabelIndex >= 0 ? this.personLabelIndex : 0, masks.length - 1);
          const maskObj = masks[maskIdx];
          mW = maskObj.width || 256;
          mH = maskObj.height || 256;
          rawFloat = maskObj.getAsFloat32Array();
        }

        const thresh = this.settings.threshold;
        if (this.settings.selectedSubjectPoint) {
          rawFloat = this._isolateSelectedComponent(rawFloat, mW, mH, this.settings.selectedSubjectPoint, thresh);
        }

        const dimKey = `${mW}x${mH}`;
        if (this.maskCanvas.width !== mW || this.maskCanvas.height !== mH || !this.maskImageData) {
          this.maskCanvas.width = mW;
          this.maskCanvas.height = mH;
          this.maskImageData = this.maskCtx.createImageData(mW, mH);
        }
        if (this.prevMaskDims !== dimKey || !this.prevAlphaBuffer) {
          this.prevAlphaBuffer = new Float32Array(mW * mH);
          this.prevMaskDims = dimKey;
        }

        const pixels = this.maskImageData.data;
        const len = mW * mH;
        const highThresh = Math.min(0.95, thresh + 0.34);
        const smooth = this.settings.temporalSmoothing;

        for (let i = 0; i < len; i++) {
          const conf = rawFloat[i];
          let alphaF = 0;
          if (conf >= highThresh) alphaF = 255;
          else if (conf > thresh) alphaF = ((conf - thresh) / (highThresh - thresh)) * 255;

          // Temporal smoothing reduces hair/edge chatter across playback frames
          const blended = smooth > 0 && this.lastProcessedVideoTime > 0.05
            ? (1 - smooth) * alphaF + smooth * this.prevAlphaBuffer[i]
            : alphaF;
          this.prevAlphaBuffer[i] = blended;

          const p = i * 4;
          pixels[p] = 255;
          pixels[p + 1] = 255;
          pixels[p + 2] = 255;
          pixels[p + 3] = Math.round(Math.max(0, Math.min(255, blended)));
        }

        // Apply manual creator brush refinements (keep/erase) consistently in preview & export
        for (const stroke of this.settings.brushStrokes) {
          const cx = stroke.xNorm * mW;
          const cy = stroke.yNorm * mH;
          const radPx = Math.max(1, stroke.radiusNorm * Math.max(mW, mH));
          const r2 = radPx * radPx;
          const minX = Math.max(0, Math.floor(cx - radPx));
          const maxX = Math.min(mW - 1, Math.ceil(cx + radPx));
          const minY = Math.max(0, Math.floor(cy - radPx));
          const maxY = Math.min(mH - 1, Math.ceil(cy + radPx));
          const targetAlpha = stroke.mode === 'erase' ? 0 : 255;
          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              const dx = x - cx;
              const dy = y - cy;
              if (dx * dx + dy * dy <= r2) {
                const idx = y * mW + x;
                pixels[idx * 4 + 3] = targetAlpha;
                this.prevAlphaBuffer[idx] = targetAlpha;
              }
            }
          }
        }

        this.maskCtx.putImageData(this.maskImageData, 0, 0);

        const ctx = this.fgCtx;
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.filter = 'none';
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(videoEl, 0, 0, w, h);

        ctx.globalCompositeOperation = 'destination-in';
        if ('filter' in ctx && this.settings.featherPx > 0) {
          ctx.filter = `blur(${this.settings.featherPx.toFixed(1)}px)`;
        }
        ctx.drawImage(this.maskCanvas, 0, 0, w, h);
        ctx.restore();

        // Background color spill suppression on semi-transparent fringe pixels
        if (this.settings.spillSuppression > 0 && w * h <= 1920 * 1080) {
          const img = ctx.getImageData(0, 0, w, h);
          const data = img.data;
          const spill = this.settings.spillSuppression * 0.65;
          for (let i = 0; i < data.length; i += 4) {
            const a = data[i + 3];
            if (a > 12 && a < 235) {
              const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
              data[i] = Math.round(data[i] * (1 - spill) + lum * spill);
              data[i + 1] = Math.round(data[i + 1] * (1 - spill) + lum * spill);
              data[i + 2] = Math.round(data[i + 2] * (1 - spill) + lum * spill);
            }
          }
          ctx.putImageData(img, 0, 0);
        }

        return this.fgCanvas;
      } catch (segErr) {
        console.warn('[PersonMask] Frame segmentation error:', segErr);
        return null;
      } finally {
        if (result && typeof result.close === 'function') result.close();
      }
    }

    resetCache() {
      this.lastProcessedVideoTime = -1;
      this.lastSignature = '';
    }
  }

  if (typeof window !== 'undefined') {
    window.personMaskEngine = new PersonMaskEngine();
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PersonMaskEngine, QUALITY_PRESETS };
  }
})(typeof window !== 'undefined' ? window : globalThis);
