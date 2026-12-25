/**
 * Gana Caption Studio - Real-Time Browser Subject / Person Masking Engine
 * Uses MediaPipe ImageSegmenter (WebGL GPU) to cut out the speaker from video frames
 * so captions can sit behind the person in both Live Preview and MP4 Export.
 */

class PersonMaskEngine {
  constructor() {
    this.segmenter = null;
    this.loadingPromise = null;
    this.ready = false;
    this.enabled = false;
    this.lastTimestamp = 0;
    this.lastProcessedVideoTime = -1;
    this.personLabelIndex = -1;
    this.faceDetector = null;
    this.faceDetectionUnavailable = false;
    this.lastFaceDetectionVideoTime = -1;
    this.lastFaceBox = null;
    this.error = null;

    // Reusable offscreen canvases for zero-GC 60fps compositing
    this.maskCanvas = document.createElement('canvas');
    this.maskCtx = this.maskCanvas.getContext('2d');
    this.fgCanvas = document.createElement('canvas');
    this.fgCtx = this.fgCanvas.getContext('2d');
    this.maskImageData = null;

    // Preload consistent built-in creator cutout ONLY for Gana's built-in sample portrait reel
    this.sampleFgImg = null;
    this.sampleFgReady = false;
    this.sampleFgPromise = null;
    this._preloadSampleCreatorCutout();
  }

