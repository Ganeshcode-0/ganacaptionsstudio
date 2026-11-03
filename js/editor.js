/**
 * Gana Caption Studio - Desktop Editor Controller
 * CapCut-grade direct manipulation engine:
 * - 8-point transform box (corners, edges, rotation handle with stalk, center pivot)
 * - Pointer Events with setPointerCapture & 60 FPS rAF loop
 * - Magnetic center axis snapping (±1.5%) with visual alignment guides
 * - 9:16 vertical Reels/Shorts safe area HUD overlay
 * - Inline double-click text editing with auto-transliteration
 * - Multitrack playhead splitting (S shortcut) and frame stepping (1/30s)
 * - Full two-way synchronized inspector (Transform, Typography, Appearance, Motion)
 */

const GANA_MOTION = {
  ease: {
    c3: 'cubic-bezier(.215, .61, .355, 1)',
    io3: 'cubic-bezier(.645, .045, .355, 1)',
    ov: 'cubic-bezier(.34, 1.56, .64, 1)',
    in3: 'cubic-bezier(.55, .055, .675, .19)'
  },
  getEntrance(preset) {
    switch (preset) {
      case 'fade':
        return { k: [{ opacity: 0 }, { opacity: 1 }], e: this.ease.c3, d: 420 };
      case 'pop':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.6)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 450
        };
      case 'bounce':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0)', offset: 0 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1.15)', offset: 0.55 },
            { transform: 'translate(-50%, -50%) scale(0.95)', offset: 0.78 },
            { transform: 'translate(-50%, -50%) scale(1)', offset: 1 }
          ],
          e: 'ease-out',
          d: 520
        };
      case 'posscale':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 40px)) scale(0.9)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.c3,
          d: 480
        };
      case 'posrot':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 35px)) rotate(-8deg)' },
            { opacity: 1, transform: 'translate(-50%, -50%) rotate(0deg)' }
          ],
          e: this.ease.c3,
          d: 500
        };
      case 'ovps':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 55px)) scale(0.85)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      // --- PREMIERE PRO MOGRT & TXTFX ANIMATIONS ---
      case 'butter_up':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 45px)) scale(0.92)' },
            { opacity: 0.85, transform: 'translate(-50%, calc(-50% - 4px)) scale(1.02)', offset: 0.7 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: 'cubic-bezier(0.16, 1, 0.3, 1)',
          d: 480
        };
      case 'jitter_shine':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 20px)) scale(0.85)', filter: 'brightness(1.8) drop-shadow(0 0 16px #fff)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1.05)', filter: 'brightness(1.3) drop-shadow(0 0 12px #ffe600)', offset: 0.6 },
            { transform: 'translate(-50%, -50%) scale(1)', filter: 'brightness(1)' }
          ],
          e: this.ease.ov,
          d: 520
        };
      case 'static_shine':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.9)', filter: 'drop-shadow(0 0 20px rgba(255,255,255,0.9))' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', filter: 'drop-shadow(0 0 4px rgba(255,255,255,0.3))' }
          ],
          e: this.ease.c3,
          d: 450
        };
      case 'zoom_in':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.35)', filter: 'blur(8px)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1.08)', filter: 'blur(0px)', offset: 0.65 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 460
        };
      case 'down_blur':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 60px))', filter: 'blur(10px)' },
            { opacity: 1, transform: 'translate(-50%, -50%)', filter: 'blur(0px)' }
          ],
          e: this.ease.c3,
          d: 440
        };
      case 'up_blur':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 60px))', filter: 'blur(10px)' },
            { opacity: 1, transform: 'translate(-50%, -50%)', filter: 'blur(0px)' }
          ],
          e: this.ease.c3,
          d: 440
        };
      case 'left_blur':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% - 70px), -50%)', filter: 'blur(10px)' },
            { opacity: 1, transform: 'translate(-50%, -50%)', filter: 'blur(0px)' }
          ],
          e: this.ease.c3,
          d: 440
        };
      case 'right_blur':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% + 70px), -50%)', filter: 'blur(10px)' },
            { opacity: 1, transform: 'translate(-50%, -50%)', filter: 'blur(0px)' }
          ],
          e: this.ease.c3,
          d: 440
        };
      case 'bounce_shrink':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 50px)) scale(1.3)' },
            { opacity: 1, transform: 'translate(-50%, calc(-50% + 8px)) scale(0.92)', offset: 0.6 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      case 'bounce_expand':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 40px)) scale(0.7)' },
            { opacity: 1, transform: 'translate(-50%, calc(-50% - 8px)) scale(1.15)', offset: 0.6 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      case 'ocean_waves':
      case 'wave':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 30px)) rotate(-4deg)' },
            { opacity: 0.85, transform: 'translate(-50%, calc(-50% - 10px)) rotate(3deg)', offset: 0.45 },
            { transform: 'translate(-50%, calc(-50% + 5px)) rotate(-2deg)', offset: 0.75 },
            { opacity: 1, transform: 'translate(-50%, -50%) rotate(0deg)' }
          ],
          e: 'ease-out',
          d: 580
        };
      case 'spinning_butter':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 40px)) perspective(600px) rotateY(-45deg) scale(0.8)' },
            { opacity: 1, transform: 'translate(-50%, -50%) perspective(600px) rotateY(0deg) scale(1)' }
          ],
          e: this.ease.ov,
          d: 520
        };
      case 'rock_solidance':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 90px)) scale(1.4)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.6 },
            { transform: 'translate(-50%, calc(-50% - 6px)) scale(1.03)', offset: 0.75 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 480
        };
      case 'cracked':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.7) skewX(-15deg)', filter: 'drop-shadow(-4px 0 #ef4444) drop-shadow(4px 0 #38bdf8)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1.08) skewX(8deg)', offset: 0.5 },
            { transform: 'translate(-50%, -50%) scale(1) skewX(0deg)', filter: 'none' }
          ],
          e: 'ease-out',
          d: 460
        };
      case 'slide_collide':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(1.3) letter-spacing(0.2em)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(0.95) letter-spacing(-0.04em)', offset: 0.65 },
            { transform: 'translate(-50%, -50%) scale(1) letter-spacing(normal)' }
          ],
          e: this.ease.ov,
          d: 520
        };
      case 'santhosham':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 50px)) scale(0.6)' },
            { opacity: 1, transform: 'translate(-50%, calc(-50% - 15px)) scale(1.2)', offset: 0.55 },
            { transform: 'translate(-50%, calc(-50% + 5px)) scale(0.95)', offset: 0.8 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 540
        };
      case 'txtfx_stagger':
      case 'txtfx_elastic':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 35px)) scale(0.85)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
          d: 450
        };
      case 'none':
        return null;
      case 'down_slide':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 50px))' },
            { opacity: 1, transform: 'translate(-50%, -50%)' }
          ],
          e: this.ease.c3,
          d: 420
        };
      case 'up_slide':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 50px))' },
            { opacity: 1, transform: 'translate(-50%, -50%)' }
          ],
          e: this.ease.c3,
          d: 420
        };
      case 'left_slide':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% - 60px), -50%)' },
            { opacity: 1, transform: 'translate(-50%, -50%)' }
          ],
          e: this.ease.c3,
          d: 420
        };
      case 'right_slide':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% + 60px), -50%)' },
            { opacity: 1, transform: 'translate(-50%, -50%)' }
          ],
          e: this.ease.c3,
          d: 420
        };
      case 'down_bounce':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 60px)) scale(1.15)' },
            { opacity: 1, transform: 'translate(-50%, calc(-50% + 8px)) scale(0.95)', offset: 0.65 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      case 'up_bounce':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 60px)) scale(0.85)' },
            { opacity: 1, transform: 'translate(-50%, calc(-50% - 10px)) scale(1.1)', offset: 0.65 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      case 'left_bounce':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% - 60px), -50%) scale(0.85)' },
            { opacity: 1, transform: 'translate(calc(-50% + 10px), -50%) scale(1.08)', offset: 0.65 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      case 'right_bounce':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% + 60px), -50%) scale(0.85)' },
            { opacity: 1, transform: 'translate(calc(-50% - 10px), -50%) scale(1.08)', offset: 0.65 },
            { transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: this.ease.ov,
          d: 500
        };
      case 'ovpsr':
      default:
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 55px)) rotate(-10deg) scale(0.85)' },
            { opacity: 1, transform: 'translate(-50%, -50%) rotate(0deg) scale(1)' }
          ],
          e: this.ease.ov,
          d: 520
        };
    }
  },
  getExit(preset, blurPx = 14) {
    switch (preset) {
      case 'blurfade':
        return {
          k: [
            { opacity: 1, filter: 'blur(0px)' },
            { opacity: 0, filter: `blur(${blurPx}px)` }
          ],
          e: this.ease.io3,
          d: 300
        };
      case 'cubic':
        return { k: [{ opacity: 1 }, { opacity: 0 }], e: this.ease.in3, d: 280 };
      case 'scaledown':
        return {
          k: [
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' },
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.7)' }
          ],
          e: this.ease.io3,
          d: 280
        };
      case 'pos':
        return {
          k: [
            { opacity: 1, transform: 'translate(-50%, -50%)' },
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 40px))' }
          ],
          e: this.ease.io3,
          d: 280
        };
      case 'smooth':
      default:
        return { k: [{ opacity: 1 }, { opacity: 0 }], e: 'ease-in-out', d: 260 };
    }
  }
};

