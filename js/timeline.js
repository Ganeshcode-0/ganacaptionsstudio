/**
 * Gana Caption Studio - Synchronized Multitrack Interactive Timeline
 * CapCut-grade desktop timeline interactions:
 * - Free clip sliding/movement along the time axis (with rAF preview & single-history commit)
 * - Sub-pixel edge trimming (left/right) with minimum duration protection
 * - Playhead scrubbing with live time ruler
 * - Smooth zooming and horizontal scrolling
 * - Multi-track rendering (Video track, Audio track, Caption tracks)
 */

/**
 * Computes normalized peak amplitudes [0..1] from raw decoded PCM channel samples.
 */
function computeWaveformPeaksFromSamples(channelData, barCount) {
  const count = Math.max(1, barCount | 0);
  if (!channelData || channelData.length === 0) {
    return new Array(count).fill(0.08);
  }
  const blockSize = Math.max(1, Math.floor(channelData.length / count));
  const peaks = new Array(count);
  let maxPeak = 0.001;
  for (let i = 0; i < count; i++) {
    const start = i * blockSize;
    const end = Math.min(channelData.length, start + blockSize);
    let peak = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(channelData[j]);
      if (abs > peak) peak = abs;
    }
    peaks[i] = peak;
    if (peak > maxPeak) maxPeak = peak;
  }
  return peaks.map(p => Math.max(0.06, Math.min(1.0, p / maxPeak)));
}

class TimelineController {
  constructor() {
    this.container = document.getElementById('timelineContainer');
    this.ruler = document.getElementById('timelineRuler');
    this.captionTrack = document.getElementById('timelineCaptionTrack');
    this.videoTrackBar = document.getElementById('timelineVideoTrackBar');
    this.playhead = document.getElementById('timelinePlayhead');
    this.scrollArea = document.getElementById('timelineScrollArea');
    this.zoomLevel = 1.0;
    this.pixelsPerSecond = 60;
    this.isScrubbing = false;
    this.trimmingState = null;
    this.slidingState = null;
    this._waveformCache = new Map();

    this.initEvents();
  }

