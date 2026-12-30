/**
 * Gana Caption Studio - Production Video Renderer & Exporter
 * Renders user's actual video frame-by-frame on HTML5 Canvas,
 * burns styled captions and optional watermark, synchronizes real original audio,
 * and encodes video into a real downloadable file.
 */

const EXPORT_HISTORY_KEY = 'gana_export_history_v1';

function getExportContractApi() {
  if (typeof window !== 'undefined' && window.GanaWebCodecsExport) {
    return window.GanaWebCodecsExport;
  }
  if (typeof require === 'function') {
    try { return require('./webcodecs-export'); } catch (_) {}
  }
  return null;
}

function getSupportedExportFormats(Recorder = typeof MediaRecorder !== 'undefined' ? MediaRecorder : null) {
  const candidates = [
    { mime: 'video/webm;codecs=vp9,opus', container: 'webm', label: 'WebM (VP9 + Opus)' },
    { mime: 'video/webm;codecs=vp8,opus', container: 'webm', label: 'WebM (VP8 + Opus)' },
    { mime: 'video/webm', container: 'webm', label: 'WebM (Standard)' },
    { mime: 'video/mp4', container: 'mp4', label: 'MP4 (Browser-Supported)' }
  ];
  if (!Recorder || typeof Recorder.isTypeSupported !== 'function') {
    return [];
  }
  return candidates.filter(c => {
    try { return Recorder.isTypeSupported(c.mime); } catch (_) { return false; }
  });
}