class EditorController {
  constructor() {
    this.videoEl = document.getElementById('mainVideoPlayer');
    this.overlayLayer = document.getElementById('captionOverlayLayer');
    this.previewFrame = document.getElementById('previewFrame');
    this.playPauseBtn = document.getElementById('playPauseBtn');
    this.timeDisplay = document.getElementById('timeDisplay');

    // Guidelines and HUD elements
    this.guideCenterX = document.getElementById('guideCenterX');
    this.guideCenterY = document.getElementById('guideCenterY');
    this.safeAreaOverlay = document.getElementById('safeAreaOverlay');
    this.hudSafeZoneBtn = document.getElementById('hudSafeZoneBtn');
    this.hudSnappingBtn = document.getElementById('hudSnappingBtn');
    this.hudFullscreenBtn = document.getElementById('hudFullscreenBtn');
    this.sidebarSafeZoneToggle = document.getElementById('sidebarSafeZoneToggle');
    this.sidebarSnappingToggle = document.getElementById('sidebarSnappingToggle');

    // Transform state
    this.selectedCaptionId = null;
    this.currentTime = 0;
    this.isPlaying = false;
    this.snappingEnabled = true;
    this.safeZoneVisible = false;

    // Direct manipulation & rAF interaction cache
    this.currentRenderedCaptionId = null;
    this.currentRenderedElement = null;
    this.hasTriggeredExit = false;
    this.activePointerId = null;
    this.rafPending = false;
    this.manipulationState = null;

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

    // Transport buttons
    this.playPauseBtn?.addEventListener('click', () => this.togglePlay());
    document.getElementById('rewindBtn')?.addEventListener('click', () => this.seek(this.currentTime - 2));
    document.getElementById('forwardBtn')?.addEventListener('click', () => this.seek(this.currentTime + 2));

    // Frame stepping (1 frame @ 30fps = 0.0333s)
    document.getElementById('stepBackBtn')?.addEventListener('click', () => this.stepFrame(-1));
    document.getElementById('stepForwardBtn')?.addEventListener('click', () => this.stepFrame(1));

    // Timeline split button
    document.getElementById('timelineSplitBtn')?.addEventListener('click', () => this.splitActiveCaptionAtPlayhead());

    // Viewport HUD Controls
    this.hudSafeZoneBtn?.addEventListener('click', () => this.toggleSafeZone());
    this.hudSnappingBtn?.addEventListener('click', () => this.toggleSnapping());
    this.hudFullscreenBtn?.addEventListener('click', () => this.toggleFullscreen());

    // Sidebar Toggles
    this.sidebarSafeZoneToggle?.addEventListener('change', (e) => this.setSafeZone(e.target.checked));
    this.sidebarSnappingToggle?.addEventListener('change', (e) => this.setSnapping(e.target.checked));

    // Deselect caption when clicking on blank video stage
    this.previewFrame?.addEventListener('pointerdown', (e) => {
      if (e.target === this.videoEl || e.target === this.overlayLayer || e.target.id === 'editorGuidesLayer') {
        this.selectCaption(null);
      }
    });

    // Global Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      // Don't trigger shortcuts when typing in inputs or contentEditable
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;

      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.code === 'KeyS' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.splitActiveCaptionAtPlayhead();
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        this.toggleSnapping();
      } else if (e.key === ',' || e.code === 'Comma') {
        e.preventDefault();
        this.stepFrame(-1);
      } else if (e.key === '.' || e.code === 'Period') {
        e.preventDefault();
        this.stepFrame(1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (this.selectedCaptionId && e.altKey) {
          this.nudgeSelectedCaption(-1 * (e.shiftKey ? 5 : 1), 0);
        } else {
          this.seek(this.currentTime - (e.shiftKey ? 5 : 1));
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (this.selectedCaptionId && e.altKey) {
          this.nudgeSelectedCaption(1 * (e.shiftKey ? 5 : 1), 0);
        } else {
          this.seek(this.currentTime + (e.shiftKey ? 5 : 1));
        }
      } else if (e.code === 'ArrowUp' && this.selectedCaptionId) {
        e.preventDefault();
        this.nudgeSelectedCaption(0, -1 * (e.shiftKey ? 5 : 1));
      } else if (e.code === 'ArrowDown' && this.selectedCaptionId) {
        e.preventDefault();
        this.nudgeSelectedCaption(0, 1 * (e.shiftKey ? 5 : 1));
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.selectedCaptionId) {
          e.preventDefault();
          this.deleteCaption(this.selectedCaptionId);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) {
          if (window.appStore.redo()) this.loadProject(window.appStore.currentProject);
        } else {
          if (window.appStore.undo()) this.loadProject(window.appStore.currentProject);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        if (window.appStore.redo()) this.loadProject(window.appStore.currentProject);
      }
    });

