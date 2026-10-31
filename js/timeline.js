/**
 * Gana Caption Studio - Synchronized Interactive Timeline
 * Coordinates playhead scrubbing, caption block positioning, and timing trimming.
 */

class TimelineController {
  constructor() {
    this.container = document.getElementById('timelineContainer');
    this.ruler = document.getElementById('timelineRuler');
    this.captionTrack = document.getElementById('timelineCaptionTrack');
    this.videoTrackBar = document.getElementById('timelineVideoTrackBar');
    this.playhead = document.getElementById('timelinePlayhead');
    this.scrollArea = document.getElementById('timelineScrollArea');
    this.zoomLevel = 1.0; // 1 second = 50px at zoom 1.0
    this.pixelsPerSecond = 60;
    this.isScrubbing = false;
    this.trimmingState = null; // { captionId, edge: 'left' | 'right', startX, initialStart, initialEnd }

    this.initEvents();
  }

  initEvents() {
    if (!this.scrollArea) return;

    // Timeline Click to Seek / Scrub
    this.scrollArea.addEventListener('mousedown', (e) => {
      // Don't scrub if clicking directly on a trim handle
      if (e.target.classList.contains('block-trim-handle')) return;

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

    // Add caption at current time
    document.getElementById('timelineAddCaptionBtn')?.addEventListener('click', () => {
      if (window.editorController) {
        window.editorController.addCaptionAtCurrentTime();
      }
    });
  }

  setZoom(newZoom) {
    this.zoomLevel = Math.max(0.5, Math.min(3.0, newZoom));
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
    const totalWidth = Math.max(duration * this.pixelsPerSecond + 100, this.scrollArea.clientWidth);

    // Update widths
    document.getElementById('timelineCanvasContainer').style.width = `${totalWidth}px`;
    if (this.videoTrackBar) {
      this.videoTrackBar.style.width = `${duration * this.pixelsPerSecond}px`;
      this.videoTrackBar.textContent = `Original Video (${duration.toFixed(1)}s)`;
    }

    // Render Ruler
    this.ruler.innerHTML = '';
    const step = this.zoomLevel < 0.8 ? 2 : 1;
    for (let sec = 0; sec <= duration; sec += step) {
      const mark = document.createElement('div');
      mark.className = 'ruler-mark';
      mark.style.left = `${sec * this.pixelsPerSecond}px`;
      mark.textContent = `${sec}s`;
      this.ruler.appendChild(mark);
    }

    // Render Caption Blocks
    this.captionTrack.innerHTML = '';
    const selectedId = window.editorController ? window.editorController.selectedCaptionId : null;

    project.captions.forEach(cap => {
      const block = document.createElement('div');
      block.className = `caption-block ${cap.id === selectedId ? 'selected' : ''}`;
      
      const left = cap.start * this.pixelsPerSecond;
      const width = Math.max(20, (cap.end - cap.start) * this.pixelsPerSecond);
      
      block.style.left = `${left}px`;
      block.style.width = `${width}px`;

      const displayText = window.transliterationEngine.getCaptionText(cap, project.scriptMode);
      block.textContent = displayText || 'Caption';

      // Left trim handle
      const leftHandle = document.createElement('div');
      leftHandle.className = 'block-trim-handle trim-left';
      leftHandle.addEventListener('mousedown', (e) => this.startTrim(e, cap.id, 'left'));
      block.appendChild(leftHandle);

      // Right trim handle
      const rightHandle = document.createElement('div');
      rightHandle.className = 'block-trim-handle trim-right';
      rightHandle.addEventListener('mousedown', (e) => this.startTrim(e, cap.id, 'right'));
      block.appendChild(rightHandle);

      // Click to select & seek
      block.addEventListener('click', (e) => {
        e.stopPropagation();
        if (window.editorController) {
          window.editorController.selectCaption(cap.id);
          window.editorController.seek(cap.start);
        }
      });

      this.captionTrack.appendChild(block);
    });

    if (window.editorController) {
      this.updatePlayhead(window.editorController.currentTime);
    }
  }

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
        const newEnd = Math.max(currentCap.start + 0.2, Math.min(project.duration, this.trimmingState.initialEnd + deltaTime));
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
