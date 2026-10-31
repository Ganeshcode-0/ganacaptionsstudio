/**
 * Gana Caption Studio - Synchronized Multitrack Interactive Timeline
 * CapCut-grade desktop timeline interactions:
 * - Free clip sliding/movement along the time axis (with rAF preview & single-history commit)
 * - Sub-pixel edge trimming (left/right) with minimum duration protection
 * - Playhead scrubbing with live time ruler
 * - Smooth zooming and horizontal scrolling
 * - Multi-track rendering (Video track, Audio track, Caption tracks)
 */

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
      this.videoTrackBar.textContent = `Original Video (${duration.toFixed(1)}s)`;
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
      leftHandle.addEventListener('mousedown', (e) => this.startTrim(e, cap.id, 'left'));
      block.appendChild(leftHandle);

      // Right Trim Handle
      const rightHandle = document.createElement('div');
      rightHandle.className = 'block-trim-handle trim-right';
      rightHandle.title = 'Drag to trim end time';
      rightHandle.addEventListener('mousedown', (e) => this.startTrim(e, cap.id, 'right'));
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

  /**
   * Free clip sliding/movement along the time axis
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
   * Sub-pixel edge trimming (left/right)
   */
  startTrim(e, captionId, edge) {
    e.stopPropagation();
    e.preventDefault();

    const project = window.appStore.currentProject;
    const caption = project.captions.find(c => c.id === captionId);
    if (!caption) return;

    this.trimmingState = {
      captionId,
      edge,
      startX: e.clientX,
      initialStart: caption.start,
      initialEnd: caption.end
    };

    const onMouseMove = (moveEvent) => {
      if (!this.trimmingState) return;
      const deltaX = moveEvent.clientX - this.trimmingState.startX;
      const deltaTime = deltaX / this.pixelsPerSecond;

      const currentCap = project.captions.find(c => c.id === this.trimmingState.captionId);
      if (!currentCap) return;

      if (this.trimmingState.edge === 'left') {
        const newStart = Math.max(0, Math.min(currentCap.end - 0.2, this.trimmingState.initialStart + deltaTime));
        currentCap.start = Number(newStart.toFixed(2));
      } else {
        const projectDur = project.duration || 60;
        const newEnd = Math.max(currentCap.start + 0.2, Math.min(projectDur, this.trimmingState.initialEnd + deltaTime));
        currentCap.end = Number(newEnd.toFixed(2));
      }

      this.render();
      if (window.editorController) {
        window.editorController.renderCaptionOverlay();
      }
    };

    const onMouseUp = () => {
      if (this.trimmingState) {
        window.appStore.updateCurrentProject({ captions: project.captions });
        this.trimmingState = null;
      }
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }
}

window.TimelineController = TimelineController;