  initEvents() {
    if (!this.scrollArea) return;

    // Timeline Click to Seek / Scrub
    this.scrollArea.addEventListener('mousedown', (e) => {
      // Don't scrub if clicking on trim handle or initiating block slide
      if (e.target.classList.contains('block-trim-handle') || e.target.classList.contains('caption-block')) return;

      this.isScrubbing = true;
      this.handleSeekFromEvent(e);

      const onMouseMove = (moveEvent) => {
        if (this.isScrubbing) {
          this.handleSeekFromEvent(moveEvent);
        }
      };

      const onMouseUp = () => {
        this.isScrubbing = false;
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    });

    // Touch Seek & Scrub for Mobile & CapCut Mode (Smooth Touch Scrubbing)
    this.scrollArea.addEventListener('touchstart', (e) => {
      if (e.target.classList.contains('block-trim-handle')) return;
      const touch = e.touches[0];
      if (!touch) return;
      this.isScrubbing = true;
      this.handleSeekFromEvent(touch);
    }, { passive: true });

    this.scrollArea.addEventListener('touchmove', (e) => {
      if (!this.isScrubbing) return;
      const touch = e.touches[0];
      if (!touch) return;
      this.handleSeekFromEvent(touch);
    }, { passive: true });

    this.scrollArea.addEventListener('touchend', () => {
      this.isScrubbing = false;
    }, { passive: true });

    // Zoom buttons
    document.getElementById('zoomInBtn')?.addEventListener('click', () => this.setZoom(this.zoomLevel * 1.25));
    document.getElementById('zoomOutBtn')?.addEventListener('click', () => this.setZoom(this.zoomLevel / 1.25));

    // Timeline toolbar Add Caption button
    document.getElementById('timelineAddCaptionBtn')?.addEventListener('click', () => {
      if (window.editorController) {
        window.editorController.addCaptionAtCurrentTime();
      }
    });

    // Timeline toolbar Split button
    document.getElementById('timelineSplitBtn')?.addEventListener('click', () => {
      if (window.editorController) {
        window.editorController.splitActiveCaptionAtPlayhead();
      }
    });
  }

  setZoom(newZoom) {
    this.zoomLevel = Math.max(0.4, Math.min(3.5, newZoom));
    this.pixelsPerSecond = 60 * this.zoomLevel;
    this.render();
  }

  handleSeekFromEvent(e) {
    const rect = this.captionTrack.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const time = Math.max(0, clickX / this.pixelsPerSecond);

    if (window.editorController) {
      window.editorController.seek(time);
    }
  }

  updatePlayhead(currentTime) {
    if (!this.playhead) return;
    const leftPos = currentTime * this.pixelsPerSecond;
    this.playhead.style.left = `${leftPos}px`;
  }

  render() {
    const project = window.appStore.currentProject;
    if (!project || !this.captionTrack || !this.ruler) return;

    const duration = project.duration || 10;
    const totalWidth = Math.max(duration * this.pixelsPerSecond + 120, this.scrollArea.clientWidth);

    // Update container widths
    const canvasContainer = document.getElementById('timelineCanvasContainer');
    if (canvasContainer) canvasContainer.style.width = `${totalWidth}px`;

    if (this.videoTrackBar) {
      this.videoTrackBar.style.width = `${duration * this.pixelsPerSecond}px`;
      const label = document.getElementById('timelineVideoLabel');
      if (label) label.textContent = `Original Video (${duration.toFixed(1)}s)`;
      this.renderAudioWaveform(duration, duration * this.pixelsPerSecond);
    }

    // Render Ruler Marks
    this.ruler.innerHTML = '';
    const step = this.zoomLevel < 0.7 ? 2 : (this.zoomLevel > 1.8 ? 0.5 : 1);
    for (let sec = 0; sec <= duration; sec += step) {
      const mark = document.createElement('div');
      mark.className = 'ruler-mark';
      mark.style.left = `${sec * this.pixelsPerSecond}px`;
      mark.textContent = `${sec}s`;
      this.ruler.appendChild(mark);
    }

    // Render Draggable Caption Blocks
    this.captionTrack.innerHTML = '';
    const selectedId = window.editorController ? window.editorController.selectedCaptionId : null;

    project.captions.forEach(cap => {
      const block = document.createElement('div');
      block.className = `caption-block ${cap.id === selectedId ? 'selected' : ''}`;
      block.dataset.captionId = cap.id;

      const left = cap.start * this.pixelsPerSecond;
      const width = Math.max(24, (cap.end - cap.start) * this.pixelsPerSecond);

      block.style.left = `${left}px`;
      block.style.width = `${width}px`;

      const displayText = window.transliterationEngine.getCaptionText(cap, project.scriptMode);
      
      const labelSpan = document.createElement('span');
      labelSpan.className = 'caption-block-label';
      labelSpan.textContent = displayText || 'Caption';
      block.appendChild(labelSpan);

      // Left Trim Handle
      const leftHandle = document.createElement('div');
      leftHandle.className = 'block-trim-handle trim-left';
      leftHandle.title = 'Drag to trim start time';
      leftHandle.addEventListener('mousedown', (e) => this.startTrim(e, cap.id, 'left', block));
      block.appendChild(leftHandle);

      // Right Trim Handle
      const rightHandle = document.createElement('div');
      rightHandle.className = 'block-trim-handle trim-right';
      rightHandle.title = 'Drag to trim end time';
      rightHandle.addEventListener('mousedown', (e) => this.startTrim(e, cap.id, 'right', block));
      block.appendChild(rightHandle);

      // Body Drag / Slide Interaction
      block.addEventListener('mousedown', (e) => {
        if (e.target.classList.contains('block-trim-handle')) return;
        this.startSlide(e, cap.id, block);
      });

      this.captionTrack.appendChild(block);
    });

    if (window.editorController) {
      this.updatePlayhead(window.editorController.currentTime);
    }
  }

  async ensureAudioPeaks(project, barCount) {
    if (!project || !project.id || !project.videoFile || typeof project.videoFile.arrayBuffer !== 'function') {
      return null;
    }
    const cacheKey = `${project.id}:${project.videoFile.size || 0}:${barCount}`;
    if (this._waveformCache.has(cacheKey)) {
      return this._waveformCache.get(cacheKey);
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    try {
      const buf = await project.videoFile.arrayBuffer();
      const ctx = new AudioCtx();
      try {
        const audioBuf = await ctx.decodeAudioData(buf);
        const samples = audioBuf.getChannelData(0);
        const peaks = computeWaveformPeaksFromSamples(samples, barCount);
        this._waveformCache.set(cacheKey, peaks);
        return peaks;
      } finally {
        if (typeof ctx.close === 'function') await ctx.close().catch(() => {});
      }
    } catch (_) {
      return null;
    }
  }

  /**
   * High-Performance Canvas Audio Waveform Rendering
   * Uses genuine decoded PCM audio peaks when loaded; displays clean quiet baseline otherwise (no fake random noise).
   */
  renderAudioWaveform(duration, trackWidthPx) {
    const canvas = document.getElementById('timelineWaveformCanvas');
    if (!canvas) return;

    const width = Math.max(200, Math.floor(trackWidthPx));
    const height = 40;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);

    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(95, 227, 238, 0.85)');
    gradient.addColorStop(0.5, 'rgba(139, 92, 246, 0.65)');
    gradient.addColorStop(1, 'rgba(56, 189, 248, 0.4)');
    ctx.fillStyle = gradient;

    const project = window.appStore?.currentProject;
    const barWidth = 3;
    const barGap = 2;
    const totalBars = Math.floor(width / (barWidth + barGap));
    const centerY = height / 2;

    const drawPeaks = (peaks) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = gradient;
      for (let i = 0; i < totalBars; i++) {
        const x = i * (barWidth + barGap);
        const amp = peaks ? peaks[i] : 0.1;
        const barHeight = Math.max(3, amp * (height - 6));
        const y = centerY - barHeight / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 1.5);
        ctx.fill();
      }
    };