function getExportHistory(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return [];
  try {
    const raw = storage.getItem(EXPORT_HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function recordExportHistory(entry, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage || !entry) return [];
  const next = [entry, ...getExportHistory(storage)].slice(0, 20);
  try { storage.setItem(EXPORT_HISTORY_KEY, JSON.stringify(next)); } catch (_) {}
  return next;
}

function getActiveRenderLayers(project, curTime = 0) {
  if (!project) return { all: [], behind: [], front: [] };
  const t = Number(curTime) || 0;
  const tracks = Array.isArray(project.captionTracks) ? project.captionTracks : [];
  const overlayTracks = tracks.filter(tr => tr.kind === 'caption' || tr.kind === 'text');

  const isVisible = (trackId, fallbackKind) => {
    const resolved = trackId || (fallbackKind === 'text' ? 'T1' : 'C1');
    const tr = tracks.find(track => track.id === resolved);
    return tr ? tr.visible !== false : true;
  };

  const trackRank = (trackId, fallbackKind) => {
    const resolved = trackId || (fallbackKind === 'text' ? 'T1' : 'C1');
    const idx = overlayTracks.findIndex(tr => tr.id === resolved);
    if (idx !== -1) return idx;
    return fallbackKind === 'text' ? 50 : 10;
  };

  const captions = Array.isArray(project.captions)
    ? project.captions
        .filter(c => isVisible(c.trackId, 'caption') && t >= Number(c.start || 0) && t <= Number(c.end || 0))
        .map(item => ({ item, itemType: 'caption' }))
    : [];

  const textLayers = Array.isArray(project.textLayers)
    ? project.textLayers
        .filter(tx => isVisible(tx.trackId, 'text') && t >= Number(tx.start || 0) && t <= Number(tx.end || 0))
        .map(item => ({ item, itemType: 'text' }))
    : [];

  const all = [...captions, ...textLayers].sort((a, b) => {
    const kindDiff = (a.itemType === 'text' ? 1 : 0) - (b.itemType === 'text' ? 1 : 0);
    if (kindDiff !== 0) return kindDiff;
    const rankDiff = trackRank(a.item.trackId, a.itemType) - trackRank(b.item.trackId, b.itemType);
    if (rankDiff !== 0) return rankDiff;
    return (Number(a.item.zOrder) || 0) - (Number(b.item.zOrder) || 0);
  });

  const maskEnabled = Boolean(project.personMaskEnabled);
  const behind = maskEnabled ? all.filter(entry => Boolean(entry.item.behindPerson)) : [];
  const front = maskEnabled ? all.filter(entry => !entry.item.behindPerson) : all;

  return { all, behind, front };
}

class VideoExporter {
  constructor() {
    this.modal = document.getElementById('exportModal');
    this.progressBar = document.getElementById('exportProgressBar');
    this.statusText = document.getElementById('exportStatusText');
    this.downloadBtn = document.getElementById('exportDownloadBtn');
    this.closeBtn = document.getElementById('closeExportModalBtn');
    this.cancelBtn = document.getElementById('cancelExportBtn');
    this.watermarkToggle = document.getElementById('exportWatermarkToggle');

    this.isExporting = false;
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.exportUrl = null;

    this.resolutionSelect = document.getElementById('exportResolutionSelect');
    this.formatSelect = document.getElementById('exportFormatSelect');
    this.fpsSelect = document.getElementById('exportFpsSelect');
    this.startConfirmBtn = document.getElementById('startExportRenderBtn');
    this.startTest5sBtn = document.getElementById('startTest5sBurnInBtn');

    this.initEvents();
    this.refreshFormatUI();
  }

  refreshFormatUI() {
    const notice = document.getElementById('exportCapabilityNotice');
    const supported = getSupportedExportFormats();
    const contractApi = getExportContractApi();
    const formatContract = contractApi && typeof contractApi.resolveExportFormatContract === 'function'
      ? contractApi.resolveExportFormatContract({ preferredFormat: 'mp4' })
      : null;

    const hasMp4 = formatContract
      ? formatContract.mp4Supported
      : supported.some(s => s.container === 'mp4');

    if (this.formatSelect) {
      const mp4Opt = this.formatSelect.querySelector('option[value="mp4"]');
      if (mp4Opt) {
        mp4Opt.disabled = !hasMp4;
        mp4Opt.textContent = hasMp4 ? 'MP4 (.mp4)' : 'MP4 (Unsupported in this browser)';
      }
      const webmOpt = this.formatSelect.querySelector('option[value="webm"]');
      if (webmOpt) {
        webmOpt.hidden = true;
        webmOpt.disabled = true;
      }
    }
    this.refreshResolutionOptions();
    if (notice) {
      notice.textContent = hasMp4
        ? 'Export format: MP4 (.mp4).'
        : (formatContract?.unsupportedReason || 'MP4 video export is not supported in this browser. Please use a recent Chrome, Edge, or Safari browser.');
    }
  }

  refreshResolutionOptions() {
    if (!this.resolutionSelect) return;
    const video = document.getElementById('mainVideoPlayer');
    const hasRealVideo = Boolean(video && video.src && video.videoWidth > 0 && video.videoHeight > 0);
    const contractApi = getExportContractApi();

    if (contractApi && typeof contractApi.getResolutionOptions === 'function') {
      const options = contractApi.getResolutionOptions({
        sourceWidth: hasRealVideo ? video.videoWidth : null,
        sourceHeight: hasRealVideo ? video.videoHeight : null
      });
      const byId = new Map(options.map(o => [o.id, o]));
      Array.from(this.resolutionSelect.options).forEach((opt) => {
        const entry = byId.get(opt.value);
        if (!entry) return;
        opt.disabled = entry.disabled;
        opt.textContent = entry.label;
      });
      const sourceShortSide = hasRealVideo ? Math.min(video.videoWidth, video.videoHeight) : null;
      if (this.resolutionSelect.selectedOptions?.[0]?.disabled) {
        this.resolutionSelect.value = sourceShortSide && sourceShortSide >= 720 ? '720p' : 'original';
      }
      return;
    }

    const sourceShortSide = hasRealVideo ? Math.min(video.videoWidth, video.videoHeight) : null;
    const tierShorts = { '4k': 2160, '1080p': 1080, '720p': 720, '480p': 480, '360p': 360 };
    const origOpt = this.resolutionSelect.querySelector('option[value="original"]');
    if (origOpt) {
      origOpt.textContent = hasRealVideo
        ? `Original (${video.videoWidth}×${video.videoHeight})`
        : 'Original Quality';
    }
    Array.from(this.resolutionSelect.options).forEach((opt) => {
      const targetShort = tierShorts[opt.value];
      if (!targetShort) return;
      const baseLabels = {
        '4k': '4K Ultra HD',
        '1080p': '1080p Full HD',
        '720p': '720p HD',
        '480p': '480p',
        '360p': '360p'
      };
      const aboveSource = Boolean(sourceShortSide && targetShort > sourceShortSide + 24);
      opt.disabled = aboveSource;
      opt.textContent = aboveSource ? `${baseLabels[opt.value]} (Exceeds Source)` : baseLabels[opt.value];
    });
    if (this.resolutionSelect.selectedOptions?.[0]?.disabled) {
      this.resolutionSelect.value = sourceShortSide && sourceShortSide >= 720 ? '720p' : 'original';
    }
  }

  initEvents() {
    this.closeBtn?.addEventListener('click', () => {
      if (this.isExporting) {
        if (!confirm('Export is currently in progress. Cancel rendering?')) return;
        this.cancelExport();
      }
      this.modal.classList.remove('active');
    });

    this.cancelBtn?.addEventListener('click', () => {
      this.cancelExport();
    });

    document.getElementById('exportProjectBtn')?.addEventListener('click', () => {
      this.refreshFormatUI();
      if (this.downloadBtn) this.downloadBtn.style.display = 'none';
      const driveBtn = document.getElementById('exportSaveToDriveBtn');
      if (driveBtn) driveBtn.style.display = 'none';
      if (this.startConfirmBtn) this.startConfirmBtn.style.display = 'inline-flex';
      if (this.progressBar) this.progressBar.style.width = '0%';
      if (this.statusText) this.statusText.textContent = 'Configure export quality & format, then start rendering.';
      this.modal?.classList.add('active');
    });

    this.startConfirmBtn?.addEventListener('click', () => {
      this.startExport();
    });

    this.startTest5sBtn?.addEventListener('click', () => {
      this.startTestBurnIn5s();
    });
  }

  startTestBurnIn5s() {
    const project = window.appStore?.currentProject;
    const video = document.getElementById('mainVideoPlayer');
    const totalDur = (video && video.src && video.duration) ? video.duration : (project?.duration || 10);
    const playhead = window.editorController ? Number(window.editorController.currentTime || 0) : 0;
    const startTimeSec = Math.max(0, Math.min(Math.max(0, totalDur - 0.5), playhead));
    return this.startExport({ testDurationSec: 5.0, startTimeSec });
  }

  cancelExport() {
    this.isExporting = false;
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try { this.mediaRecorder.stop(); } catch (e) {}
    }
    const video = document.getElementById('mainVideoPlayer');
    if (video) video.pause();
    if (this.statusText) this.statusText.textContent = 'Export cancelled.';
    if (this.modal) this.modal.classList.remove('active');
  }

  async startExport(options = {}) {
    const project = window.appStore.currentProject;
    const video = document.getElementById('mainVideoPlayer');

    if (!project) {
      window.showToast('No active project to export', 'error');
      return;
    }

    const isTestClip = Number(options.testDurationSec) > 0;
    const hasRealVideo = Boolean(video && video.src);

    this.modal?.classList.add('active');
    if (this.downloadBtn) this.downloadBtn.style.display = 'none';
    if (this.cancelBtn) this.cancelBtn.style.display = 'inline-flex';
    if (this.progressBar) this.progressBar.style.width = '0%';
    if (this.statusText) {
      this.statusText.textContent = isTestClip
        ? 'Preparing 5-second burned-in test clip...'
        : (hasRealVideo ? 'Initializing rendering pipeline and audio destination...' : 'Rendering animated studio canvas reel...');
    }
    this.isExporting = true;
    this.recordedChunks = [];

    // Clean up any old download URL
    if (this.exportUrl) {
      URL.revokeObjectURL(this.exportUrl);
      this.exportUrl = null;
    }

    // Determine dimensions & FPS using the shared source-aware export contract
    const resPreset = this.resolutionSelect ? this.resolutionSelect.value : '720p';
    const contractApi = getExportContractApi();
    const resolvedDims = contractApi && typeof contractApi.resolveExportResolution === 'function'
      ? contractApi.resolveExportResolution({
          sourceWidth: hasRealVideo ? video.videoWidth : null,
          sourceHeight: hasRealVideo ? video.videoHeight : null,
          aspectRatio: project.aspectRatio || '9:16',
          customWidth: project.customWidth,
          customHeight: project.customHeight,
          requestedTier: resPreset,
          clips: project.clips
        })
      : { width: 720, height: 1280 };

    const width = resolvedDims.width;
    const height = resolvedDims.height;
    const fps = contractApi && typeof contractApi.resolveExportFps === 'function'
      ? contractApi.resolveExportFps({
          sourceFps: project.sourceFps || project.fps,
          requestedFps: this.fpsSelect?.value
        }).fps
      : ([24, 25, 30, 50, 60].includes(Number(this.fpsSelect?.value)) ? Number(this.fpsSelect.value) : 30);

    const qualityProfile = options.qualityProfile || this.qualityProfileSelect?.value || 'recommended';
    const sizeEstimate = contractApi && typeof contractApi.estimateExportFileSize === 'function'
      ? contractApi.estimateExportFileSize({
          width,
          height,
          fps,
          durationSec: project.duration || 12,
          qualityProfile,
          includeAudio: hasRealVideo
        })
      : null;
    const bitrateByShortSide = sizeEstimate ? sizeEstimate.videoBitrate : 4_500_000;
    if (this.startConfirmBtn) this.startConfirmBtn.style.display = 'none';
    if (this.startTest5sBtn) this.startTest5sBtn.style.display = 'none';

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { alpha: false });

    // Stream capture
    const canvasStream = canvas.captureStream(fps);
    const combinedTracks = [...canvasStream.getVideoTracks()];

    // Capture original audio from video element if present (cached to prevent InvalidStateError on repeated exports)
    if (hasRealVideo) {
      try {
        if (!video._exportAudioNode) {
          const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          const sourceNode = audioCtx.createMediaElementSource(video);
          const destNode = audioCtx.createMediaStreamDestination();
          sourceNode.connect(destNode);
          sourceNode.connect(audioCtx.destination);
          video._exportAudioNode = { audioCtx, sourceNode, destNode };
        }
        if (video._exportAudioNode.audioCtx.state === 'suspended') {
          await video._exportAudioNode.audioCtx.resume();
        }
        const audioTrack = video._exportAudioNode.destNode.stream.getAudioTracks()[0];
        if (audioTrack) {
          combinedTracks.push(audioTrack);
        }
      } catch (audioErr) {
        console.warn('Audio node capture notice, attempting fallback capture:', audioErr);
        if (video.captureStream) {
          const directTrack = video.captureStream().getAudioTracks()[0];
          if (directTrack) combinedTracks.push(directTrack);
        }
      }
    }

    const outputStream = new MediaStream(combinedTracks);

    const supported = getSupportedExportFormats();
    const mp4Support = supported.find(s => s.container === 'mp4');
    if (!mp4Support) {
      const msg = 'MP4 video export is not supported in this browser. Please use a recent Chrome, Edge, or Safari browser.';
      if (this.statusText) this.statusText.textContent = msg;
      if (typeof window.showToast === 'function') window.showToast(msg, 'error');
      this.isExporting = false;
      if (this.startConfirmBtn) this.startConfirmBtn.style.display = 'inline-flex';
      if (this.startTest5sBtn) this.startTest5sBtn.style.display = 'inline-flex';
      return;
    }
    const selectedMime = mp4Support.mime;

    try {
      this.mediaRecorder = new MediaRecorder(outputStream, {
        mimeType: selectedMime,
        videoBitsPerSecond: bitrateByShortSide
      });
    } catch (e) {
      this.statusText.textContent = `MediaRecorder error: ${e.message}`;
      this.isExporting = false;
      return;
    }

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.recordedChunks.push(e.data);
      }
    };

    this.mediaRecorder.onstop = () => {
      if (!this.isExporting) return;
      this.isExporting = false;

      const blob = new Blob(this.recordedChunks, { type: selectedMime });
      this.exportUrl = URL.createObjectURL(blob);
      const sizeMB = (blob.size / (1024 * 1024)).toFixed(2);
      const fileExt = selectedMime.includes('mp4') ? 'mp4' : 'webm';
      const cleanTitle = (project.title || 'captioned_video').replace(/[^a-zA-Z0-9_-]/g, '_');
      this.lastExportBlob = blob;
      this.lastExportMime = selectedMime;
      this.lastExportFileName = isTestClip ? `${cleanTitle}_test5s.${fileExt}` : `${cleanTitle}.${fileExt}`;

      if (this.progressBar) this.progressBar.style.width = '100%';
      if (this.downloadBtn) this.downloadBtn.style.display = 'inline-flex';
      const driveBtn = document.getElementById('exportSaveToDriveBtn');
      if (driveBtn) driveBtn.style.display = 'inline-flex';
      if (this.cancelBtn) this.cancelBtn.style.display = 'none';
      if (this.startConfirmBtn) this.startConfirmBtn.style.display = 'inline-flex';
      if (this.startTest5sBtn) this.startTest5sBtn.style.display = 'inline-flex';

      if (this.statusText) {
        this.statusText.textContent = isTestClip
          ? `5s Test Burn-in Finished (${fileExt.toUpperCase()}, ${width}x${height}, ${sizeMB} MB).`
          : `Export Finished (${fileExt.toUpperCase()}, ${width}x${height}, ${sizeMB} MB).`;
      }
      recordExportHistory({
        id: `exp_${Date.now()}`,
        projectId: project.id,
        title: (project.title || 'captioned_video') + (isTestClip ? '_test5s' : ''),
        format: fileExt,
        resolution: `${width}x${height}`,
        sizeMB,
        isTestClip,
        createdAt: new Date().toISOString()
      });
      if (this.downloadBtn) {
        this.downloadBtn.textContent = isTestClip
          ? `⬇ Download Test Clip (.${fileExt.toUpperCase()}, ${sizeMB} MB)`
          : `⬇ Download .${fileExt.toUpperCase()} (${sizeMB} MB)`;
        this.downloadBtn.onclick = () => {
          const a = document.createElement('a');
          a.href = this.exportUrl;
          a.download = this.lastExportFileName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          window.showToast(isTestClip ? 'Downloaded 5s test burn-in clip! 🔥' : 'Downloaded finished captioned video! 🎉');
        };
      }
    };

    // Check watermark preference
    const showWatermark = this.watermarkToggle ? this.watermarkToggle.checked : true;

    // Ensure Person Masking model is loaded ONLY if enabled on this project (with clean video ref)
    if (hasRealVideo && project.personMaskEnabled && window.personMaskEngine) {
      if (this.statusText) this.statusText.textContent = 'Preparing AI Subject Mask for export...';
      await window.personMaskEngine.ensureLoaded(null, video);
    }

    const totalDuration = hasRealVideo ? (video.duration || project.duration || 12) : (project.duration || 12);
    const clipStart = isTestClip
      ? Math.max(0, Math.min(Math.max(0, totalDuration - 0.25), Number(options.startTimeSec) || 0))
      : 0;
    const clipEnd = isTestClip
      ? Math.min(totalDuration, clipStart + Number(options.testDurationSec))
      : totalDuration;
    const clipSpan = Math.max(0.25, clipEnd - clipStart);

    if (hasRealVideo) {
      await new Promise((resolve) => {
        if (Math.abs((video.currentTime || 0) - clipStart) < 0.05) {
          resolve();
          return;
        }
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        video.addEventListener('seeked', done, { once: true });
        video.currentTime = clipStart;
        setTimeout(done, 500);
      });
    }

    // Start Recording after seek completes
    this.mediaRecorder.start(250);
    const startExportTime = performance.now();

    if (hasRealVideo) {
      try {
        await video.play();
      } catch (playErr) {
        if (this.statusText) this.statusText.textContent = `Playback error: ${playErr.message}`;
        this.cancelExport();
        return;
      }
    }

    // Multi-layer frame render loop
    const renderFrame = () => {
      if (!this.isExporting) return;

      const curTime = hasRealVideo
        ? video.currentTime
        : clipStart + ((performance.now() - startExportTime) / 1000);

      // 1. Draw video frame (or sleek studio backdrop)
      this.drawVideoToCanvas(ctx, video, width, height);

      // 2. Collect ALL active captions and text overlays visible at curTime
      const renderLayers = getActiveRenderLayers(project, curTime);

      // 3. Draw layers configured behind speaker. Face avoidance is transient:
      // it does not rewrite saved caption coordinates and uses the same helper
      // as Studio V2 preview.
      const canMaskPerson = Boolean(hasRealVideo && project.personMaskEnabled && window.personMaskEngine && window.personMaskEngine.isReady(video));
      const sourceFaceBox = canMaskPerson ? window.personMaskEngine.detectFace(video) : null;
      const videoPlacement = hasRealVideo
        ? this.computeVideoPlacement(video.videoWidth || width, video.videoHeight || height, width, height)
        : null;
      const faceBoxForCanvas = sourceFaceBox && videoPlacement ? {
        x: (videoPlacement.dx + sourceFaceBox.x * videoPlacement.dWidth) / width,
        y: (videoPlacement.dy + sourceFaceBox.y * videoPlacement.dHeight) / height,
        width: sourceFaceBox.width * videoPlacement.dWidth / width,
        height: sourceFaceBox.height * videoPlacement.dHeight / height
      } : null;
      renderLayers.behind.forEach((entry) => {
        let renderEntry = entry;
        if (faceBoxForCanvas && window.personMaskEngine?.resolveFaceSafeY) {
          const safe = window.personMaskEngine.resolveFaceSafeY(entry.item, faceBoxForCanvas, width, height);
          if (safe.adjusted) renderEntry = { ...entry, item: { ...entry.item, y: safe.y } };
        }
        this.renderLayerToCanvas(ctx, renderEntry, curTime, project.scriptMode, width, height);
      });

      // 4. Draw person cutout over behind layers with soft silhouette contact shadow if Subject Masking is active
      if (canMaskPerson) {
        const vw = video.videoWidth || width;
        const vh = video.videoHeight || height;
        const fgCanvas = window.personMaskEngine.extractForeground(video, vw, vh, true);
        if (fgCanvas) {
          const { dx, dy, dWidth, dHeight } = videoPlacement || this.computeVideoPlacement(vw, vh, width, height);
          ctx.save();
          ctx.shadowColor = 'rgba(0, 0, 0, 0.48)';
          ctx.shadowBlur = Math.round(16 * (width / 720));
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = Math.round(4 * (width / 720));
          ctx.drawImage(fgCanvas, dx, dy, dWidth, dHeight);
          ctx.restore();
        }
      }

      // 5. Draw all front captions & independent text overlays in track/z-order
      renderLayers.front.forEach((entry) => {
        this.renderLayerToCanvas(ctx, entry, curTime, project.scriptMode, width, height);
      });

      // 6. Optional Watermark
      if (showWatermark) {
        this.renderWatermark(ctx, width, height);
      }

      // Update progress relative to exported span
      const elapsed = Math.max(0, curTime - clipStart);
      const percent = Math.min(99, Math.round((elapsed / clipSpan) * 100));
      if (this.progressBar) this.progressBar.style.width = `${percent}%`;
      if (this.statusText) {
        this.statusText.textContent = isTestClip
          ? `Burning 5s test frame at ${curTime.toFixed(1)}s / ${clipEnd.toFixed(1)}s (${percent}%)...`
          : `Rendering frame at ${curTime.toFixed(1)}s / ${totalDuration.toFixed(1)}s (${percent}%)...`;
      }

      const shouldContinue = hasRealVideo
        ? (!video.ended && curTime < clipEnd && this.isExporting)
        : (curTime < clipEnd && this.isExporting);

      if (shouldContinue) {
        requestAnimationFrame(renderFrame);
      } else {
        if (hasRealVideo) video.pause();
        setTimeout(() => {
          if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
            this.mediaRecorder.stop();
          }
        }, 300);
      }
    };

    requestAnimationFrame(renderFrame);
  }

  renderLayerToCanvas(ctx, entry, curTime, scriptMode, canvasWidth, canvasHeight) {
    if (!entry || !entry.item) return;
    if (entry.itemType === 'text') {
      this.renderCaptionToCanvas(ctx, entry.item, curTime, 'original', canvasWidth, canvasHeight, { isTextLayer: true });
    } else {
      this.renderCaptionToCanvas(ctx, entry.item, curTime, scriptMode, canvasWidth, canvasHeight, { isTextLayer: false });
    }
  }

  computeVideoPlacement(vWidth, vHeight, canvasWidth, canvasHeight) {
    const canvasRatio = canvasWidth / canvasHeight;
    const videoRatio = vWidth / vHeight;
    let dWidth = canvasWidth;
    let dHeight = canvasHeight;
    let dx = 0;
    let dy = 0;

    if (videoRatio > canvasRatio) {
      dHeight = canvasHeight;
      dWidth = dHeight * videoRatio;
      dx = (canvasWidth - dWidth) / 2;
    } else {
      dWidth = canvasWidth;
      dHeight = dWidth / videoRatio;
      dy = (canvasHeight - dHeight) / 2;
    }
    return { dx, dy, dWidth, dHeight };
  }

  drawVideoToCanvas(ctx, video, canvasWidth, canvasHeight) {
    if (!video || !video.src || !video.videoWidth || !video.videoHeight) {
      const grad = ctx.createRadialGradient(canvasWidth / 2, canvasHeight * 0.35, 10, canvasWidth / 2, canvasHeight * 0.35, canvasHeight);
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(0.65, '#0d1117');
      grad.addColorStop(1, '#05070d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvasWidth, canvasHeight);
      return;
    }

    const vWidth = video.videoWidth || canvasWidth;
    const vHeight = video.videoHeight || canvasHeight;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const { dx, dy, dWidth, dHeight } = this.computeVideoPlacement(vWidth, vHeight, canvasWidth, canvasHeight);
    ctx.drawImage(video, dx, dy, dWidth, dHeight);
  }

  renderCaptionToCanvas(ctx, caption, curTime, scriptMode, canvasWidth, canvasHeight, options = {}) {
    const isTextLayer = Boolean(options.isTextLayer || caption.layerType === 'text');
    const templateId = !isTextLayer && typeof window !== 'undefined' && window.templateManager
      ? window.templateManager.resolveTemplateId(caption)
      : (caption.templateId || 'clean_default');
    const isPremium = !isTextLayer && [
      'gana_editorial_italic',
      'gana_cinematic_kinetic',
      'gana_mask_rise',
      'gana_command_bar',
      'gana_metric_counter'
    ].includes(templateId);

    if (isPremium) {
      this.renderPremiumTemplateToCanvas(ctx, caption, templateId, curTime, scriptMode, canvasWidth, canvasHeight);
      return;
    }

    let displayText = !isTextLayer && typeof window !== 'undefined' && window.transliterationEngine
      ? window.transliterationEngine.getCaptionText(caption, scriptMode)
      : (caption.text || '');

    if (!displayText.trim()) return;

    if (caption.textTransform === 'uppercase') {
      displayText = displayText.toUpperCase();
    } else if (caption.textTransform === 'lowercase') {
      displayText = displayText.toLowerCase();
    }

    // Scale font proportionally to short-edge 720px reference so 16:9 / 1:1 / 4:5 / 9:16 match 1:1 without oversizing
    const scaleFactor = Math.min(canvasWidth, canvasHeight) / 720;
    let fontSize = Math.round((caption.fontSize || 28) * scaleFactor);
    const fontWeight = caption.fontWeight || '800';
    const fontStyle = caption.fontStyle === 'italic' ? 'italic ' : '';
    const fontFamily = caption.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif";
    const align = caption.textAlign || 'center';

    ctx.save();
    ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${fontFamily}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (caption.letterSpacing && 'letterSpacing' in ctx) {
      ctx.letterSpacing = typeof caption.letterSpacing === 'number' ? `${caption.letterSpacing}em` : caption.letterSpacing;
    }

    // Position coordinates clamped safely inside canvas boundaries
    let posX = Math.min(0.88, Math.max(0.12, caption.x !== undefined ? caption.x / 100 : 0.5)) * canvasWidth;
    let posY = Math.min(0.88, Math.max(0.12, caption.y !== undefined ? caption.y / 100 : (isTextLayer ? 0.28 : 0.76))) * canvasHeight;

    // Kinetic Entrance & Exit motion calculations
    let animOffsetX = 0;
    let animOffsetY = 0;
    let animRotation = (caption.rotation || 0) * (Math.PI / 180);
    let animScale = (caption.scale || 1.0);
    let animAlpha = 1.0;

    const kineticEntDur = (caption.animation === 'display_callout' || caption.animation === 'oversized_pop') ? 0.24
      : (caption.animation === 'pop_entrance' || caption.animation === 'pop_scale' || caption.animation === 'creator_pop_blur_out') ? 0.22
      : (caption.animation === 'horizontal_reveal' || caption.animation === 'slide_blur' || caption.animation === 'wipe_reveal' || caption.animation === 'violet_type_script_sweep') ? 0.24
      : (caption.animation === 'slide_up' || caption.animation === 'gradient_reveal' || caption.animation === 'vertical_scroll_push') ? 0.24
      : (caption.animation === 'blur_focus_script_bloom' || caption.animation === 'noir_gold_deblur_sparkle' || caption.animation === 'blur_zoom_cobalt_bloom') ? 0.28
      : (caption.animation === 'rapid_word_drop' || caption.animation === 'hard_impact_slam') ? 0.19
      : (caption.animation === 'soft_fade' || caption.animation === 'fade_up') ? 0.20
      : 0.45;
    const entDur = kineticEntDur;
    const timeSinceStart = curTime - caption.start;
    if (timeSinceStart >= 0 && timeSinceStart < entDur && caption.animation) {
      const p = Math.max(0, Math.min(1, timeSinceStart / entDur));
      const easeOutCubic = 1 - Math.pow(1 - p, 3);
      const easeOvershoot = 1 + 2.70158 * Math.pow(p - 1, 3) + 1.70158 * Math.pow(p - 1, 2);

      if (caption.animation === 'pop_entrance' || caption.animation === 'pop_scale') {
        const sPop = p < 0.65
          ? 0.84 + (0.24 * (p / 0.65))
          : 1.08 - (0.08 * ((p - 0.65) / 0.35));
        animScale *= sPop;
        animAlpha = Math.min(1, p * 3.0);
      } else if (caption.animation === 'display_callout' || caption.animation === 'oversized_pop') {
        const sCal = p < 0.62
          ? 0.76 + (0.34 * (p / 0.62))
          : 1.10 - (0.10 * ((p - 0.62) / 0.38));
        animScale *= sCal;
        animAlpha = Math.min(1, p * 3.0);
      } else if (caption.animation === 'horizontal_reveal' || caption.animation === 'slide_blur' || caption.animation === 'wipe_reveal') {
        animOffsetX = -(1 - easeOutCubic) * 44 * scaleFactor;
        animAlpha = Math.min(1, p * 2.5);
      } else if (caption.animation === 'slide_up' || caption.animation === 'gradient_reveal') {
        animOffsetY = (1 - easeOutCubic) * 26 * scaleFactor;
        animAlpha = Math.min(1, p * 2.5);
      } else if (caption.animation === 'soft_fade' || caption.animation === 'fade_up') {
        animOffsetY = (1 - easeOutCubic) * 8 * scaleFactor;
        animAlpha = easeOutCubic;
      } else if (caption.animation === 'blur_focus_script_bloom' || caption.animation === 'noir_gold_deblur_sparkle') {
        animScale *= (0.90 + (0.10 * easeOutCubic));
        animOffsetY = (1 - easeOutCubic) * 5 * scaleFactor;
        animAlpha = 0.15 + (0.85 * easeOutCubic);
        if ('filter' in ctx && p < 0.95) ctx.filter = `blur(${((1 - easeOutCubic) * 6 * scaleFactor).toFixed(1)}px)`;
      } else if (caption.animation === 'creator_pop_blur_out') {
        const sCre = p < 0.68 ? 0.88 + (0.18 * (p / 0.68)) : 1.06 - (0.06 * ((p - 0.68) / 0.32));
        animScale *= sCre;
        animOffsetY = (1 - easeOutCubic) * 6 * scaleFactor;
        animAlpha = Math.min(1, p * 2.6);
      } else if (caption.animation === 'rapid_word_drop') {
        animOffsetY = -(1 - easeOutCubic) * 10 * scaleFactor;
        animAlpha = easeOutCubic;
      } else if (caption.animation === 'vertical_scroll_push') {
        animOffsetY = (1 - easeOutCubic) * 18 * scaleFactor;
        animScale *= (0.94 + (0.06 * easeOutCubic));
        animAlpha = easeOutCubic;
      } else if (caption.animation === 'blur_zoom_cobalt_bloom' || caption.animation === 'hard_impact_slam') {
        animScale *= (1.20 - (0.20 * easeOutCubic));
        animAlpha = 0.2 + (0.8 * easeOutCubic);
        if (caption.animation === 'blur_zoom_cobalt_bloom' && 'filter' in ctx && p < 0.95) {
          ctx.filter = `blur(${((1 - easeOutCubic) * 4 * scaleFactor).toFixed(1)}px)`;
        }
      } else if (caption.animation === 'violet_type_script_sweep') {
        animOffsetX = -(1 - easeOutCubic) * 28 * scaleFactor;
        animAlpha = 0.35 + (0.65 * easeOutCubic);
      } else if (caption.animation === 'ovpsr') {
        animOffsetY = (1 - easeOutCubic) * 55 * scaleFactor;
        animRotation += (1 - easeOutCubic) * -10 * (Math.PI / 180);
        animScale *= (0.85 + (0.15 * easeOvershoot));
        animAlpha = Math.min(1, p * 2.2);
      } else if (caption.animation === 'ovps') {
        animOffsetY = (1 - easeOutCubic) * 55 * scaleFactor;
        animScale *= (0.85 + (0.15 * easeOvershoot));
        animAlpha = Math.min(1, p * 2.2);
      } else if (caption.animation === 'posrot') {
        animOffsetY = (1 - easeOutCubic) * 35 * scaleFactor;
        animRotation += (1 - easeOutCubic) * -8 * (Math.PI / 180);
        animAlpha = Math.min(1, p * 2.0);
      } else if (caption.animation === 'posscale') {
        animOffsetY = (1 - easeOutCubic) * 40 * scaleFactor;
        animScale *= (0.90 + (0.10 * easeOutCubic));
        animAlpha = Math.min(1, p * 2.0);
      } else if (caption.animation === 'pop') {
        animScale *= (0.6 + (0.4 * easeOvershoot));
        animAlpha = Math.min(1, p * 2.5);
      } else if (caption.animation === 'fade') {
        animAlpha = easeOutCubic;
      }
    }

    // Exit Transition
    const exitDur = caption.exitAnimation === 'soft_fade' ? 0.15 : 0.30;
    const timeUntilEnd = caption.end - curTime;
    if (timeUntilEnd >= 0 && timeUntilEnd < exitDur && caption.exitAnimation) {
      const pExit = Math.max(0, Math.min(1, timeUntilEnd / exitDur));
      animAlpha *= pExit;
      if (caption.exitAnimation === 'soft_fade') {
        animScale *= (0.96 + (0.04 * pExit));
      } else if (caption.exitAnimation === 'blurfade' && 'filter' in ctx) {
        const blurPx = ((1 - pExit) * 14 * scaleFactor).toFixed(1);
        ctx.filter = `blur(${blurPx}px)`;
      } else if (caption.exitAnimation === 'scaledown') {
        animScale *= (0.7 + (0.3 * pExit));
      } else if (caption.exitAnimation === 'pos') {
        animOffsetY -= (1 - pExit) * 40 * scaleFactor;
      }
    }

    const rawOpacity = caption.opacity !== undefined ? Number(caption.opacity) : 1;
    const normOpacity = rawOpacity > 1 ? Math.min(1, rawOpacity / 100) : Math.max(0, Math.min(1, rawOpacity));
    ctx.globalAlpha = animAlpha * normOpacity;
    ctx.translate(posX + animOffsetX, posY + animOffsetY);
    if (animRotation !== 0) ctx.rotate(animRotation);
    if (animScale !== 1.0) ctx.scale(animScale, animScale);
    ctx.translate(-posX, -posY);

    // Word wrapping respecting maxWidthPct (never squishing horizontally)
    const widthPct = caption.templateId === 'KINETIC_DUAL_LAYER_REFERENCE_V1'
      ? 86
      : Math.max(25, Math.min(98, Number(caption.maxWidthPct) || 85));
    const maxTextWidth = canvasWidth * (widthPct / 100);
    const words = displayText.split(/\s+/).filter(Boolean);
    let lines = [];

    if (caption.templateId === 'KINETIC_DUAL_LAYER_REFERENCE_V1' &&
        (caption.kineticRole === 'emphasis' || caption.kineticRole === 'callout') &&
        typeof window !== 'undefined' && window.KineticDualLayer?.fitTextToMaxWidth) {
      const fitted = window.KineticDualLayer.fitTextToMaxWidth(ctx, displayText, {
        preferredFontSize: fontSize,
        maxWidthPx: maxTextWidth,
        maxLines: 2,
        minFontSize: Math.round(18 * scaleFactor),
        fontWeight,
        fontStyle: caption.fontStyle || 'normal',
        fontFamily
      });
      lines = fitted.lines.length > 0 ? fitted.lines : [displayText];
      fontSize = fitted.fontSize;
      ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${fontFamily}`;
    } else {
      const wrapLinesAtFont = (sz) => {
        ctx.font = `${fontStyle}${fontWeight} ${sz}px ${fontFamily}`;
        const wrapped = [];
        let currentLine = words[0] || '';
        for (let i = 1; i < words.length; i++) {
          const testLine = currentLine + ' ' + words[i];
          if (ctx.measureText(testLine).width > maxTextWidth) {
            if (currentLine) wrapped.push(currentLine);
            currentLine = words[i];
          } else {
            currentLine = testLine;
          }
        }
        if (currentLine) wrapped.push(currentLine);
        return wrapped;
      };
      lines = wrapLinesAtFont(fontSize);
      // Auto-fit shrink if any long word or tall caption exceeds canvas frame width/height
      const minExportPx = Math.max(12, Math.round(14 * scaleFactor));
      for (let guard = 0; guard < 12; guard++) {
        ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${fontFamily}`;
        const widest = lines.reduce((m, l) => Math.max(m, ctx.measureText(l).width), 0);
        const tall = lines.length * fontSize * (Number(caption.lineHeight) || 1.25);
        if ((widest <= maxTextWidth && tall <= canvasHeight * 0.42) || fontSize <= minExportPx) break;
        fontSize = Math.max(minExportPx, Math.floor(fontSize * 0.88));
        lines = wrapLinesAtFont(fontSize);
      }
      ctx.font = `${fontStyle}${fontWeight} ${fontSize}px ${fontFamily}`;
    }

    const lineHeight = fontSize * (Number(caption.lineHeight) || 1.3);
    const totalBlockHeight = lines.length * lineHeight;
    let measuredMaxLine = 0;
    lines.forEach(l => {
      const w = ctx.measureText(l).width;
      if (w > measuredMaxLine) measuredMaxLine = w;
    });
    const safePadX = (caption.hasBubble ? (caption.bubblePadX || 16) : 10) * scaleFactor;
    const edgeMarginX = Math.max(14 * scaleFactor, canvasWidth * 0.035);
    const edgeMarginY = Math.max(16 * scaleFactor, canvasHeight * 0.035);
    const halfBlockW = (measuredMaxLine / 2) + safePadX;
    const fullBlockW = measuredMaxLine + (safePadX * 2);
    const halfBlockH = (totalBlockHeight / 2) + (10 * scaleFactor);
    if (align === 'left') {
      posX = Math.max(edgeMarginX + safePadX, Math.min(canvasWidth - fullBlockW - edgeMarginX, posX));
    } else if (align === 'right') {
      posX = Math.max(fullBlockW + edgeMarginX, Math.min(canvasWidth - edgeMarginX - safePadX, posX));
    } else {
      posX = Math.max(halfBlockW + edgeMarginX, Math.min(canvasWidth - halfBlockW - edgeMarginX, posX));
    }
    const kickerReserve = (caption.kickerText && String(caption.kickerText).trim()) ? (fontSize * 0.42) : 0;
    posY = Math.max(halfBlockH + edgeMarginY + kickerReserve, Math.min(canvasHeight - halfBlockH - edgeMarginY, posY));
    const startY = posY - (totalBlockHeight / 2) + (lineHeight / 2);

    // Optional Kinetic Motion Streak underlay on Canvas (matches DOM streak 1:1)
    if (caption.hasMotionStreak) {
      ctx.save();
      const streakW = Math.min(canvasWidth * 0.94, Math.max(canvasWidth * 0.55, maxTextWidth * 1.05));
      const streakH = Math.max(14 * scaleFactor, fontSize * 0.42);
      const streakGrad = ctx.createLinearGradient(posX - streakW / 2, posY, posX + streakW / 2, posY);
      const hex = caption.color || '#F06543';
      streakGrad.addColorStop(0, 'rgba(0,0,0,0)');
      streakGrad.addColorStop(0.5, hex.startsWith('#') && hex.length === 7
        ? `rgba(${parseInt(hex.slice(1,3),16)},${parseInt(hex.slice(3,5),16)},${parseInt(hex.slice(5,7),16)},0.48)`
        : 'rgba(240,101,67,0.48)');
      streakGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = streakGrad;
      ctx.fillRect(posX - streakW / 2, posY - streakH / 2, streakW, streakH);
      ctx.restore();
    }

    // Optional Callout Kicker above display text (e.g. PROPERTY / HOME)
    if (caption.kickerText && String(caption.kickerText).trim()) {
      ctx.save();
      const kSize = Math.max(11 * scaleFactor, Math.round(fontSize * 0.28));
      ctx.font = `700 ${kSize}px 'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif`;
      ctx.fillStyle = 'rgba(242, 240, 240, 0.92)';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 8 * scaleFactor;
      ctx.fillText(String(caption.kickerText).trim().toUpperCase(), posX, startY - (lineHeight * 0.62) - (kSize * 0.45));
      ctx.restore();
    }

    // Draw background bubble if enabled
    if (caption.hasBubble && caption.bubbleColor && caption.bubbleColor !== 'transparent') {
      let maxLineWidth = 0;
      lines.forEach(l => {
        const w = ctx.measureText(l).width;
        if (w > maxLineWidth) maxLineWidth = w;
      });

      const padX = (caption.bubblePadX !== undefined ? caption.bubblePadX : 16) * scaleFactor;
      const padY = (caption.bubblePadY !== undefined ? caption.bubblePadY : 8) * scaleFactor;
      const bWidth = maxLineWidth + (padX * 2);
      const bHeight = totalBlockHeight + (padY * 2);
      const bX = align === 'left' ? posX - padX : (align === 'right' ? posX - bWidth + padX : posX - (bWidth / 2));
      const bY = posY - (bHeight / 2);
      const bRadius = (caption.bubbleRadius !== undefined ? caption.bubbleRadius : 12) * scaleFactor;
      const bOpacity = caption.bubbleOpacity !== undefined ? Number(caption.bubbleOpacity) : 0.85;

      let fillColor = caption.bubbleColor;
      if (fillColor.startsWith('#') && fillColor.length === 7) {
        const r = parseInt(fillColor.slice(1, 3), 16);
        const g = parseInt(fillColor.slice(3, 5), 16);
        const b = parseInt(fillColor.slice(5, 7), 16);
        fillColor = `rgba(${r},${g},${b},${bOpacity})`;
      }

      ctx.fillStyle = fillColor;
      this.drawRoundedRect(ctx, bX, bY, bWidth, bHeight, bRadius);
      ctx.fill();

      // Frosted Liquid Glass specular border & top highlight rim
      if (Number(caption.glassBlur || 0) > 0 || caption.glassBorder) {
        ctx.save();
        ctx.strokeStyle = caption.glassBorder || 'rgba(255,255,255,0.36)';
        ctx.lineWidth = Math.max(1, 1.25 * scaleFactor);
        this.drawRoundedRect(ctx, bX, bY, bWidth, bHeight, bRadius);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Render Text Lines
    let wordIdxCounter = 0;
    const isTranslatedMode = (scriptMode === 'english' && caption.textEnglish) || (scriptMode === 'telugu' && caption.textTelugu);
    const totalDisplayWords = words.length;
    const exportDur = Math.max(0.1, (caption.end || 0) - (caption.start || 0));
    const exportPerWord = totalDisplayWords > 0 ? exportDur / totalDisplayWords : exportDur;
    const exportWords = (isTranslatedMode || !caption.words || caption.words.length !== totalDisplayWords)
      ? words.map((w, i) => ({
          text: w,
          start: (caption.start || 0) + (i * exportPerWord),
          end: (caption.start || 0) + ((i + 1) * exportPerWord)
        }))
      : caption.words;

    const suppressKineticWordTiming = Boolean(
      caption.kineticRole === 'supporting' ||
      caption.animation === 'soft_fade' ||
      caption.templateId === 'KINETIC_DUAL_LAYER_REFERENCE_V1'
    );
    const hasWordTiming = !isTextLayer && !suppressKineticWordTiming && exportWords.length > 0 && caption.animation !== 'none' &&
      (['karaoke', 'pop', 'bounce', 'word_spring', 'word_pill_slide', 'word_blur_reveal', 'word_underline_sweep'].includes(caption.animation) || Boolean(caption.highlightColor) || Boolean(caption.highlightStyle));
    const outlineActive = caption.hasOutline !== false && Number(caption.strokeWidth || 0) > 0 && caption.strokeColor && caption.strokeColor !== 'transparent';
    const shadowActive = caption.hasShadow !== false && Number(caption.shadowBlur || 0) > 0;
    const glowActive = Boolean(caption.hasGlow && Number(caption.glowBlur || 0) > 0);

    lines.forEach((line, lineIdx) => {
      const lineY = startY + (lineIdx * lineHeight);

      // Independent Glow Pass (underlay aura before drop shadow & fill)
      if (glowActive) {
        ctx.save();
        ctx.shadowColor = caption.glowColor || '#06e2d8';
        ctx.shadowBlur = Number(caption.glowBlur || 16) * scaleFactor;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = caption.glowColor || '#06e2d8';
        ctx.fillText(line, posX, lineY);
        ctx.restore();
      }

      // Drop Shadow
      if (shadowActive) {
        ctx.shadowColor = caption.shadowColor || 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = caption.shadowBlur * scaleFactor;
        ctx.shadowOffsetX = (caption.shadowX || 0) * scaleFactor;
        ctx.shadowOffsetY = (caption.shadowY !== undefined ? caption.shadowY : 2) * scaleFactor;
      } else {
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
      }

      if (hasWordTiming) {
        const lineWords = line.split(' ');
        const spaceWidth = ctx.measureText(' ').width;
        let totalLineWidth = 0;
        const wordWidths = lineWords.map(w => {
          const wWidth = ctx.measureText(w).width;
          totalLineWidth += wWidth;
          return wWidth;
        });
        totalLineWidth += Math.max(0, lineWords.length - 1) * spaceWidth;

        let curX = align === 'left'
          ? posX
          : (align === 'right' ? posX - totalLineWidth : posX - (totalLineWidth / 2));
        const prevAlign = ctx.textAlign;
        ctx.textAlign = 'left';

          const anyLineWordActive = lineWords.some((_, idx) => {
            const wo = exportWords[wordIdxCounter + idx];
            return wo && curTime >= Number(wo.start ?? caption.start ?? 0) && curTime <= Number(wo.end ?? caption.end ?? 0);
          });
          const isExactMultiTier = Boolean(caption.accentFontFamily || (Array.isArray(caption.gradientColors) && caption.gradientColors.length >= 2) || caption.templateId === 'electric_blue_hero');

          lineWords.forEach((word, wIdx) => {
          const wordObj = exportWords[wordIdxCounter];
          wordIdxCounter++;

          const wWidth = wordWidths[wIdx];
          const wStart = Number(wordObj?.start ?? caption.start ?? 0);
          const wEnd = Number(wordObj?.end ?? caption.end ?? 0);
          const isWordActive = (wordObj && curTime >= wStart && curTime <= wEnd) || (isExactMultiTier && !anyLineWordActive && wIdx === lineWords.length - 1);
          const isUpcoming = wordObj && curTime < wStart;
          const wp = isWordActive && wEnd > wStart
            ? Math.max(0, Math.min(1, (curTime - wStart) / (wEnd - wStart)))
            : 0;
          const animMode = caption.animation || 'none';

          ctx.save();

          // Word-by-word blur reveal: soften upcoming unspoken words cleanly
          if (animMode === 'word_blur_reveal' && isUpcoming) {
            ctx.globalAlpha *= 0.34;
            if ('filter' in ctx) ctx.filter = `blur(${(2.8 * scaleFactor).toFixed(1)}px)`;
          }

          // Word-by-word spring bounce pop around active word center
          if (isWordActive && (animMode === 'word_spring' || animMode === 'pop' || animMode === 'bounce')) {
            const springAmp = animMode === 'word_spring' ? 0.22 : 0.14;
            const springScale = 1 + springAmp * Math.sin(Math.min(1, wp * 1.65) * Math.PI);
            const cx = curX + (wWidth / 2);
            const yShift = animMode === 'word_spring' ? (-2 * scaleFactor) : 0;
            ctx.translate(cx, lineY + yShift);
            ctx.scale(springScale, springScale);
            ctx.translate(-cx, -lineY);
          }

          // Sliding capsule / box highlight behind active word
          if (isWordActive && (caption.highlightStyle === 'box' || animMode === 'word_pill_slide')) {
            const pillRadius = animMode === 'word_pill_slide' ? Math.max(6, fontSize * 0.28) : (4 * scaleFactor);
            const padX = (animMode === 'word_pill_slide' ? 7 : 4) * scaleFactor;
            ctx.save();
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.fillStyle = caption.highlightColor || '#ffe600';
            this.drawRoundedRect(ctx, curX - padX, lineY - fontSize * 0.56, wWidth + padX * 2, fontSize * 1.12, pillRadius);
            ctx.fill();
            ctx.restore();
          }

          // Animated underline sweep under active spoken word
          if (isWordActive && animMode === 'word_underline_sweep') {
            const sweepW = Math.max(wWidth * 0.18, wWidth * wp);
            ctx.save();
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.fillStyle = caption.highlightColor || '#ffe600';
            this.drawRoundedRect(ctx, curX, lineY + fontSize * 0.44, sweepW, Math.max(2, 3.5 * scaleFactor), 2 * scaleFactor);
            ctx.fill();
            ctx.restore();
          }

          // Chromatic RGB Split (behind word)
          if (caption.chromaticSplit) {
            const cOff = (Number(caption.chromaticOffset) || 2.5) * scaleFactor;
            ctx.save();
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.fillStyle = caption.chromaticLeftColor || '#00ffea';
            ctx.fillText(word, curX - cOff, lineY);
            ctx.fillStyle = caption.chromaticRightColor || '#ff00c8';
            ctx.fillText(word, curX + cOff, lineY);
            ctx.restore();
          }

          // Stepped 3D Extrusion Underlay (behind word & stroke)
          if (caption.has3D || caption.threeDExtrusion) {
            const depth = Math.max(1, Math.round((caption.threeDDepth || 4) * scaleFactor));
            ctx.save();
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.fillStyle = caption.threeDColor || '#000000';
            for (let d = 1; d <= depth; d++) {
              ctx.fillText(word, curX + d, lineY + d);
            }
            ctx.restore();
          }

          // Stroke
          if (outlineActive) {
            ctx.strokeStyle = caption.strokeColor;
            ctx.lineWidth = caption.strokeWidth * scaleFactor * 2;
            ctx.lineJoin = 'round';
            ctx.strokeText(word, curX, lineY);
          }

          // Fill (highlight active word, with cursive accent font & gradient support)
          if (isWordActive && caption.accentFontFamily) {
            ctx.font = `400 ${Math.round(fontSize * 1.22)}px ${caption.accentFontFamily}`;
          }
          if (isWordActive && Array.isArray(caption.gradientColors) && caption.gradientColors.length >= 2) {
            const wGrad = ctx.createLinearGradient(curX, lineY - fontSize * 0.75, curX + wWidth, lineY + fontSize * 0.25);
            caption.gradientColors.forEach((hex, gIdx) => {
              wGrad.addColorStop(gIdx / (caption.gradientColors.length - 1), hex);
            });
            ctx.fillStyle = wGrad;
          } else if (isWordActive) {
            ctx.fillStyle = (caption.highlightStyle === 'box' || animMode === 'word_pill_slide')
              ? '#090a0e'
              : (caption.highlightColor || '#ffe600');
          } else if (caption.textGradient) {
            const grad = ctx.createLinearGradient(0, lineY - fontSize * 0.8, 0, lineY + fontSize * 0.2);
            if (caption.textGradient.includes('9746C9') || caption.textGradient.includes('F06CF0')) {
              grad.addColorStop(0, '#9746C9');
              grad.addColorStop(1, '#F06CF0');
            } else if (caption.textGradient.includes('1e40af')) {
              grad.addColorStop(0, '#ffffff');
              grad.addColorStop(0.55, '#38bdf8');
              grad.addColorStop(1, '#1e40af');
            } else {
              grad.addColorStop(0, '#ffffff');
              grad.addColorStop(0.45, '#f97316');
              grad.addColorStop(1, '#dc2626');
            }
            ctx.fillStyle = grad;
          } else {
            ctx.fillStyle = caption.color || '#ffffff';
          }
          ctx.fillText(word, curX, lineY);
          ctx.restore();

          curX += wWidth + spaceWidth;
        });

        ctx.textAlign = prevAlign;
      } else {
        // Chromatic RGB Split Underlay
        if (caption.chromaticSplit) {
          const cOff = (Number(caption.chromaticOffset) || 2.5) * scaleFactor;
          ctx.save();
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.fillStyle = caption.chromaticLeftColor || '#00ffea';
          ctx.fillText(line, posX - cOff, lineY);
          ctx.fillStyle = caption.chromaticRightColor || '#ff00c8';
          ctx.fillText(line, posX + cOff, lineY);
          ctx.restore();
        }

        // 3D Comic / Extrusion Depth Underlay
        if (caption.has3D || caption.threeDExtrusion) {
          const depth = Math.max(1, Math.round((caption.threeDDepth || 4) * scaleFactor));
          ctx.save();
          ctx.shadowColor = 'transparent';
          ctx.shadowBlur = 0;
          ctx.fillStyle = caption.threeDColor || '#000000';
          for (let d = 1; d <= depth; d++) {
            ctx.fillText(line, posX + d, lineY + d);
          }
          ctx.restore();
        }

        // Full Line Rendering
        if (outlineActive) {
          ctx.strokeStyle = caption.strokeColor;
          ctx.lineWidth = caption.strokeWidth * scaleFactor * 2;
          ctx.lineJoin = 'round';
          ctx.strokeText(line, posX, lineY);
        }

        if (caption.textGradient) {
          const grad = ctx.createLinearGradient(0, lineY - fontSize * 0.8, 0, lineY + fontSize * 0.2);
          if (caption.textGradient.includes('1e40af')) {
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.55, '#38bdf8');
            grad.addColorStop(1, '#1e40af');
          } else {
            grad.addColorStop(0, '#ffffff');
            grad.addColorStop(0.45, '#f97316');
            grad.addColorStop(1, '#dc2626');
          }
          ctx.fillStyle = grad;
        } else {
          ctx.fillStyle = caption.color || '#ffffff';
        }
        ctx.fillText(line, posX, lineY);
      }
    });

    ctx.restore();
  }

  renderWatermark(ctx, canvasWidth, canvasHeight) {
    ctx.save();
    const scaleFactor = Math.min(canvasWidth, canvasHeight) / 720;
    const padding = 18 * scaleFactor;
    const text = 'Gana Studio ✨';
    const fontSize = Math.round(13 * scaleFactor);

    ctx.font = `700 ${fontSize}px 'Plus Jakarta Sans', sans-serif`;
    const textWidth = ctx.measureText(text).width;
    const boxWidth = textWidth + 24 * scaleFactor;
    const boxHeight = 26 * scaleFactor;

    const x = canvasWidth - boxWidth - padding;
    const y = padding;

    ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
    this.drawRoundedRect(ctx, x, y, boxWidth, boxHeight, 13 * scaleFactor);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + boxWidth / 2, y + boxHeight / 2);
    ctx.restore();
  }

  /**
   * Render the 5 Official Premium Caption Templates on HTML5 Canvas
   */
  renderPremiumTemplateToCanvas(ctx, caption, templateId, curTime, scriptMode, canvasWidth, canvasHeight) {
    if (!caption) return;
    const cqw = Math.min(canvasWidth, canvasHeight) / 100;
    const phrase = window.templateManager.splitCaptionIntoPhrase(caption, scriptMode);
    const isTelugu = phrase.isTelugu;

    // Motion calculations (Entrance & Exit)
    let animAlpha = 1.0;
    let animOffsetY = 0;

    const timeSinceStart = curTime - caption.start;
    const entDur = 0.50;
    if (timeSinceStart >= 0 && timeSinceStart < entDur) {
      const p = Math.max(0, Math.min(1, timeSinceStart / entDur));
      const easeOut = 1 - Math.pow(1 - p, 3);
      animAlpha = easeOut;
      animOffsetY = (1 - easeOut) * 10 * (cqw / 7.2);
    }

    const timeUntilEnd = caption.end - curTime;
    const exitDur = 0.35;
    if (timeUntilEnd >= 0 && timeUntilEnd < exitDur) {
      const pExit = Math.max(0, Math.min(1, timeUntilEnd / exitDur));
      animAlpha *= pExit;
      if ('filter' in ctx) {
        ctx.filter = `blur(${((1 - pExit) * 3).toFixed(1)}px)`;
      }
    }

    ctx.save();
    const rawOpacity = caption.opacity !== undefined ? Number(caption.opacity) : 1;
    const normOpacity = rawOpacity > 1 ? Math.min(1, rawOpacity / 100) : Math.max(0, Math.min(1, rawOpacity));
    ctx.globalAlpha = animAlpha * normOpacity;

    if (templateId === 'gana_editorial_italic') {
      this.renderEditorialItalicToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY);
    } else if (templateId === 'gana_cinematic_kinetic') {
      this.renderCinematicKineticToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY);
    } else if (templateId === 'gana_mask_rise') {
      this.renderMaskRiseToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY);
    } else if (templateId === 'gana_command_bar') {
      this.renderCommandBarToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY);
    } else if (templateId === 'gana_metric_counter') {
      this.renderMetricCounterToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY);
    }

    ctx.restore();
  }

  renderEditorialItalicToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY) {
    const centerX = (caption.x !== undefined ? caption.x / 100 : 0.5) * canvasWidth;
    const centerY = (caption.y !== undefined ? caption.y / 100 : 0.5) * canvasHeight + animOffsetY;
    const gap = 1.0 * cqw;

    const beforeFontSize = 4.8 * cqw;
    const keywordFontSize = isTelugu ? 16 * cqw : 25 * cqw;
    const afterFontSize = 4.8 * cqw;

    const beforeH = phrase.beforeText ? beforeFontSize * 1.3 : 0;
    const kwH = keywordFontSize * 0.95;
    const afterH = phrase.afterText ? afterFontSize * 1.3 : 0;
    const totalH = beforeH + (beforeH ? gap : 0) + kwH + (afterH ? gap : 0);

    let curY = centerY - (totalH / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    // Before Line
    if (phrase.beforeText) {
      ctx.font = `500 ${beforeFontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Inter'"}, sans-serif`;
      ctx.fillStyle = '#f3ede2';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 14 * (cqw / 7.2);
      ctx.shadowOffsetY = 1 * (cqw / 7.2);
      ctx.fillText(phrase.beforeText, centerX, curY);
      curY += beforeH + gap;
    }

    // Keyword
    ctx.font = `${isTelugu ? '800' : 'italic 400'} ${keywordFontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Instrument Serif'"}, ${isTelugu ? 'sans-serif' : 'serif'}`;
    ctx.fillStyle = caption.keywordColor || '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 30 * (cqw / 7.2);
    ctx.shadowOffsetY = 4 * (cqw / 7.2);
    ctx.fillText(phrase.keywordText, centerX, curY);
    curY += kwH + gap;

    // After Line
    if (phrase.afterText) {
      ctx.font = `500 ${afterFontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Inter'"}, sans-serif`;
      ctx.fillStyle = '#f3ede2';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 14 * (cqw / 7.2);
      ctx.shadowOffsetY = 1 * (cqw / 7.2);
      ctx.fillText(phrase.afterText, centerX, curY);
    }
  }

  renderCinematicKineticToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY) {
    const allCaps = (window.appStore.currentProject && window.appStore.currentProject.captions) || [];
    const phraseIndex = allCaps.findIndex(c => c.id === caption.id);
    const cycle = (phraseIndex >= 0 ? phraseIndex : 0) % 4;

    let anchorX = 0.5 * canvasWidth;
    let anchorY = 0.36 * canvasHeight;
    let align = 'center';

    if (cycle === 0) {
      anchorX = 0.5 * canvasWidth;
      anchorY = 0.36 * canvasHeight;
      align = 'center';
    } else if (cycle === 1) {
      anchorX = 7 * cqw;
      anchorY = canvasHeight - (0.20 * canvasHeight);
      align = 'left';
    } else if (cycle === 2) {
      anchorX = canvasWidth - (7 * cqw);
      anchorY = 0.18 * canvasHeight;
      align = 'right';
    } else if (cycle === 3) {
      anchorX = 0.5 * canvasWidth;
      anchorY = 0.46 * canvasHeight;
      align = 'center';
    }

    const beforeFontSize = 5.2 * cqw;
    const keywordFontSize = 15 * cqw;
    const afterFontSize = 5.2 * cqw;
    const gap = 0.8 * cqw;

    const beforeStr = isTelugu ? phrase.beforeText : phrase.beforeText.toLowerCase();
    const kwStr = isTelugu ? phrase.keywordText : phrase.keywordText.toLowerCase();
    const afterStr = isTelugu ? phrase.afterText : phrase.afterText.toLowerCase();

    const beforeH = beforeStr ? beforeFontSize * 1.1 : 0;
    const kwH = keywordFontSize * 1.02;
    const afterH = afterStr ? afterFontSize * 1.1 : 0;
    const totalH = beforeH + (beforeH ? gap : 0) + kwH + (afterH ? gap : 0);

    let curY = (cycle === 1) ? (anchorY - totalH + animOffsetY) : (anchorY - (totalH / 2) + animOffsetY);

    ctx.textAlign = align;
    ctx.textBaseline = 'top';

    // Before Line
    if (beforeStr) {
      ctx.font = `800 ${beforeFontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Poppins'"}, sans-serif`;
      ctx.fillStyle = '#f3ede2';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 12 * (cqw / 7.2);
      ctx.shadowOffsetY = 2 * (cqw / 7.2);
      ctx.fillText(beforeStr, anchorX, curY);
      curY += beforeH + gap;
    }

    // Keyword
    ctx.font = `${isTelugu ? '800' : '900'} ${keywordFontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Poppins'"}, sans-serif`;
    ctx.fillStyle = caption.keywordColor || '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 14 * (cqw / 7.2);
    ctx.shadowOffsetY = 2 * (cqw / 7.2);
    ctx.fillText(kwStr, anchorX, curY);
    curY += kwH + gap;

    // After Line
    if (afterStr) {
      ctx.font = `800 ${afterFontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Poppins'"}, sans-serif`;
      ctx.fillStyle = '#f3ede2';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 12 * (cqw / 7.2);
      ctx.shadowOffsetY = 2 * (cqw / 7.2);
      ctx.fillText(afterStr, anchorX, curY);
    }
  }

  renderMaskRiseToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY) {
    const { accent0, accent1 } = window.templateManager.getPaletteColors(caption.accent || 'indigo');
    const leftX = 8 * cqw;
    const topY = (caption.y !== undefined ? caption.y / 100 : 0.48) * canvasHeight - (10 * cqw) + animOffsetY;

    // Eyebrow Pill
    const allCaps = (window.appStore.currentProject && window.appStore.currentProject.captions) || [];
    const capIdx = allCaps.findIndex(c => c.id === caption.id);
    const label = caption.eyebrowText || `${String(capIdx >= 0 ? capIdx + 1 : 1).padStart(2, '0')} · INSIGHT`;

    const eyebrowFont = `500 ${2.5 * cqw}px 'JetBrains Mono', monospace`;
    ctx.font = eyebrowFont;
    const textW = ctx.measureText(label).width;
    const dotSize = 1.5 * cqw;
    const pillPadX = 2.8 * cqw;
    const pillPadY = 1.1 * cqw;
    const gap = 1.2 * cqw;
    const pillW = pillPadX * 2 + dotSize + gap + textW;
    const pillH = 2.5 * cqw + pillPadY * 2;

    // Pill background
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    this.drawRoundedRect(ctx, leftX, topY, pillW, pillH, pillH / 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Dot
    const dotCenterX = leftX + pillPadX + (dotSize / 2);
    const dotCenterY = topY + (pillH / 2);
    ctx.beginPath();
    ctx.arc(dotCenterX, dotCenterY, dotSize / 2, 0, Math.PI * 2);
    ctx.fillStyle = accent0;
    ctx.shadowColor = accent0;
    ctx.shadowBlur = 1.6 * cqw;
    ctx.fill();
    ctx.shadowColor = 'transparent';

    // Label
    ctx.font = eyebrowFont;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, dotCenterX + (dotSize / 2) + gap, dotCenterY);

    // Headline
    const headlineY = topY + pillH + (3.4 * cqw);
    const fontSize = 10.5 * cqw;
    const font = `800 ${fontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Inter'"}, sans-serif`;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    const maxW = canvasWidth - (16 * cqw);
    const spaceW = ctx.measureText(' ').width;
    let curX = leftX;
    let curLineY = headlineY;

    phrase.words.forEach(w => {
      const isKw = (w === phrase.keyword || (phrase.keyword && w.text === phrase.keyword.text));
      const wordW = ctx.measureText(w.text).width;

      if (curX + wordW > leftX + maxW && curX > leftX) {
        curX = leftX;
        curLineY += fontSize * 1.08;
      }

      if (isKw) {
        const grad = ctx.createLinearGradient(curX, curLineY, curX + wordW, curLineY);
        grad.addColorStop(0, accent0);
        grad.addColorStop(1, accent1);

        ctx.fillStyle = grad;
        ctx.shadowColor = 'rgba(0,0,0,0.4)';
        ctx.shadowBlur = 1.6 * cqw;
        ctx.shadowOffsetY = 0.6 * cqw;
        ctx.fillText(w.text, curX, curLineY);

        // Underline
        const lineH = Math.max(3, 0.07 * fontSize);
        const lineY = curLineY + fontSize * 1.02;
        ctx.fillStyle = grad;
        this.drawRoundedRect(ctx, curX, lineY, wordW, lineH, lineH / 2);
        ctx.fill();
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,0.4)';
        ctx.shadowBlur = 1.6 * cqw;
        ctx.shadowOffsetY = 0.6 * cqw;
        ctx.fillText(w.text, curX, curLineY);
      }

      curX += wordW + spaceW;
    });
  }

  renderCommandBarToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY) {
    const { accent0, accent1 } = window.templateManager.getPaletteColors(caption.accent || 'indigo');
    const rgb = window.templateManager.hexToRgb(accent0);

    const barX = 6 * cqw;
    const barW = canvasWidth - (12 * cqw);
    const barRadius = 4.4 * cqw;
    const padX = 4 * cqw;
    const padY = 3.6 * cqw;

    const headerH = 2.4 * cqw + 2.8 * cqw;
    const fontSize = 6.4 * cqw;
    const lineH = fontSize * 1.45;

    // Measure text lines
    ctx.font = `600 ${fontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Inter'"}, sans-serif`;
    const spaceW = ctx.measureText(' ').width;
    const maxTextW = barW - (padX * 2);

    const lines = [];
    let curLine = [];
    let curLineWidth = 0;

    phrase.words.forEach(w => {
      const isKw = (w === phrase.keyword || (phrase.keyword && w.text === phrase.keyword.text));
      let wordW = ctx.measureText(w.text).width;
      if (isKw) wordW += (0.8 * fontSize); // chip padding + dot

      if (curLineWidth + wordW > maxTextW && curLine.length > 0) {
        lines.push(curLine);
        curLine = [{ ...w, isKw, wordW }];
        curLineWidth = wordW;
      } else {
        curLine.push({ ...w, isKw, wordW });
        curLineWidth += wordW + spaceW;
      }
    });
    if (curLine.length > 0) lines.push(curLine);

    const textBlockH = Math.max(9 * cqw, lines.length * lineH);
    const footerH = 3 * cqw + 2.4 * cqw + 2.4 * cqw;
    const barH = padY + headerH + textBlockH + footerH + padY;
    const barY = (caption.y !== undefined ? caption.y / 100 : 0.5) * canvasHeight - (barH / 2) + animOffsetY;

    // Draw Bar
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 9 * cqw;
    ctx.shadowOffsetY = 3 * cqw;
    ctx.fillStyle = 'rgba(16, 18, 26, 0.88)';
    this.drawRoundedRect(ctx, barX, barY, barW, barH, barRadius);
    ctx.fill();
    ctx.shadowColor = 'transparent';

    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Header
    const kbdFont = `500 ${2.4 * cqw}px 'JetBrains Mono', monospace`;
    ctx.font = kbdFont;
    const kbdText = '⌘ K';
    const kbdTextW = ctx.measureText(kbdText).width;
    const kbdW = kbdTextW + (3.2 * cqw);
    const kbdH = 2.4 * cqw + (1.2 * cqw);
    const kbdX = barX + padX;
    const kbdY = barY + padY;

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    this.drawRoundedRect(ctx, kbdX, kbdY, kbdW, kbdH, 1.2 * cqw);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kbdText, kbdX + kbdW / 2, kbdY + kbdH / 2);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('captions', barX + barW - padX, kbdY + kbdH / 2);

    // Text Lines
    let textY = barY + padY + headerH;
    ctx.font = `600 ${fontSize}px ${isTelugu ? "'Noto Sans Telugu'" : "'Inter'"}, sans-serif`;
    ctx.textBaseline = 'middle';

    let lastX = barX + padX;
    let lastY = textY;

    lines.forEach((lineItems, lIdx) => {
      let lineX = barX + padX;
      const lineCenterY = textY + (lIdx * lineH) + (lineH / 2);

      lineItems.forEach(item => {
        if (item.isKw) {
          const chipPadX = 0.4 * fontSize;
          const chipW = item.wordW;
          const chipH = fontSize * 1.25;
          const chipY = lineCenterY - (chipH / 2);

          ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.22)`;
          this.drawRoundedRect(ctx, lineX, chipY, chipW, chipH, 0.36 * fontSize);
          ctx.fill();

          ctx.strokeStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.65)`;
          ctx.lineWidth = 1;
          ctx.stroke();

          // Dot
          const dotRadius = 0.17 * fontSize;
          const dotCenterX = lineX + chipPadX + dotRadius;
          ctx.beginPath();
          ctx.arc(dotCenterX, lineCenterY, dotRadius, 0, Math.PI * 2);
          ctx.fillStyle = accent0;
          ctx.fill();

          // Text
          ctx.textAlign = 'left';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(item.text, dotCenterX + dotRadius + (0.25 * fontSize), lineCenterY);

          lineX += chipW + spaceW;
        } else {
          ctx.textAlign = 'left';
          ctx.fillStyle = '#ffffff';
          ctx.fillText(item.text, lineX, lineCenterY);
          lineX += item.wordW + spaceW;
        }
        lastX = lineX;
        lastY = lineCenterY;
      });
    });

    // Blinking Caret
    if (Math.floor(curTime * 2) % 2 === 0) {
      ctx.fillStyle = accent0;
      ctx.fillRect(lastX, lastY - fontSize * 0.45, Math.max(2, 0.1 * fontSize), fontSize * 0.9);
    }

    // Footer
    const footY = barY + barH - padY - (2.4 * cqw);
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.moveTo(barX + padX, footY - (2.4 * cqw));
    ctx.lineTo(barX + barW - padX, footY - (2.4 * cqw));
    ctx.stroke();

    ctx.font = kbdFont;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('press enter to run', barX + padX, footY);

    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('↵', barX + barW - padX, footY);
  }

  renderMetricCounterToCanvas(ctx, caption, phrase, isTelugu, curTime, cqw, canvasWidth, canvasHeight, animOffsetY) {
    const { accent0, accent1 } = window.templateManager.getPaletteColors(caption.accent || 'emerald');
    const centerX = 0.5 * canvasWidth;
    const centerY = (caption.y !== undefined ? caption.y / 100 : 0.48) * canvasHeight + animOffsetY;

    // Eyebrow
    const eyebrowFont = `500 ${2.8 * cqw}px 'JetBrains Mono', monospace`;
    ctx.font = eyebrowFont;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText((phrase.beforeText || 'GROWTH METRIC').toUpperCase(), centerX, centerY - (10 * cqw));

    // Metric Number & Suffix
    const kw = phrase.keywordText || '10x';
    const numMatch = kw.match(/^([+$€₹#]?)(\d+(?:[.,]\d+)?)([%xXkKmMbB+]?)$/);

    if (numMatch) {
      const prefix = numMatch[1];
      const num = numMatch[2];
      const suffix = numMatch[3];

      const numFont = `800 ${22 * cqw}px 'Inter', sans-serif`;
      const sufFont = `800 ${14 * cqw}px 'Inter', sans-serif`;

      ctx.font = numFont;
      const numW = ctx.measureText(`${prefix}${num}`).width;
      ctx.font = sufFont;
      const sufW = ctx.measureText(suffix).width;
      const totalMetricW = numW + sufW + (0.05 * 22 * cqw);

      const metricStartX = centerX - (totalMetricW / 2);

      // Number
      ctx.font = numFont;
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${prefix}${num}`, metricStartX, centerY);

      // Suffix
      const sufGrad = ctx.createLinearGradient(metricStartX + numW, centerY, metricStartX + totalMetricW, centerY);
      sufGrad.addColorStop(0, accent0);
      sufGrad.addColorStop(1, accent1);

      ctx.font = sufFont;
      ctx.fillStyle = sufGrad;
      ctx.fillText(suffix, metricStartX + numW + (0.05 * 22 * cqw), centerY + (2 * cqw));
    } else {
      const kwFont = `800 ${17 * cqw}px 'Inter', sans-serif`;
      ctx.font = kwFont;
      const kwW = ctx.measureText(kw).width;
      const grad = ctx.createLinearGradient(centerX - kwW / 2, centerY, centerX + kwW / 2, centerY);
      grad.addColorStop(0, accent0);
      grad.addColorStop(1, accent1);

      ctx.fillStyle = grad;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(kw, centerX, centerY);
    }

    // Sparkline SVG Path mapped to Canvas
    // M0 26 C12 24 18 20 28 21 S44 12 56 13 S76 6 100 3
    const sparkW = 58 * cqw;
    const sparkH = 11 * cqw;
    const sparkX = centerX - (sparkW / 2);
    const sparkY = centerY + (6 * cqw);

    const mapX = (x) => sparkX + (x * (sparkW / 100));
    const mapY = (y) => sparkY + (y * (sparkH / 30));

    const sparkGrad = ctx.createLinearGradient(sparkX, sparkY, sparkX + sparkW, sparkY);
    sparkGrad.addColorStop(0, accent0);
    sparkGrad.addColorStop(1, accent1);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(mapX(0), mapY(26));
    ctx.bezierCurveTo(mapX(12), mapY(24), mapX(18), mapY(20), mapX(28), mapY(21));
    ctx.bezierCurveTo(mapX(38), mapY(22), mapX(44), mapY(12), mapX(56), mapY(13));
    ctx.bezierCurveTo(mapX(68), mapY(14), mapX(76), mapY(6), mapX(100), mapY(3));

    ctx.strokeStyle = sparkGrad;
    ctx.lineWidth = Math.max(2, 3 * (cqw / 7.2));
    ctx.lineCap = 'round';
    ctx.stroke();

    // End Dot
    ctx.beginPath();
    ctx.arc(mapX(100), mapY(3), 2.2 * (cqw / 7.2), 0, Math.PI * 2);
    ctx.fillStyle = accent1;
    ctx.shadowColor = accent1;
    ctx.shadowBlur = 2 * cqw;
    ctx.fill();
    ctx.restore();

    // Sublabel
    if (phrase.afterText) {
      ctx.font = `600 ${4.2 * cqw}px ${isTelugu ? "'Noto Sans Telugu'" : "'Inter'"}, sans-serif`;
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(phrase.afterText, centerX, sparkY + sparkH + (1.5 * cqw));
    }
  }

  drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

if (typeof window !== 'undefined') {
  window.VideoExporter = VideoExporter;
  window.getSupportedExportFormats = getSupportedExportFormats;
  window.getExportHistory = getExportHistory;
  window.getActiveRenderLayers = getActiveRenderLayers;
}
if (typeof module !== 'undefined' && module.exports) {
  const contractApi = getExportContractApi() || {};
  module.exports = {
    VideoExporter,
    getSupportedExportFormats,
    getExportHistory,
    recordExportHistory,
    getActiveRenderLayers,
    EXPORT_HISTORY_KEY,
    SUPPORTED_EXPORT_FPS: contractApi.SUPPORTED_EXPORT_FPS,
    QUALITY_PROFILES: contractApi.QUALITY_PROFILES,
    resolveExportResolution: contractApi.resolveExportResolution,
    getResolutionOptions: contractApi.getResolutionOptions,
    resolveExportFps: contractApi.resolveExportFps,
    getFpsOptions: contractApi.getFpsOptions,
    estimateExportFileSize: contractApi.estimateExportFileSize,
    resolveExportFormatContract: contractApi.resolveExportFormatContract,
    getExportPanelContract: contractApi.getExportPanelContract
  };
}