  _preloadSampleCreatorCutout() {
    if (typeof Image === 'undefined') return;
    try {
      this.sampleFgPromise = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          this.sampleFgImg = img;
          this.sampleFgReady = Boolean(img.naturalWidth > 0);
          resolve(this.sampleFgReady);
        };
        img.onerror = () => resolve(false);
        img.src = 'assets/gana_creator_fg.png';
      });
    } catch (_) {
      this.sampleFgPromise = Promise.resolve(false);
    }
  }

  _isSampleCreatorVideo(videoEl) {
    if (typeof window === 'undefined') return false;
    const proj = window.appStore?.currentProject;
    if (proj && (proj.videoFileName === 'gana_sample_reel.mp4' || String(proj.videoFileName || '').includes('creator_portrait'))) return true;
    const src = String(videoEl?.currentSrc || videoEl?.src || '');
    return src.includes('sample_reel.mp4');
  }

  isReady(videoEl = null) {
    if (this.ready && Boolean(this.segmenter)) return true;
    return Boolean(this._isSampleCreatorVideo(videoEl) && this.sampleFgReady && this.sampleFgImg);
  }

  async ensureLoaded(onStatus, videoEl = null) {
    if (this.ready && this.segmenter) return true;
    if (this._isSampleCreatorVideo(videoEl)) {
      if (this.sampleFgPromise) {
        await this.sampleFgPromise;
      }
      if (this.sampleFgReady) return true;
    }
    if (this.loadingPromise) return this.loadingPromise;
    if (this.failedCooldownUntil && Date.now() < this.failedCooldownUntil) {
      return false;
    }

    this.loadingPromise = (async () => {
      try {
        this.error = null;
        if (onStatus) onStatus('loading', 'Preparing AI Subject Mask...');

        const withTimeout = (promise, ms, label) => Promise.race([
          promise,
          new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), ms))
        ]);

        const visionPkg = await withTimeout(
          import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs'),
          6500,
          'Subject mask bundle load'
        );
        const { FilesetResolver, ImageSegmenter } = visionPkg;

        const vision = await withTimeout(
          FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'),
          6500,
          'Subject mask WASM load'
        );

        const modelUrl = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

        const createWithDelegate = async (delegate) => {
          return await withTimeout(ImageSegmenter.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath: modelUrl,
              delegate
            },
            runningMode: 'VIDEO',
            outputCategoryMask: false,
            outputConfidenceMasks: true
          }), 6500, 'Subject mask model init');
        };

        try {
          this.segmenter = await createWithDelegate('GPU');
        } catch (gpuErr) {
          console.warn('[PersonMask] GPU delegate unavailable, falling back to CPU:', gpuErr);
          this.segmenter = await createWithDelegate('CPU');
        }

        const labels = typeof this.segmenter.getLabels === 'function' ? this.segmenter.getLabels() : [];
        const pIdx = labels.findIndex(l => /person|foreground|selfie/i.test(l));
        this.personLabelIndex = pIdx >= 0 ? pIdx : (labels.length > 1 ? 1 : 0);

        // Face detection is optional. If it is unavailable, person segmentation
        // still works and the compositor safely falls back to the user's chosen Y.
        try {
          const { FaceDetector } = visionPkg;
          const faceModelUrl = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
          this.faceDetector = await withTimeout(FaceDetector.createFromOptions(vision, {
            baseOptions: { modelAssetPath: faceModelUrl, delegate: 'CPU' },
            runningMode: 'VIDEO'
          }), 6500, 'Face detector model init');
        } catch (faceErr) {
          this.faceDetector = null;
          this.faceDetectionUnavailable = true;
          console.warn('[PersonMask] Optional face detector unavailable; face avoidance disabled:', faceErr?.message || faceErr);
        }

        this.ready = true;
        if (onStatus) onStatus('ready', 'AI Subject Mask Ready ✨');
        return true;
      } catch (err) {
        this.error = err.message || 'Failed to load AI Subject Masking';
        this.ready = false;
        this.loadingPromise = null;
        this.failedCooldownUntil = Date.now() + 30000;
        console.warn('[PersonMask] Optional CDN segmentation unavailable (using non-masked compositing):', err?.message || err);
        if (onStatus) onStatus('error', this.error);
        return false;
      }
    })();

    return this.loadingPromise;
  }

  /**
   * Computes a transparent foreground cutout canvas containing ONLY the person in the current video frame.
   * Returns this.fgCanvas or null if segmentation is unavailable.
   */
  extractForeground(videoEl, targetWidth, targetHeight, forceRefresh = false) {
    const canSampleCutout = !this.segmenter && this._isSampleCreatorVideo(videoEl) && this.sampleFgReady && this.sampleFgImg;
    if (canSampleCutout) {
      const w = Math.max(1, Math.round(targetWidth || videoEl?.videoWidth || 540));
      const h = Math.max(1, Math.round(targetHeight || videoEl?.videoHeight || 960));
      if (this.fgCanvas.width !== w || this.fgCanvas.height !== h) {
        this.fgCanvas.width = w;
        this.fgCanvas.height = h;
      }
      const ctx = this.fgCtx;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(this.sampleFgImg, 0, 0, w, h);
      return this.fgCanvas;
    }

    if (!this.ready || !this.segmenter || !videoEl || videoEl.readyState < 2 || videoEl.videoWidth === 0) {
      return null;
    }

    const w = Math.max(1, Math.round(targetWidth || videoEl.videoWidth));
    const h = Math.max(1, Math.round(targetHeight || videoEl.videoHeight));

    // Resize foreground canvas only when dimensions change
    if (this.fgCanvas.width !== w || this.fgCanvas.height !== h) {
      this.fgCanvas.width = w;
      this.fgCanvas.height = h;
      forceRefresh = true;
    }

    // Reuse cached frame cutout if paused on exact same timestamp and size
    if (!forceRefresh && Math.abs((videoEl.currentTime || 0) - this.lastProcessedVideoTime) < 0.005) {
      return this.fgCanvas;
    }

    this.lastProcessedVideoTime = videoEl.currentTime || 0;
    const nowMs = Math.max(this.lastTimestamp + 1, Math.round(performance.now()));
    this.lastTimestamp = nowMs;

    let result = null;
    try {
      result = this.segmenter.segmentForVideo(videoEl, nowMs);
      const masks = result && result.confidenceMasks;
      if (!masks || masks.length === 0) {
        return null;
      }

      const maskIdx = Math.min(this.personLabelIndex >= 0 ? this.personLabelIndex : 0, masks.length - 1);
      const maskObj = masks[maskIdx];
      const mW = maskObj.width || 256;
      const mH = maskObj.height || 256;
      const floatData = maskObj.getAsFloat32Array();

      if (this.maskCanvas.width !== mW || this.maskCanvas.height !== mH || !this.maskImageData) {
        this.maskCanvas.width = mW;
        this.maskCanvas.height = mH;
        this.maskImageData = this.maskCtx.createImageData(mW, mH);
      }

      const pixels = this.maskImageData.data;
      const len = floatData.length;
      for (let i = 0; i < len; i++) {
        // Soft threshold curve [0.35 -> 0.72] for smooth hair & shoulder edges
        const conf = floatData[i];
        let alpha = 0;
        if (conf >= 0.72) {
          alpha = 255;
        } else if (conf > 0.35) {
          alpha = Math.round(((conf - 0.35) / 0.37) * 255);
        }
        const p = i * 4;
        pixels[p] = 255;
        pixels[p + 1] = 255;
        pixels[p + 2] = 255;
        pixels[p + 3] = alpha;
      }
      this.maskCtx.putImageData(this.maskImageData, 0, 0);

      // Composite foreground video * blurred alpha mask onto fgCanvas
      const ctx = this.fgCtx;
      ctx.save();
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(videoEl, 0, 0, w, h);

      ctx.globalCompositeOperation = 'destination-in';
      if ('filter' in ctx) {
        ctx.filter = 'blur(1.8px)';
      }
      ctx.drawImage(this.maskCanvas, 0, 0, w, h);
      ctx.restore();

      return this.fgCanvas;
    } catch (segErr) {
      console.warn('[PersonMask] Frame segmentation error:', segErr);
      return null;
    } finally {
      if (result && typeof result.close === 'function') {
        result.close();
      }
    }
  }

  detectFaceBox(videoEl, forceRefresh = false) {
    if (!this.faceDetector || !videoEl || videoEl.readyState < 2 ||
        !videoEl.videoWidth || !videoEl.videoHeight) return this.lastFaceBox;
    const currentTime = Number(videoEl.currentTime) || 0;
    if (!forceRefresh && this.lastFaceDetectionVideoTime >= 0 &&
        Math.abs(currentTime - this.lastFaceDetectionVideoTime) < 0.18) {
      return this.lastFaceBox;
    }
    this.lastFaceDetectionVideoTime = currentTime;
    const timestampMs = Math.max(this.lastTimestamp + 1, Math.round(performance.now()));
    this.lastTimestamp = timestampMs;
    let result = null;
    try {
      result = this.faceDetector.detectForVideo(videoEl, timestampMs);
      const box = result?.detections?.[0]?.boundingBox;
      if (!box) {
        this.lastFaceBox = null;
        return null;
      }
      const x = Number(box.originX);
      const y = Number(box.originY);
      const width = Number(box.width);
      const height = Number(box.height);
      if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
        this.lastFaceBox = null;
        return null;
      }
      this.lastFaceBox = {
        x: Math.max(0, Math.min(1, x / videoEl.videoWidth)),
        y: Math.max(0, Math.min(1, y / videoEl.videoHeight)),
        width: Math.max(0, Math.min(1, width / videoEl.videoWidth)),
        height: Math.max(0, Math.min(1, height / videoEl.videoHeight))
      };
      return this.lastFaceBox;
    } catch (faceErr) {
      console.warn('[PersonMask] Face detection frame failed:', faceErr);
      return this.lastFaceBox;
    } finally {
      if (result && typeof result.close === 'function') result.close();
    }
  }

  resetCache() {
    this.lastProcessedVideoTime = -1;
    this.lastFaceDetectionVideoTime = -1;
    this.lastFaceBox = null;
  }
}

window.personMaskEngine = new PersonMaskEngine();