    const cacheKey = project ? `${project.id}:${project.videoFile?.size || 0}:${totalBars}` : '';
    const cached = cacheKey ? this._waveformCache.get(cacheKey) : null;
    drawPeaks(cached);

    if (!cached && project?.videoFile) {
      this.ensureAudioPeaks(project, totalBars).then((peaks) => {
        if (peaks) drawPeaks(peaks);
      });
    }
  }

  /**
   * Free clip sliding/movement along the time axis (rAF throttled)
   */
  startSlide(e, captionId, blockEl) {
    e.stopPropagation();
    e.preventDefault();

    const project = window.appStore.currentProject;
    const caption = project.captions.find(c => c.id === captionId);
    if (!caption) return;

    if (window.editorController) {
      window.editorController.selectCaption(caption.id);
    }

    const duration = caption.end - caption.start;
    const projectDuration = project.duration || 60;
    const startX = e.clientX;
    const initialStart = caption.start;

    let finalStart = initialStart;
    let finalEnd = caption.end;
    let rafPending = false;

    blockEl.classList.add('is-sliding');

    const onMouseMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaTime = deltaX / this.pixelsPerSecond;

      finalStart = Math.max(0, Math.min(projectDuration - duration, initialStart + deltaTime));
      finalEnd = finalStart + duration;

      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          blockEl.style.left = `${finalStart * this.pixelsPerSecond}px`;
        });
      }
    };

    const onMouseUp = () => {
      blockEl.classList.remove('is-sliding');
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);

      const delta = finalStart - caption.start;
      caption.start = Number(finalStart.toFixed(2));
      caption.end = Number(finalEnd.toFixed(2));

      // Shift word timings synchronously if present
      if (caption.words && caption.words.length > 0) {
        caption.words.forEach(w => {
          w.start = Number((w.start + delta).toFixed(2));
          w.end = Number((w.end + delta).toFixed(2));
        });
      }

      window.appStore.updateCurrentProject({ captions: project.captions });
      this.render();
      if (window.editorController) {
        window.editorController.seek(caption.start);
        window.editorController.renderCaptionOverlay();
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  /**
   * High-Performance Sub-pixel Edge Trimming (rAF geometry updates without DOM recreation)
   */
  startTrim(e, captionId, edge, blockEl) {
    e.stopPropagation();
    e.preventDefault();

    const project = window.appStore.currentProject;
    const caption = project.captions.find(c => c.id === captionId);
    if (!caption || !blockEl) return;

    this.trimmingState = {
      captionId,
      edge,
      startX: e.clientX,
      initialStart: caption.start,
      initialEnd: caption.end,
      blockEl
    };

    let rafPending = false;
    let finalStart = caption.start;
    let finalEnd = caption.end;
    const projectDur = project.duration || 60;

    const onMouseMove = (moveEvent) => {
      if (!this.trimmingState) return;
      const deltaX = moveEvent.clientX - this.trimmingState.startX;
      const deltaTime = deltaX / this.pixelsPerSecond;

      if (this.trimmingState.edge === 'left') {
        finalStart = Math.max(0, Math.min(this.trimmingState.initialEnd - 0.25, this.trimmingState.initialStart + deltaTime));
      } else {
        finalEnd = Math.max(this.trimmingState.initialStart + 0.25, Math.min(projectDur, this.trimmingState.initialEnd + deltaTime));
      }

      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (blockEl) {
            const leftPx = finalStart * this.pixelsPerSecond;
            const widthPx = Math.max(20, (finalEnd - finalStart) * this.pixelsPerSecond);
            blockEl.style.left = `${leftPx}px`;
            blockEl.style.width = `${widthPx}px`;
          }
        });
      }
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);

      if (this.trimmingState) {
        caption.start = Number(finalStart.toFixed(2));
        caption.end = Number(finalEnd.toFixed(2));
        window.appStore.updateCurrentProject({ captions: project.captions });
        this.trimmingState = null;
        this.render();
        if (window.editorController) {
          window.editorController.renderCaptionOverlay();
        }
      }
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }
}

if (typeof window !== 'undefined') {
  window.TimelineController = TimelineController;
  window.computeWaveformPeaksFromSamples = computeWaveformPeaksFromSamples;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TimelineController, computeWaveformPeaksFromSamples };
}
