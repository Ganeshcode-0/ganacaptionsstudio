/**
 * Gana Caption Studio - Editor Controller
 * Coordinates real video playback, direct caption dragging/resizing,
 * timeline scrubbing, word highlighting, and styling inspector.
 */

class EditorController {
  constructor() {
    this.videoEl = document.getElementById('mainVideoPlayer');
    this.overlayLayer = document.getElementById('captionOverlayLayer');
    this.previewFrame = document.getElementById('previewFrame');
    this.playPauseBtn = document.getElementById('playPauseBtn');
    this.timeDisplay = document.getElementById('timeDisplay');
    
    this.selectedCaptionId = null;
    this.currentTime = 0;
    this.isPlaying = false;
    this.isDraggingCaption = false;

    this.initEvents();
  }

  initEvents() {
    if (!this.videoEl) return;

    // Video Playback Events
    this.videoEl.addEventListener('timeupdate', () => {
      this.currentTime = this.videoEl.currentTime;
      this.updateTimeDisplay();
      this.renderCaptionOverlay();
      if (window.timelineController) {
        window.timelineController.updatePlayhead(this.currentTime);
      }
    });

    this.videoEl.addEventListener('play', () => {
      this.isPlaying = true;
      if (this.playPauseBtn) this.playPauseBtn.innerHTML = '⏸';
      this.renderCaptionOverlay();
    });

    this.videoEl.addEventListener('pause', () => {
      this.isPlaying = false;
      if (this.playPauseBtn) this.playPauseBtn.innerHTML = '▶';
      this.renderCaptionOverlay();
    });

    this.videoEl.addEventListener('ended', () => {
      this.isPlaying = false;
      if (this.playPauseBtn) this.playPauseBtn.innerHTML = '▶';
    });

    this.videoEl.addEventListener('loadedmetadata', () => {
      if (window.appStore.currentProject) {
        const dur = this.videoEl.duration || 0;
        if (dur > 0 && Math.abs(window.appStore.currentProject.duration - dur) > 0.5) {
          window.appStore.updateCurrentProject({ duration: dur }, false);
          if (window.timelineController) {
            window.timelineController.render();
          }
        }
      }
      this.updateTimeDisplay();
    });

    this.playPauseBtn?.addEventListener('click', () => this.togglePlay());
    document.getElementById('rewindBtn')?.addEventListener('click', () => this.seek(this.currentTime - 2));
    document.getElementById('forwardBtn')?.addEventListener('click', () => this.seek(this.currentTime + 2));

    // Deselect caption when clicking on blank video area
    this.previewFrame?.addEventListener('mousedown', (e) => {
      if (e.target === this.videoEl || e.target === this.overlayLayer) {
        this.selectCaption(null);
      }
    });

    // Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      // Don't trigger shortcuts when typing in inputs
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        this.seek(this.currentTime - (e.shiftKey ? 5 : 1));
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        this.seek(this.currentTime + (e.shiftKey ? 5 : 1));
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.selectedCaptionId) {
          e.preventDefault();
          this.deleteCaption(this.selectedCaptionId);
        }
      } else if (e.ctrlKey && e.code === 'KeyZ') {
        e.preventDefault();
        window.appStore.undo();
        this.loadProject(window.appStore.currentProject);
      } else if (e.ctrlKey && e.code === 'KeyY') {
        e.preventDefault();
        window.appStore.redo();
        this.loadProject(window.appStore.currentProject);
      }
    });

    // Property Inspector Listeners
    this.initInspectorListeners();
  }

  togglePlay() {
    if (!this.videoEl || !this.videoEl.src) return;
    if (this.videoEl.paused) {
      this.videoEl.play().catch(e => console.warn('Play interrupted:', e));
    } else {
      this.videoEl.pause();
    }
  }

  seek(time) {
    if (!this.videoEl) return;
    const project = window.appStore.currentProject;
    const duration = project ? project.duration : (this.videoEl.duration || 10);
    this.currentTime = Math.max(0, Math.min(duration, time));
    this.videoEl.currentTime = this.currentTime;
    this.updateTimeDisplay();
    this.renderCaptionOverlay();
    if (window.timelineController) {
      window.timelineController.updatePlayhead(this.currentTime);
    }
  }

  updateTimeDisplay() {
    if (!this.timeDisplay) return;
    const project = window.appStore.currentProject;
    const total = project ? project.duration : (this.videoEl.duration || 0);

    const format = (sec) => {
      const m = Math.floor(sec / 60);
      const s = Math.floor(sec % 60);
      const ms = Math.floor((sec % 1) * 10);
      return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}.${ms}`;
    };

    this.timeDisplay.textContent = `${format(this.currentTime)} / ${format(total)}`;
  }

  loadProject(project) {
    if (!project) return;

    this.setAspectRatio(project.aspectRatio || '9:16');

    // Load actual video source
    if (project.videoSrc) {
      this.videoEl.src = project.videoSrc;
      this.videoEl.load();
    } else {
      // Clear video
      this.videoEl.removeAttribute('src');
      this.videoEl.load();
    }

    // Set title input
    const titleInput = document.getElementById('projectTitleInput');
    if (titleInput) titleInput.value = project.title;

    // Select first caption by default if exists
    if (project.captions && project.captions.length > 0) {
      this.selectCaption(project.captions[0].id);
    } else {
      this.selectCaption(null);
    }

    this.seek(0);
    this.renderCaptionOverlay();
    this.renderSidebarList();
    if (window.timelineController) {
      window.timelineController.render();
    }
  }

  setAspectRatio(ratio) {
    if (!this.previewFrame) return;
    this.previewFrame.classList.remove('ratio-9-16', 'ratio-16-9', 'ratio-1-1');
    if (ratio === '16:9') {
      this.previewFrame.classList.add('ratio-16-9');
    } else if (ratio === '1:1') {
      this.previewFrame.classList.add('ratio-1-1');
    } else {
      this.previewFrame.classList.add('ratio-9-16');
    }

    if (window.appStore.currentProject && window.appStore.currentProject.aspectRatio !== ratio) {
      window.appStore.updateCurrentProject({ aspectRatio: ratio }, false);
    }
  }

  selectCaption(captionId) {
    this.selectedCaptionId = captionId;
    this.renderCaptionOverlay();
    this.syncInspectorValues();
    this.renderSidebarList();
    if (window.timelineController) {
      window.timelineController.render();
    }
  }

  getActiveCaptionAtCurrentTime() {
    const project = window.appStore.currentProject;
    if (!project || !project.captions) return null;
    return project.captions.find(c => this.currentTime >= c.start && this.currentTime <= c.end);
  }

  renderCaptionOverlay() {
    if (!this.overlayLayer) return;
    this.overlayLayer.innerHTML = '';

    const project = window.appStore.currentProject;
    if (!project || !project.captions) return;

    // When paused, if a caption is selected, show it even if playhead is slightly off
    let captionToShow = this.getActiveCaptionAtCurrentTime();
    if (!captionToShow && !this.isPlaying && this.selectedCaptionId) {
      captionToShow = project.captions.find(c => c.id === this.selectedCaptionId);
    }

    if (!captionToShow) return;

    const capEl = document.createElement('div');
    capEl.className = `interactive-caption ${captionToShow.id === this.selectedCaptionId && !this.isPlaying ? 'selected' : ''}`;
    
    // Position
    capEl.style.left = `${captionToShow.x || 50}%`;
    capEl.style.top = `${captionToShow.y || 80}%`;

    // Styling
    capEl.style.fontFamily = captionToShow.fontFamily || "'Plus Jakarta Sans', sans-serif";
    capEl.style.fontSize = `${captionToShow.fontSize || 28}px`;
    capEl.style.fontWeight = captionToShow.fontWeight || '800';
    capEl.style.color = captionToShow.color || '#ffffff';
    capEl.style.textTransform = captionToShow.textTransform || 'none';

    if (captionToShow.strokeWidth > 0) {
      capEl.style.webkitTextStroke = `${captionToShow.strokeWidth}px ${captionToShow.strokeColor}`;
    }

    if (captionToShow.shadowBlur > 0) {
      capEl.style.textShadow = `0 2px ${captionToShow.shadowBlur}px ${captionToShow.shadowColor || 'rgba(0,0,0,0.8)'}`;
    }

    if (captionToShow.hasBubble) {
      capEl.style.background = captionToShow.bubbleColor || 'rgba(0,0,0,0.7)';
      capEl.style.borderRadius = `${captionToShow.bubbleRadius || 8}px`;
      capEl.style.padding = '8px 16px';
    }

    // Word highlighting / Karaoke rendering
    const displayText = window.transliterationEngine.getCaptionText(captionToShow, project.scriptMode);
    
    if (captionToShow.words && captionToShow.words.length > 0) {
      capEl.innerHTML = '';
      captionToShow.words.forEach(w => {
        const span = document.createElement('span');
        span.style.margin = '0 4px';
        span.style.display = 'inline-block';

        const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
        if (isWordActive) {
          span.style.color = captionToShow.highlightColor || '#ffe600';
          span.style.transform = captionToShow.animation === 'pop' || captionToShow.animation === 'bounce' ? 'scale(1.22)' : 'scale(1.12)';
          span.style.textShadow = `0 0 14px ${captionToShow.highlightColor || '#ffe600'}`;
          span.style.transition = 'transform 0.12s cubic-bezier(0.34, 1.56, 0.64, 1), color 0.1s ease';
          span.className = 'word-highlight active-pop';
        }

        span.textContent = project.scriptMode === 'telugu' ? w.text : window.transliterationEngine.toTenglish(w.text);
        capEl.appendChild(span);
      });
    } else {
      capEl.textContent = displayText;
    }

    // Direct Manipulation: Dragging
    capEl.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('resize-handle') || e.target.classList.contains('delete-handle')) return;
      this.startDrag(e, captionToShow.id);
    });

    // Resize Handle
    const resizeHandle = document.createElement('div');
    resizeHandle.className = 'resize-handle';
    resizeHandle.title = 'Drag up/down to resize caption font';
    resizeHandle.addEventListener('mousedown', (e) => this.startResize(e, captionToShow.id));
    capEl.appendChild(resizeHandle);

    // Delete Handle
    const deleteHandle = document.createElement('div');
    deleteHandle.className = 'delete-handle';
    deleteHandle.innerHTML = '✕';
    deleteHandle.title = 'Delete caption';
    deleteHandle.addEventListener('click', (e) => {
      e.stopPropagation();
      this.deleteCaption(captionToShow.id);
    });
    capEl.appendChild(deleteHandle);

    this.overlayLayer.appendChild(capEl);
  }

  startDrag(e, captionId) {
    e.stopPropagation();
    e.preventDefault();
    this.selectCaption(captionId);

    const project = window.appStore.currentProject;
    const caption = project.captions.find(c => c.id === captionId);
    if (!caption) return;

    const frameRect = this.previewFrame.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialPercentX = caption.x;
    const initialPercentY = caption.y;

    const onMouseMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      const deltaPercentX = (deltaX / frameRect.width) * 100;
      const deltaPercentY = (deltaY / frameRect.height) * 100;

      caption.x = Math.max(10, Math.min(90, Math.round(initialPercentX + deltaPercentX)));
      caption.y = Math.max(10, Math.min(90, Math.round(initialPercentY + deltaPercentY)));

      this.renderCaptionOverlay();
    };

    const onMouseUp = () => {
      window.appStore.updateCurrentProject({ captions: project.captions });
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  startResize(e, captionId) {
    e.stopPropagation();
    e.preventDefault();

    const project = window.appStore.currentProject;
    const caption = project.captions.find(c => c.id === captionId);
    if (!caption) return;

    const startY = e.clientY;
    const initialSize = caption.fontSize || 28;

    const onMouseMove = (moveEvent) => {
      const deltaY = moveEvent.clientY - startY;
      const newSize = Math.max(14, Math.min(64, Math.round(initialSize + deltaY * 0.4)));
      caption.fontSize = newSize;

      this.renderCaptionOverlay();
      this.syncInspectorValues();
    };

    const onMouseUp = () => {
      window.appStore.updateCurrentProject({ captions: project.captions });
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  deleteCaption(captionId) {
    const project = window.appStore.currentProject;
    if (!project) return;
    const newCaptions = project.captions.filter(c => c.id !== captionId);
    window.appStore.updateCurrentProject({ captions: newCaptions });
    this.selectCaption(null);
    this.renderSidebarList();
    if (window.timelineController) {
      window.timelineController.render();
    }
    window.showToast('Caption deleted (Undo available)');
  }

  addCaptionAtCurrentTime() {
    const project = window.appStore.currentProject;
    if (!project) return;

    const start = this.currentTime;
    const newCap = window.transcriptionService.createBlankCaption(start, 2.5);

    // If an existing caption is selected, clone its style
    if (this.selectedCaptionId) {
      const selected = project.captions.find(c => c.id === this.selectedCaptionId);
      if (selected) {
        newCap.fontFamily = selected.fontFamily;
        newCap.fontSize = selected.fontSize;
        newCap.color = selected.color;
        newCap.highlightColor = selected.highlightColor;
        newCap.strokeColor = selected.strokeColor;
        newCap.strokeWidth = selected.strokeWidth;
        newCap.shadowBlur = selected.shadowBlur;
        newCap.shadowColor = selected.shadowColor;
        newCap.hasBubble = selected.hasBubble;
        newCap.bubbleColor = selected.bubbleColor;
        newCap.y = selected.y;
      }
    }

    const updated = [...project.captions, newCap].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ captions: updated });
    this.selectCaption(newCap.id);
    this.renderSidebarList();
    if (window.timelineController) {
      window.timelineController.render();
    }
    window.showToast('Added new caption segment ✨');
  }

  renderSidebarList() {
    const listContainer = document.getElementById('sidebarCaptionList');
    if (!listContainer) return;

    const project = window.appStore.currentProject;
    if (!project || !project.captions) return;

    listContainer.innerHTML = '';

    if (project.captions.length === 0) {
      listContainer.innerHTML = `
        <div style="text-align:center; padding: 30px 10px; color: var(--text-muted); font-size: 0.9rem;">
          <p style="margin-bottom: 12px;">No captions in this project yet.</p>
          <button class="btn btn-secondary btn-sm" id="sidebarAddCaptionBtn">+ Add Caption</button>
        </div>
      `;
      document.getElementById('sidebarAddCaptionBtn')?.addEventListener('click', () => this.addCaptionAtCurrentTime());
      return;
    }

    project.captions.forEach(cap => {
      const card = document.createElement('div');
      card.className = `caption-card-item ${cap.id === this.selectedCaptionId ? 'selected' : ''}`;
      
      const timeSpan = document.createElement('div');
      timeSpan.className = 'caption-card-time';
      timeSpan.innerHTML = `<span>${cap.start.toFixed(1)}s - ${cap.end.toFixed(1)}s</span> <span style="cursor:pointer;" title="Delete">✕</span>`;

      timeSpan.querySelector('span:last-child').addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteCaption(cap.id);
      });

      const textInput = document.createElement('div');
      textInput.className = 'caption-card-text';
      textInput.contentEditable = true;
      textInput.textContent = window.transliterationEngine.getCaptionText(cap, project.scriptMode);

      textInput.addEventListener('blur', () => {
        const val = textInput.textContent.trim();
        if (project.scriptMode === 'telugu') {
          cap.text = val;
          cap.textTenglish = window.transliterationEngine.toTenglish(val);
        } else {
          cap.textTenglish = val;
        }
        window.appStore.updateCurrentProject({ captions: project.captions });
        this.renderCaptionOverlay();
        if (window.timelineController) window.timelineController.render();
      });

      card.appendChild(timeSpan);
      card.appendChild(textInput);

      card.addEventListener('click', () => {
        this.selectCaption(cap.id);
        this.seek(cap.start);
      });

      listContainer.appendChild(card);
    });
  }

  initInspectorListeners() {
    const onStyleChange = (key, value) => {
      const project = window.appStore.currentProject;
      if (!project) return;

      if (this.selectedCaptionId) {
        const caption = project.captions.find(c => c.id === this.selectedCaptionId);
        if (caption) {
          caption[key] = value;
          window.appStore.updateCurrentProject({ captions: project.captions });
          this.renderCaptionOverlay();
        }
      }
    };

    document.getElementById('fontSizeInput')?.addEventListener('input', (e) => onStyleChange('fontSize', Number(e.target.value)));
    document.getElementById('fontFamilySelect')?.addEventListener('change', (e) => onStyleChange('fontFamily', e.target.value));
    document.getElementById('textColorInput')?.addEventListener('input', (e) => onStyleChange('color', e.target.value));
    document.getElementById('highlightColorInput')?.addEventListener('input', (e) => onStyleChange('highlightColor', e.target.value));
    document.getElementById('strokeWidthInput')?.addEventListener('input', (e) => onStyleChange('strokeWidth', Number(e.target.value)));
    document.getElementById('strokeColorInput')?.addEventListener('input', (e) => onStyleChange('strokeColor', e.target.value));
    document.getElementById('shadowBlurInput')?.addEventListener('input', (e) => onStyleChange('shadowBlur', Number(e.target.value)));
    document.getElementById('bubbleToggle')?.addEventListener('change', (e) => onStyleChange('hasBubble', e.target.checked));
    document.getElementById('bubbleColorInput')?.addEventListener('input', (e) => onStyleChange('bubbleColor', e.target.value));
    document.getElementById('animationSelect')?.addEventListener('change', (e) => onStyleChange('animation', e.target.value));

    // Apply to All Button
    document.getElementById('applyAllBtn')?.addEventListener('click', () => {
      const project = window.appStore.currentProject;
      if (!project || !this.selectedCaptionId) return;
      const selected = project.captions.find(c => c.id === this.selectedCaptionId);
      if (!selected) return;

      project.captions.forEach(c => {
        c.fontFamily = selected.fontFamily;
        c.fontSize = selected.fontSize;
        c.fontWeight = selected.fontWeight;
        c.color = selected.color;
        c.highlightColor = selected.highlightColor;
        c.strokeColor = selected.strokeColor;
        c.strokeWidth = selected.strokeWidth;
        c.shadowBlur = selected.shadowBlur;
        c.shadowColor = selected.shadowColor;
        c.hasBubble = selected.hasBubble;
        c.bubbleColor = selected.bubbleColor;
        c.bubbleRadius = selected.bubbleRadius;
        c.animation = selected.animation;
        c.y = selected.y;
      });

      window.appStore.updateCurrentProject({ captions: project.captions });
      this.renderCaptionOverlay();
      window.showToast('Applied styling to all captions! ✨');
    });
  }

  syncInspectorValues() {
    const project = window.appStore.currentProject;
    if (!project || !this.selectedCaptionId) return;

    const caption = project.captions.find(c => c.id === this.selectedCaptionId);
    if (!caption) return;

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };

    setVal('fontSizeInput', caption.fontSize || 28);
    setVal('fontFamilySelect', caption.fontFamily || "'Plus Jakarta Sans', sans-serif");
    setVal('textColorInput', caption.color || '#ffffff');
    setVal('highlightColorInput', caption.highlightColor || '#facc15');
    setVal('strokeWidthInput', caption.strokeWidth || 0);
    setVal('strokeColorInput', caption.strokeColor || '#000000');
    setVal('shadowBlurInput', caption.shadowBlur || 0);
    setVal('bubbleColorInput', caption.bubbleColor || '#000000');
    setVal('animationSelect', caption.animation || 'karaoke');

    const bubbleToggle = document.getElementById('bubbleToggle');
    if (bubbleToggle) bubbleToggle.checked = !!caption.hasBubble;
  }
}

window.EditorController = EditorController;