    // Property Inspector Listeners
    this.initInspectorListeners();
  }

  togglePlay() {
    if (this.videoEl && this.videoEl.src) {
      if (this.videoEl.paused) {
        this.videoEl.play().catch(e => console.warn('Play interrupted:', e));
      } else {
        this.videoEl.pause();
      }
      return;
    }

    // Virtual / Synthetic Playback Clock (for demo projects & blank canvas)
    if (this.isPlaying) {
      this.pauseVirtualPlayback();
    } else {
      this.startVirtualPlayback();
    }
  }

  startVirtualPlayback() {
    this.isPlaying = true;
    if (this.playPauseBtn) this.playPauseBtn.innerHTML = '⏸';
    const project = window.appStore.currentProject;
    const duration = project ? (project.duration || 12) : 12;

    let lastTime = performance.now();
    const tick = (now) => {
      if (!this.isPlaying) return;
      const delta = (now - lastTime) / 1000;
      lastTime = now;

      let next = this.currentTime + delta;
      if (next >= duration) {
        next = 0; // loop seamlessly
      }
      this.currentTime = next;
      this.updateTimeDisplay();
      this.renderCaptionOverlay();
      if (window.timelineController) {
        window.timelineController.updatePlayhead(this.currentTime);
      }
      this.virtualPlayRaf = requestAnimationFrame(tick);
    };

    if (this.virtualPlayRaf) cancelAnimationFrame(this.virtualPlayRaf);
    this.virtualPlayRaf = requestAnimationFrame(tick);
    this.renderCaptionOverlay();
  }

  pauseVirtualPlayback() {
    this.isPlaying = false;
    if (this.virtualPlayRaf) {
      cancelAnimationFrame(this.virtualPlayRaf);
      this.virtualPlayRaf = null;
    }
    if (this.playPauseBtn) this.playPauseBtn.innerHTML = '▶';
    this.renderCaptionOverlay();
  }

  stepFrame(direction = 1) {
    const frameDuration = 1 / 30; // 30 FPS standard
    this.seek(this.currentTime + direction * frameDuration);
  }

  seek(time) {
    const project = window.appStore.currentProject;
    const duration = project ? (project.duration || 12) : (this.videoEl?.duration || 12);
    this.currentTime = Math.max(0, Math.min(duration, time));

    if (this.videoEl && this.videoEl.src) {
      this.videoEl.currentTime = this.currentTime;
    }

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

  toggleSafeZone() {
    this.setSafeZone(!this.safeZoneVisible);
  }

  setSafeZone(visible) {
    this.safeZoneVisible = visible;
    if (this.safeAreaOverlay) {
      this.safeAreaOverlay.classList.toggle('active', visible);
    }
    if (this.hudSafeZoneBtn) {
      this.hudSafeZoneBtn.classList.toggle('active', visible);
    }
    if (this.sidebarSafeZoneToggle) {
      this.sidebarSafeZoneToggle.checked = visible;
    }
  }

  toggleSnapping() {
    this.setSnapping(!this.snappingEnabled);
  }

  setSnapping(enabled) {
    this.snappingEnabled = enabled;
    if (this.hudSnappingBtn) {
      this.hudSnappingBtn.classList.toggle('active', enabled);
    }
    if (this.sidebarSnappingToggle) {
      this.sidebarSnappingToggle.checked = enabled;
    }
    if (!enabled) {
      this.hideGuides();
    }
    window.showToast(`Magnetic Snapping: ${enabled ? 'ON' : 'OFF'} (Key: M)`);
  }

  toggleFullscreen() {
    if (!this.previewFrame) return;
    if (!document.fullscreenElement) {
      this.previewFrame.requestFullscreen().catch(err => {
        window.showToast(`Fullscreen failed: ${err.message}`, 'error');
      });
    } else {
      document.exitFullscreen();
    }
  }

  hideGuides() {
    if (this.guideCenterX) this.guideCenterX.classList.remove('active');
    if (this.guideCenterY) this.guideCenterY.classList.remove('active');
  }

  loadProject(project) {
    if (!project) return;

    this.setAspectRatio(project.aspectRatio || '9:16');

    // Load actual video source
    if (project.videoSrc) {
      this.videoEl.src = project.videoSrc;
      this.videoEl.load();
    } else {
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

  /**
   * Applies active word karaoke and highlighter styles
   * Supports: 'color' (karaoke), 'box' (highlighter marker pill), 'glow' (neon aura), 'bounce' (elastic pop)
   */
  applyWordHighlight(span, isWordActive, captionToShow) {
    if (!span) return;
    const style = captionToShow.highlightStyle || 'color';
    const highlight = captionToShow.highlightColor || '#ffe600';

    if (isWordActive) {
      if (style === 'box') {
        span.className = 'word-span highlight-box active-pop';
        span.style.background = highlight;
        span.style.color = '#05070d';
        span.style.borderRadius = '4px';
        span.style.padding = '2px 7px';
        span.style.webkitTextStroke = '0';
        span.style.textShadow = 'none';
        span.style.boxShadow = `0 0 14px ${highlight}`;
        span.style.transform = 'scale(1.08)';
      } else if (style === 'glow') {
        span.className = 'word-span highlight-glow active-pop';
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 0 16px ${highlight}, 0 0 32px ${highlight}`;
        span.style.transform = 'scale(1.15)';
      } else if (style === 'bounce') {
        span.className = 'word-span highlight-bounce active-pop';
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 4px 14px rgba(74, 222, 128, 0.6)`;
        span.style.transform = 'scale(1.28) translateY(-3px)';
      } else {
        // default 'color'
        span.className = 'word-span word-highlight active-pop';
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 0 14px ${highlight}`;
        span.style.transform = (captionToShow.animation === 'pop' || captionToShow.animation === 'bounce') ? 'scale(1.22)' : 'scale(1.12)';
      }
    } else {
      span.className = 'word-span';
      span.style.color = '';
      span.style.background = '';
      span.style.padding = '';
      span.style.transform = 'scale(1)';
      span.style.textShadow = '';
      span.style.boxShadow = '';
      if (captionToShow.strokeWidth > 0) {
        span.style.webkitTextStroke = `${captionToShow.strokeWidth}px ${captionToShow.strokeColor || '#000000'}`;
      } else {
        span.style.webkitTextStroke = '';
      }
    }
  }

  /**
   * Render the interactive caption overlay in the video preview frame
   */
  renderCaptionOverlay() {
    if (!this.overlayLayer) return;

    const project = window.appStore.currentProject;
    if (!project || !project.captions) {
      this.overlayLayer.innerHTML = '';
      this.currentRenderedCaptionId = null;
      this.currentRenderedElement = null;
      return;
    }

    // When paused, if a caption is selected, show it even if playhead is slightly off
    let captionToShow = this.getActiveCaptionAtCurrentTime();
    if (!captionToShow && !this.isPlaying && this.selectedCaptionId) {
      captionToShow = project.captions.find(c => c.id === this.selectedCaptionId);
    }

    if (!captionToShow) {
      if (this.currentRenderedCaptionId) {
        this.overlayLayer.innerHTML = '';
        this.currentRenderedCaptionId = null;
        this.currentRenderedElement = null;
        this.hasTriggeredExit = false;
        this.hideGuides();
      }
      return;
    }

    const isSelected = captionToShow.id === this.selectedCaptionId && !this.isPlaying;
    const isSameCaption = this.currentRenderedCaptionId === captionToShow.id && this.currentRenderedElement;

    // Fast-path word highlighting during playback without rebuilding DOM
    if (isSameCaption && !isSelected) {
      if (captionToShow.words && captionToShow.words.length > 0) {
        const spans = this.currentRenderedElement.querySelectorAll('span.word-span');
        captionToShow.words.forEach((w, idx) => {
          const span = spans[idx];
          if (!span) return;
          const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
          this.applyWordHighlight(span, isWordActive, captionToShow);
        });
      }

      // Exit animation trigger
      if (this.isPlaying && !this.hasTriggeredExit && captionToShow.exitAnimation && (this.currentTime >= captionToShow.end - 0.32)) {
        const ext = GANA_MOTION.getExit(captionToShow.exitAnimation || 'blurfade');
        if (ext) {
          this.currentRenderedElement.animate(ext.k, { duration: ext.d, easing: ext.e, fill: 'forwards' });
          this.hasTriggeredExit = true;
        }
      }
      return;
    }

    // Build fresh caption element
    this.overlayLayer.innerHTML = '';
    this.currentRenderedCaptionId = captionToShow.id;
    this.hasTriggeredExit = false;

    const capEl = document.createElement('div');
    this.currentRenderedElement = capEl;
    capEl.className = `interactive-caption ${isSelected ? 'selected' : ''}`;
    capEl.dataset.captionId = captionToShow.id;

    // Position & Transform
    capEl.style.left = `${captionToShow.x || 50}%`;
    capEl.style.top = `${captionToShow.y || 78}%`;
    const rot = captionToShow.rotation || 0;
    const scale = captionToShow.scale || 1.0;
    capEl.style.transform = `translate(-50%, -50%) rotate(${rot}deg) scale(${scale})`;

    // Typography
    capEl.style.fontFamily = captionToShow.fontFamily || "'Plus Jakarta Sans', sans-serif";
    capEl.style.fontSize = `${captionToShow.fontSize || 28}px`;
    capEl.style.fontWeight = captionToShow.fontWeight || '800';
    capEl.style.textTransform = captionToShow.textTransform || 'none';
    if (captionToShow.letterSpacing) capEl.style.letterSpacing = captionToShow.letterSpacing;
    if (captionToShow.lineHeight) capEl.style.lineHeight = captionToShow.lineHeight;
    if (captionToShow.opacity !== undefined) capEl.style.opacity = captionToShow.opacity;

    // Fill: Gradient or Solid Color
    if (captionToShow.textGradient) {
      capEl.style.background = captionToShow.textGradient;
      capEl.style.webkitBackgroundClip = 'text';
      capEl.style.webkitTextFillColor = 'transparent';
    } else {
      capEl.style.background = 'transparent';
      capEl.style.webkitBackgroundClip = 'unset';
      capEl.style.webkitTextFillColor = 'unset';
      capEl.style.color = captionToShow.color || '#ffffff';
    }

    // Specular Gleam & Shine FX
    if (captionToShow.hasShine || captionToShow.animation === 'jitter_shine') {
      capEl.classList.add('caption-jitter-shine');
    } else if (captionToShow.animation === 'static_shine') {
      capEl.classList.add('caption-static-shine');
    }

    // Appearance: Stroke
    if (captionToShow.strokeWidth > 0) {
      capEl.style.webkitTextStroke = `${captionToShow.strokeWidth}px ${captionToShow.strokeColor || '#000000'}`;
    }

    // Appearance: 3D Comic Extrusion Depth or Standard Shadow
    if (captionToShow.has3D) {
      const depth = captionToShow.threeDDepth || 4;
      const shadows = [];
      for (let d = 1; d <= depth; d++) {
        shadows.push(`${d}px ${d}px 0 #000000`);
      }
      shadows.push(`${depth + 2}px ${depth + 2}px 14px rgba(0,0,0,0.85)`);
      capEl.style.textShadow = shadows.join(', ');
    } else if (captionToShow.shadowBlur > 0) {
      const sx = captionToShow.shadowX || 0;
      const sy = captionToShow.shadowY !== undefined ? captionToShow.shadowY : 2;
      capEl.style.textShadow = `${sx}px ${sy}px ${captionToShow.shadowBlur}px ${captionToShow.shadowColor || 'rgba(0,0,0,0.8)'}`;
    } else {
      capEl.style.textShadow = 'none';
    }

    // Background Bubble
    if (captionToShow.hasBubble) {
      const bOpacity = captionToShow.bubbleOpacity !== undefined ? captionToShow.bubbleOpacity : 0.85;
      const bColor = captionToShow.bubbleColor || 'rgba(0,0,0,0.7)';
      capEl.style.background = bColor;
      if (bOpacity < 1 && bColor.startsWith('#')) {
        // Convert hex to rgba with opacity
        const r = parseInt(bColor.slice(1, 3), 16);
        const g = parseInt(bColor.slice(3, 5), 16);
        const b = parseInt(bColor.slice(5, 7), 16);
        capEl.style.background = `rgba(${r},${g},${b},${bOpacity})`;
      }
      capEl.style.borderRadius = `${captionToShow.bubbleRadius || 12}px`;
      const padX = captionToShow.bubblePadX || 16;
      const padY = captionToShow.bubblePadY || 8;
      capEl.style.padding = `${padY}px ${padX}px`;
    }

    // Text content container
    const textContainer = document.createElement('div');
    textContainer.className = 'caption-text-content';

    const displayText = window.transliterationEngine.getCaptionText(captionToShow, project.scriptMode);

    if (captionToShow.words && captionToShow.words.length > 0) {
      captionToShow.words.forEach(w => {
        const span = document.createElement('span');
        span.className = 'word-span';
        span.style.margin = '0 4px';
        span.style.display = 'inline-block';

        const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
        this.applyWordHighlight(span, isWordActive, captionToShow);

        span.textContent = project.scriptMode === 'telugu'
          ? (w.text || w.word || '')
          : (w.textTenglish || (w.text && !/[a-zA-Z]/.test(w.text) ? window.transliterationEngine.toTenglish(w.text) : (w.text || w.word || '')));
        textContainer.appendChild(span);
      });
    } else {
      textContainer.textContent = displayText;
    }
    capEl.appendChild(textContainer);

    // Direct Manipulation Engine: Body Pointer Drag
    capEl.addEventListener('pointerdown', (e) => {
      // Don't drag if clicking transform handles or delete button
      if (e.target.classList.contains('transform-handle') ||
          e.target.classList.contains('handle-rot') ||
          e.target.classList.contains('delete-handle') ||
          e.target.isContentEditable) {
        return;
      }
      this.startPointerManipulation(e, captionToShow.id, 'drag', null, capEl);
    });

    // Double-click inline text editing
    textContainer.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.startInlineEditing(textContainer, captionToShow, capEl);
    });

    // If selected, mount CapCut-style 8-point transform handles, rotation handle, and center pivot
    if (isSelected) {
      this.mountTransformControls(capEl, captionToShow);
    }

    this.overlayLayer.appendChild(capEl);

    // Entrance Animation (WAAPI)
    if (this.isPlaying && captionToShow.animation && captionToShow.animation !== 'none' && captionToShow.animation !== 'karaoke') {
      const ent = GANA_MOTION.getEntrance(captionToShow.animation);
      if (ent) {
        capEl.animate(ent.k, { duration: ent.d, easing: ent.e, fill: 'both' });
      }
    }
  }

  /**
   * Mount 8-point transform handles, rotation handle with stalk, center pivot, and delete badge
   */
  mountTransformControls(capEl, caption) {
    // 4 Corner Handles
    const corners = ['nw', 'ne', 'se', 'sw'];
    corners.forEach(pos => {
      const h = document.createElement('div');
      h.className = `transform-handle handle-${pos}`;
      h.title = `Scale caption (${pos.toUpperCase()})`;
      h.addEventListener('pointerdown', (e) => {
        this.startPointerManipulation(e, caption.id, 'scale-corner', pos, capEl);
      });
      capEl.appendChild(h);
    });

    // 4 Edge Handles
    const edges = ['n', 's', 'e', 'w'];
    edges.forEach(pos => {
      const h = document.createElement('div');
      h.className = `transform-handle handle-${pos}`;
      h.title = `Adjust dimension (${pos.toUpperCase()})`;
      h.addEventListener('pointerdown', (e) => {
        this.startPointerManipulation(e, caption.id, 'scale-edge', pos, capEl);
      });
      capEl.appendChild(h);
    });

    // Rotation Handle with Stalk
    const rotHandle = document.createElement('div');
    rotHandle.className = 'handle-rot';
    rotHandle.title = 'Drag to rotate caption (Snap to 0° near center)';
    rotHandle.addEventListener('pointerdown', (e) => {
      this.startPointerManipulation(e, caption.id, 'rotate', 'rot', capEl);
    });
    capEl.appendChild(rotHandle);

    // Center Pivot Indicator
    const pivot = document.createElement('div');
    pivot.className = 'handle-pivot';
    capEl.appendChild(pivot);

    // Delete Badge
    const deleteBtn = document.createElement('div');
    deleteBtn.className = 'delete-handle';
    deleteBtn.innerHTML = '✕';
    deleteBtn.title = 'Delete caption';
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.deleteCaption(caption.id);
    });
    capEl.appendChild(deleteBtn);

    // Floating Quick Style Toolbar (CapCut-grade direct action bar)
    const toolbar = document.createElement('div');
    toolbar.className = 'caption-floating-toolbar';
    toolbar.innerHTML = `
      <button class="cft-btn" data-cft="color" title="Cycle Color Theme">🎨 Color</button>
      <button class="cft-btn" data-cft="stroke" title="Cycle Stroke Outline">✏️ Stroke</button>
      <button class="cft-btn" data-cft="shadow" title="Cycle Shadow & Glow">🌫️ Glow</button>
      <button class="cft-btn" data-cft="anim" title="Cycle Entrance Motion">🎬 Motion</button>
      <div class="cft-divider"></div>
      <button class="cft-btn" data-cft="split" title="Split at Playhead (S)">✂️ Split</button>
      <button class="cft-btn" data-cft="delete" style="color: #ef4444;" title="Delete Layer">🗑️</button>
    `;

    // Prevent toolbar click from initiating drag
    toolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
    toolbar.addEventListener('mousedown', (e) => e.stopPropagation());

    toolbar.querySelector('[data-cft="color"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycleColorTheme(caption);
    });

    toolbar.querySelector('[data-cft="stroke"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycleStroke(caption);
    });

    toolbar.querySelector('[data-cft="shadow"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycleShadow(caption);
    });

    toolbar.querySelector('[data-cft="anim"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycleAnimation(caption);
    });

    toolbar.querySelector('[data-cft="split"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.splitActiveCaptionAtPlayhead();
    });

    toolbar.querySelector('[data-cft="delete"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.deleteCaption(caption.id);
    });

    capEl.appendChild(toolbar);
  }

  /**
   * Apply a style preset directly to selected caption (or all captions if none selected)
   */
  applyCaptionPreset(styleObj, toastMsg) {
    const project = window.appStore.currentProject;
    if (!project || !project.captions) return;

    if (this.selectedCaptionId) {
      const caption = project.captions.find(c => c.id === this.selectedCaptionId);
      if (caption) {
        Object.assign(caption, styleObj);
        window.appStore.updateCurrentProject({ captions: project.captions });
        this.currentRenderedCaptionId = null;
        this.renderCaptionOverlay();
        this.syncInspectorValues();
        this.renderSidebarList();
        if (toastMsg) window.showToast(toastMsg);
      }
    } else {
      project.captions.forEach(c => Object.assign(c, styleObj));
      window.appStore.updateCurrentProject({ captions: project.captions });
      this.currentRenderedCaptionId = null;
      this.renderCaptionOverlay();
      this.renderSidebarList();
      if (toastMsg) window.showToast(`${toastMsg} (All Captions)`);
    }
  }

  cycleStroke(caption) {
    const strokePresets = [
      { strokeWidth: 0, strokeColor: 'transparent', name: 'No Stroke' },
      { strokeWidth: 1.5, strokeColor: '#000000', name: 'Thin 1.5px' },
      { strokeWidth: 3, strokeColor: '#000000', name: 'Viral Bold 3px' },
      { strokeWidth: 3.5, strokeColor: '#000000', name: 'Premiere Pro MOGRT 3.5px' },
      { strokeWidth: 5, strokeColor: '#000000', name: 'Sticker 5px' },
      { strokeWidth: 2, strokeColor: '#fbbf24', name: 'Gold Bronze 2px' },
      { strokeWidth: 2, strokeColor: '#5fe3ee', name: 'Neon Cyan' },
      { strokeWidth: 2.5, strokeColor: '#ffe600', name: 'Neon Yellow' }
    ];

    const currentWidth = caption.strokeWidth || 0;
    let nextIdx = (strokePresets.findIndex(p => Math.abs(p.strokeWidth - currentWidth) < 0.5) + 1) % strokePresets.length;
    const next = strokePresets[nextIdx];

    this.applyCaptionPreset({ strokeWidth: next.strokeWidth, strokeColor: next.strokeColor }, `Stroke: ${next.name}`);
  }

  cycleShadow(caption) {
    const shadowPresets = [
      { shadowBlur: 0, shadowColor: 'transparent', shadowX: 0, shadowY: 0, name: 'No Shadow' },
      { shadowBlur: 14, shadowColor: 'rgba(0,0,0,0.7)', shadowX: 0, shadowY: 3, name: 'Cinema Diffuse' },
      { shadowBlur: 20, shadowColor: 'rgba(0,0,0,0.95)', shadowX: 0, shadowY: 6, name: 'Deep Drop' },
      { shadowBlur: 16, shadowColor: 'rgba(0,0,0,0.9)', shadowX: 0, shadowY: 5, name: 'Premiere Drop 16px' },
      { shadowBlur: 18, shadowColor: '#ffe600', shadowX: 0, shadowY: 0, name: 'Yellow Glow' },
      { shadowBlur: 20, shadowColor: '#5fe3ee', shadowX: 0, shadowY: 0, name: 'Cyan Aura' },
      { shadowBlur: 20, shadowColor: '#10b981', shadowX: 0, shadowY: 0, name: 'Emerald Wealth Glow' },
      { shadowBlur: 8, shadowColor: 'rgba(0,0,0,0.9)', shadowX: 4, shadowY: 4, has3D: true, name: '3D Comic Extrusion' }
    ];

    const currentBlur = caption.shadowBlur || 0;
    let nextIdx = (shadowPresets.findIndex(p => Math.abs(p.shadowBlur - currentBlur) < 3) + 1) % shadowPresets.length;
    const next = shadowPresets[nextIdx];

    this.applyCaptionPreset({
      shadowBlur: next.shadowBlur,
      shadowColor: next.shadowColor,
      shadowX: next.shadowX,
      shadowY: next.shadowY,
      has3D: !!next.has3D
    }, `Shadow: ${next.name}`);
  }

  cycleAnimation(caption) {
    const animPresets = ['ovpsr', 'ovps', 'butter_up', 'jitter_shine', 'static_shine', 'zoom_in', 'down_blur', 'up_blur', 'left_blur', 'bounce_shrink', 'ocean_waves', 'spinning_butter', 'rock_solidance', 'cracked', 'slide_collide', 'santhosham', 'txtfx_stagger', 'pop', 'bounce', 'posscale', 'karaoke', 'fade'];
    const current = caption.animation || 'ovpsr';
    let nextIdx = (animPresets.indexOf(current) + 1) % animPresets.length;
    const next = animPresets[nextIdx];

    this.applyCaptionPreset({ animation: next }, `Motion: ${next.toUpperCase()}`);

    // Trigger entrance preview
    const ent = GANA_MOTION.getEntrance(next);
    if (ent && this.currentRenderedElement) {
      this.currentRenderedElement.animate(ent.k, { duration: ent.d, easing: ent.e, fill: 'both' });
    }
  }

  cycleColorTheme(caption) {
    const colorThemes = [
      { color: '#f4ead5', highlightColor: '#ffffff', name: 'Gana Hero (Cream + White)' },
      { color: '#ffffff', highlightColor: '#ffe600', name: 'Smett Viral (White + Yellow)' },
      { color: '#f4ead5', highlightColor: '#5fe3ee', name: 'Tech Cyan (Cream + Cyan)' },
      { color: '#ffffff', highlightColor: '#4ade80', name: 'Hormozi Lime (White + Green)' },
      { color: '#ffffff', highlightColor: '#ff5722', name: 'Action Punch (White + Red)' },
      { color: '#fef08a', highlightColor: '#facc15', name: 'Luxury Gold (Gold + Yellow)' }
    ];

    const curHighlight = caption.highlightColor || '#facc15';
    let nextIdx = (colorThemes.findIndex(t => t.highlightColor.toLowerCase() === curHighlight.toLowerCase()) + 1) % colorThemes.length;
    const next = colorThemes[nextIdx];

    this.applyCaptionPreset({ color: next.color, highlightColor: next.highlightColor }, `Theme: ${next.name}`);
  }

  /**
   * High-Performance Pointer Manipulation Engine
   * Utilizes setPointerCapture, rAF-isolated style updates, and single-history commit
   */
  startPointerManipulation(e, captionId, mode, handleType, capEl) {
    e.stopPropagation();
    e.preventDefault();

    if (this.activePointerId !== null) return;
    this.selectCaption(captionId);

    const project = window.appStore.currentProject;
    const caption = project.captions.find(c => c.id === captionId);
    if (!caption) return;

    const frameRect = this.previewFrame.getBoundingClientRect();
    const capRect = capEl.getBoundingClientRect();

    // Center coordinate in screen space
    const centerX = capRect.left + capRect.width / 2;
    const centerY = capRect.top + capRect.height / 2;

    this.activePointerId = e.pointerId;
    e.target.setPointerCapture(e.pointerId);

    this.manipulationState = {
      pointerId: e.pointerId,
      targetEl: e.target,
      capEl,
      captionId,
      mode,
      handleType,
      startX: e.clientX,
      startY: e.clientY,
      initialX: caption.x !== undefined ? caption.x : 50,
      initialY: caption.y !== undefined ? caption.y : 78,
      initialScale: caption.scale || 1.0,
      initialRotation: caption.rotation || 0,
      initialFontSize: caption.fontSize || 28,
      frameWidth: frameRect.width,
      frameHeight: frameRect.height,
      centerX,
      centerY,
      currentX: caption.x !== undefined ? caption.x : 50,
      currentY: caption.y !== undefined ? caption.y : 78,
      currentScale: caption.scale || 1.0,
      currentRotation: caption.rotation || 0
    };

    const onPointerMove = (moveEvent) => {
      if (this.activePointerId !== moveEvent.pointerId || !this.manipulationState) return;

      const state = this.manipulationState;
      const dx = moveEvent.clientX - state.startX;
      const dy = moveEvent.clientY - state.startY;

      if (state.mode === 'drag') {
        let pctX = state.initialX + (dx / state.frameWidth) * 100;
        let pctY = state.initialY + (dy / state.frameHeight) * 100;

        // Shift key: constrain to horizontal or vertical movement
        if (moveEvent.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) {
            pctY = state.initialY;
          } else {
            pctX = state.initialX;
          }
        }

        // Magnetic Snapping (±1.5% threshold to 50% axes)
        if (this.snappingEnabled) {
          if (Math.abs(pctX - 50) < 1.6) {
            pctX = 50;
            if (this.guideCenterX) this.guideCenterX.classList.add('active');
          } else {
            if (this.guideCenterX) this.guideCenterX.classList.remove('active');
          }

          if (Math.abs(pctY - 50) < 1.6) {
            pctY = 50;
            if (this.guideCenterY) this.guideCenterY.classList.add('active');
          } else {
            if (this.guideCenterY) this.guideCenterY.classList.remove('active');
          }
        }

        state.currentX = Math.max(5, Math.min(95, Number(pctX.toFixed(1))));
        state.currentY = Math.max(5, Math.min(95, Number(pctY.toFixed(1))));

      } else if (state.mode === 'rotate') {
        const startAngle = Math.atan2(state.startY - state.centerY, state.startX - state.centerX) * (180 / Math.PI);
        const currentAngle = Math.atan2(moveEvent.clientY - state.centerY, moveEvent.clientX - state.centerX) * (180 / Math.PI);
        let rot = Math.round(state.initialRotation + (currentAngle - startAngle));

        // Normalize between -180 and 180
        while (rot > 180) rot -= 360;
        while (rot < -180) rot += 360;

        // Snap near 0° or 90° if snapping enabled
        if (this.snappingEnabled) {
          if (Math.abs(rot) < 3) rot = 0;
          if (Math.abs(rot - 90) < 3) rot = 90;
          if (Math.abs(rot + 90) < 3) rot = -90;
        }

        state.currentRotation = rot;

      } else if (state.mode === 'scale-corner' || state.mode === 'scale-edge') {
        // Distance-based proportional scaling around center
        const initDist = Math.hypot(state.startX - state.centerX, state.startY - state.centerY);
        const currDist = Math.hypot(moveEvent.clientX - state.centerX, moveEvent.clientY - state.centerY);
        const ratio = currDist / Math.max(10, initDist);

        let newScale = state.initialScale * ratio;
        newScale = Math.max(0.4, Math.min(3.0, Number(newScale.toFixed(2))));
        state.currentScale = newScale;
      }

      // Schedule fast rAF style update
      if (!this.rafPending) {
        this.rafPending = true;
        requestAnimationFrame(() => {
          this.rafPending = false;
          if (!this.manipulationState) return;

          const s = this.manipulationState;
          s.capEl.style.left = `${s.currentX}%`;
          s.capEl.style.top = `${s.currentY}%`;
          s.capEl.style.transform = `translate(-50%, -50%) rotate(${s.currentRotation}deg) scale(${s.currentScale})`;

          // Real-time synchronization with inspector numeric controls
          this.syncInspectorDirect(s.currentX, s.currentY, s.currentScale, s.currentRotation);
        });
      }
    };

    const onPointerUp = (upEvent) => {
      if (this.activePointerId !== upEvent.pointerId) return;

      try {
        state.targetEl.releasePointerCapture(upEvent.pointerId);
      } catch (err) {}

      this.activePointerId = null;
      this.hideGuides();

      const finalState = this.manipulationState;
      this.manipulationState = null;

      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);

      if (!finalState) return;

      // Commit finalized values to store (creates exactly 1 undo entry)
      caption.x = finalState.currentX;
      caption.y = finalState.currentY;
      caption.scale = finalState.currentScale;
      caption.rotation = finalState.currentRotation;

      window.appStore.updateCurrentProject({ captions: project.captions });
      this.syncInspectorValues();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  /**
   * Inline Double-Click Text Editing
   */
  startInlineEditing(textContainer, caption, capEl) {
    textContainer.contentEditable = 'true';
    capEl.classList.add('inline-editing');

    // Select text content
    const range = document.createRange();
    range.selectNodeContents(textContainer);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    textContainer.focus();

    const commitText = () => {
      textContainer.contentEditable = 'false';
      capEl.classList.remove('inline-editing');

      const project = window.appStore.currentProject;
      if (!project) return;

      const newText = textContainer.textContent.trim();
      if (newText) {
        if (project.scriptMode === 'telugu') {
          caption.text = newText;
          caption.textTenglish = window.transliterationEngine.toTenglish(newText);
        } else {
          caption.textTenglish = newText;
        }

        // Re-generate word segments if available
        if (caption.words && caption.words.length > 0) {
          const splitWords = newText.split(/\s+/);
          const totalDur = caption.end - caption.start;
          const wordDur = totalDur / splitWords.length;
          caption.words = splitWords.map((w, i) => ({
            text: w,
            start: Number((caption.start + i * wordDur).toFixed(2)),
            end: Number((caption.start + (i + 1) * wordDur).toFixed(2))
          }));
        }

        window.appStore.updateCurrentProject({ captions: project.captions });
        this.renderSidebarList();
        if (window.timelineController) window.timelineController.render();
      }
      this.renderCaptionOverlay();
    };

    textContainer.addEventListener('blur', commitText, { once: true });
    textContainer.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        textContainer.blur();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this.renderCaptionOverlay();
      }
    });
  }

  /**
   * Split active caption at current playhead position (Shortcut: S)
   */
  splitActiveCaptionAtPlayhead() {
    const project = window.appStore.currentProject;
    if (!project || !project.captions) return;

    // Find caption spanning current playhead
    const target = project.captions.find(c => this.currentTime > c.start + 0.15 && this.currentTime < c.end - 0.15);
    if (!target) {
      window.showToast('Position playhead inside a caption block to split (Shortcut: S)', 'info');
      return;
    }

    const splitTime = Number(this.currentTime.toFixed(2));
    const originalEnd = target.end;

    // First half keeps target
    target.end = splitTime;

    // Second half gets clone of style & attributes
    const clone = {
      ...JSON.parse(JSON.stringify(target)),
      id: `c_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
      start: splitTime,
      end: originalEnd
    };

    // Split words proportionally
    if (target.words && target.words.length > 0) {
      const wordsA = target.words.filter(w => w.end <= splitTime);
      const wordsB = target.words.filter(w => w.start >= splitTime);

      target.words = wordsA;
      clone.words = wordsB;
    }

    const updated = [...project.captions, clone].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ captions: updated });
    this.selectCaption(clone.id);
    this.renderSidebarList();
    if (window.timelineController) window.timelineController.render();
    window.showToast('Caption split at playhead ✂️');
  }

  /**
   * Keyboard arrow nudge selected caption position
   */
  nudgeSelectedCaption(dx, dy) {
    const project = window.appStore.currentProject;
    if (!project || !this.selectedCaptionId) return;

    const caption = project.captions.find(c => c.id === this.selectedCaptionId);
    if (!caption) return;

    caption.x = Math.max(5, Math.min(95, (caption.x !== undefined ? caption.x : 50) + dx));
    caption.y = Math.max(5, Math.min(95, (caption.y !== undefined ? caption.y : 78) + dy));

    window.appStore.updateCurrentProject({ captions: project.captions });
    this.renderCaptionOverlay();
    this.syncInspectorValues();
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
        newCap.scale = selected.scale;
        newCap.rotation = selected.rotation;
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

      // Style badges on transcript card
      const badges = document.createElement('div');
      badges.className = 'caption-card-badges';
      const animName = cap.animation || 'karaoke';
      const strokeLabel = cap.strokeWidth ? `${cap.strokeWidth}px stroke` : 'no stroke';
      const shadowLabel = cap.shadowBlur ? `${cap.shadowBlur}px glow` : 'no shadow';

      badges.innerHTML = `
        <span class="caption-tag-pill" style="border-color: rgba(56,189,248,0.3); color: var(--accent-cyan);">🎬 ${animName}</span>
        <span class="caption-tag-pill">✏️ ${strokeLabel}</span>
        <span class="caption-tag-pill">🌫️ ${shadowLabel}</span>
        <span class="caption-tag-pill" style="display:flex; align-items:center; gap:3px;">
          <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${cap.color || '#fff'};"></span>
          <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${cap.highlightColor || '#ffe600'};"></span>
        </span>
      `;
      card.appendChild(badges);

      card.addEventListener('click', () => {
        this.selectCaption(cap.id);
        this.seek(cap.start);
      });

      listContainer.appendChild(card);
    });
  }

  /**
   * Inspector Controls Synchronization
   */
  initInspectorListeners() {
    const onStyleChange = (key, value) => {
      const project = window.appStore.currentProject;
      if (!project || !this.selectedCaptionId) return;

      const caption = project.captions.find(c => c.id === this.selectedCaptionId);
      if (caption) {
        caption[key] = value;
        window.appStore.updateCurrentProject({ captions: project.captions });
        this.currentRenderedCaptionId = null;
        this.renderCaptionOverlay();
      }
    };

    // Transform Tab Listeners
    document.getElementById('posXInput')?.addEventListener('input', (e) => {
      onStyleChange('x', Number(e.target.value));
    });

    document.getElementById('posYInput')?.addEventListener('input', (e) => {
      onStyleChange('y', Number(e.target.value));
    });

    document.getElementById('scaleInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('scaleValueLabel');
      if (label) label.textContent = `${val.toFixed(2)}x`;
      onStyleChange('scale', val);
    });

    document.getElementById('rotationInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('rotationValueLabel');
      if (label) label.textContent = `${val}°`;
      onStyleChange('rotation', val);
    });

    document.getElementById('opacityInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('opacityValueLabel');
      if (label) label.textContent = `${val}%`;
      onStyleChange('opacity', val / 100);
    });

    // Quick Alignment Grid Buttons
    document.querySelectorAll('.align-grid-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        if (btn.dataset.alignX !== undefined) {
          const val = Number(btn.dataset.alignX);
          const input = document.getElementById('posXInput');
          if (input) input.value = val;
          onStyleChange('x', val);
        } else if (btn.dataset.alignY !== undefined) {
          const val = Number(btn.dataset.alignY);
          const input = document.getElementById('posYInput');
          if (input) input.value = val;
          onStyleChange('y', val);
        }
      });
    });

    // Font & Typography Tab Listeners
    document.getElementById('fontSizeInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('fontSizeValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('fontSize', val);
    });

    document.getElementById('fontFamilySelect')?.addEventListener('change', (e) => onStyleChange('fontFamily', e.target.value));

    document.getElementById('fontWeightSelect')?.addEventListener('change', (e) => onStyleChange('fontWeight', e.target.value));

    document.getElementById('textTransformSelect')?.addEventListener('change', (e) => onStyleChange('textTransform', e.target.value));

    document.getElementById('letterSpacingInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('letterSpacingValueLabel');
      if (label) label.textContent = `${val}em`;
      onStyleChange('letterSpacing', `${val}em`);
    });

    document.getElementById('lineHeightInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('lineHeightValueLabel');
      if (label) label.textContent = val.toFixed(2);
      onStyleChange('lineHeight', val);
    });

    // Words-per-screen (Pacing) Buttons
    document.querySelectorAll('[data-pacing]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-pacing]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        onStyleChange('pacing', btn.dataset.pacing);
      });
    });

    // Highlight Effect Style Buttons
    document.querySelectorAll('[data-highlight-style]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-highlight-style]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        onStyleChange('highlightStyle', btn.dataset.highlightStyle);
      });
    });

    // 3D Comic Extrusion Depth Listeners
    const threeDToggle = document.getElementById('threeDExtrusionToggle');
    const threeDRow = document.getElementById('threeDControlsRow');
    threeDToggle?.addEventListener('change', (e) => {
      if (threeDRow) threeDRow.style.display = e.target.checked ? 'block' : 'none';
      onStyleChange('has3D', e.target.checked);
    });

    document.getElementById('threeDDepthInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('threeDDepthLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('threeDDepth', val);
    });

    // Appearance Tab Listeners
    document.getElementById('textColorInput')?.addEventListener('input', (e) => {
      onStyleChange('color', e.target.value);
      const hex = document.getElementById('textColorHex');
      if (hex) hex.textContent = e.target.value;
    });

    document.getElementById('highlightColorInput')?.addEventListener('input', (e) => {
      onStyleChange('highlightColor', e.target.value);
      const hex = document.getElementById('highlightColorHex');
      if (hex) hex.textContent = e.target.value;
    });

    document.getElementById('strokeWidthInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('strokeWidthValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('strokeWidth', val);
    });

    document.getElementById('strokeColorInput')?.addEventListener('input', (e) => {
      onStyleChange('strokeColor', e.target.value);
      const hex = document.getElementById('strokeColorHex');
      if (hex) hex.textContent = e.target.value;
    });

    document.getElementById('shadowBlurInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('shadowBlurValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('shadowBlur', val);
    });

    document.getElementById('shadowColorInput')?.addEventListener('input', (e) => {
      onStyleChange('shadowColor', e.target.value);
      const hex = document.getElementById('shadowColorHex');
      if (hex) hex.textContent = e.target.value;
    });

    document.getElementById('shadowXInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('shadowXValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('shadowX', val);
    });

    document.getElementById('shadowYInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('shadowYValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('shadowY', val);
    });

    // Color Swatch Preset Buttons
    document.querySelectorAll('.color-swatch').forEach(swatch => {
      swatch.addEventListener('click', () => {
        const target = swatch.dataset.colorTarget;
        const color = swatch.dataset.color;
        if (!target || !color) return;

        if (target === 'textColor') {
          onStyleChange('color', color);
          const picker = document.getElementById('textColorInput');
          const hex = document.getElementById('textColorHex');
          if (picker && color.startsWith('#')) picker.value = color;
          if (hex) hex.textContent = color;
        } else if (target === 'highlightColor') {
          onStyleChange('highlightColor', color);
          const picker = document.getElementById('highlightColorInput');
          const hex = document.getElementById('highlightColorHex');
          if (picker && color.startsWith('#')) picker.value = color;
          if (hex) hex.textContent = color;
        } else if (target === 'strokeColor') {
          onStyleChange('strokeColor', color);
          const picker = document.getElementById('strokeColorInput');
          const hex = document.getElementById('strokeColorHex');
          if (picker && color.startsWith('#')) picker.value = color;
          if (hex) hex.textContent = color;
        } else if (target === 'shadowColor') {
          onStyleChange('shadowColor', color);
          const hex = document.getElementById('shadowColorHex');
          if (hex) hex.textContent = color;
        } else if (target === 'bubbleColor') {
          onStyleChange('bubbleColor', color);
          const hex = document.getElementById('bubbleColorHex');
          if (hex) hex.textContent = color;
        }
      });
    });

    // Effects & Animation Tab Listeners
    document.getElementById('animationSelect')?.addEventListener('change', (e) => onStyleChange('animation', e.target.value));
    document.getElementById('exitSelect')?.addEventListener('change', (e) => onStyleChange('exitAnimation', e.target.value));

    document.getElementById('animSpeedInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('animSpeedValueLabel');
      if (label) label.textContent = `${val.toFixed(1)}x`;
      onStyleChange('animSpeed', val);
    });

    // Preview Entrance Animation Button
    document.getElementById('previewEntranceBtn')?.addEventListener('click', () => {
      if (!this.currentRenderedElement) return;
      const project = window.appStore.currentProject;
      if (!project || !this.selectedCaptionId) return;
      const caption = project.captions.find(c => c.id === this.selectedCaptionId);
      if (!caption) return;

      const ent = GANA_MOTION.getEntrance(caption.animation || 'ovpsr');
      if (ent) {
        this.currentRenderedCaptionId = null;
        this.renderCaptionOverlay();
        setTimeout(() => {
          if (this.currentRenderedElement) {
            const speed = caption.animSpeed || 1.0;
            this.currentRenderedElement.animate(ent.k, {
              duration: ent.d / speed,
              easing: ent.e,
              fill: 'both'
            });
          }
        }, 50);
      }
    });

    // Preview Exit Animation Button
    document.getElementById('previewExitBtn')?.addEventListener('click', () => {
      if (!this.currentRenderedElement) return;
      const project = window.appStore.currentProject;
      if (!project || !this.selectedCaptionId) return;
      const caption = project.captions.find(c => c.id === this.selectedCaptionId);
      if (!caption) return;

      const ext = GANA_MOTION.getExit(caption.exitAnimation || 'blurfade');
      if (ext) {
        const speed = caption.animSpeed || 1.0;
        const anim = this.currentRenderedElement.animate(ext.k, {
          duration: ext.d / speed,
          easing: ext.e,
          fill: 'forwards'
        });
        anim.onfinish = () => {
          this.currentRenderedCaptionId = null;
          this.renderCaptionOverlay();
        };
      }
    });

    // Bubble Tab Listeners
    document.getElementById('bubbleToggle')?.addEventListener('change', (e) => onStyleChange('hasBubble', e.target.checked));

    document.getElementById('bubbleColorInput')?.addEventListener('input', (e) => {
      onStyleChange('bubbleColor', e.target.value);
      const hex = document.getElementById('bubbleColorHex');
      if (hex) hex.textContent = e.target.value;
    });

    document.getElementById('bubbleOpacityInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('bubbleOpacityValueLabel');
      if (label) label.textContent = `${val}%`;
      onStyleChange('bubbleOpacity', val / 100);
    });

    document.getElementById('bubbleRadiusInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('bubbleRadiusValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('bubbleRadius', val);
    });

    document.getElementById('bubblePadXInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('bubblePadXValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('bubblePadX', val);
    });

    document.getElementById('bubblePadYInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('bubblePadYValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('bubblePadY', val);
    });

    // Apply to All Button
    document.getElementById('applyAllBtn')?.addEventListener('click', () => {
      const project = window.appStore.currentProject;
      if (!project || !this.selectedCaptionId) return;
      const selected = project.captions.find(c => c.id === this.selectedCaptionId);
      if (!selected) return;

      const styleKeys = [
        'fontFamily', 'fontSize', 'fontWeight', 'color', 'highlightColor',
        'strokeColor', 'strokeWidth', 'shadowBlur', 'shadowColor', 'shadowX', 'shadowY',
        'hasBubble', 'bubbleColor', 'bubbleRadius', 'bubbleOpacity', 'bubblePadX', 'bubblePadY',
        'animation', 'exitAnimation', 'animSpeed',
        'textTransform', 'letterSpacing', 'lineHeight', 'opacity',
        'y', 'scale', 'rotation'
      ];

      project.captions.forEach(c => {
        styleKeys.forEach(key => {
          if (selected[key] !== undefined) c[key] = selected[key];
        });
      });

      window.appStore.updateCurrentProject({ captions: project.captions });
      this.currentRenderedCaptionId = null;
      this.renderCaptionOverlay();
      window.showToast('Applied styling to all captions! ✨');
    });

    // Caption Show Options: One-Click Preset Listeners (Sidebar Effects & Right Inspector)
    document.querySelectorAll('[data-preset-type]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const type = btn.dataset.presetType;

        if (type === 'animation') {
          const val = btn.dataset.value;
          this.applyCaptionPreset({ animation: val }, `Motion: ${btn.textContent.trim()}`);
          const select = document.getElementById('animationSelect');
          if (select) select.value = val;

          // Play visual entrance preview immediately on the caption
          const ent = GANA_MOTION.getEntrance(val);
          if (ent && this.currentRenderedElement) {
            this.currentRenderedElement.animate(ent.k, { duration: ent.d, easing: ent.e, fill: 'both' });
          }
        } else if (type === 'stroke') {
          const width = Number(btn.dataset.width);
          const color = btn.dataset.color;
          this.applyCaptionPreset({ strokeWidth: width, strokeColor: color }, `Stroke: ${width}px outline`);
        } else if (type === 'shadow') {
          const blur = Number(btn.dataset.blur || 0);
          const color = btn.dataset.color || 'rgba(0,0,0,0.8)';
          const x = Number(btn.dataset.x || 0);
          const y = Number(btn.dataset.y !== undefined ? btn.dataset.y : 2);
          const is3D = btn.dataset.is3d === 'true';
          const hasShine = btn.dataset.shine === 'true';
          this.applyCaptionPreset({ shadowBlur: blur, shadowColor: color, shadowX: x, shadowY: y, has3D: is3D, hasShine: hasShine }, `Shadow: ${blur ? blur + 'px glow' : (is3D ? '3D Comic' : (hasShine ? 'Specular Shine' : 'none'))}`);
        } else if (type === 'colorTheme') {
          const base = btn.dataset.base;
          const highlight = btn.dataset.highlight;
          const gradient = btn.dataset.gradient || null;
          this.applyCaptionPreset({ color: base, highlightColor: highlight, textGradient: gradient }, 'Color Palette Applied ✨');
        }
      });
    });

    // Sidebar Effects Sub-Tabs Switching
    document.querySelectorAll('.effects-sub-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.effects-sub-tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.effects-subtab-pane').forEach(p => {
          p.classList.remove('active');
          p.style.display = 'none';
        });

        btn.classList.add('active');
        const target = document.getElementById(btn.dataset.subtab);
        if (target) {
          target.classList.add('active');
          target.style.display = 'block';
        }
      });
    });
  }

  syncInspectorDirect(x, y, scale, rotation) {
    const posX = document.getElementById('posXInput');
    const posY = document.getElementById('posYInput');
    const scaleIn = document.getElementById('scaleInput');
    const scaleLbl = document.getElementById('scaleValueLabel');
    const rotIn = document.getElementById('rotationInput');
    const rotLbl = document.getElementById('rotationValueLabel');

    if (posX) posX.value = Math.round(x);
    if (posY) posY.value = Math.round(y);
    if (scaleIn) scaleIn.value = scale;
    if (scaleLbl) scaleLbl.textContent = `${Number(scale).toFixed(2)}x`;
    if (rotIn) rotIn.value = rotation;
    if (rotLbl) rotLbl.textContent = `${rotation}°`;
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

    const setLabel = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    // Transform Tab
    setVal('posXInput', caption.x !== undefined ? Math.round(caption.x) : 50);
    setVal('posYInput', caption.y !== undefined ? Math.round(caption.y) : 78);
    setVal('scaleInput', caption.scale || 1.0);
    setLabel('scaleValueLabel', `${(caption.scale || 1.0).toFixed(2)}x`);
    setVal('rotationInput', caption.rotation || 0);
    setLabel('rotationValueLabel', `${caption.rotation || 0}°`);

    const opacityPct = Math.round((caption.opacity !== undefined ? caption.opacity : 1) * 100);
    setVal('opacityInput', opacityPct);
    setLabel('opacityValueLabel', `${opacityPct}%`);

    // Font Tab
    setVal('fontSizeInput', caption.fontSize || 28);
    setLabel('fontSizeValueLabel', `${caption.fontSize || 28}px`);
    setVal('fontFamilySelect', caption.fontFamily || "'Plus Jakarta Sans', sans-serif");
    setVal('fontWeightSelect', caption.fontWeight || '800');
    setVal('textTransformSelect', caption.textTransform || 'none');

    const lsVal = caption.letterSpacing ? parseFloat(caption.letterSpacing) : 0;
    setVal('letterSpacingInput', lsVal);
    setLabel('letterSpacingValueLabel', `${lsVal}em`);

    setVal('lineHeightInput', caption.lineHeight || 1.2);
    setLabel('lineHeightValueLabel', (caption.lineHeight || 1.2).toFixed(2));

    // Pacing Buttons Active State
    const pacingVal = caption.pacing || 'full';
    document.querySelectorAll('[data-pacing]').forEach(b => {
      b.classList.toggle('active', b.dataset.pacing === pacingVal);
    });

    // Appearance Tab
    setVal('textColorInput', caption.color || '#ffffff');
    setLabel('textColorHex', caption.color || '#ffffff');
    setVal('highlightColorInput', caption.highlightColor || '#facc15');
    setLabel('highlightColorHex', caption.highlightColor || '#facc15');

    // Highlight Style Buttons Active State
    const hlStyle = caption.highlightStyle || 'color';
    document.querySelectorAll('[data-highlight-style]').forEach(b => {
      b.classList.toggle('active', b.dataset.highlightStyle === hlStyle);
    });

    // 3D Extrusion
    const threeDToggle = document.getElementById('threeDExtrusionToggle');
    const threeDRow = document.getElementById('threeDControlsRow');
    if (threeDToggle) threeDToggle.checked = Boolean(caption.has3D);
    if (threeDRow) threeDRow.style.display = caption.has3D ? 'block' : 'none';
    setVal('threeDDepthInput', caption.threeDDepth || 4);
    setLabel('threeDDepthLabel', `${caption.threeDDepth || 4}px`);

    setVal('strokeWidthInput', caption.strokeWidth || 0);
    setLabel('strokeWidthValueLabel', `${caption.strokeWidth || 0}px`);
    setVal('strokeColorInput', caption.strokeColor || '#000000');
    setLabel('strokeColorHex', caption.strokeColor || '#000000');

    setVal('shadowBlurInput', caption.shadowBlur || 0);
    setLabel('shadowBlurValueLabel', `${caption.shadowBlur || 0}px`);
    setLabel('shadowColorHex', caption.shadowColor || 'rgba(0,0,0,0.8)');

    setVal('shadowXInput', caption.shadowX || 0);
    setLabel('shadowXValueLabel', `${caption.shadowX || 0}px`);
    setVal('shadowYInput', caption.shadowY !== undefined ? caption.shadowY : 2);
    setLabel('shadowYValueLabel', `${caption.shadowY !== undefined ? caption.shadowY : 2}px`);

    // Effects Tab
    setVal('animationSelect', caption.animation || 'karaoke');
    setVal('exitSelect', caption.exitAnimation || 'blurfade');
    setVal('animSpeedInput', caption.animSpeed || 1.0);
    setLabel('animSpeedValueLabel', `${(caption.animSpeed || 1.0).toFixed(1)}x`);

    // Bubble Tab
    const bubbleToggle = document.getElementById('bubbleToggle');
    if (bubbleToggle) bubbleToggle.checked = !!caption.hasBubble;
    setVal('bubbleColorInput', caption.bubbleColor || '#000000');
    setLabel('bubbleColorHex', caption.bubbleColor || '#000000');

    const bOpacity = Math.round((caption.bubbleOpacity !== undefined ? caption.bubbleOpacity : 0.85) * 100);
    setVal('bubbleOpacityInput', bOpacity);
    setLabel('bubbleOpacityValueLabel', `${bOpacity}%`);

    setVal('bubbleRadiusInput', caption.bubbleRadius || 12);
    setLabel('bubbleRadiusValueLabel', `${caption.bubbleRadius || 12}px`);

    setVal('bubblePadXInput', caption.bubblePadX || 16);
    setLabel('bubblePadXValueLabel', `${caption.bubblePadX || 16}px`);

    setVal('bubblePadYInput', caption.bubblePadY || 8);
    setLabel('bubblePadYValueLabel', `${caption.bubblePadY || 8}px`);
  }
}

window.EditorController = EditorController;
