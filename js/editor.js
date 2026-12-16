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
      case 'fadeCubicIn':
      case 'editorial_italic':
        return { k: [{ opacity: 0 }, { opacity: 1 }], e: 'cubic-bezier(.215, .61, .355, 1)', d: 600 };
      case 'scalePop':
        return {
          k: [
            { opacity: 0, transform: 'scale(0.6)' },
            { opacity: 1, transform: 'scale(1)' }
          ],
          e: 'cubic-bezier(.34, 1.56, .64, 1)',
          d: 600
        };
      case 'overshootPositionScale':
        return {
          k: [
            { opacity: 0, transform: 'translateY(5cqw) scale(0.85)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' }
          ],
          e: 'cubic-bezier(.34, 1.56, .64, 1)',
          d: 600
        };
      case 'cinematic_kinetic':
        return {
          k: [
            { opacity: 0, transform: 'translateY(8px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          e: 'cubic-bezier(.215, .61, .355, 1)',
          d: 550
        };
      case 'mask_rise':
        return {
          k: [
            { opacity: 0, transform: 'translateY(12px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          e: 'cubic-bezier(.16, 1, .3, 1)',
          d: 600
        };
      case 'command_bar':
        return {
          k: [
            { opacity: 0, transform: 'translateY(14px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          e: 'cubic-bezier(.16, 1, .3, 1)',
          d: 500
        };
      case 'metric_counter':
        return {
          k: [
            { opacity: 0, transform: 'translateY(8px)' },
            { opacity: 1, transform: 'translateY(0)' }
          ],
          e: 'cubic-bezier(.16, 1, .3, 1)',
          d: 500
        };
      case 'pop_entrance':
      case 'pop_scale':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.84)', offset: 0 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1.08)', offset: 0.65 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 1 }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 220
        };
      case 'display_callout':
      case 'oversized_pop':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.76)', offset: 0 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1.1)', offset: 0.62 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 1 }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 240
        };
      case 'horizontal_reveal':
      case 'slide_blur':
      case 'wipe_reveal':
        return {
          k: [
            { opacity: 0, transform: 'translate(calc(-50% - 36px), -50%)', filter: 'blur(6px)', offset: 0 },
            { opacity: 1, transform: 'translate(-50%, -50%)', filter: 'blur(0px)', offset: 1 }
          ],
          e: 'cubic-bezier(0.16, 1, 0.3, 1)',
          d: 220
        };
      case 'slide_up':
      case 'gradient_reveal':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 22px))', offset: 0 },
            { opacity: 1, transform: 'translate(-50%, -50%)', offset: 1 }
          ],
          e: 'cubic-bezier(0.16, 1, 0.3, 1)',
          d: 230
        };
      case 'soft_fade':
      case 'fade_up':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 8px))' },
            { opacity: 1, transform: 'translate(-50%, -50%)' }
          ],
          e: 'ease-out',
          d: 200
        };
      case 'blur_focus_script_bloom':
      case 'noir_gold_deblur_sparkle':
        return {
          k: [
            { opacity: 0.15, transform: 'translate(-50%, calc(-50% + 5px)) scale(0.9)', filter: 'blur(7px)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', filter: 'blur(0px)' }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 280
        };
      case 'creator_pop_blur_out':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 6px)) scale(0.88)', offset: 0 },
            { opacity: 1, transform: 'translate(-50%, calc(-50% - 2px)) scale(1.06)', offset: 0.68 },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 1 }
          ],
          e: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
          d: 240
        };
      case 'rapid_word_drop':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% - 10px))' },
            { opacity: 1, transform: 'translate(-50%, -50%)' }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 180
        };
      case 'vertical_scroll_push':
        return {
          k: [
            { opacity: 0, transform: 'translate(-50%, calc(-50% + 18px)) scale(0.94)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 260
        };
      case 'blur_zoom_cobalt_bloom':
        return {
          k: [
            { opacity: 0.25, transform: 'translate(-50%, -50%) scale(1.16)', filter: 'blur(4px)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', filter: 'blur(0px)' }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 240
        };
      case 'hard_impact_slam':
        return {
          k: [
            { opacity: 0.2, transform: 'translate(-50%, -50%) scale(1.24)' },
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }
          ],
          e: 'cubic-bezier(0.22, 1, 0.36, 1)',
          d: 200
        };
      case 'violet_type_script_sweep':
        return {
          k: [
            { opacity: 0.4, clipPath: 'inset(0 100% 0 0)' },
            { opacity: 1, clipPath: 'inset(0 0 0 0)' }
          ],
          e: 'cubic-bezier(0.16, 1, 0.3, 1)',
          d: 260
        };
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
      case 'gaussianBlurFadeEased':
        return {
          k: [
            { opacity: 1, filter: 'blur(0px)' },
            { opacity: 0, filter: 'blur(3px)' }
          ],
          e: 'cubic-bezier(.645, .045, .355, 1)',
          d: 400
        };
      case 'cubicFade':
        return {
          k: [{ opacity: 1 }, { opacity: 0 }],
          e: 'cubic-bezier(.55, .055, .675, .19)',
          d: 350
        };
      case 'scaleDownExit':
        return {
          k: [
            { opacity: 1, transform: 'scale(1)' },
            { opacity: 0, transform: 'scale(0.8)' }
          ],
          e: 'cubic-bezier(.645, .045, .355, 1)',
          d: 350
        };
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
      case 'soft_fade':
        return {
          k: [
            { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' },
            { opacity: 0, transform: 'translate(-50%, -50%) scale(0.96)' }
          ],
          e: 'ease-out',
          d: 150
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
    this.frontOverlayLayer = document.getElementById('captionFrontOverlayLayer');
    this.previewFrame = document.getElementById('previewFrame');
    this.playPauseBtn = document.getElementById('playPauseBtn');
    this.timeDisplay = document.getElementById('timeDisplay');

    // Guidelines and HUD elements
    this.guideCenterX = document.getElementById('guideCenterX');
    this.guideCenterY = document.getElementById('guideCenterY');
    this.safeAreaOverlay = document.getElementById('safeAreaOverlay');
    this.hudMuteBtn = document.getElementById('hudMuteBtn');
    this.hudAttachAudioBtn = document.getElementById('hudAttachAudioBtn');
    this.audioTrackFileInput = document.getElementById('audioTrackFileInput');
    this.attachedAudioEl = null;
    this.hudSafeZoneBtn = document.getElementById('hudSafeZoneBtn');
    this.hudSnappingBtn = document.getElementById('hudSnappingBtn');
    this.hudPersonMaskBtn = document.getElementById('hudPersonMaskBtn');
    this.personFgCanvas = document.getElementById('personForegroundCanvas');
    this.fixedPreviewStage = document.getElementById('fixedPreviewStage');
    this.hudFullscreenBtn = document.getElementById('hudFullscreenBtn');
    this.sidebarSafeZoneToggle = document.getElementById('sidebarSafeZoneToggle');
    this.sidebarSnappingToggle = document.getElementById('sidebarSnappingToggle');

    // Transform & Multi-Layer Selection state
    this.selectedItemType = 'caption';
    this.selectedItemId = null;
    this.selectedCaptionId = null;
    this.currentTime = 0;
    this.isPlaying = false;
    this.isMuted = false;
    this.snappingEnabled = true;
    this.safeZoneVisible = false;
    this.personMaskEnabled = false;

    // Direct manipulation & rAF interaction cache
    this.currentRenderedCaptionId = null;
    this.currentRenderedElement = null;
    this.renderedLayerSignature = null;
    this.renderedLayerRefs = [];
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
      this.renderPersonMaskFrame();
      if (window.timelineController) {
        window.timelineController.updatePlayhead(this.currentTime);
      }
    });

    this.videoEl.addEventListener('play', () => {
      this.isPlaying = true;
      if (this.playPauseBtn) this.playPauseBtn.innerHTML = '⏸';
      this.startVideoPlaybackLoop();
      this.renderCaptionOverlay();
    });

    this.videoEl.addEventListener('pause', () => {
      this.isPlaying = false;
      if (this.playPauseBtn) this.playPauseBtn.innerHTML = '▶';
      this.stopVideoPlaybackLoop();
      this.renderCaptionOverlay();
      this.persistResumePosition();
    });

    this.videoEl.addEventListener('ended', () => {
      this.isPlaying = false;
      if (this.playPauseBtn) this.playPauseBtn.innerHTML = '▶';
      this.stopVideoPlaybackLoop();
      this.renderCaptionOverlay();
      this.persistResumePosition();
    });

    this.videoEl.addEventListener('seeked', () => {
      this.currentTime = this.videoEl.currentTime;
      this.updateTimeDisplay();
      this.renderCaptionOverlay();
      this.renderPersonMaskFrame();
      if (window.timelineController) {
        window.timelineController.updatePlayhead(this.currentTime);
      }
      if (!this._isRestoringProjectState) {
        this.persistResumePosition();
      }
    });

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => this.persistResumePosition());
    }

    this.videoEl.addEventListener('loadeddata', () => {
      this.renderPersonMaskFrame(true);
      try {
        const proj = window.appStore?.currentProject;
        if (proj && !proj.thumbnailDataUrl && this.videoEl.videoWidth > 0 && this.videoEl.videoHeight > 0) {
          const thumbCanvas = document.createElement('canvas');
          const tw = 240;
          const th = Math.max(90, Math.round((this.videoEl.videoHeight / this.videoEl.videoWidth) * tw));
          thumbCanvas.width = tw;
          thumbCanvas.height = th;
          const tctx = thumbCanvas.getContext('2d');
          tctx.drawImage(this.videoEl, 0, 0, tw, th);
          const dataUrl = thumbCanvas.toDataURL('image/jpeg', 0.55);
          if (dataUrl && dataUrl.startsWith('data:image/')) {
            window.appStore.updateCurrentProject({ thumbnailDataUrl: dataUrl }, false);
          }
        }
      } catch (_) {}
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
        if (window.appStore.currentProject.aspectRatio === 'original') {
          this.setAspectRatio('original');
        }
        const pendingTime = Number(this._pendingRestorePlayheadTime);
        if (Number.isFinite(pendingTime) && pendingTime > 0) {
          this._pendingRestorePlayheadTime = null;
          this.seek(Math.min(dur || pendingTime, pendingTime), { skipSave: true });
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

    // Viewport HUD Controls
    this.hudMuteBtn?.addEventListener('click', () => this.toggleMute());
    this.hudAttachAudioBtn?.addEventListener('click', () => {
      this.audioTrackFileInput?.click();
    });
    this.audioTrackFileInput?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        this.attachSeparateAudioTrack(e.target.files[0]);
      }
    });
    this.hudPersonMaskBtn?.addEventListener('click', () => this.togglePersonMask());
    document.getElementById('railMaskingBtn')?.addEventListener('click', () => this.togglePersonMask());
    document.getElementById('toggleCaptionToolsBtn')?.addEventListener('click', () => {
      const drawer = document.getElementById('captionToolsDrawer');
      const btn = document.getElementById('toggleCaptionToolsBtn');
      if (!drawer) return;
      const show = drawer.style.display === 'none';
      drawer.style.display = show ? 'flex' : 'none';
      btn?.classList.toggle('active', show);
    });
    document.getElementById('captionDelayInput')?.addEventListener('input', (e) => {
      const lbl = document.getElementById('captionDelayValueLabel');
      if (lbl) lbl.textContent = `${Number(e.target.value).toFixed(1)}s`;
    });
    document.getElementById('applyCaptionDelayBtn')?.addEventListener('click', () => {
      const delta = Number(document.getElementById('captionDelayInput')?.value || 0);
      const project = window.appStore.currentProject;
      if (!project || !Array.isArray(project.captions) || delta === 0) return;
      project.captions.forEach((c) => {
        const dur = Math.max(0.2, (c.end || 0) - (c.start || 0));
        c.start = Number(Math.max(0, (c.start || 0) + delta).toFixed(2));
        c.end = Number((c.start + dur).toFixed(2));
        if (Array.isArray(c.words)) {
          c.words.forEach((w) => {
            w.start = Number(Math.max(0, (w.start || 0) + delta).toFixed(2));
            w.end = Number(Math.max(w.start + 0.05, (w.end || 0) + delta).toFixed(2));
          });
        }
      });
      window.appStore.updateCurrentProject({ captions: project.captions });
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
      this.renderSidebarList();
      window.timelineController?.render?.();
      window.showToast(`Shifted all captions by ${delta > 0 ? '+' : ''}${delta.toFixed(1)}s`);
    });
    this.hudSafeZoneBtn?.addEventListener('click', () => this.toggleSafeZone());
    this.hudSnappingBtn?.addEventListener('click', () => this.toggleSnapping());
    this.hudFullscreenBtn?.addEventListener('click', () => this.toggleFullscreen());
    document.addEventListener('fullscreenchange', () => {
      const stage = this.fixedPreviewStage || this.previewFrame;
      if (!document.fullscreenElement && stage) {
        stage.classList.remove('is-stage-fullscreen');
      }
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
    });

    // Sidebar Toggles
    this.sidebarSafeZoneToggle?.addEventListener('change', (e) => this.setSafeZone(e.target.checked));
    this.sidebarSnappingToggle?.addEventListener('change', (e) => this.setSnapping(e.target.checked));

    // Deselect layer when clicking on blank video stage
    this.previewFrame?.addEventListener('pointerdown', (e) => {
      if (
        e.target === this.videoEl ||
        e.target === this.overlayLayer ||
        e.target === this.frontOverlayLayer ||
        e.target.id === 'editorGuidesLayer'
      ) {
        this.selectItem(null, null);
      }
    });

    // Global Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.fixedPreviewStage?.classList.contains('is-stage-fullscreen')) {
        e.preventDefault();
        this.fixedPreviewStage.classList.remove('is-stage-fullscreen');
        document.getElementById('stageFullscreenExitBtn')?.remove();
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
        return;
      }
      // Don't trigger shortcuts when typing in inputs, selects, or contentEditable
      if (
        e.target.tagName === 'INPUT' ||
        e.target.tagName === 'TEXTAREA' ||
        e.target.tagName === 'SELECT' ||
        e.target.isContentEditable
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        this.togglePlay();
      } else if (e.code === 'KeyV' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        window.timelineController?.setTool?.('select');
      } else if (e.code === 'KeyC' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        window.timelineController?.setTool?.('razor');
      } else if (e.code === 'KeyT' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        window.timelineController?.setTool?.('text');
      } else if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        window.timelineController?.setTool?.('hand');
      } else if (e.code === 'KeyD' && (e.ctrlKey || e.metaKey)) {
        if (this.selectedItemId) {
          e.preventDefault();
          this.duplicateSelectedItem();
        }
      } else if (e.code === 'KeyS' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.splitSelectedAtPlayhead();
      } else if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        this.toggleSnapping();
      } else if (e.code === 'KeyI' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        window.timelineController?.setInPoint?.(this.currentTime);
      } else if (e.code === 'KeyO' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        window.timelineController?.setOutPoint?.(this.currentTime);
      } else if (e.code === 'KeyX' && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        window.timelineController?.clearInOutPoints?.();
      } else if (e.key === '?' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        document.getElementById('shortcutsModal')?.classList.toggle('active');
      } else if (e.key === ',' || e.code === 'Comma') {
        e.preventDefault();
        this.stepFrame(-1);
      } else if (e.key === '.' || e.code === 'Period') {
        e.preventDefault();
        this.stepFrame(1);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        if (this.selectedItemId && e.altKey) {
          this.nudgeSelectedItem(-1 * (e.shiftKey ? 5 : 1), 0);
        } else {
          this.seek(this.currentTime - (e.shiftKey ? 5 : 1));
        }
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (this.selectedItemId && e.altKey) {
          this.nudgeSelectedItem(1 * (e.shiftKey ? 5 : 1), 0);
        } else {
          this.seek(this.currentTime + (e.shiftKey ? 5 : 1));
        }
      } else if (e.code === 'ArrowUp' && this.selectedItemId) {
        e.preventDefault();
        this.nudgeSelectedItem(0, -1 * (e.shiftKey ? 5 : 1));
      } else if (e.code === 'ArrowDown' && this.selectedItemId) {
        e.preventDefault();
        this.nudgeSelectedItem(0, 1 * (e.shiftKey ? 5 : 1));
      } else if (e.code === 'Delete' || e.code === 'Backspace') {
        if (this.selectedItemId) {
          e.preventDefault();
          this.deleteSelectedItem();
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

  startVideoPlaybackLoop() {
    this.stopVideoPlaybackLoop();
    const tick = () => {
      if (!this.isPlaying || !this.videoEl || this.videoEl.paused) {
        this.stopVideoPlaybackLoop();
        return;
      }
      this.currentTime = this.videoEl.currentTime;
      this.updateTimeDisplay();
      this.renderCaptionOverlay();
      this.renderPersonMaskFrame();
      if (window.timelineController) {
        window.timelineController.updatePlayhead(this.currentTime);
      }
      this.videoPlayRaf = requestAnimationFrame(tick);
    };
    this.videoPlayRaf = requestAnimationFrame(tick);
  }

  stopVideoPlaybackLoop() {
    if (this.videoPlayRaf) {
      cancelAnimationFrame(this.videoPlayRaf);
      this.videoPlayRaf = null;
    }
  }

  togglePlay() {
    if (this.videoEl && this.videoEl.src) {
      if (this.videoEl.paused) {
        this.videoEl.play().catch(e => console.warn('Play interrupted:', e));
        if (this.attachedAudioEl) {
          this.attachedAudioEl.currentTime = this.videoEl.currentTime;
          this.attachedAudioEl.play().catch(() => {});
        }
      } else {
        this.videoEl.pause();
        if (this.attachedAudioEl) this.attachedAudioEl.pause();
      }
      return;
    }

    // Virtual / Synthetic Playback Clock (for demo projects & blank canvas)
    if (this.isPlaying) {
      this.pauseVirtualPlayback();
      if (this.attachedAudioEl) this.attachedAudioEl.pause();
    } else {
      this.startVirtualPlayback();
      if (this.attachedAudioEl) {
        this.attachedAudioEl.currentTime = this.currentTime;
        this.attachedAudioEl.play().catch(() => {});
      }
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

  persistResumePosition() {
    const project = window.appStore?.currentProject;
    if (!project || this._isRestoringProjectState) return;
    const t = Math.max(0, Number(this.currentTime || 0));
    const nextTime = Number(t.toFixed(2));
    if (
      Math.abs(Number(project.lastPlayheadTime || 0) - nextTime) < 0.05 &&
      project.lastSelectedItemType === this.selectedItemType &&
      project.lastSelectedItemId === this.selectedItemId
    ) {
      return;
    }
    window.appStore.updateCurrentProject({
      lastPlayheadTime: nextTime,
      lastSelectedItemType: this.selectedItemType || null,
      lastSelectedItemId: this.selectedItemId || null
    }, false);
  }

  seek(time, options = {}) {
    const project = window.appStore.currentProject;
    const duration = project ? (project.duration || 12) : (this.videoEl?.duration || 12);
    this.currentTime = Math.max(0, Math.min(duration, time));

    if (this.videoEl && this.videoEl.src) {
      this.videoEl.currentTime = this.currentTime;
    }
    if (this.attachedAudioEl) {
      this.attachedAudioEl.currentTime = this.currentTime;
    }

    this.updateTimeDisplay();
    this.renderCaptionOverlay();
    if (window.timelineController) {
      window.timelineController.updatePlayhead(this.currentTime);
    }
    if (!options.skipSave && !this._isRestoringProjectState) {
      this.persistResumePosition();
    }
  }

  toggleMute() {
    this.videoEl.muted = !this.videoEl.muted;
    if (this.attachedAudioEl) {
      this.attachedAudioEl.muted = this.videoEl.muted;
    }
    const isMuted = this.videoEl.muted;
    if (this.hudMuteBtn) {
      this.hudMuteBtn.innerHTML = isMuted ? '🔇 Sound: OFF' : '🔊 Sound: ON';
      this.hudMuteBtn.classList.toggle('active', !isMuted);
    }
    window.showToast(isMuted ? 'Audio Muted 🔇' : 'Audio Unmuted 🔊');
  }

  attachSeparateAudioTrack(audioFile) {
    if (!audioFile) return;
    const project = window.appStore.currentProject;
    if (!project) return;

    if (!this.attachedAudioEl) {
      this.attachedAudioEl = new Audio();
      document.body.appendChild(this.attachedAudioEl);
      this.attachedAudioEl.style.display = 'none';
    }

    const audioUrl = URL.createObjectURL(audioFile);
    this.attachedAudioEl.src = audioUrl;
    this.attachedAudioEl.currentTime = this.currentTime;

    // Attach to project state for auto-captioning!
    project.videoFile = audioFile;
    project.videoBlob = audioFile;
    project.audioFile = audioFile;
    window.appStore.updateCurrentProject({ videoFile: audioFile, audioFile: audioFile }, false);

    if (this.hudAttachAudioBtn) {
      this.hudAttachAudioBtn.innerHTML = `🎵 ${audioFile.name.substring(0, 10)}...`;
      this.hudAttachAudioBtn.classList.add('active');
    }

    window.showToast(`Attached audio track: ${audioFile.name}! 🎵 Click "Auto Captions" to transcribe it!`, 'success');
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
    const stage = this.fixedPreviewStage || this.previewFrame;
    if (!stage) return;

    const exitFallback = () => {
      stage.classList.remove('is-stage-fullscreen');
      const exitBtn = document.getElementById('stageFullscreenExitBtn');
      if (exitBtn) exitBtn.remove();
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
    };

    const enterFallback = () => {
      stage.classList.add('is-stage-fullscreen');
      if (!document.getElementById('stageFullscreenExitBtn')) {
        const btn = document.createElement('button');
        btn.id = 'stageFullscreenExitBtn';
        btn.type = 'button';
        btn.className = 'stage-fullscreen-exit-btn';
        btn.textContent = '✕ Exit Fullscreen (Esc)';
        btn.addEventListener('click', exitFallback);
        stage.appendChild(btn);
      }
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
    };

    if (stage.classList.contains('is-stage-fullscreen')) {
      exitFallback();
      return;
    }

    if (!document.fullscreenElement) {
      if (typeof stage.requestFullscreen === 'function') {
        stage.requestFullscreen().then(() => {
          this.renderedLayerSignature = null;
          this.renderCaptionOverlay();
        }).catch(() => {
          enterFallback();
        });
      } else {
        enterFallback();
      }
    } else {
      document.exitFullscreen().catch(() => exitFallback());
    }
  }

  async togglePersonMask() {
    if (window.appStore?.currentProject) {
      window.appStore.currentProject.userManualMask = !this.personMaskEnabled;
    }
    await this.setPersonMask(!this.personMaskEnabled);
  }

  async setPersonMask(enabled, silent = false) {
    this.personMaskEnabled = Boolean(enabled);
    if (window.appStore.currentProject) {
      window.appStore.updateCurrentProject({ personMaskEnabled: this.personMaskEnabled }, false);
    }

    if (!this.personMaskEnabled) {
      if (this.hudPersonMaskBtn) {
        this.hudPersonMaskBtn.classList.remove('active');
        this.hudPersonMaskBtn.textContent = '🎭 Mask: OFF';
      }
      document.getElementById('railMaskingBtn')?.classList.remove('active');
      if (this.personFgCanvas) {
        this.personFgCanvas.style.display = 'none';
      }
      if (!silent) window.showToast('Person Masking: OFF');
      return;
    }

    if (!window.personMaskEngine) {
      this.personMaskEnabled = false;
      return;
    }

    if (this.hudPersonMaskBtn) {
      this.hudPersonMaskBtn.classList.add('active');
      this.hudPersonMaskBtn.textContent = '🎭 Mask: Loading...';
    }

    const ok = await window.personMaskEngine.ensureLoaded((state, msg) => {
      if (state === 'loading' && !silent) window.showToast(msg);
      if (state === 'error' && !silent) window.showToast(msg, 'error');
    }, this.videoEl);

    if (!ok) {
      if (window.personMaskEngine.isReady(this.videoEl)) {
        // Sample creator portrait uses bundled alpha cutout even offline
      } else {
        this.personMaskEnabled = false;
        if (window.appStore.currentProject) {
          window.appStore.updateCurrentProject({ personMaskEnabled: false }, false);
        }
        if (this.hudPersonMaskBtn) {
          this.hudPersonMaskBtn.classList.remove('active');
          this.hudPersonMaskBtn.textContent = '🎭 Mask: OFF';
        }
        document.getElementById('railMaskingBtn')?.classList.remove('active');
        if (this.personFgCanvas) this.personFgCanvas.style.display = 'none';
        return;
      }
    }

    if (this.hudPersonMaskBtn) {
      this.hudPersonMaskBtn.classList.add('active');
      this.hudPersonMaskBtn.textContent = '🎭 Mask: ON';
    }
    document.getElementById('railMaskingBtn')?.classList.add('active');

    window.personMaskEngine.resetCache();
    this.renderPersonMaskFrame(true);
    if (!silent) {
      const hasVideo = Boolean(this.videoEl && this.videoEl.src && this.videoEl.videoWidth > 0);
      window.showToast(hasVideo
        ? 'Subject Mask ON ✨ Captions now sit behind the speaker!'
        : 'Subject Mask armed ✨ Upload a video to cut out the speaker.');
    }
  }

  renderPersonMaskFrame(force = false) {
    if (!this.personFgCanvas) return;
    if (!this.personMaskEnabled || !window.personMaskEngine || !window.personMaskEngine.isReady(this.videoEl)) {
      this.personFgCanvas.style.display = 'none';
      return;
    }
    if (!this.videoEl || !this.videoEl.src || this.videoEl.readyState < 2 || this.videoEl.videoWidth === 0) {
      this.personFgCanvas.style.display = 'none';
      return;
    }

    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    const fgCanvas = window.personMaskEngine.extractForeground(this.videoEl, vw, vh, force);
    if (!fgCanvas) return;

    if (this.personFgCanvas.width !== vw || this.personFgCanvas.height !== vh) {
      this.personFgCanvas.width = vw;
      this.personFgCanvas.height = vh;
    }
    const ctx = this.personFgCanvas.getContext('2d');
    ctx.clearRect(0, 0, vw, vh);
    ctx.drawImage(fgCanvas, 0, 0, vw, vh);
    this.personFgCanvas.style.display = 'block';
  }

  hideGuides() {
    if (this.guideCenterX) this.guideCenterX.classList.remove('active');
    if (this.guideCenterY) this.guideCenterY.classList.remove('active');
  }

  loadProject(project) {
    if (!project) return;
    this._isRestoringProjectState = true;
    try {
      this.setAspectRatio(project.aspectRatio || '9:16');

      // Load actual video source
      if (project.videoSrc) {
        this.videoEl.src = project.videoSrc;
        this.videoEl.load();
      } else {
        this.videoEl.removeAttribute('src');
        this.videoEl.load();
      }

      // Restore Subject Mask state
      this.setPersonMask(Boolean(project.personMaskEnabled), true);

      // Toggle Empty Canvas Upload / Handle Re-link Card
      const emptyUploadCard = document.getElementById('canvasEmptyUploadCard');
      if (emptyUploadCard) {
        if (project.needsHandlePermission && project.pendingFileHandle) {
          emptyUploadCard.style.display = 'flex';
          emptyUploadCard.onclick = async () => {
            try {
              const handle = project.pendingFileHandle;
              const perm = typeof handle.requestPermission === 'function'
                ? await handle.requestPermission({ mode: 'read' })
                : 'granted';
              if (perm === 'granted' && typeof handle.getFile === 'function') {
                const file = await handle.getFile();
                const url = URL.createObjectURL(file);
                window.appStore.updateCurrentProject({
                  videoFile: file,
                  videoBlob: file,
                  videoSrc: url,
                  needsHandlePermission: false
                }, false);
                this.loadProject(window.appStore.currentProject);
                window.showToast?.(`Resumed "${file.name}" from your disk right where you left off! ▶`, 'success');
              }
            } catch (err) {
              window.showToast?.(`Could not access local file: ${err.message}`, 'error');
            }
          };
          emptyUploadCard.innerHTML = `
            <div style="font-size:32px; margin-bottom:8px;">🔓</div>
            <strong style="color:#ffffff; font-size:15px; margin-bottom:4px; display:block;">Resume Local Disk Video</strong>
            <span style="font-size:12px; color:var(--text-muted);">Click once to re-link "${project.videoFileName || 'your video'}" with zero server upload</span>
          `;
        } else {
          emptyUploadCard.style.display = project.videoSrc ? 'none' : 'flex';
          emptyUploadCard.onclick = () => window.triggerVideoUpload?.();
          emptyUploadCard.innerHTML = `
            <div style="font-size:32px; margin-bottom:8px;">📁</div>
            <strong style="color:#ffffff; font-size:15px; margin-bottom:4px; display:block;">Click or Drop Video Here</strong>
            <span style="font-size:12px; color:var(--text-muted);">Upload MP4, WebM, MOV for Reels &amp; Shorts</span>
          `;
        }
      }

      // Set title input
      const titleInput = document.getElementById('projectTitleInput');
      if (titleInput) titleInput.value = project.title;

      // Restore last selected caption or text layer if still present, else select first
      const hasLastCap = project.lastSelectedItemType === 'caption' && (project.captions || []).some(c => c.id === project.lastSelectedItemId);
      const hasLastTxt = project.lastSelectedItemType === 'text' && (project.textLayers || []).some(t => t.id === project.lastSelectedItemId);
      if (hasLastCap) {
        this.selectItem('caption', project.lastSelectedItemId);
      } else if (hasLastTxt) {
        this.selectItem('text', project.lastSelectedItemId);
      } else if (project.captions && project.captions.length > 0) {
        this.selectItem('caption', project.captions[0].id);
      } else if (project.textLayers && project.textLayers.length > 0) {
        this.selectItem('text', project.textLayers[0].id);
      } else {
        this.selectItem(null, null);
      }

      // Sync script buttons
      const activeScript = project.scriptMode || 'original';
      document.querySelectorAll('.script-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.script === activeScript);
      });

      const savedTime = Math.max(0, Number(project.lastPlayheadTime) || 0);
      this._pendingRestorePlayheadTime = project.videoSrc ? savedTime : null;
      this.seek(savedTime, { skipSave: true });
      this.renderCaptionOverlay();
      this.renderSidebarList();
      this.renderTextLayersList();
      if (window.timelineController) {
        window.timelineController.render();
      }
    } finally {
      this._isRestoringProjectState = false;
    }
  }

  getEffectiveCanvasMetrics(ratio = '9:16', customDims = null) {
    const proj = window.appStore?.currentProject;
    const ensureEven = (n, fallback) => {
      const num = Number(n);
      if (!Number.isFinite(num) || num < 240) return fallback;
      return Math.min(4096, Math.max(240, Math.round(num / 2) * 2));
    };

    let w = 1080;
    let h = 1920;
    if (ratio === '16:9') {
      w = 1920; h = 1080;
    } else if (ratio === '1:1') {
      w = 1080; h = 1080;
    } else if (ratio === '4:5') {
      w = 1080; h = 1350;
    } else if (ratio === 'original') {
      const vw = this.videoEl?.videoWidth || proj?.videoWidth || 0;
      const vh = this.videoEl?.videoHeight || proj?.videoHeight || 0;
      w = vw > 0 ? ensureEven(vw, 1080) : 1080;
      h = vh > 0 ? ensureEven(vh, 1920) : 1920;
    } else if (ratio === 'custom') {
      w = ensureEven(customDims?.width ?? proj?.customWidth ?? 1080, 1080);
      h = ensureEven(customDims?.height ?? proj?.customHeight ?? 1350, 1350);
    }

    const aspect = w / Math.max(1, h);
    let kind = 'reels';
    if (aspect > 1.15) kind = 'landscape';
    else if (aspect >= 0.85) kind = 'square';
    else if (aspect >= 0.72) kind = 'portrait';

    return { ratio, w, h, aspect, kind };
  }

  getSafeZoneBoundsForRatio(ratioOrMetrics = null) {
    const metrics = (ratioOrMetrics && typeof ratioOrMetrics === 'object' && ratioOrMetrics.kind)
      ? ratioOrMetrics
      : this.getEffectiveCanvasMetrics(
          (typeof ratioOrMetrics === 'string' && ratioOrMetrics) ||
          window.appStore?.currentProject?.aspectRatio ||
          '9:16'
        );
    const kind = metrics.kind || 'reels';
    if (kind === 'landscape') {
      return {
        kind,
        topPct: 6,
        bottomPct: 11,
        leftPct: 6,
        rightPct: 6,
        minX: 14,
        maxX: 86,
        minY: 12,
        maxY: 84,
        maxWidthPct: 84,
        defaultX: 50,
        defaultY: 82,
        label: '16:9 Safe Zone · Keep above bottom controls (11%)'
      };
    }
    if (kind === 'square') {
      return {
        kind,
        topPct: 6,
        bottomPct: 10,
        leftPct: 5,
        rightPct: 5,
        minX: 14,
        maxX: 86,
        minY: 12,
        maxY: 84,
        maxWidthPct: 86,
        defaultX: 50,
        defaultY: 80,
        label: '1:1 Safe Zone · 5% Sides · 10% Bottom'
      };
    }
    if (kind === 'portrait') {
      return {
        kind,
        topPct: 6,
        bottomPct: 12,
        leftPct: 4.5,
        rightPct: 4.5,
        minX: 14,
        maxX: 86,
        minY: 12,
        maxY: 82,
        maxWidthPct: 86,
        defaultX: 50,
        defaultY: 78,
        label: '4:5 Safe Zone · Top 6% · Bottom 12%'
      };
    }
    return {
      kind: 'reels',
      topPct: 11.5,
      bottomPct: 23.5,
      leftPct: 3.5,
      rightPct: 10.5,
      minX: 16,
      maxX: 74,
      minY: 16,
      maxY: 71,
      maxWidthPct: 80,
      defaultX: 47,
      defaultY: 69,
      label: '9:16 Safe Zone · Top 220px · Bottom 450px · Right 100px'
    };
  }

  setAspectRatio(ratio, customDims = null) {
    if (!this.previewFrame) return;
    const resolvedRatio = ratio || '9:16';
    const prevKind = this._lastAspectKind || null;
    const metrics = this.getEffectiveCanvasMetrics(resolvedRatio, customDims);

    this.previewFrame.classList.remove('ratio-9-16', 'ratio-4-5', 'ratio-16-9', 'ratio-1-1', 'ratio-portrait', 'ratio-landscape');
    if (resolvedRatio === '16:9') {
      this.previewFrame.classList.add('ratio-16-9');
    } else if (resolvedRatio === '1:1') {
      this.previewFrame.classList.add('ratio-1-1');
    } else if (resolvedRatio === '4:5') {
      this.previewFrame.classList.add('ratio-4-5');
    } else if (resolvedRatio === 'original' || resolvedRatio === 'custom') {
      this.previewFrame.classList.add(metrics.kind === 'landscape' ? 'ratio-landscape' : 'ratio-portrait');
    } else {
      this.previewFrame.classList.add('ratio-9-16');
    }
    this.previewFrame.style.aspectRatio = `${metrics.w} / ${metrics.h}`;

    if (this.safeAreaOverlay) {
      this.safeAreaOverlay.setAttribute('data-ratio-kind', metrics.kind);
      const safeLabel = this.safeAreaOverlay.querySelector('.safe-zone-label');
      if (safeLabel) {
        safeLabel.textContent = this.getSafeZoneBoundsForRatio(metrics).label;
      }
    }

    const ratioSel = document.getElementById('toolbarAspectRatioSelect');
    if (ratioSel && ratioSel.value !== resolvedRatio) {
      ratioSel.value = resolvedRatio;
    }
    const customBox = document.getElementById('customRatioControls');
    if (customBox) {
      customBox.style.display = resolvedRatio === 'custom' ? 'flex' : 'none';
    }
    const cwIn = document.getElementById('customRatioWidthInput');
    const chIn = document.getElementById('customRatioHeightInput');
    if (resolvedRatio === 'custom') {
      if (cwIn) cwIn.value = String(metrics.w);
      if (chIn) chIn.value = String(metrics.h);
    }

    const proj = window.appStore.currentProject;
    if (proj) {
      const updates = {};
      if (proj.aspectRatio !== resolvedRatio) updates.aspectRatio = resolvedRatio;
      if (resolvedRatio === 'custom') {
        if (proj.customWidth !== metrics.w) updates.customWidth = metrics.w;
        if (proj.customHeight !== metrics.h) updates.customHeight = metrics.h;
      }
      if (Object.keys(updates).length > 0) {
        window.appStore.updateCurrentProject(updates, false);
      }
      if (prevKind && prevKind !== metrics.kind) {
        this.fitCaptionsToAspectSafeArea({ silent: true, fromKind: prevKind, metrics });
      } else {
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
      }
    }
    this._lastAspectKind = metrics.kind;
  }

  fitCaptionsToAspectSafeArea(options = {}) {
    const project = window.appStore?.currentProject;
    if (!project) return 0;
    const metrics = options.metrics || this.getEffectiveCanvasMetrics(project.aspectRatio || '9:16');
    const bounds = this.getSafeZoneBoundsForRatio(metrics);
    const isTallUiSafe = metrics.kind === 'reels' || metrics.kind === 'portrait';
    const minX = bounds.minX;
    const maxY = bounds.maxY;
    const minY = bounds.minY;
    const fromKind = options.fromKind || null;

    let adjusted = 0;
    const adaptItem = (item, isText = false) => {
      if (!item) return;
      const curX = Number.isFinite(Number(item.x)) ? Number(item.x) : bounds.defaultX;
      const curY = Number.isFinite(Number(item.y)) ? Number(item.y) : (isText ? 28 : bounds.defaultY);
      // Avoid top bar (11.5%), bottom @creator bar (23.5% = 450px @ 1920), AND right action rail (10.5% = 100px+ @ 1080)
      let nextY = Math.min(maxY, Math.max(minY, curY));
      const inSocialRailZone = metrics.kind === 'reels' && nextY >= 40;
      const maxX = inSocialRailZone ? Math.min(72, bounds.maxX) : bounds.maxX;
      let nextX = Math.min(maxX, Math.max(minX, curX));
      if (metrics.kind === 'reels' && curX > 48 && inSocialRailZone && Number(item.maxWidthPct || item.widthPct || 80) >= 65) {
        nextX = bounds.defaultX;
      }

      const nextMaxWidthPct = Math.min(bounds.maxWidthPct, Number(item.maxWidthPct || item.widthPct || bounds.maxWidthPct));

      let nextFontSize = Number(item.fontSize || 30);
      if (fromKind && fromKind !== metrics.kind) {
        if ((fromKind === 'landscape' || fromKind === 'square') && isTallUiSafe) {
          nextFontSize = Math.max(18, Math.round(nextFontSize * 0.94));
        } else if ((fromKind === 'reels' || fromKind === 'portrait') && metrics.kind === 'landscape') {
          nextFontSize = Math.max(18, Math.min(84, Math.round(nextFontSize * 0.96)));
        }
      }

      if (
        nextX !== item.x ||
        nextY !== item.y ||
        nextMaxWidthPct !== item.maxWidthPct ||
        nextFontSize !== item.fontSize
      ) {
        item.x = nextX;
        item.y = nextY;
        item.maxWidthPct = nextMaxWidthPct;
        item.widthPct = nextMaxWidthPct;
        item.fontSize = nextFontSize;
        adjusted++;
      }
    };

    (project.captions || []).forEach(c => adaptItem(c, false));
    (project.textLayers || []).forEach(t => adaptItem(t, true));

    window.appStore.updateCurrentProject({
      captions: project.captions,
      textLayers: project.textLayers
    }, !options.silent);

    this.renderedLayerSignature = null;
    this.renderCaptionOverlay();
    this.syncInspectorValues();
    if (!options.silent) {
      window.showToast?.(`Fitted ${adjusted} layer(s) inside ${metrics.w}×${metrics.h} (${metrics.kind}) safe zone ✨`, 'success');
    }
    return adjusted;
  }

  isTrackVisible(trackId, fallbackKind = 'caption') {
    const project = window.appStore.currentProject;
    if (!project || !Array.isArray(project.captionTracks)) return true;
    const resolvedId = trackId || (fallbackKind === 'text' ? 'T1' : 'C1');
    const track = project.captionTracks.find(t => t.id === resolvedId);
    return track ? track.visible !== false : true;
  }

  getTrackOrderIndex(trackId, fallbackKind = 'caption') {
    const project = window.appStore.currentProject;
    const resolvedId = trackId || (fallbackKind === 'text' ? 'T1' : 'C1');
    if (project && Array.isArray(project.captionTracks)) {
      const textAndCaptionTracks = project.captionTracks.filter(t => t.kind === 'caption' || t.kind === 'text');
      const idx = textAndCaptionTracks.findIndex(t => t.id === resolvedId);
      if (idx !== -1) {
        // Ascending index ensures upper text tracks (T1 -> T2 -> T3) render on top of lower ones
        return idx;
      }
    }
    return fallbackKind === 'text' ? 50 : 10;
  }

  getSelectedItem() {
    const project = window.appStore.currentProject;
    if (!project || !this.selectedItemId) return null;
    if (this.selectedItemType === 'text') {
      const item = (project.textLayers || []).find(t => t.id === this.selectedItemId);
      return item ? { item, itemType: 'text', listKey: 'textLayers' } : null;
    }
    const item = (project.captions || []).find(c => c.id === this.selectedItemId);
    return item ? { item, itemType: 'caption', listKey: 'captions' } : null;
  }

  selectItem(itemType, itemId) {
    if (!itemId) {
      this.selectedItemType = null;
      this.selectedItemId = null;
      this.selectedCaptionId = null;
    } else {
      this.selectedItemType = itemType === 'text' ? 'text' : 'caption';
      this.selectedItemId = itemId;
      this.selectedCaptionId = this.selectedItemType === 'caption' ? itemId : null;
    }

    this.currentRenderedCaptionId = null;
    this.renderedLayerSignature = null;
    if (this.selectedItemId) {
      const appAcc = document.getElementById('inspectorAppearanceAccordion');
      const typAcc = document.getElementById('inspectorTypographyAccordion');
      if (appAcc) appAcc.open = true;
      if (typAcc) typAcc.open = true;
    }
    if (!this._isRestoringProjectState && window.appStore?.currentProject) {
      window.appStore.updateCurrentProject({
        lastSelectedItemType: this.selectedItemType || null,
        lastSelectedItemId: this.selectedItemId || null
      }, false);
    }
    this.renderCaptionOverlay();
    this.syncInspectorValues();
    this.renderSidebarList();
    this.renderTextLayersList();
    if (window.timelineController) {
      window.timelineController.render();
    }
  }

  selectCaption(captionId) {
    this.selectItem(captionId ? 'caption' : null, captionId || null);
  }

  getActiveCaptionsAtCurrentTime() {
    const project = window.appStore.currentProject;
    if (!project || !Array.isArray(project.captions)) return [];
    return project.captions.filter(c =>
      this.isTrackVisible(c.trackId || 'C1', 'caption') &&
      this.currentTime >= c.start &&
      this.currentTime <= c.end
    );
  }

  getActiveCaptionAtCurrentTime() {
    const active = this.getActiveCaptionsAtCurrentTime();
    return active.length > 0 ? active[0] : null;
  }

  getActiveTextLayersAtCurrentTime() {
    const project = window.appStore.currentProject;
    if (!project || !Array.isArray(project.textLayers)) return [];
    return project.textLayers
      .filter(t =>
        this.isTrackVisible(t.trackId || 'T1', 'text') &&
        this.currentTime >= t.start &&
        this.currentTime <= t.end
      )
      .sort((a, b) => {
        const trackDiff = this.getTrackOrderIndex(a.trackId, 'text') - this.getTrackOrderIndex(b.trackId, 'text');
        if (trackDiff !== 0) return trackDiff;
        return (Number(a.zOrder) || 0) - (Number(b.zOrder) || 0);
      });
  }

  /**
   * Applies active word karaoke and highlighter styles
   * Supports: 'color' (karaoke), 'box' (highlighter marker pill), 'glow' (neon aura), 'bounce' (elastic pop)
   */
  applyWordHighlight(span, isWordActive, captionToShow, wordMeta = {}) {
    if (!span) return;
    const style = captionToShow.highlightStyle || 'color';
    const anim = captionToShow.animation || 'none';
    const highlight = captionToShow.highlightColor || '#ffe600';
    const toCqw = (px) => `${(Number(px || 0) / 7.2).toFixed(3)}cqw`;
    const wStart = Number(wordMeta.wordStart ?? span.dataset?.start ?? captionToShow.start ?? 0);
    const wEnd = Number(wordMeta.wordEnd ?? span.dataset?.end ?? captionToShow.end ?? 0);
    const isUpcoming = Number.isFinite(wStart) && this.currentTime < wStart;
    const wp = isWordActive && wEnd > wStart
      ? Math.max(0, Math.min(1, (this.currentTime - wStart) / (wEnd - wStart)))
      : 0;

    span.style.transition = 'transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.12s ease, filter 0.12s ease';
    span.style.opacity = '';
    span.style.filter = '';
    span.style.borderRadius = '';
    span.style.boxDecorationBreak = 'clone';

    if (anim === 'word_blur_reveal' && isUpcoming) {
      span.className = 'word-span';
      span.style.color = '';
      span.style.background = '';
      span.style.padding = '';
      span.style.transform = 'scale(0.96)';
      span.style.opacity = '0.34';
      span.style.filter = 'blur(0.42cqw)';
      span.style.textShadow = '';
      span.style.boxShadow = '';
      span.style.webkitTextStroke = captionToShow.strokeWidth > 0 ? `${toCqw(Number(captionToShow.strokeWidth) * 1.4)} ${captionToShow.strokeColor || '#000000'}` : '';
      return;
    }

    if (isWordActive) {
      if (anim === 'word_pill_slide' || style === 'box') {
        span.className = 'word-span highlight-box active-pop';
        span.style.background = highlight;
        span.style.color = '#090a0e';
        span.style.borderRadius = anim === 'word_pill_slide' ? toCqw(18) : toCqw(6);
        span.style.padding = `${toCqw(2)} ${toCqw(8)}`;
        span.style.webkitTextStroke = '0';
        span.style.textShadow = 'none';
        span.style.boxShadow = `0 0 ${toCqw(12)} rgba(0, 0, 0, 0.32)`;
        span.style.transform = 'scale(1.06)';
      } else if (anim === 'word_underline_sweep') {
        span.className = 'word-span word-highlight active-pop';
        span.style.color = highlight;
        span.style.background = `linear-gradient(90deg, ${highlight} 0%, ${highlight} 100%) left bottom / ${Math.round(Math.max(20, wp * 100))}% ${toCqw(4)} no-repeat`;
        span.style.padding = `0 0 ${toCqw(4)} 0`;
        span.style.textShadow = `0 0 ${toCqw(10)} rgba(0, 0, 0, 0.45)`;
        span.style.transform = 'scale(1.06)';
      } else if (anim === 'word_spring') {
        span.className = 'word-span word-highlight active-pop';
        const springScale = (1.12 + 0.14 * Math.sin(Math.min(1, wp * 1.65) * Math.PI)).toFixed(3);
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 0 ${toCqw(14)} ${highlight}`;
        span.style.transform = `scale(${springScale}) translateY(-${toCqw(2)})`;
      } else if (style === 'glow') {
        span.className = 'word-span highlight-glow active-pop';
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 0 ${toCqw(14)} ${highlight}, 0 0 ${toCqw(28)} ${highlight}`;
        span.style.transform = 'scale(1.14)';
      } else if (style === 'bounce') {
        span.className = 'word-span highlight-bounce active-pop';
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 ${toCqw(4)} ${toCqw(14)} ${highlight}`;
        span.style.transform = `scale(1.22) translateY(-${toCqw(3)})`;
      } else {
        // default 'color'
        span.className = 'word-span word-highlight active-pop';
        span.style.color = highlight;
        span.style.background = '';
        span.style.padding = '';
        span.style.textShadow = `0 0 ${toCqw(12)} ${highlight}`;
        span.style.transform = (anim === 'pop' || anim === 'bounce') ? 'scale(1.18)' : 'scale(1.1)';
      }

      if (captionToShow.accentFontFamily) {
        span.style.fontFamily = captionToShow.accentFontFamily;
        span.style.fontSize = '1.22em';
        span.style.fontWeight = '400';
      }
      if (Array.isArray(captionToShow.gradientColors) && captionToShow.gradientColors.length >= 2) {
        span.style.background = `linear-gradient(135deg, ${captionToShow.gradientColors.join(', ')})`;
        span.style.webkitBackgroundClip = 'text';
        span.style.backgroundClip = 'text';
        span.style.webkitTextFillColor = 'transparent';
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
        span.style.webkitTextStroke = `${toCqw(Number(captionToShow.strokeWidth) * 1.4)} ${captionToShow.strokeColor || '#000000'}`;
      } else {
        span.style.webkitTextStroke = '';
      }
    }
  }

  /**
   * Render ALL active captions and independent text overlays across behind/front layers
   */
  renderCaptionOverlay() {
    if (!this.overlayLayer) return;

    const project = window.appStore.currentProject;
    if (!project) {
      this.overlayLayer.innerHTML = '';
      if (this.frontOverlayLayer) this.frontOverlayLayer.innerHTML = '';
      this.currentRenderedCaptionId = null;
      this.currentRenderedElement = null;
      this.renderedLayerSignature = null;
      this.renderedLayerRefs = [];
      return;
    }

    const activeCaptions = this.getActiveCaptionsAtCurrentTime().map(item => ({ item, itemType: 'caption' }));
    const activeTextLayers = this.getActiveTextLayersAtCurrentTime().map(item => ({ item, itemType: 'text' }));
    const layersToRender = [...activeCaptions, ...activeTextLayers];

    // When paused, ensure the selected caption or text overlay stays visible for direct manipulation
    if (!this.isPlaying && this.selectedItemId) {
      const sel = this.getSelectedItem();
      if (sel && !layersToRender.some(l => l.itemType === sel.itemType && l.item.id === sel.item.id)) {
        layersToRender.push({ item: sel.item, itemType: sel.itemType });
      }
    }

    if (layersToRender.length === 0) {
      if (this.renderedLayerSignature !== 'empty') {
        this.overlayLayer.innerHTML = '';
        if (this.frontOverlayLayer) this.frontOverlayLayer.innerHTML = '';
        this.currentRenderedCaptionId = null;
        this.currentRenderedElement = null;
        this.renderedLayerSignature = 'empty';
        this.renderedLayerRefs = [];
        this.hasTriggeredExit = false;
        this.hideGuides();
      }
      return;
    }

    // Sort stack order cleanly: captions bottom, text overlays top, track lane height + zOrder
    layersToRender.sort((a, b) => {
      const kindDiff = (a.itemType === 'text' ? 1 : 0) - (b.itemType === 'text' ? 1 : 0);
      if (kindDiff !== 0) return kindDiff;
      const trackDiff = this.getTrackOrderIndex(a.item.trackId, a.itemType) - this.getTrackOrderIndex(b.item.trackId, b.itemType);
      if (trackDiff !== 0) return trackDiff;
      return (Number(a.item.zOrder) || 0) - (Number(b.item.zOrder) || 0);
    });

    const activeScriptMode = project.scriptMode || 'original';
    const sigParts = layersToRender.map(({ item, itemType }) => {
      const text = itemType === 'caption' && window.transliterationEngine
        ? window.transliterationEngine.getCaptionText(item, activeScriptMode)
        : (item.text || '');
      const tpl = itemType === 'caption' && window.templateManager
        ? window.templateManager.resolveTemplateId(item)
        : (item.templateId || 'clean_default');
      const selFlag = (!this.isPlaying && this.selectedItemType === itemType && this.selectedItemId === item.id) ? '1' : '0';
      const behindFlag = (this.personMaskEnabled && item.behindPerson) ? 'B' : 'F';
      return `${itemType}:${item.id}:${tpl}:${selFlag}:${behindFlag}:${item.x}:${item.y}:${item.scale}:${item.rotation}:${item.color}:${item.hasOutline}:${item.strokeWidth}:${item.strokeColor}:${item.hasShadow}:${item.shadowBlur}:${item.shadowColor}:${item.hasGlow}:${item.glowBlur}:${item.glowColor}:${item.has3D}:${item.threeDColor}:${item.chromaticSplit}:${item.glassBlur}:${item.hasBubble}:${item.fontFamily}:${item.fontSize}:${item.fontWeight}:${item.fontStyle}:${item.textAlign}:${item.textTransform}:${item.animation}:${item.kickerText || ''}:${item.kineticRole || ''}:${item.hasMotionStreak ? 1 : 0}:${item.styleLocked ? 1 : 0}:${text}`;
    });
    const nextSignature = `${this.isPlaying ? 'P' : 'S'}|${this.personMaskEnabled ? 'M' : 'N'}|${activeScriptMode}|${sigParts.join('||')}`;

    // Fast-path word highlighting during playback across all rendered captions without rebuilding DOM
    if (this.renderedLayerSignature === nextSignature && this.renderedLayerRefs.length > 0 && this.isPlaying) {
      this.renderedLayerRefs.forEach((ref) => {
        if (ref.itemType !== 'caption' || !ref.el) return;
        const captionToShow = ref.item;
        const spans = ref.el.querySelectorAll('span.word-span');
        if (spans.length > 0) {
          spans.forEach((span, idx) => {
            let wStart, wEnd;
            if (span.dataset.start !== undefined && span.dataset.end !== undefined) {
              wStart = parseFloat(span.dataset.start);
              wEnd = parseFloat(span.dataset.end);
            } else if (captionToShow.words && captionToShow.words[idx]) {
              wStart = captionToShow.words[idx].start;
              wEnd = captionToShow.words[idx].end;
            }
            if (wStart !== undefined && wEnd !== undefined) {
              const isWordActive = this.currentTime >= wStart && this.currentTime <= wEnd;
              this.applyWordHighlight(span, isWordActive, captionToShow, { wordStart: wStart, wordEnd: wEnd });
            }
          });
        }
        if (!ref.hasTriggeredExit && captionToShow.exitAnimation && captionToShow.exitAnimation !== 'none' && (this.currentTime >= captionToShow.end - 0.32)) {
          const ext = GANA_MOTION.getExit(captionToShow.exitAnimation || 'blurfade');
          if (ext) {
            const spd = captionToShow.animSpeed || 1.0;
            ref.el.animate(ext.k, { duration: ext.d / spd, easing: ext.e, fill: 'forwards' });
            ref.hasTriggeredExit = true;
          }
        }
      });
      return;
    }

    // Full multi-layer DOM rebuild across Behind / Front overlay planes
    this.overlayLayer.innerHTML = '';
    if (this.frontOverlayLayer) this.frontOverlayLayer.innerHTML = '';
    this.renderedLayerSignature = nextSignature;
    this.renderedLayerRefs = [];
    this.currentRenderedCaptionId = activeCaptions[0]?.item?.id || null;
    this.currentRenderedElement = null;
    this.hasTriggeredExit = false;

    const premiumTemplateIds = [
      'gana_editorial_italic',
      'gana_cinematic_kinetic',
      'gana_mask_rise',
      'gana_command_bar',
      'gana_metric_counter'
    ];

    layersToRender.forEach(({ item, itemType }, stackIdx) => {
      const isSelected = !this.isPlaying && this.selectedItemType === itemType && this.selectedItemId === item.id;
      const targetLayer = (this.personMaskEnabled && item.behindPerson && this.frontOverlayLayer)
        ? this.overlayLayer
        : (this.frontOverlayLayer || this.overlayLayer);

      const templateId = itemType === 'caption' && window.templateManager
        ? window.templateManager.resolveTemplateId(item)
        : (item.templateId || 'clean_default');

      if (itemType === 'caption' && premiumTemplateIds.includes(templateId)) {
        const capEl = this.renderPremiumTemplateOverlay(item, templateId, isSelected, project, targetLayer);
        if (capEl) {
          capEl.style.zIndex = String(10 + stackIdx);
          this.renderedLayerRefs.push({ item, itemType, el: capEl, hasTriggeredExit: false });
          if (isSelected || !this.currentRenderedElement) this.currentRenderedElement = capEl;
        }
        return;
      }

      const capEl = this.renderStandardLayerElement(item, itemType, isSelected, project, targetLayer, stackIdx);
      if (capEl) {
        this.renderedLayerRefs.push({ item, itemType, el: capEl, hasTriggeredExit: false });
        if (isSelected || !this.currentRenderedElement) this.currentRenderedElement = capEl;
      }
    });
  }

  renderStandardLayerElement(item, itemType, isSelected, project, targetLayer, stackIdx = 0) {
    const capEl = document.createElement('div');
    capEl.className = `interactive-caption ${itemType === 'text' ? 'has-text-type' : ''} ${isSelected ? 'selected' : ''}`.trim();
    capEl.dataset.captionId = item.id;
    capEl.dataset.itemId = item.id;
    capEl.dataset.itemType = itemType;
    capEl.style.zIndex = String(10 + stackIdx);

    const frameMetrics = this.getEffectiveCanvasMetrics(project?.aspectRatio || '9:16');
    const bounds = this.getSafeZoneBoundsForRatio(frameMetrics);
    const shortEdgeScale = Math.min(frameMetrics.w, frameMetrics.h) / Math.max(1, frameMetrics.w);

    // Position & Transform (clamped strictly inside video frame bounds)
    const clampedX = Math.min(86, Math.max(14, Number(item.x !== undefined ? item.x : bounds.defaultX)));
    const defaultY = itemType === 'text' ? 28 : bounds.defaultY;
    const clampedY = Math.min(88, Math.max(12, Number(item.y !== undefined ? item.y : defaultY)));
    capEl.style.left = `${clampedX}%`;
    capEl.style.top = `${clampedY}%`;
    const rot = item.rotation || 0;
    const scale = item.scale || 1.0;
    capEl.style.transform = `translate(-50%, -50%) rotate(${rot}deg) scale(${scale})`;
    const widthPct = Math.min(bounds.maxWidthPct, Math.max(28, Number(item.maxWidthPct || item.widthPct || bounds.maxWidthPct)));
    capEl.style.maxWidth = `${widthPct}%`;
    capEl.style.width = 'fit-content';
    capEl.style.boxSizing = 'border-box';
    capEl.style.overflowWrap = 'break-word';
    capEl.style.wordBreak = 'normal';

    // Proportional 720px short-edge scaling so 16:9 / 1:1 / 4:5 / 9:16 match 1:1 without oversizing on wide frames
    const toCqw = (px) => `${((Number(px || 0) * shortEdgeScale) / 7.2).toFixed(3)}cqw`;
    capEl.style.fontFamily = item.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif";
    const basePx = Math.min(124, Math.max(14, Number(item.fontSize || 28)));
    capEl.style.fontSize = toCqw(basePx);
    capEl.style.fontWeight = item.fontWeight || '800';
    capEl.style.fontStyle = item.fontStyle || 'normal';
    capEl.style.textAlign = item.textAlign || 'center';
    capEl.style.textTransform = item.textTransform || 'none';
    if (item.letterSpacing !== undefined && item.letterSpacing !== '') {
      capEl.style.letterSpacing = typeof item.letterSpacing === 'number' ? `${item.letterSpacing}em` : item.letterSpacing;
    }
    if (item.lineHeight) capEl.style.lineHeight = item.lineHeight;
    if (item.opacity !== undefined) capEl.style.opacity = item.opacity;

    // Fill: Gradient or Solid Color
    if (item.textGradient) {
      capEl.style.background = item.textGradient;
      capEl.style.webkitBackgroundClip = 'text';
      capEl.style.webkitTextFillColor = 'transparent';
    } else {
      capEl.style.background = 'transparent';
      capEl.style.webkitBackgroundClip = 'unset';
      capEl.style.webkitTextFillColor = 'unset';
      capEl.style.color = item.color || '#ffffff';
    }

    // Specular Gleam & Shine FX
    if (item.hasShine || item.animation === 'jitter_shine') {
      capEl.classList.add('caption-jitter-shine');
    } else if (item.animation === 'static_shine') {
      capEl.classList.add('caption-static-shine');
    }

    // Appearance: Stroke (proportional cqw + paint outer stroke cleanly behind fill)
    const outlineActive = item.hasOutline !== false && Number(item.strokeWidth || 0) > 0;
    if (outlineActive) {
      capEl.style.webkitTextStroke = `${toCqw(Number(item.strokeWidth) * 1.4)} ${item.strokeColor || '#000000'}`;
      capEl.style.paintOrder = 'stroke fill';
    } else {
      capEl.style.webkitTextStroke = '';
      capEl.style.paintOrder = '';
    }

    // Appearance: Combine independent Chromatic Split / 3D Extrusion / Drop Shadow + Separate Ambient Glow
    const shadowParts = [];
    if (item.chromaticSplit) {
      const offset = Number(item.chromaticOffset) || 2.5;
      const rightCol = item.chromaticRightColor || '#ff00c8';
      const leftCol = item.chromaticLeftColor || '#00ffea';
      shadowParts.push(`${toCqw(offset)} 0 0 ${rightCol}`);
      shadowParts.push(`${toCqw(-offset)} 0 0 ${leftCol}`);
    }
    if (item.has3D) {
      const depth = item.threeDDepth || 4;
      const extrudeCol = item.threeDColor || '#000000';
      for (let d = 1; d <= depth; d++) {
        shadowParts.push(`${toCqw(d)} ${toCqw(d)} 0 ${extrudeCol}`);
      }
      shadowParts.push(`${toCqw(depth + 2)} ${toCqw(depth + 2)} ${toCqw(14)} rgba(0,0,0,0.65)`);
    } else if (item.hasShadow !== false && Number(item.shadowBlur || 0) > 0) {
      const sx = item.shadowX || 0;
      const sy = item.shadowY !== undefined ? item.shadowY : 2;
      shadowParts.push(`${toCqw(sx)} ${toCqw(sy)} ${toCqw(item.shadowBlur)} ${item.shadowColor || 'rgba(0,0,0,0.8)'}`);
    }
    if (item.hasGlow && Number(item.glowBlur || 0) > 0) {
      const gc = item.glowColor || '#38bdf8';
      const gb = Number(item.glowBlur || 16);
      shadowParts.push(`0 0 ${toCqw(gb)} ${gc}`);
      shadowParts.push(`0 0 ${toCqw(Math.round(gb * 1.75))} ${gc}`);
    }
    capEl.style.textShadow = shadowParts.length > 0 ? shadowParts.join(', ') : 'none';

    // Background Bubble / Frosted Liquid Glass (proportional cqw)
    if (item.hasBubble) {
      const bOpacity = item.bubbleOpacity !== undefined ? item.bubbleOpacity : 0.85;
      const bColor = item.bubbleColor || 'rgba(0,0,0,0.75)';
      capEl.style.background = bColor;
      if (bColor.startsWith('#') && bColor.length === 7) {
        const r = parseInt(bColor.slice(1, 3), 16);
        const g = parseInt(bColor.slice(3, 5), 16);
        const b = parseInt(bColor.slice(5, 7), 16);
        capEl.style.background = `rgba(${r},${g},${b},${bOpacity})`;
      }
      capEl.style.borderRadius = toCqw(item.bubbleRadius !== undefined ? item.bubbleRadius : 12);
      const padX = item.bubblePadX !== undefined ? item.bubblePadX : 16;
      const padY = item.bubblePadY !== undefined ? item.bubblePadY : 8;
      capEl.style.padding = `${toCqw(padY)} ${toCqw(padX)}`;
      if (Number(item.glassBlur || 0) > 0) {
        capEl.style.backdropFilter = `blur(${Number(item.glassBlur)}px) saturate(140%)`;
        capEl.style.webkitBackdropFilter = `blur(${Number(item.glassBlur)}px) saturate(140%)`;
        capEl.style.border = `1px solid ${item.glassBorder || 'rgba(255,255,255,0.35)'}`;
        capEl.style.boxShadow = '0 8px 28px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.28)';
      } else {
        capEl.style.backdropFilter = '';
        capEl.style.webkitBackdropFilter = '';
        capEl.style.border = '';
        capEl.style.boxShadow = '';
      }
    } else {
      capEl.style.padding = `${toCqw(4)} ${toCqw(10)}`;
      capEl.style.backdropFilter = '';
      capEl.style.webkitBackdropFilter = '';
      capEl.style.border = '';
      capEl.style.boxShadow = '';
    }

    // Optional Kinetic Motion Streak underlay (horizontal smear ribbon behind emphasis word)
    if (item.hasMotionStreak) {
      capEl.classList.add('kinetic-motion-streak');
      capEl.style.setProperty('--kinetic-streak-color', item.color || '#F06543');
    }

    // Optional Callout Kicker above display headline (e.g. PROPERTY / HOME)
    if (item.kickerText && String(item.kickerText).trim()) {
      const kickerEl = document.createElement('div');
      kickerEl.className = 'kinetic-callout-kicker';
      kickerEl.textContent = String(item.kickerText).trim().toUpperCase();
      capEl.appendChild(kickerEl);
    }

    // Text content container
    const textContainer = document.createElement('div');
    textContainer.className = 'caption-text-content';
    textContainer.style.textAlign = item.textAlign || 'center';

    if (itemType === 'text') {
      textContainer.textContent = item.text || 'Text Overlay';
    } else {
      const displayText = window.transliterationEngine
        ? window.transliterationEngine.getCaptionText(item, project.scriptMode)
        : (item.text || '');
      const suppressKaraokeSpans = Boolean(
        item.kineticRole === 'supporting' ||
        item.animation === 'soft_fade' ||
        item.templateId === 'KINETIC_DUAL_LAYER_REFERENCE_V1'
      );
      const useTranslatedWords = !suppressKaraokeSpans && (
        (project.scriptMode === 'english' && item.textEnglish) ||
        (project.scriptMode === 'telugu' && item.textTelugu) ||
        (project.scriptMode === 'tenglish' && item.textTenglish && (!item.words || !item.words.every(w => w.textTenglish)))
      );

      const isMultiTierExactClip = Boolean(
        item.accentFontFamily ||
        item.serifFontFamily ||
        item.secondaryFontFamily ||
        (Array.isArray(item.gradientColors) && item.gradientColors.length >= 2) ||
        ['sapphire_script_glow', 'molten_gold_sparkle', 'flame_dot_creator', 'asymmetric_3d_editorial', 'electric_blue_hero', 'condensed_impact_block', 'neon_violet_typescript'].includes(item.templateId)
      );

      if (isMultiTierExactClip) {
        const rawWords = (Array.isArray(item.words) && item.words.length > 0 && !useTranslatedWords)
          ? item.words
          : (displayText || '').trim().split(/\s+/).filter(Boolean).map((txt, idx, arr) => {
              const dur = Math.max(0.1, (item.end || 0) - (item.start || 0));
              const perWord = arr.length > 0 ? dur / arr.length : dur;
              return { text: txt, start: (item.start || 0) + idx * perWord, end: (item.start || 0) + (idx + 1) * perWord };
            });
        const anyWordActive = rawWords.some(w => this.currentTime >= (w.start ?? item.start) && this.currentTime <= (w.end ?? item.end));
        const getWordLabel = (w) => {
          if (typeof w === 'string') return w;
          if (project.scriptMode === 'original' || project.scriptMode === 'telugu') return w.textTelugu || w.text || w.word || '';
          if (project.scriptMode === 'english') return w.textEnglish || w.textTenglish || w.text || w.word || '';
          return w.textTenglish || (w.text && !/[a-zA-Z]/.test(w.text) && window.transliterationEngine ? window.transliterationEngine.toTenglish(w.text) : (w.text || w.word || ''));
        };

        textContainer.style.display = 'flex';
        textContainer.style.flexDirection = 'column';
        textContainer.style.alignItems = item.textAlign === 'left' ? 'flex-start' : 'center';
        textContainer.style.lineHeight = '0.94';

        if (item.templateId === 'condensed_impact_block' && rawWords.length >= 2) {
          const heroSpan = document.createElement('div');
          heroSpan.textContent = getWordLabel(rawWords[0]).toUpperCase();
          heroSpan.style.fontFamily = item.fontFamily;
          heroSpan.style.fontWeight = '700';
          heroSpan.style.fontSize = '1.35em';
          heroSpan.style.lineHeight = '0.88';
          const subSpan = document.createElement('div');
          subSpan.textContent = rawWords.slice(1).map(getWordLabel).join(' ');
          subSpan.style.fontFamily = item.secondaryFontFamily || "'Inter', sans-serif";
          subSpan.style.fontWeight = '700';
          subSpan.style.fontSize = '0.52em';
          subSpan.style.marginTop = '0.2em';
          textContainer.appendChild(heroSpan);
          textContainer.appendChild(subSpan);
        } else {
          const heroIdx = anyWordActive
            ? rawWords.findIndex(w => this.currentTime >= (w.start ?? item.start) && this.currentTime <= (w.end ?? item.end))
            : Math.max(0, rawWords.length - 1);
          const leadWords = rawWords.slice(0, heroIdx);
          const heroWord = rawWords[heroIdx];
          const tailWords = rawWords.slice(heroIdx + 1);

          if (leadWords.length > 0) {
            const leadLine = document.createElement('div');
            leadLine.style.fontFamily = item.serifFontFamily || item.fontFamily;
            leadLine.style.fontStyle = item.serifFontFamily ? 'italic' : (item.fontStyle || 'normal');
            leadLine.style.fontWeight = item.serifFontFamily ? '600' : '600';
            leadLine.style.fontSize = item.templateId === 'electric_blue_hero' ? '0.58em' : '0.72em';
            leadLine.style.color = item.color || '#F5F7FA';
            leadLine.textContent = leadWords.map(getWordLabel).join(' ');
            textContainer.appendChild(leadLine);
          }

          if (heroWord) {
            const heroSpan = document.createElement('div');
            heroSpan.textContent = getWordLabel(heroWord);
            heroSpan.style.fontFamily = item.accentFontFamily || item.fontFamily;
            heroSpan.style.fontWeight = item.accentFontFamily ? '400' : '900';
            heroSpan.style.fontSize = item.accentFontFamily ? '1.38em' : '1.15em';
            heroSpan.style.lineHeight = '0.96';
            if (Array.isArray(item.gradientColors) && item.gradientColors.length >= 2) {
              heroSpan.style.background = `linear-gradient(135deg, ${item.gradientColors.join(', ')})`;
              heroSpan.style.webkitBackgroundClip = 'text';
              heroSpan.style.backgroundClip = 'text';
              heroSpan.style.webkitTextFillColor = 'transparent';
            } else {
              heroSpan.style.color = item.highlightColor || '#4B6BFF';
            }
            if (item.hasGlow && item.glowColor) {
              heroSpan.style.textShadow = `0 0 ${toCqw(item.glowBlur || 16)} ${item.glowColor}`;
            }
            textContainer.appendChild(heroSpan);
          }

          if (tailWords.length > 0) {
            const tailLine = document.createElement('div');
            tailLine.style.fontSize = '0.68em';
            tailLine.style.fontWeight = '700';
            tailLine.style.color = item.color || '#FFFFFF';
            tailLine.textContent = tailWords.map(getWordLabel).join(' ');
            textContainer.appendChild(tailLine);
          }
        }
      } else if (useTranslatedWords) {
        const parts = (displayText || '').trim().split(/\s+/).filter(Boolean);
        const dur = Math.max(0.1, (item.end || 0) - (item.start || 0));
        const perWord = parts.length > 0 ? dur / parts.length : dur;
        parts.forEach((pt, idx) => {
          const wStart = (item.start || 0) + (idx * perWord);
          const wEnd = (item.start || 0) + ((idx + 1) * perWord);
          const span = document.createElement('span');
          span.className = 'word-span';
          span.dataset.start = wStart;
          span.dataset.end = wEnd;
          span.style.margin = '0 0.45cqw';
          span.style.display = 'inline-block';
          span.textContent = pt;

          const isWordActive = this.currentTime >= wStart && this.currentTime <= wEnd;
          this.applyWordHighlight(span, isWordActive, item);
          textContainer.appendChild(span);
        });
      } else if (!suppressKaraokeSpans && item.words && item.words.length > 0 && item.animation !== 'none') {
        item.words.forEach(w => {
          const span = document.createElement('span');
          span.className = 'word-span';
          span.dataset.start = w.start !== undefined ? w.start : item.start;
          span.dataset.end = w.end !== undefined ? w.end : item.end;
          span.style.margin = '0 0.45cqw';
          span.style.display = 'inline-block';

          const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
          this.applyWordHighlight(span, isWordActive, item);

          if (project.scriptMode === 'original' || project.scriptMode === 'telugu') {
            span.textContent = w.textTelugu || w.text || w.word || '';
          } else if (project.scriptMode === 'english') {
            span.textContent = w.textEnglish || w.textTenglish || w.text || w.word || '';
          } else {
            span.textContent = w.textTenglish || (w.text && !/[a-zA-Z]/.test(w.text) ? window.transliterationEngine.toTenglish(w.text) : (w.text || w.word || ''));
          }
          textContainer.appendChild(span);
        });
      } else {
        textContainer.textContent = displayText;
      }
    }

    capEl.appendChild(textContainer);

    // Direct Manipulation Engine: Body Pointer Drag
    capEl.addEventListener('pointerdown', (e) => {
      if (
        e.target.classList.contains('transform-handle') ||
        e.target.classList.contains('handle-rot') ||
        e.target.classList.contains('delete-handle') ||
        e.target.isContentEditable
      ) {
        return;
      }
      this.startPointerManipulation(e, item.id, 'drag', null, capEl, itemType);
    });

    // Double-click inline text editing
    textContainer.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.startInlineEditing(textContainer, item, capEl, itemType);
    });

    if (isSelected) {
      this.mountTransformControls(capEl, item, itemType);
    }

    targetLayer.appendChild(capEl);
    this._fitOverlayElementInsideFrame(capEl, basePx, frameMetrics);

    // Entrance Animation (WAAPI)
    if (this.isPlaying && item.animation && item.animation !== 'none' && item.animation !== 'karaoke') {
      const ent = GANA_MOTION.getEntrance(item.animation);
      if (ent) {
        const speed = item.animSpeed || 1.0;
        capEl.animate(ent.k, { duration: ent.d / speed, easing: ent.e, fill: 'both' });
      }
    }

    return capEl;
  }

  _fitOverlayElementInsideFrame(capEl, basePx, metrics = null) {
    if (!capEl || !this.previewFrame) return;
    const frameRect = this.previewFrame.getBoundingClientRect();
    if (!frameRect.width || !frameRect.height) return;
    const resolvedMetrics = metrics || this.getEffectiveCanvasMetrics(window.appStore?.currentProject?.aspectRatio || '9:16');
    const bounds = this.getSafeZoneBoundsForRatio(resolvedMetrics);
    const shortEdgeScale = Math.min(resolvedMetrics.w, resolvedMetrics.h) / Math.max(1, resolvedMetrics.w);

    let boxRect = capEl.getBoundingClientRect();
    const maxW = frameRect.width * ((bounds.maxWidthPct + 6) / 100);
    const maxH = frameRect.height * 0.36;

    let shrinkFactor = 1.0;
    if (boxRect.width > maxW && boxRect.width > 0) {
      shrinkFactor = Math.min(shrinkFactor, maxW / boxRect.width);
    }
    if (boxRect.height > maxH && boxRect.height > 0) {
      shrinkFactor = Math.min(shrinkFactor, maxH / boxRect.height);
    }
    if (shrinkFactor < 0.99 && basePx) {
      const clampedScale = Math.max(0.36, shrinkFactor);
      capEl.style.fontSize = `${(((Number(basePx) * clampedScale) * shortEdgeScale) / 7.2).toFixed(3)}cqw`;
      boxRect = capEl.getBoundingClientRect();
    }

    const padX = Math.max(4, frameRect.width * (bounds.leftPct / 100));
    const padRight = Math.max(4, frameRect.width * (bounds.leftPct / 100));
    const padY = Math.max(4, frameRect.height * 0.03);

    if (boxRect.left < frameRect.left + padX) {
      const shiftPct = ((frameRect.left + padX - boxRect.left) / frameRect.width) * 100;
      capEl.style.left = `${Math.min(84, parseFloat(capEl.style.left || '50') + shiftPct).toFixed(2)}%`;
    } else if (boxRect.right > frameRect.right - padRight) {
      const shiftPct = ((boxRect.right - (frameRect.right - padRight)) / frameRect.width) * 100;
      capEl.style.left = `${Math.max(16, parseFloat(capEl.style.left || '50') - shiftPct).toFixed(2)}%`;
    }
    if (boxRect.top < frameRect.top + padY) {
      const shiftPct = ((frameRect.top + padY - boxRect.top) / frameRect.height) * 100;
      capEl.style.top = `${Math.min(88, parseFloat(capEl.style.top || '70') + shiftPct).toFixed(2)}%`;
    } else if (boxRect.bottom > frameRect.bottom - padY) {
      const shiftPct = ((boxRect.bottom - (frameRect.bottom - padY)) / frameRect.height) * 100;
      capEl.style.top = `${Math.max(12, parseFloat(capEl.style.top || '70') - shiftPct).toFixed(2)}%`;
    }
  }

  /**
   * Render the 5 Official Premium Caption Templates Overlay
   */
  renderPremiumTemplateOverlay(captionToShow, templateId, isSelected, project, targetLayer = this.overlayLayer) {
    const capEl = document.createElement('div');
    this.currentRenderedElement = capEl;
    capEl.dataset.captionId = captionToShow.id;
    capEl.dataset.templateId = templateId;

    const phrase = window.templateManager.splitCaptionIntoPhrase(captionToShow, project.scriptMode);
    const isTelugu = phrase.isTelugu;

    if (templateId === 'gana_editorial_italic') {
      capEl.className = `interactive-caption tpl-container-editorial ${isSelected ? 'selected' : ''}`;
      capEl.style.left = '0';
      capEl.style.right = '0';
      capEl.style.top = `${captionToShow.y !== undefined ? captionToShow.y : 50}%`;
      capEl.style.transform = 'translateY(-50%)';
      capEl.style.display = 'flex';
      capEl.style.flexDirection = 'column';
      capEl.style.alignItems = 'center';
      capEl.style.justifyContent = 'center';
      capEl.style.gap = '1cqw';
      capEl.style.padding = '0 6cqw';
      capEl.style.textAlign = 'center';
      capEl.style.width = '100%';
      capEl.style.boxSizing = 'border-box';

      // Before Line
      if (phrase.beforeWords.length > 0) {
        const beforeEl = document.createElement('div');
        beforeEl.className = 'editorial-before-line';
        beforeEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Inter', sans-serif";
        beforeEl.style.fontWeight = '500';
        beforeEl.style.fontSize = '4.8cqw';
        beforeEl.style.letterSpacing = isTelugu ? '0' : '.04em';
        beforeEl.style.color = '#f3ede2';
        beforeEl.style.textShadow = '0 1px 14px rgba(0,0,0,.35)';
        beforeEl.style.lineHeight = '1.3em';
        phrase.beforeWords.forEach(w => {
          const span = document.createElement('span');
          span.className = 'word-span';
          span.dataset.start = w.start;
          span.dataset.end = w.end;
          span.style.margin = '0 0.22em';
          span.textContent = w.text;
          const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
          this.applyWordHighlight(span, isWordActive, captionToShow);
          beforeEl.appendChild(span);
        });
        capEl.appendChild(beforeEl);
      }

      // Keyword Line
      const kwEl = document.createElement('div');
      kwEl.className = 'editorial-keyword-line';
      kwEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Instrument Serif', serif";
      kwEl.style.fontStyle = isTelugu ? 'normal' : 'italic';
      kwEl.style.fontWeight = isTelugu ? '800' : '400';
      kwEl.style.fontSize = isTelugu ? '16cqw' : '25cqw';
      kwEl.style.lineHeight = '0.95';
      kwEl.style.letterSpacing = isTelugu ? '0' : '-.02em';
      kwEl.style.color = captionToShow.keywordColor || '#ffffff';
      kwEl.style.textShadow = '0 4px 30px rgba(0,0,0,.35)';
      const kwSpan = document.createElement('span');
      kwSpan.className = 'word-span keyword-span';
      if (phrase.keyword) {
        kwSpan.dataset.start = phrase.keyword.start;
        kwSpan.dataset.end = phrase.keyword.end;
      }
      kwSpan.textContent = phrase.keywordText;
      const isKwActive = phrase.keyword && this.currentTime >= phrase.keyword.start && this.currentTime <= phrase.keyword.end;
      this.applyWordHighlight(kwSpan, isKwActive, captionToShow);
      kwEl.appendChild(kwSpan);
      capEl.appendChild(kwEl);

      // After Line
      if (phrase.afterWords.length > 0) {
        const afterEl = document.createElement('div');
        afterEl.className = 'editorial-after-line';
        afterEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Inter', sans-serif";
        afterEl.style.fontWeight = '500';
        afterEl.style.fontSize = '4.8cqw';
        afterEl.style.letterSpacing = isTelugu ? '0' : '.04em';
        afterEl.style.color = '#f3ede2';
        afterEl.style.textShadow = '0 1px 14px rgba(0,0,0,.35)';
        afterEl.style.lineHeight = '1.3em';
        phrase.afterWords.forEach(w => {
          const span = document.createElement('span');
          span.className = 'word-span';
          span.dataset.start = w.start;
          span.dataset.end = w.end;
          span.style.margin = '0 0.22em';
          span.textContent = w.text;
          const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
          this.applyWordHighlight(span, isWordActive, captionToShow);
          afterEl.appendChild(span);
        });
        capEl.appendChild(afterEl);
      }
    } else if (templateId === 'gana_cinematic_kinetic') {
      const allCaps = project.captions || [];
      const phraseIndex = allCaps.findIndex(c => c.id === captionToShow.id);
      const cycleIndex = (phraseIndex >= 0 ? phraseIndex : 0) % 4;
      const positions = [
        { top: '36%', left: '0', right: '0', align: 'center', textAlign: 'center', transform: 'translateY(-50%)' },
        { bottom: '20%', left: '7cqw', right: '7cqw', align: 'flex-start', textAlign: 'left', transform: 'none' },
        { top: '18%', left: '7cqw', right: '7cqw', align: 'flex-end', textAlign: 'right', transform: 'none' },
        { top: '46%', left: '0', right: '0', align: 'center', textAlign: 'center', transform: 'translateY(-50%)' }
      ];
      const pos = positions[cycleIndex];
      capEl.className = `interactive-caption tpl-container-cinematic ${isSelected ? 'selected' : ''}`;
      capEl.style.position = 'absolute';
      if (pos.top) capEl.style.top = pos.top;
      if (pos.bottom) { capEl.style.bottom = pos.bottom; capEl.style.top = 'unset'; }
      capEl.style.left = pos.left;
      capEl.style.right = pos.right;
      capEl.style.transform = pos.transform;
      capEl.style.display = 'flex';
      capEl.style.flexDirection = 'column';
      capEl.style.alignItems = pos.align;
      capEl.style.textAlign = pos.textAlign;
      capEl.style.width = '100%';
      capEl.style.boxSizing = 'border-box';

      // Before Line
      if (phrase.beforeWords.length > 0) {
        const beforeEl = document.createElement('div');
        beforeEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Poppins', sans-serif";
        beforeEl.style.fontWeight = '800';
        beforeEl.style.fontSize = '5.2cqw';
        beforeEl.style.letterSpacing = isTelugu ? '0' : '-.01em';
        beforeEl.style.color = '#f3ede2';
        beforeEl.style.textShadow = '0 2px 12px rgba(0,0,0,.35)';
        phrase.beforeWords.forEach(w => {
          const span = document.createElement('span');
          span.className = 'word-span';
          span.dataset.start = w.start;
          span.dataset.end = w.end;
          span.style.margin = '0 0.2em';
          span.textContent = isTelugu ? w.text : w.text.toLowerCase();
          const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
          this.applyWordHighlight(span, isWordActive, captionToShow);
          beforeEl.appendChild(span);
        });
        capEl.appendChild(beforeEl);
      }

      // Keyword
      const kwEl = document.createElement('div');
      kwEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Poppins', sans-serif";
      kwEl.style.fontWeight = isTelugu ? '800' : '900';
      kwEl.style.fontSize = '15cqw';
      kwEl.style.lineHeight = '1.02';
      kwEl.style.letterSpacing = isTelugu ? '0' : '-.05em';
      kwEl.style.color = captionToShow.keywordColor || '#ffffff';
      kwEl.style.whiteSpace = 'nowrap';
      kwEl.style.textShadow = '0 2px 14px rgba(0,0,0,.35)';
      const kwSpan = document.createElement('span');
      kwSpan.className = 'word-span keyword-span';
      if (phrase.keyword) {
        kwSpan.dataset.start = phrase.keyword.start;
        kwSpan.dataset.end = phrase.keyword.end;
      }
      kwSpan.textContent = isTelugu ? phrase.keywordText : phrase.keywordText.toLowerCase();
      const isKwActive = phrase.keyword && this.currentTime >= phrase.keyword.start && this.currentTime <= phrase.keyword.end;
      this.applyWordHighlight(kwSpan, isKwActive, captionToShow);
      kwEl.appendChild(kwSpan);
      capEl.appendChild(kwEl);

      // After Line
      if (phrase.afterWords.length > 0) {
        const afterEl = document.createElement('div');
        afterEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Poppins', sans-serif";
        afterEl.style.fontWeight = '800';
        afterEl.style.fontSize = '5.2cqw';
        afterEl.style.letterSpacing = isTelugu ? '0' : '-.01em';
        afterEl.style.color = '#f3ede2';
        afterEl.style.textShadow = '0 2px 12px rgba(0,0,0,.35)';
        phrase.afterWords.forEach(w => {
          const span = document.createElement('span');
          span.className = 'word-span';
          span.dataset.start = w.start;
          span.dataset.end = w.end;
          span.style.margin = '0 0.2em';
          span.textContent = isTelugu ? w.text : w.text.toLowerCase();
          const isWordActive = this.currentTime >= w.start && this.currentTime <= w.end;
          this.applyWordHighlight(span, isWordActive, captionToShow);
          afterEl.appendChild(span);
        });
        capEl.appendChild(afterEl);
      }
    } else if (templateId === 'gana_mask_rise') {
      const { accent0, accent1, gradient } = window.templateManager.getPaletteColors(captionToShow.accent || 'indigo');
      capEl.className = `interactive-caption tpl-container-maskrise ${isSelected ? 'selected' : ''}`;
      capEl.style.left = '8cqw';
      capEl.style.right = '8cqw';
      capEl.style.top = `${captionToShow.y !== undefined ? captionToShow.y : 48}%`;
      capEl.style.transform = 'translateY(-50%)';
      capEl.style.display = 'flex';
      capEl.style.flexDirection = 'column';
      capEl.style.alignItems = 'flex-start';
      capEl.style.textAlign = 'left';
      capEl.style.gap = '3.4cqw';
      capEl.style.boxSizing = 'border-box';

      // Eyebrow Pill
      const eyebrowEl = document.createElement('div');
      eyebrowEl.className = 'maskrise-eyebrow';
      eyebrowEl.style.fontFamily = "'JetBrains Mono', monospace";
      eyebrowEl.style.fontWeight = '500';
      eyebrowEl.style.fontSize = '2.5cqw';
      eyebrowEl.style.letterSpacing = '.12em';
      eyebrowEl.style.color = 'rgba(255,255,255,.85)';
      eyebrowEl.style.background = 'rgba(255,255,255,.08)';
      eyebrowEl.style.border = '1px solid rgba(255,255,255,.22)';
      eyebrowEl.style.borderRadius = '9999px';
      eyebrowEl.style.padding = '1.1cqw 2.8cqw';
      eyebrowEl.style.display = 'inline-flex';
      eyebrowEl.style.alignItems = 'center';
      eyebrowEl.style.gap = '1.2cqw';

      const dot = document.createElement('span');
      dot.style.width = '1.5cqw';
      dot.style.height = '1.5cqw';
      dot.style.borderRadius = '50%';
      dot.style.background = accent0;
      dot.style.boxShadow = `0 0 1.6cqw ${accent0}`;

      const eyebrowLabel = document.createElement('span');
      const allCaps = project.captions || [];
      const capIdx = allCaps.findIndex(c => c.id === captionToShow.id);
      eyebrowLabel.textContent = captionToShow.eyebrowText || `${String(capIdx >= 0 ? capIdx + 1 : 1).padStart(2, '0')} · INSIGHT`;

      eyebrowEl.appendChild(dot);
      eyebrowEl.appendChild(eyebrowLabel);
      capEl.appendChild(eyebrowEl);

      // Headline
      const headlineEl = document.createElement('div');
      headlineEl.className = 'maskrise-headline';
      headlineEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Inter', sans-serif";
      headlineEl.style.fontWeight = '800';
      headlineEl.style.fontSize = '10.5cqw';
      headlineEl.style.letterSpacing = isTelugu ? '0' : '-.05em';
      headlineEl.style.lineHeight = '1.08';
      headlineEl.style.color = '#ffffff';
      headlineEl.style.filter = 'drop-shadow(0 .6cqw 1.6cqw rgba(0,0,0,.4))';
      headlineEl.style.display = 'flex';
      headlineEl.style.flexWrap = 'wrap';
      headlineEl.style.gap = '.24em';

      phrase.words.forEach(w => {
        const isKw = (w === phrase.keyword || (phrase.keyword && w.text === phrase.keyword.text));
        const maskWrap = document.createElement('span');
        maskWrap.style.overflow = 'hidden';
        maskWrap.style.display = 'inline-block';
        maskWrap.style.padding = '.06em .04em .2em';
        maskWrap.style.margin = '-.06em -.04em -.2em';
        maskWrap.style.verticalAlign = 'top';

        const wordInner = document.createElement('span');
        wordInner.className = 'word-span';
        wordInner.style.display = 'inline-block';

        if (isKw) {
          wordInner.style.position = 'relative';
          wordInner.innerHTML = `
            <span class="mask-keyword-shine" style="background: ${gradient}; -webkit-background-clip: text; -webkit-text-fill-color: transparent;">${w.text}</span>
            <span class="mask-underline" style="position: absolute; bottom: 0.06em; left: 0.04em; right: 0.04em; height: 0.07em; background: ${gradient}; border-radius: 9px; animation: keywordUnderlineGrow 0.6s cubic-bezier(.16,1,.3,1) both;"></span>
          `;
        } else {
          wordInner.textContent = w.text;
        }
        maskWrap.appendChild(wordInner);
        headlineEl.appendChild(maskWrap);
      });
      capEl.appendChild(headlineEl);
    } else if (templateId === 'gana_command_bar') {
      const { accent0, accent1 } = window.templateManager.getPaletteColors(captionToShow.accent || 'indigo');
      const rgb = window.templateManager.hexToRgb(accent0);
      capEl.className = `interactive-caption tpl-container-commandbar ${isSelected ? 'selected' : ''}`;
      capEl.style.left = '6cqw';
      capEl.style.right = '6cqw';
      capEl.style.top = `${captionToShow.y !== undefined ? captionToShow.y : 50}%`;
      capEl.style.transform = 'translateY(-50%)';
      capEl.style.padding = '3.6cqw 4cqw 3cqw';
      capEl.style.borderRadius = '4.4cqw';
      capEl.style.background = 'rgba(16,18,26,.82)';
      capEl.style.backdropFilter = 'blur(18px) saturate(1.5)';
      capEl.style.webkitBackdropFilter = 'blur(18px) saturate(1.5)';
      capEl.style.border = '1px solid rgba(255,255,255,.14)';
      capEl.style.boxShadow = '0 3cqw 9cqw rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.12)';
      capEl.style.display = 'flex';
      capEl.style.flexDirection = 'column';
      capEl.style.boxSizing = 'border-box';

      // Header
      const headerEl = document.createElement('div');
      headerEl.style.display = 'flex';
      headerEl.style.justifyContent = 'space-between';
      headerEl.style.alignItems = 'center';
      headerEl.style.marginBottom = '2.8cqw';
      headerEl.style.fontFamily = "'JetBrains Mono', monospace";
      headerEl.style.fontWeight = '500';
      headerEl.style.fontSize = '2.4cqw';
      headerEl.style.color = 'rgba(255,255,255,.55)';
      headerEl.innerHTML = `
        <span style="padding: .6cqw 1.6cqw; border-radius: 1.2cqw; border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.08); color: rgba(255,255,255,.85);">⌘ K</span>
        <span>captions</span>
      `;
      capEl.appendChild(headerEl);

      // Text
      const textEl = document.createElement('div');
      textEl.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Inter', sans-serif";
      textEl.style.fontWeight = '600';
      textEl.style.fontSize = '6.4cqw';
      textEl.style.letterSpacing = isTelugu ? '0' : '-.02em';
      textEl.style.lineHeight = '1.45';
      textEl.style.color = '#ffffff';
      textEl.style.minHeight = '9cqw';
      textEl.style.display = 'flex';
      textEl.style.flexWrap = 'wrap';
      textEl.style.alignItems = 'center';
      textEl.style.gap = '.6cqw .28em';

      phrase.words.forEach(w => {
        const isKw = (w === phrase.keyword || (phrase.keyword && w.text === phrase.keyword.text));
        if (isKw) {
          const chip = document.createElement('span');
          chip.className = 'word-span cmd-keyword-chip';
          chip.style.padding = '.02em .4em';
          chip.style.borderRadius = '.36em';
          chip.style.color = '#ffffff';
          chip.style.background = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, .22)`;
          chip.style.border = `1px solid rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, .65)`;
          chip.style.boxShadow = `0 0 3cqw rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, .3)`;
          chip.style.display = 'inline-flex';
          chip.style.alignItems = 'center';
          chip.style.gap = '.25em';
          chip.innerHTML = `<span style="width: .34em; height: .34em; border-radius: 50%; background: ${accent0}; display: inline-block;"></span>${w.text}`;
          textEl.appendChild(chip);
        } else {
          const span = document.createElement('span');
          span.className = 'word-span';
          span.textContent = w.text;
          textEl.appendChild(span);
        }
      });

      // Caret
      const caret = document.createElement('span');
      caret.className = 'cmd-caret';
      caret.style.display = 'inline-block';
      caret.style.width = '.1em';
      caret.style.height = '1em';
      caret.style.background = accent0;
      caret.style.verticalAlign = 'middle';
      caret.style.marginLeft = '2px';
      caret.style.animation = 'cmdCaretBlink 1s infinite steps(1)';
      textEl.appendChild(caret);
      capEl.appendChild(textEl);

      // Footer
      const footerEl = document.createElement('div');
      footerEl.style.display = 'flex';
      footerEl.style.justifyContent = 'space-between';
      footerEl.style.alignItems = 'center';
      footerEl.style.marginTop = '3cqw';
      footerEl.style.paddingTop = '2.4cqw';
      footerEl.style.borderTop = '1px solid rgba(255,255,255,.1)';
      footerEl.style.fontFamily = "'JetBrains Mono', monospace";
      footerEl.style.fontWeight = '500';
      footerEl.style.fontSize = '2.4cqw';
      footerEl.style.color = 'rgba(255,255,255,.55)';
      footerEl.innerHTML = `
        <span>press enter to run</span>
        <span style="padding: .4cqw 1.2cqw; border-radius: 1cqw; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08); color: rgba(255,255,255,.8);">↵</span>
      `;
      capEl.appendChild(footerEl);
    } else if (templateId === 'gana_metric_counter') {
      const { accent0, accent1, gradient } = window.templateManager.getPaletteColors(captionToShow.accent || 'emerald');
      capEl.className = `interactive-caption tpl-container-metric ${isSelected ? 'selected' : ''}`;
      capEl.style.left = '8cqw';
      capEl.style.right = '8cqw';
      capEl.style.top = `${captionToShow.y !== undefined ? captionToShow.y : 48}%`;
      capEl.style.transform = 'translateY(-50%)';
      capEl.style.display = 'flex';
      capEl.style.flexDirection = 'column';
      capEl.style.alignItems = 'center';
      capEl.style.textAlign = 'center';
      capEl.style.gap = '2cqw';
      capEl.style.boxSizing = 'border-box';

      // Eyebrow
      const eyebrowEl = document.createElement('div');
      eyebrowEl.style.fontFamily = "'JetBrains Mono', monospace";
      eyebrowEl.style.fontWeight = '500';
      eyebrowEl.style.fontSize = '2.8cqw';
      eyebrowEl.style.color = 'rgba(255,255,255,.7)';
      eyebrowEl.style.letterSpacing = '.08em';
      eyebrowEl.style.textTransform = 'uppercase';
      eyebrowEl.textContent = phrase.beforeText || 'GROWTH METRIC';
      capEl.appendChild(eyebrowEl);

      // Metric
      const metricEl = document.createElement('div');
      metricEl.style.display = 'flex';
      metricEl.style.alignItems = 'baseline';
      metricEl.style.justifyContent = 'center';
      metricEl.style.gap = '0.05em';

      const kw = phrase.keywordText || '10x';
      const numMatch = kw.match(/^([+$€₹#]?)(\d+(?:[.,]\d+)?)([%xXkKmMbB+]?)$/);
      if (numMatch) {
        const prefix = numMatch[1];
        const num = numMatch[2];
        const suffix = numMatch[3];
        metricEl.innerHTML = `
          <span style="font-family: 'Inter', sans-serif; font-weight: 800; font-size: 22cqw; color: #ffffff; line-height: 1; letter-spacing: -0.04em;">${prefix}${num}</span>
          <span style="font-family: 'Inter', sans-serif; font-weight: 800; font-size: 14cqw; margin-top: 5cqw; background: ${gradient}; -webkit-background-clip: text; -webkit-text-fill-color: transparent;">${suffix}</span>
        `;
      } else {
        metricEl.innerHTML = `
          <span style="font-family: 'Inter', sans-serif; font-weight: 800; font-size: 17cqw; padding: 0 3cqw; background: ${gradient}; -webkit-background-clip: text; -webkit-text-fill-color: transparent; line-height: 1.05;">${kw}</span>
        `;
      }
      capEl.appendChild(metricEl);

      // Sparkline SVG
      const svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svgEl.setAttribute('width', '58cqw');
      svgEl.setAttribute('height', '11cqw');
      svgEl.setAttribute('viewBox', '0 0 100 30');
      svgEl.setAttribute('preserveAspectRatio', 'none');
      svgEl.style.overflow = 'visible';
      svgEl.style.width = '58cqw';
      svgEl.style.height = '11cqw';
      svgEl.innerHTML = `
        <defs>
          <linearGradient id="metricSparkGrad_${captionToShow.id}" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="${accent0}" stop-opacity="0.25"/>
            <stop offset="100%" stop-color="${accent1}" stop-opacity="1"/>
          </linearGradient>
        </defs>
        <path d="M0 26 C12 24 18 20 28 21 S44 12 56 13 S76 6 100 3" fill="none" stroke="url(#metricSparkGrad_${captionToShow.id})" stroke-width="3" stroke-linecap="round"/>
        <circle cx="100" cy="3" r="2.2" fill="${accent1}" style="filter: drop-shadow(0 0 2cqw ${accent1});"/>
      `;
      capEl.appendChild(svgEl);

      // Sublabel
      if (phrase.afterWords.length > 0) {
        const sublabel = document.createElement('div');
        sublabel.style.fontFamily = isTelugu ? "'Noto Sans Telugu', sans-serif" : "'Inter', sans-serif";
        sublabel.style.fontWeight = '600';
        sublabel.style.fontSize = '4.2cqw';
        sublabel.style.color = 'rgba(255,255,255,0.75)';
        sublabel.style.marginTop = '1cqw';
        sublabel.textContent = phrase.afterText;
        capEl.appendChild(sublabel);
      }
    }

    // Direct Manipulation Engine: Body Pointer Drag
    capEl.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('transform-handle') ||
          e.target.classList.contains('handle-rot') ||
          e.target.classList.contains('delete-handle') ||
          e.target.isContentEditable) {
        return;
      }
      this.startPointerManipulation(e, captionToShow.id, 'drag', null, capEl);
    });

    // Double-click inline editing
    capEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.startInlineEditing(capEl, captionToShow, capEl);
    });

    if (isSelected) {
      this.mountTransformControls(capEl, captionToShow, 'caption');
    }

    // Scale premium template cqw units cleanly to short-edge frame dimensions so 16:9 / 1:1 / Custom never oversize
    const metrics = this.getEffectiveCanvasMetrics(project?.aspectRatio || '9:16');
    const shortEdgeScale = Math.min(metrics.w, metrics.h) / Math.max(1, metrics.w);
    if (shortEdgeScale < 0.995) {
      const scaleCqwStr = (val) => String(val).replace(/([\d.]+)cqw/gi, (_, num) => `${(parseFloat(num) * shortEdgeScale).toFixed(3)}cqw`);
      const scaleNodeTree = (node) => {
        if (!node) return;
        const inlineStyle = node.getAttribute?.('style');
        if (inlineStyle && inlineStyle.includes('cqw')) {
          node.setAttribute('style', scaleCqwStr(inlineStyle));
        }
        ['width', 'height'].forEach(attr => {
          const av = node.getAttribute?.(attr);
          if (av && av.includes('cqw')) node.setAttribute(attr, scaleCqwStr(av));
        });
        if (node.children) Array.from(node.children).forEach(scaleNodeTree);
      };
      scaleNodeTree(capEl);
    }

    (targetLayer || this.overlayLayer).appendChild(capEl);
    this._fitOverlayElementInsideFrame(capEl, null, metrics);

    // Entrance animation
    if (this.isPlaying) {
      const entName = captionToShow.entrancePreset || captionToShow.animation || templateId;
      const ent = GANA_MOTION.getEntrance(entName);
      if (ent) {
        capEl.animate(ent.k, { duration: ent.d, easing: ent.e, fill: 'both' });
      }
    }
    return capEl;
  }

  /**
   * Mount 8-point transform handles, rotation handle with stalk, center pivot, and delete badge
   */
  mountTransformControls(capEl, caption, itemType = 'caption') {
    // 4 Corner Handles (SE shows zoom/scale icon ⤢)
    const corners = ['nw', 'ne', 'se', 'sw'];
    corners.forEach(pos => {
      const h = document.createElement('div');
      h.className = `transform-handle handle-${pos}`;
      h.title = pos === 'se' ? 'Zoom / Scale layer size' : `Scale layer (${pos.toUpperCase()})`;
      if (pos === 'se') h.innerHTML = '⤢';
      h.addEventListener('pointerdown', (e) => {
        this.startPointerManipulation(e, caption.id, 'scale-corner', pos, capEl, itemType);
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
        this.startPointerManipulation(e, caption.id, 'scale-edge', pos, capEl, itemType);
      });
      capEl.appendChild(h);
    });

    // Rotation Handle with Stalk
    const rotHandle = document.createElement('div');
    rotHandle.className = 'handle-rot';
    rotHandle.title = 'Drag to rotate (Snap near 0°/90°)';
    rotHandle.addEventListener('pointerdown', (e) => {
      this.startPointerManipulation(e, caption.id, 'rotate', 'rot', capEl, itemType);
    });
    capEl.appendChild(rotHandle);

    // Center Pivot Indicator
    const pivot = document.createElement('div');
    pivot.className = 'handle-pivot';
    capEl.appendChild(pivot);

    // Top-Left: Delete Badge (✕)
    const deleteBtn = document.createElement('div');
    deleteBtn.className = 'delete-handle';
    deleteBtn.innerHTML = '✕';
    deleteBtn.title = itemType === 'text' ? 'Delete text overlay' : 'Delete caption';
    deleteBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    deleteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (itemType === 'text') this.deleteTextLayer(caption.id);
      else this.deleteCaption(caption.id);
    });
    capEl.appendChild(deleteBtn);

    // Top-Right: Quick Edit Text / Style Badge (✎)
    const editBtn = document.createElement('div');
    editBtn.className = 'canvas-corner-btn canvas-edit-handle';
    editBtn.innerHTML = '✎';
    editBtn.title = 'Edit text, font, style or templates';
    editBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    editBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetTextEl = capEl.querySelector('.caption-text-content') || capEl;
      this.startInlineEditing(targetTextEl, caption, capEl, itemType);
    });
    capEl.appendChild(editBtn);

    // Bottom-Left: Quick Duplicate Badge (⧉)
    const dupBtn = document.createElement('div');
    dupBtn.className = 'canvas-corner-btn canvas-dup-handle';
    dupBtn.innerHTML = '⧉';
    dupBtn.title = 'Duplicate layer';
    dupBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    dupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.duplicateSelectedItem();
    });
    capEl.appendChild(dupBtn);

    // Single compact floating trigger button -> opens & focuses Right-Side Properties Inspector
    const toolbar = document.createElement('div');
    toolbar.className = 'caption-floating-toolbar';
    toolbar.innerHTML = `
      <button type="button" class="cft-btn cft-single-props-btn" data-cft="properties" title="Edit font, color, stroke, shadow &amp; animation in Properties">🎛️ Properties</button>
    `;

    // Prevent toolbar click from initiating drag
    toolbar.addEventListener('pointerdown', (e) => e.stopPropagation());
    toolbar.addEventListener('mousedown', (e) => e.stopPropagation());

    toolbar.querySelector('[data-cft="properties"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.openRightPropertiesPanel(true);
    });

    capEl.appendChild(toolbar);
  }

  openRightPropertiesPanel(expandAll = true) {
    if (window.innerWidth <= 1180) {
      window.uiStateManager?.openMobilePanel?.('.editor-sidebar-right');
    }
    const rightSidebar = document.querySelector('.editor-sidebar-right');
    if (rightSidebar) {
      rightSidebar.classList.remove('props-highlight');
      void rightSidebar.offsetWidth;
      rightSidebar.classList.add('props-highlight');
      setTimeout(() => rightSidebar.classList.remove('props-highlight'), 950);
    }
    if (expandAll) {
      [
        'inspectorTypographyAccordion',
        'inspectorAppearanceAccordion',
        'inspectorTransformAccordion',
        'inspectorAnimationAccordion'
      ].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.open = true;
      });
    }
    document.getElementById('inspBasicTextInput')?.focus?.();
  }

  openInspectorSection(accordionId, focusSelector) {
    const acc = document.getElementById(accordionId);
    if (acc) {
      acc.open = true;
      acc.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    if (focusSelector) {
      const resolvedSelector = focusSelector === '#fontFamilySelect' ? '#kalakarFontTrigger' : focusSelector;
      const target = document.querySelector(resolvedSelector);
      target?.focus?.();
    }
  }

  speakSelectedText() {
    const sel = this.getSelectedItem();
    if (!sel) {
      window.showToast('Select a caption or text overlay first for Text-to-Speech', 'info');
      return false;
    }
    const project = window.appStore.currentProject;
    const text = sel.itemType === 'text'
      ? (sel.item.text || '')
      : (window.transliterationEngine
          ? window.transliterationEngine.getCaptionText(sel.item, project?.scriptMode)
          : (sel.item.text || ''));
    if (!text || !text.trim()) {
      window.showToast('Selected item has no text to speak', 'info');
      return false;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      window.showToast('Browser SpeechSynthesis is unavailable in this environment', 'error');
      return false;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.0;
      window.speechSynthesis.speak(utter);
      window.showToast(`Speaking: "${text.slice(0, 32)}${text.length > 32 ? '...' : ''}" 🗣️`);
      return true;
    } catch (err) {
      window.showToast(`Text-to-Speech error: ${err.message}`, 'error');
      return false;
    }
  }

  /**
   * Apply a style preset directly to selected item (caption OR text overlay), or all captions if none selected
   */
  applyCaptionPreset(styleObj, toastMsg) {
    const project = window.appStore.currentProject;
    if (!project) return;

    const sel = this.getSelectedItem();
    if (sel) {
      Object.assign(sel.item, styleObj);
      window.appStore.updateCurrentProject({ [sel.listKey]: project[sel.listKey] });
      this.renderedLayerSignature = null;
      this.currentRenderedCaptionId = null;
      this.renderCaptionOverlay();
      this.syncInspectorValues();
      this.renderSidebarList();
      this.renderTextLayersList();
      if (toastMsg) window.showToast(toastMsg);
    } else if (project.captions) {
      project.captions.forEach(c => Object.assign(c, styleObj));
      window.appStore.updateCurrentProject({ captions: project.captions });
      this.renderedLayerSignature = null;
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
  startPointerManipulation(e, itemId, mode, handleType, capEl, itemType = 'caption') {
    e.stopPropagation();
    e.preventDefault();

    if (this.activePointerId !== null) return;
    this.selectItem(itemType, itemId);

    const project = window.appStore.currentProject;
    if (!project) return;
    const listKey = itemType === 'text' ? 'textLayers' : 'captions';
    const item = (project[listKey] || []).find(c => c.id === itemId);
    if (!item) return;

    const frameRect = this.previewFrame.getBoundingClientRect();
    const capRect = capEl.getBoundingClientRect();

    const centerX = capRect.left + capRect.width / 2;
    const centerY = capRect.top + capRect.height / 2;

    this.activePointerId = e.pointerId;
    try {
      e.target.setPointerCapture(e.pointerId);
    } catch (_) {}

    this.manipulationState = {
      pointerId: e.pointerId,
      targetEl: e.target,
      capEl,
      itemId,
      itemType,
      listKey,
      mode,
      handleType,
      startX: e.clientX,
      startY: e.clientY,
      initialX: item.x !== undefined ? item.x : 50,
      initialY: item.y !== undefined ? item.y : (itemType === 'text' ? 28 : 80),
      initialScale: item.scale || 1.0,
      initialRotation: item.rotation || 0,
      initialFontSize: item.fontSize || 28,
      frameWidth: frameRect.width,
      frameHeight: frameRect.height,
      centerX,
      centerY,
      currentX: item.x !== undefined ? item.x : 50,
      currentY: item.y !== undefined ? item.y : (itemType === 'text' ? 28 : 80),
      currentScale: item.scale || 1.0,
      currentRotation: item.rotation || 0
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
      item.x = finalState.currentX;
      item.y = finalState.currentY;
      item.scale = finalState.currentScale;
      item.rotation = finalState.currentRotation;

      window.appStore.updateCurrentProject({ [finalState.listKey]: project[finalState.listKey] });
      this.syncInspectorValues();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  /**
   * Updates caption text for the active script mode without discarding original transcript unless original text changes
   */
  applyEditedCaptionText(caption, newText, scriptMode = 'original') {
    if (!caption || !newText) return;
    if (scriptMode === 'original' || (scriptMode === 'telugu' && !caption.textTelugu)) {
      if (caption.text !== newText) {
        caption.text = newText;
        caption.textEnglish = '';
        caption.textTelugu = '';
        caption.textTenglish = '';
        if (caption.words && caption.words.length > 0) {
          const splitWords = newText.split(/\s+/).filter(Boolean);
          const totalDur = Math.max(0.1, (caption.end || 0) - (caption.start || 0));
          const wordDur = splitWords.length > 0 ? totalDur / splitWords.length : totalDur;
          caption.words = splitWords.map((w, i) => ({
            text: w,
            start: Number(((caption.start || 0) + i * wordDur).toFixed(2)),
            end: Number(((caption.start || 0) + (i + 1) * wordDur).toFixed(2))
          }));
        }
      }
    } else if (scriptMode === 'telugu') {
      caption.textTelugu = newText;
    } else if (scriptMode === 'english') {
      caption.textEnglish = newText;
    } else {
      caption.textTenglish = newText;
    }
  }

  /**
   * Inline Double-Click Text Editing (Captions + Independent Text Overlays)
   */
  startInlineEditing(textContainer, item, capEl, itemType = 'caption') {
    textContainer.contentEditable = 'true';
    capEl.classList.add('inline-editing');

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
        if (itemType === 'text') {
          item.text = newText;
          window.appStore.updateCurrentProject({ textLayers: project.textLayers || [] });
          this.renderTextLayersList();
        } else {
          this.applyEditedCaptionText(item, newText, project.scriptMode);
          window.appStore.updateCurrentProject({ captions: project.captions });
          this.renderSidebarList();
        }
        if (window.timelineController) window.timelineController.render();
      }
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
      this.syncInspectorValues();
    };

    textContainer.addEventListener('blur', commitText, { once: true });
    textContainer.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        textContainer.blur();
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
      }
    });
  }

  /**
   * Add an independent Text Overlay layer (`project.textLayers`) — never stored as a caption
   */
  addTextLayer(options = {}) {
    const project = window.appStore.currentProject;
    if (!project) return null;

    if (!Array.isArray(project.textLayers)) project.textLayers = [];
    const tracks = Array.isArray(project.captionTracks) ? project.captionTracks : [];
    const textTracks = tracks.filter(t => t.kind === 'text');
    const targetTrackId = options.trackId || (textTracks[0]?.id || 'T1');
    const totalDur = Math.max(2, Number(project.duration) || 10);
    const startVal = Number(Math.max(0, options.start !== undefined ? options.start : this.currentTime).toFixed(2));
    const endVal = Number(Math.min(totalDur, Math.max(startVal + 0.5, startVal + (Number(options.duration) || 3.0))).toFixed(2));
    const maxZ = project.textLayers.reduce((m, t) => Math.max(m, Number(t.zOrder) || 1), 0);

    const kind = options.presetKind || 'text';
    const cleanTpl = window.templateManager?.getCleanDefaultTemplate
      ? window.templateManager.getCleanDefaultTemplate()
      : null;

    const baseLayer = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      trackId: targetTrackId,
      layerType: 'text',
      presetKind: kind,
      zOrder: maxZ + 1,
      start: startVal,
      end: endVal,
      text: options.text || (kind === 'headline' ? 'HOOK HEADLINE' : kind === 'subtitle' ? 'Secondary context line' : kind === 'burst' ? 'BOOM!' : 'New Text Overlay'),
      x: options.x !== undefined ? options.x : 50,
      y: options.y !== undefined ? options.y : (kind === 'headline' ? 24 : kind === 'subtitle' ? 78 : 50),
      maxWidthPct: options.maxWidthPct !== undefined ? options.maxWidthPct : 82,
      scale: options.scale !== undefined ? options.scale : 1.0,
      rotation: options.rotation !== undefined ? options.rotation : 0,
      opacity: options.opacity !== undefined ? options.opacity : 1,
      fontFamily: options.fontFamily || cleanTpl?.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: options.fontSize !== undefined ? options.fontSize : (kind === 'headline' ? 44 : kind === 'burst' ? 42 : 28),
      fontWeight: options.fontWeight || (kind === 'subtitle' ? '700' : '800'),
      fontStyle: options.fontStyle || 'normal',
      textAlign: options.textAlign || 'center',
      color: options.color || (kind === 'burst' ? '#ffe600' : '#ffffff'),
      hasOutline: options.hasOutline !== undefined ? options.hasOutline : true,
      strokeColor: options.strokeColor || '#000000',
      strokeWidth: options.strokeWidth !== undefined ? options.strokeWidth : (kind === 'subtitle' ? 0 : 2.5),
      hasShadow: options.hasShadow !== undefined ? options.hasShadow : true,
      shadowBlur: options.shadowBlur !== undefined ? options.shadowBlur : 10,
      shadowColor: options.shadowColor || 'rgba(0,0,0,0.85)',
      shadowX: options.shadowX !== undefined ? options.shadowX : 0,
      shadowY: options.shadowY !== undefined ? options.shadowY : 3,
      hasBubble: options.hasBubble !== undefined ? options.hasBubble : (kind === 'subtitle'),
      bubbleColor: options.bubbleColor || '#000000',
      bubbleOpacity: options.bubbleOpacity !== undefined ? options.bubbleOpacity : 0.78,
      bubbleRadius: options.bubbleRadius !== undefined ? options.bubbleRadius : 12,
      bubblePadX: options.bubblePadX !== undefined ? options.bubblePadX : 16,
      bubblePadY: options.bubblePadY !== undefined ? options.bubblePadY : 8,
      animation: options.animation || 'none',
      exitAnimation: options.exitAnimation || 'none',
      animSpeed: options.animSpeed || 1.0,
      behindPerson: options.behindPerson !== undefined ? Boolean(options.behindPerson) : false,
      templateId: options.templateId || 'clean_default'
    };

    const nextTextLayers = [...project.textLayers, baseLayer].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ textLayers: nextTextLayers });
    this.selectItem('text', baseLayer.id);
    window.showToast(`Added ${kind} text layer on ${targetTrackId} ✨`);
    return baseLayer;
  }

  /**
   * Split ANY timeline item (caption OR text overlay) cleanly at `splitTime`
   */
  splitItemAtTime(itemType, itemId, splitTime) {
    const project = window.appStore.currentProject;
    if (!project) return false;

    const listKey = itemType === 'text' ? 'textLayers' : 'captions';
    const list = project[listKey] || [];
    const target = list.find(i => i.id === itemId);
    if (!target) return false;

    const t = Number(Number(splitTime).toFixed(2));
    if (!(t > target.start + 0.12 && t < target.end - 0.12)) {
      window.showToast('Place the cut inside the clip (at least 0.12s from edges)', 'info');
      return false;
    }

    const originalEnd = target.end;
    target.end = t;

    const clone = {
      ...JSON.parse(JSON.stringify(target)),
      id: `${itemType === 'text' ? 'txt' : 'c'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      start: t,
      end: originalEnd
    };

    if (itemType === 'caption' && Array.isArray(target.words) && target.words.length > 0) {
      target.words = target.words.filter(w => (w.end !== undefined ? w.end : w.start) <= t + 0.04);
      clone.words = clone.words.filter(w => (w.start !== undefined ? w.start : 0) >= t - 0.04);
    }

    const updated = [...list, clone].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ [listKey]: updated });
    this.selectItem(itemType, clone.id);
    window.showToast(`${itemType === 'text' ? 'Text overlay' : 'Caption'} split at ${t.toFixed(2)}s ✂️`);
    return true;
  }

  /**
   * Split currently selected item (or active item under playhead) at playhead (Shortcut: S)
   */
  splitSelectedAtPlayhead() {
    const project = window.appStore.currentProject;
    if (!project) return false;

    const t = Number(this.currentTime.toFixed(2));
    const sel = this.getSelectedItem();
    if (sel && t > sel.item.start + 0.12 && t < sel.item.end - 0.12) {
      return this.splitItemAtTime(sel.itemType, sel.item.id, t);
    }

    const activeCap = (project.captions || []).find(c => t > c.start + 0.12 && t < c.end - 0.12);
    if (activeCap) {
      return this.splitItemAtTime('caption', activeCap.id, t);
    }

    const activeTxt = (project.textLayers || []).find(tx => t > tx.start + 0.12 && t < tx.end - 0.12);
    if (activeTxt) {
      return this.splitItemAtTime('text', activeTxt.id, t);
    }

    window.showToast('Position playhead inside a caption or text clip to split (S)', 'info');
    return false;
  }

  splitActiveCaptionAtPlayhead() {
    return this.splitSelectedAtPlayhead();
  }

  duplicateSelectedItem() {
    const project = window.appStore.currentProject;
    const sel = this.getSelectedItem();
    if (!project || !sel) {
      window.showToast('Select a caption or text overlay to duplicate', 'info');
      return null;
    }

    const dur = Math.max(0.25, sel.item.end - sel.item.start);
    const totalDur = Math.max(dur, Number(project.duration) || (sel.item.end + dur));
    const nextStart = Number(Math.min(Math.max(0, totalDur - dur), sel.item.end + 0.05).toFixed(2));
    const nextEnd = Number(Math.min(totalDur + dur, nextStart + dur).toFixed(2));

    const clone = {
      ...JSON.parse(JSON.stringify(sel.item)),
      id: `${sel.itemType === 'text' ? 'txt' : 'c'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      start: nextStart,
      end: nextEnd
    };

    const delta = nextStart - sel.item.start;
    if (Array.isArray(clone.words)) {
      clone.words = clone.words.map(w => ({
        ...w,
        start: Number(((w.start || 0) + delta).toFixed(2)),
        end: Number(((w.end || 0) + delta).toFixed(2))
      }));
    }

    const updated = [...(project[sel.listKey] || []), clone].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ [sel.listKey]: updated });
    this.selectItem(sel.itemType, clone.id);
    window.showToast('Duplicated selected clip 📋');
    return clone;
  }

  nudgeSelectedItem(dx, dy) {
    const project = window.appStore.currentProject;
    const sel = this.getSelectedItem();
    if (!project || !sel) return;

    sel.item.x = Math.max(5, Math.min(95, (sel.item.x !== undefined ? sel.item.x : 50) + dx));
    sel.item.y = Math.max(5, Math.min(95, (sel.item.y !== undefined ? sel.item.y : 78) + dy));

    window.appStore.updateCurrentProject({ [sel.listKey]: project[sel.listKey] });
    this.renderedLayerSignature = null;
    this.renderCaptionOverlay();
    this.syncInspectorValues();
  }

  nudgeSelectedCaption(dx, dy) {
    this.nudgeSelectedItem(dx, dy);
  }

  deleteCaption(captionId) {
    const project = window.appStore.currentProject;
    if (!project) return;
    const newCaptions = (project.captions || []).filter(c => c.id !== captionId);
    window.appStore.updateCurrentProject({ captions: newCaptions });
    this.selectItem(null, null);
    window.showToast('Caption deleted (Undo available)');
  }

  deleteTextLayer(layerId) {
    const project = window.appStore.currentProject;
    if (!project) return;
    const newLayers = (project.textLayers || []).filter(t => t.id !== layerId);
    window.appStore.updateCurrentProject({ textLayers: newLayers });
    this.selectItem(null, null);
    window.showToast('Text overlay deleted (Undo available)');
  }

  deleteSelectedItem() {
    const sel = this.getSelectedItem();
    if (!sel) return;
    if (sel.itemType === 'text') this.deleteTextLayer(sel.item.id);
    else this.deleteCaption(sel.item.id);
  }

  rippleDeleteSelectedItem() {
    const project = window.appStore.currentProject;
    const sel = this.getSelectedItem();
    if (!project || !sel) return;

    const trackId = sel.item.trackId || (sel.itemType === 'text' ? 'T1' : 'C1');
    const removedStart = sel.item.start;
    const removedDur = Math.max(0.1, sel.item.end - sel.item.start);

    const remaining = (project[sel.listKey] || [])
      .filter(i => i.id !== sel.item.id)
      .map(i => {
        const itemTrack = i.trackId || (sel.itemType === 'text' ? 'T1' : 'C1');
        if (itemTrack === trackId && i.start >= removedStart) {
          const shiftedStart = Number(Math.max(0, i.start - removedDur).toFixed(2));
          const shiftedEnd = Number(Math.max(shiftedStart + 0.1, i.end - removedDur).toFixed(2));
          const updated = { ...i, start: shiftedStart, end: shiftedEnd };
          if (Array.isArray(updated.words)) {
            updated.words = updated.words.map(w => ({
              ...w,
              start: Number(Math.max(0, (w.start || 0) - removedDur).toFixed(2)),
              end: Number(Math.max(0, (w.end || 0) - removedDur).toFixed(2))
            }));
          }
          return updated;
        }
        return i;
      });

    window.appStore.updateCurrentProject({ [sel.listKey]: remaining });
    this.selectItem(null, null);
    window.showToast(`Ripple deleted & closed ${removedDur.toFixed(2)}s gap on ${trackId}`);
  }

  renderTextLayersList() {
    const listEl = document.getElementById('sidebarTextLayersList');
    if (!listEl) return;
    const project = window.appStore.currentProject;
    const layers = project?.textLayers || [];

    listEl.innerHTML = '';
    if (layers.length === 0) {
      listEl.innerHTML = '<div style="font-size:0.78rem; color:var(--text-muted); padding: 10px 4px; text-align:center;">No independent text overlays yet. Use + Add Text on the timeline or presets above.</div>';
      return;
    }

    layers.forEach((layer) => {
      const card = document.createElement('div');
      const isSelected = this.selectedItemType === 'text' && this.selectedItemId === layer.id;
      card.className = `caption-card-item ${isSelected ? 'selected' : ''}`;
      card.dataset.textLayerId = layer.id;

      const header = document.createElement('div');
      header.className = 'caption-card-time';
      header.innerHTML = `<span>[${layer.trackId || 'T1'}] ${Number(layer.start || 0).toFixed(1)}s - ${Number(layer.end || 0).toFixed(1)}s</span> <span style="cursor:pointer;" title="Delete Text Layer">✕</span>`;
      header.querySelector('span:last-child').addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteTextLayer(layer.id);
      });

      const body = document.createElement('div');
      body.className = 'caption-card-text';
      body.textContent = layer.text || 'Text Overlay';

      card.appendChild(header);
      card.appendChild(body);
      card.addEventListener('click', () => {
        this.selectItem('text', layer.id);
        this.seek(layer.start);
      });
      listEl.appendChild(card);
    });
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
    this.selectItem('caption', newCap.id);
    window.showToast('Added new caption segment ✨');
  }

  renderSidebarList() {
    const listContainer = document.getElementById('sidebarCaptionList');
    if (!listContainer) return;

    const project = window.appStore.currentProject;
    if (!project || !project.captions) return;

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeEl && activeEl.classList?.contains('caption-card-text') && listContainer.contains(activeEl)) {
      listContainer.querySelectorAll('.caption-card-item').forEach((cardEl) => {
        cardEl.classList.toggle('selected', cardEl.dataset.captionId === this.selectedCaptionId);
      });
      return;
    }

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

    const formatCueMmSs = (secRaw) => {
      const val = Math.max(0, Number(secRaw) || 0);
      const mins = Math.floor(val / 60);
      const rem = val % 60;
      const whole = Math.floor(rem);
      const tenths = Math.floor((rem - whole) * 10);
      return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
    };

    project.captions.forEach((cap, idx) => {
      const card = document.createElement('div');
      const isCardSelected = this.selectedItemType === 'caption' && cap.id === this.selectedCaptionId;
      card.className = `caption-card-item ${isCardSelected ? 'selected' : ''}`;
      card.dataset.captionId = cap.id;

      const capId = cap.id;
      const getLiveProjectAndCap = () => {
        const liveProj = window.appStore.currentProject;
        const liveCap = liveProj?.captions?.find(c => c.id === capId) || null;
        return { liveProj, liveCap };
      };

      // Kalakar-style Clean Numbered Row + Inline Prose Text + Micro Action Icons
      const rowMain = document.createElement('div');
      rowMain.className = 'kalakar-row-main';

      const numBadge = document.createElement('span');
      numBadge.className = 'kalakar-line-num';
      numBadge.textContent = String(idx + 1);
      rowMain.appendChild(numBadge);

      const contentWrap = document.createElement('div');
      contentWrap.className = 'kalakar-row-content';

      const textInput = document.createElement('div');
      textInput.className = 'caption-card-text';
      textInput.contentEditable = true;
      textInput.textContent = window.transliterationEngine.getCaptionText(cap, project.scriptMode);

      textInput.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.selectedItemType !== 'caption' || this.selectedItemId !== capId) {
          this.selectItem('caption', capId);
        }
      });

      textInput.addEventListener('input', () => {
        const liveVal = textInput.textContent;
        const { liveProj, liveCap } = getLiveProjectAndCap();
        if (liveVal !== undefined && liveProj && liveCap) {
          this.applyEditedCaptionText(liveCap, liveVal, liveProj.scriptMode);
          window.appStore.updateCurrentProject({ captions: liveProj.captions }, false);
          this.renderedLayerSignature = null;
          this.renderCaptionOverlay();
          if (this.selectedItemType === 'caption' && this.selectedItemId === capId) {
            const inspText = document.getElementById('inspBasicTextInput');
            if (inspText && document.activeElement !== inspText) inspText.value = liveVal;
          }
          window.timelineController?.render?.();
        }
      });

      textInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          textInput.blur();
        }
      });

      textInput.addEventListener('blur', () => {
        const val = textInput.textContent.trim();
        const { liveProj, liveCap } = getLiveProjectAndCap();
        if (val && liveProj && liveCap) {
          this.applyEditedCaptionText(liveCap, val, liveProj.scriptMode);
          window.appStore.updateCurrentProject({ captions: liveProj.captions });
          this.renderedLayerSignature = null;
          this.renderCaptionOverlay();
          if (window.timelineController) window.timelineController.render();
        }
      });

      contentWrap.appendChild(textInput);

      // Kalakar-style Clickable Word Tokens Bar (shown on selected row to emphasize/mark words)
      if (isCardSelected) {
        const wordList = Array.isArray(cap.words) && cap.words.length > 0
          ? cap.words
          : String(textInput.textContent || '').trim().split(/\s+/).filter(Boolean).map(w => ({ text: w }));
        if (wordList.length > 0) {
          const wordStrip = document.createElement('div');
          wordStrip.className = 'kalakar-word-strip';
          wordList.forEach((wObj, wIdx) => {
            const wText = String(wObj.text || wObj.word || '').trim();
            if (!wText) return;
            const chip = document.createElement('button');
            chip.type = 'button';
            const isEmp = Boolean(wObj.isKeyword || wObj.keyword || cap.keywordIndex === wIdx);
            chip.className = `kalakar-word-chip ${isEmp ? 'emphasized' : ''}`;
            chip.textContent = wText;
            chip.title = 'Click to mark/emphasize this word';
            chip.addEventListener('click', (e) => {
              e.stopPropagation();
              const { liveProj, liveCap } = getLiveProjectAndCap();
              if (!liveProj || !liveCap) return;
              const splitTokens = String(liveCap.text || '').trim().split(/\s+/).filter(Boolean);
              if (!Array.isArray(liveCap.words) || liveCap.words.length !== splitTokens.length) {
                const segStart = Number(liveCap.start || 0);
                const segDur = Math.max(0.2, Number(liveCap.end || (segStart + 2)) - segStart);
                const step = segDur / Math.max(1, splitTokens.length);
                liveCap.words = splitTokens.map((tok, i) => ({
                  text: tok,
                  start: Number((segStart + i * step).toFixed(3)),
                  end: Number((segStart + (i + 1) * step).toFixed(3)),
                  isKeyword: false
                }));
              }
              const nextOn = !(liveCap.words[wIdx]?.isKeyword || liveCap.keywordIndex === wIdx);
              liveCap.words.forEach((w, i) => {
                w.isKeyword = (i === wIdx) ? nextOn : false;
              });
              liveCap.keywordIndex = nextOn ? wIdx : -1;
              window.appStore.updateCurrentProject({ captions: liveProj.captions });
              this.renderedLayerSignature = null;
              this.renderCaptionOverlay();
              this.renderSidebarList();
              window.showToast(`Word emphasis updated: "${wText}"`);
            });
            wordStrip.appendChild(chip);
          });
          contentWrap.appendChild(wordStrip);
        }
      }

      rowMain.appendChild(contentWrap);
      card.appendChild(rowMain);

      // Compact subtle timestamp row + clean per-line Kalakar action icons on right
      const rowIcons = document.createElement('div');
      rowIcons.className = 'kalakar-row-icons';
      const hasNext = idx < project.captions.length - 1;
      rowIcons.innerHTML = `
        <button type="button" class="kalakar-micro-icon ${cap.behindPerson ? 'active' : ''} behind-cue-btn" title="Put behind speaker when Mask is ON">🎭</button>
        <button type="button" class="kalakar-micro-icon insert-after-cue-btn" title="Insert cue after">+</button>
        ${hasNext ? '<button type="button" class="kalakar-micro-icon merge-next-cue-btn" title="Merge with next cue">Merge</button>' : ''}
        <button type="button" class="kalakar-micro-icon danger delete-cue-btn" title="Delete cue">✕</button>
      `;

      const timeSpan = document.createElement('div');
      timeSpan.className = 'kalakar-row-meta';
      timeSpan.innerHTML = `
        <div class="cue-time-group" title="${formatCueMmSs(cap.start)} – ${formatCueMmSs(cap.end)}">
          <span class="cue-mmss-badge">${formatCueMmSs(cap.start)}–${formatCueMmSs(cap.end)}</span>
          <input type="number" step="0.1" min="0" value="${Number(cap.start || 0).toFixed(1)}" class="cue-time-input cue-start-input" title="Edit start time (seconds)">
          <input type="number" step="0.1" min="0.2" value="${Number(cap.end || 0).toFixed(1)}" class="cue-time-input cue-end-input" title="Edit end time (seconds)">
        </div>
      `;
      timeSpan.appendChild(rowIcons);

      const startIn = timeSpan.querySelector('.cue-start-input');
      const endIn = timeSpan.querySelector('.cue-end-input');
      const badgeEl = timeSpan.querySelector('.cue-mmss-badge');
      [startIn, endIn].forEach(inp => inp?.addEventListener('click', (e) => e.stopPropagation()));

      startIn?.addEventListener('change', (e) => {
        e.stopPropagation();
        const { liveProj, liveCap } = getLiveProjectAndCap();
        if (!liveProj || !liveCap) return;
        const nextS = Math.max(0, Number(e.target.value) || 0);
        if (nextS >= (liveCap.end || 0) - 0.15) {
          e.target.value = Number(liveCap.start || 0).toFixed(1);
          window.showToast('Start time must stay before end time', 'info');
          return;
        }
        liveCap.start = Number(nextS.toFixed(2));
        if (badgeEl) badgeEl.textContent = `${formatCueMmSs(liveCap.start)}–${formatCueMmSs(liveCap.end)}`;
        window.appStore.updateCurrentProject({ captions: liveProj.captions });
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
        this.syncInspectorValues();
        window.timelineController?.render?.();
      });

      endIn?.addEventListener('change', (e) => {
        e.stopPropagation();
        const { liveProj, liveCap } = getLiveProjectAndCap();
        if (!liveProj || !liveCap) return;
        const nextE = Math.max((liveCap.start || 0) + 0.15, Number(e.target.value) || 0.25);
        liveCap.end = Number(nextE.toFixed(2));
        if (badgeEl) badgeEl.textContent = `${formatCueMmSs(liveCap.start)}–${formatCueMmSs(liveCap.end)}`;
        window.appStore.updateCurrentProject({ captions: liveProj.captions });
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
        this.syncInspectorValues();
        window.timelineController?.render?.();
      });

      rowIcons.querySelector('.behind-cue-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        const { liveProj, liveCap } = getLiveProjectAndCap();
        if (!liveProj || !liveCap) return;
        liveCap.behindPerson = !liveCap.behindPerson;
        window.appStore.updateCurrentProject({ captions: liveProj.captions });
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
        this.renderSidebarList();
        this.syncInspectorValues();
      });

      rowIcons.querySelector('.merge-next-cue-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.mergeCaptionWithNext(capId);
      });

      rowIcons.querySelector('.insert-after-cue-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.insertCaptionAfter(capId);
      });

      rowIcons.querySelector('.delete-cue-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteCaption(capId);
      });

      card.appendChild(timeSpan);

      card.addEventListener('click', () => {
        this.selectItem('caption', cap.id);
        this.seek(cap.start);
      });

      listContainer.appendChild(card);
    });
  }

  mergeCaptionWithNext(captionId) {
    const project = window.appStore.currentProject;
    if (!project || !Array.isArray(project.captions)) return false;
    const idx = project.captions.findIndex(c => c.id === captionId);
    if (idx === -1 || idx >= project.captions.length - 1) return false;

    const curr = { ...project.captions[idx] };
    const next = project.captions[idx + 1];
    const origCurrText = curr.text;

    curr.start = Number(Math.min(curr.start ?? 0, next.start ?? 0).toFixed(2));
    curr.end = Number(Math.max(curr.end || 0, next.end || 0).toFixed(2));
    curr.text = [origCurrText, next.text].filter(Boolean).join(' ').trim();
    if (curr.textTelugu || next.textTelugu) {
      curr.textTelugu = [curr.textTelugu || origCurrText, next.textTelugu || next.text].filter(Boolean).join(' ').trim();
    }
    if (curr.textEnglish || next.textEnglish) {
      curr.textEnglish = [curr.textEnglish || origCurrText, next.textEnglish || next.text].filter(Boolean).join(' ').trim();
    }
    if (curr.textTenglish || next.textTenglish) {
      curr.textTenglish = [curr.textTenglish || origCurrText, next.textTenglish || next.text].filter(Boolean).join(' ').trim();
    }
    if (Array.isArray(curr.words) || Array.isArray(next.words)) {
      curr.words = [...(curr.words || []), ...(next.words || [])];
    }

    const updated = [
      ...project.captions.slice(0, idx),
      curr,
      ...project.captions.slice(idx + 2)
    ];

    window.appStore.updateCurrentProject({ captions: updated });
    this.selectItem('caption', curr.id);
    window.showToast('Merged with next caption cue 🔗');
    return true;
  }

  insertCaptionAfter(captionId) {
    const project = window.appStore.currentProject;
    if (!project || !Array.isArray(project.captions)) return null;
    const idx = project.captions.findIndex(c => c.id === captionId);
    if (idx === -1) return null;

    const curr = project.captions[idx];
    const next = project.captions[idx + 1];
    const start = Number((curr.end || 0).toFixed(2));
    const maxEnd = next ? Math.max(start + 0.3, next.start) : (start + 2.0);
    const dur = Math.max(0.3, Math.min(2.0, maxEnd - start));
    const newCap = window.transcriptionService.createBlankCaption(start, dur);
    newCap.trackId = curr.trackId || 'C1';

    const updated = [...project.captions, newCap].sort((a, b) => a.start - b.start);
    window.appStore.updateCurrentProject({ captions: updated });
    this.selectItem('caption', newCap.id);
    this.seek(newCap.start);
    window.showToast('Inserted caption cue after segment ✨');
    return newCap;
  }

  /**
   * Inspector Controls Synchronization (Context-Sensitive for Captions & Text Overlays)
   */
  initInspectorListeners() {
    const onStyleChange = (key, value, options = {}) => {
      const project = window.appStore.currentProject;
      const sel = this.getSelectedItem();
      if (!project || !sel) return;

      sel.item[key] = value;
      window.appStore.updateCurrentProject({ [sel.listKey]: project[sel.listKey] }, options.commit !== false);
      this.renderedLayerSignature = null;
      this.currentRenderedCaptionId = null;
      this.renderCaptionOverlay();
      if (options.refreshLists) {
        this.renderSidebarList();
        this.renderTextLayersList();
        window.timelineController?.render?.();
      }
    };

    // Basic & Timing Listeners
    document.getElementById('inspBasicTextInput')?.addEventListener('input', (e) => {
      const project = window.appStore.currentProject;
      const sel = this.getSelectedItem();
      if (!project || !sel) return;
      const val = e.target.value;
      if (sel.itemType === 'text') {
        sel.item.text = val;
        window.appStore.updateCurrentProject({ textLayers: project.textLayers }, false);
        this.renderTextLayersList();
      } else {
        this.applyEditedCaptionText(sel.item, val, project.scriptMode);
        window.appStore.updateCurrentProject({ captions: project.captions }, false);
        this.renderSidebarList();
      }
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
      window.timelineController?.render?.();
    });

    document.getElementById('inspBasicStartInput')?.addEventListener('change', (e) => {
      const sel = this.getSelectedItem();
      if (!sel) return;
      const nextStart = Math.max(0, Number(e.target.value) || 0);
      if (nextStart >= sel.item.end - 0.15) {
        e.target.value = sel.item.start;
        return;
      }
      onStyleChange('start', Number(nextStart.toFixed(2)), { refreshLists: true });
    });

    document.getElementById('inspBasicEndInput')?.addEventListener('change', (e) => {
      const sel = this.getSelectedItem();
      if (!sel) return;
      const nextEnd = Math.max(sel.item.start + 0.15, Number(e.target.value) || sel.item.start + 0.25);
      onStyleChange('end', Number(nextEnd.toFixed(2)), { refreshLists: true });
    });

    document.getElementById('inspBasicTrackSelect')?.addEventListener('change', (e) => {
      onStyleChange('trackId', e.target.value, { refreshLists: true });
    });

    document.getElementById('capBehindPersonInput')?.addEventListener('change', (e) => {
      onStyleChange('behindPerson', Boolean(e.target.checked));
    });

    // Kinetic Dual-Layer Role / Accent / Kicker / Motion Streak / Lock Controls
    document.querySelectorAll('#kineticRoleGroup [data-kinetic-role]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sel = this.getSelectedItem();
        if (!sel || !window.KineticDualLayer) return;
        const targetRole = btn.dataset.kineticRole;
        const project = window.appStore.currentProject;
        if (!project) return;
        const converted = window.KineticDualLayer.applyKineticRolePreset(sel.item, targetRole);
        const shouldBeTextLayer = (targetRole === 'emphasis' || targetRole === 'callout');
        if (shouldBeTextLayer && sel.itemType === 'caption') {
          project.captions = (project.captions || []).filter(c => c.id !== sel.item.id);
          converted.type = 'text';
          project.textLayers = [...(project.textLayers || []), converted];
          this.selectedItemType = 'text';
          this.selectedItemId = converted.id;
        } else if (!shouldBeTextLayer && sel.itemType === 'text') {
          project.textLayers = (project.textLayers || []).filter(t => t.id !== sel.item.id);
          delete converted.type;
          project.captions = [...(project.captions || []), converted];
          this.selectedItemType = 'caption';
          this.selectedItemId = converted.id;
        } else {
          Object.assign(sel.item, converted);
        }
        window.appStore.updateCurrentProject({ captions: project.captions, textLayers: project.textLayers });
        this.renderedLayerSignature = null;
        this.renderCaptionOverlay();
        this.renderSidebarList();
        this.renderTextLayersList();
        this.syncInspectorValues();
        window.timelineController?.render?.();
        window.showToast(`Converted item to ${targetRole.toUpperCase()} layer ✨`);
      });
    });

    document.querySelectorAll('#kineticAccentSwatches [data-accent]').forEach(btn => {
      btn.addEventListener('click', () => {
        const hex = btn.dataset.accent;
        if (!hex) return;
        onStyleChange('color', hex);
        const tc = document.getElementById('textColorInput');
        if (tc) tc.value = hex;
        const thx = document.getElementById('textColorHex');
        if (thx) thx.textContent = hex;
        document.querySelectorAll('#kineticAccentSwatches .kinetic-accent-swatch').forEach(b => {
          b.classList.toggle('active', b.dataset.accent?.toUpperCase() === hex.toUpperCase());
        });
      });
    });

    document.getElementById('inspKineticKickerInput')?.addEventListener('input', (e) => {
      onStyleChange('kickerText', e.target.value);
    });

    document.getElementById('inspMotionStreakToggle')?.addEventListener('change', (e) => {
      onStyleChange('hasMotionStreak', Boolean(e.target.checked));
    });

    document.getElementById('inspStyleLockedToggle')?.addEventListener('change', (e) => {
      onStyleChange('styleLocked', Boolean(e.target.checked));
    });

    document.getElementById('regenerateKineticEmphasisBtn')?.addEventListener('click', () => {
      const project = window.appStore.currentProject;
      if (!project || !window.KineticDualLayer) return;
      const zones = this.personFgCanvas ? window.KineticDualLayer.analyzeMaskProtectedZones(this.personFgCanvas) : [];
      const res = window.KineticDualLayer.regenerateEmphasisPreservingTranscript(project, { protectedZones: zones });
      if (!res) return;
      window.appStore.updateCurrentProject({
        captions: res.captions,
        textLayers: res.textLayers,
        alignedWords: res.alignedWords,
        activeStylePresetId: window.KineticDualLayer.KINETIC_DUAL_LAYER_PRESET_ID
      });
      this.renderedLayerSignature = null;
      this.renderCaptionOverlay();
      this.renderSidebarList();
      this.renderTextLayersList();
      this.syncInspectorValues();
      window.timelineController?.render?.();
      window.showToast('Re-analyzed Kinetic emphasis from preserved transcript ✨');
    });

    // Transform & Position Listeners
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

    // Kalakar Searchable Font Family Picker
    const fontSelectEl = document.getElementById('fontFamilySelect');
    const fontPicker = document.getElementById('kalakarFontPicker');
    const fontTrigger = document.getElementById('kalakarFontTrigger');
    const fontPopover = document.getElementById('kalakarFontPopover');
    const fontSearch = document.getElementById('kalakarFontSearchInput');
    const fontOptsList = document.getElementById('kalakarFontOptionsList');
    if (fontSelectEl && fontPicker && fontTrigger && fontPopover && fontOptsList) {
      const renderFontOptions = (query = '') => {
        const q = query.trim().toLowerCase();
        const curVal = fontSelectEl.value;
        fontOptsList.innerHTML = '';
        Array.from(fontSelectEl.options).forEach((opt) => {
          if (q && !opt.textContent.toLowerCase().includes(q)) return;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `kalakar-font-option-btn ${opt.value === curVal ? 'active' : ''}`;
          btn.style.fontFamily = opt.value;
          btn.innerHTML = `<span>${opt.textContent}</span>${opt.value === curVal ? '<span>✓</span>' : ''}`;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            fontSelectEl.value = opt.value;
            const lbl = document.getElementById('kalakarFontTriggerLabel');
            if (lbl) {
              lbl.textContent = opt.textContent;
              lbl.style.fontFamily = opt.value;
            }
            fontPopover.style.display = 'none';
            fontTrigger.setAttribute('aria-expanded', 'false');
            onStyleChange('fontFamily', opt.value);
          });
          fontOptsList.appendChild(btn);
        });
      };

      fontTrigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = fontPopover.style.display === 'none';
        fontPopover.style.display = open ? 'block' : 'none';
        fontTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          renderFontOptions(fontSearch?.value || '');
          fontSearch?.focus();
        }
      });

      fontSearch?.addEventListener('input', (e) => renderFontOptions(e.target.value));
      fontPopover.addEventListener('click', (e) => e.stopPropagation());
      document.addEventListener('click', (e) => {
        if (!fontPicker.contains(e.target)) {
          fontPopover.style.display = 'none';
          fontTrigger.setAttribute('aria-expanded', 'false');
        }
      });
    }

    document.getElementById('fontWeightSelect')?.addEventListener('change', (e) => onStyleChange('fontWeight', e.target.value));

    document.getElementById('fontItalicToggle')?.addEventListener('change', (e) => {
      onStyleChange('fontStyle', e.target.checked ? 'italic' : 'normal');
    });

    document.querySelectorAll('[data-text-align]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-text-align]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        onStyleChange('textAlign', btn.dataset.textAlign || 'center');
      });
    });

    document.getElementById('outlineEnableToggle')?.addEventListener('change', (e) => {
      onStyleChange('hasOutline', Boolean(e.target.checked));
    });

    document.getElementById('shadowEnableToggle')?.addEventListener('change', (e) => {
      onStyleChange('hasShadow', Boolean(e.target.checked));
    });

    document.getElementById('glowEnableToggle')?.addEventListener('change', (e) => {
      onStyleChange('hasGlow', Boolean(e.target.checked));
    });

    document.getElementById('glowBlurInput')?.addEventListener('input', (e) => {
      const val = Number(e.target.value);
      const label = document.getElementById('glowBlurValueLabel');
      if (label) label.textContent = `${val}px`;
      onStyleChange('hasGlow', true);
      const glowToggle = document.getElementById('glowEnableToggle');
      if (glowToggle) glowToggle.checked = true;
      onStyleChange('glowBlur', val);
    });

    document.getElementById('glowColorInput')?.addEventListener('input', (e) => {
      onStyleChange('hasGlow', true);
      const glowToggle = document.getElementById('glowEnableToggle');
      if (glowToggle) glowToggle.checked = true;
      onStyleChange('glowColor', e.target.value);
      const hex = document.getElementById('glowColorHex');
      if (hex) hex.textContent = e.target.value;
    });

    // Bottom Action Bar (Replace, Split, Duplicate, Text-to-Speech, Delete)
    document.getElementById('actionBarReplaceBtn')?.addEventListener('click', () => {
      const sel = this.getSelectedItem();
      if (sel) {
        this.openInspectorSection('inspectorAccordionBody', '#inspBasicTextInput');
      } else {
        document.getElementById('mediaReplaceFileInput')?.click();
      }
    });
    document.getElementById('actionBarSplitBtn')?.addEventListener('click', () => this.splitSelectedAtPlayhead());
    document.getElementById('actionBarDuplicateBtn')?.addEventListener('click', () => this.duplicateSelectedItem());
    document.getElementById('actionBarTtsBtn')?.addEventListener('click', () => this.speakSelectedText());
    document.getElementById('actionBarDeleteBtn')?.addEventListener('click', () => this.deleteSelectedItem());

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
      const sel = this.getSelectedItem();
      if (!this.currentRenderedElement || !sel) return;
      const caption = sel.item;

      const ent = GANA_MOTION.getEntrance(caption.animation || 'ovpsr');
      if (ent) {
        this.renderedLayerSignature = null;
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
      const sel = this.getSelectedItem();
      if (!this.currentRenderedElement || !sel) return;
      const caption = sel.item;

      const ext = GANA_MOTION.getExit(caption.exitAnimation || 'blurfade');
      if (ext) {
        const speed = caption.animSpeed || 1.0;
        const anim = this.currentRenderedElement.animate(ext.k, {
          duration: ext.d / speed,
          easing: ext.e,
          fill: 'forwards'
        });
        anim.onfinish = () => {
          this.renderedLayerSignature = null;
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

    // Apply to All Button (applies style across all items of same type)
    document.getElementById('applyAllBtn')?.addEventListener('click', () => {
      const project = window.appStore.currentProject;
      const sel = this.getSelectedItem();
      if (!project || !sel) return;
      const selected = sel.item;

      const styleKeys = [
        'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'textAlign',
        'color', 'highlightColor', 'hasOutline', 'strokeColor', 'strokeWidth',
        'hasShadow', 'shadowBlur', 'shadowColor', 'shadowX', 'shadowY',
        'hasGlow', 'glowBlur', 'glowColor',
        'has3D', 'threeDDepth', 'threeDColor',
        'chromaticSplit', 'chromaticLeftColor', 'chromaticRightColor', 'chromaticOffset',
        'glassBlur', 'glassBorder',
        'hasBubble', 'bubbleColor', 'bubbleRadius', 'bubbleOpacity', 'bubblePadX', 'bubblePadY',
        'animation', 'exitAnimation', 'animSpeed',
        'textTransform', 'letterSpacing', 'lineHeight', 'opacity',
        'y', 'scale', 'rotation', 'behindPerson'
      ];

      (project[sel.listKey] || []).forEach(c => {
        styleKeys.forEach(key => {
          if (selected[key] !== undefined) c[key] = selected[key];
        });
      });

      window.appStore.updateCurrentProject({ [sel.listKey]: project[sel.listKey] });
      this.renderedLayerSignature = null;
      this.currentRenderedCaptionId = null;
      this.renderCaptionOverlay();
      window.showToast(`Applied styling to all ${sel.itemType === 'text' ? 'text overlays' : 'captions'}! ✨`);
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
    const emptyEl = document.getElementById('inspectorEmptyState');
    const bodyEl = document.getElementById('inspectorAccordionBody');
    const badgeEl = document.getElementById('inspectorTargetBadge');
    const sel = this.getSelectedItem();

    if (!project || !sel) {
      if (emptyEl) emptyEl.style.display = 'block';
      if (bodyEl) bodyEl.style.display = 'none';
      if (badgeEl) badgeEl.textContent = 'No Selection';
      return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    if (bodyEl) bodyEl.style.display = 'block';
    if (badgeEl) badgeEl.textContent = sel.itemType === 'text' ? 'Text Overlay' : 'Caption Layer';

    const caption = sel.item;

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val;
    };

    const setLabel = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    // Basic & Timing Section
    const displayBasicText = sel.itemType === 'text'
      ? (caption.text || '')
      : (window.transliterationEngine ? window.transliterationEngine.getCaptionText(caption, project.scriptMode) : (caption.text || ''));
    setVal('inspBasicTextInput', displayBasicText);
    setVal('inspBasicStartInput', Number(caption.start || 0).toFixed(2));
    setVal('inspBasicEndInput', Number(caption.end || 0).toFixed(2));

    const trackSel = document.getElementById('inspBasicTrackSelect');
    if (trackSel && Array.isArray(project.captionTracks)) {
      const compatibleTracks = project.captionTracks.filter(t =>
        sel.itemType === 'text' ? t.kind === 'text' : t.kind === 'caption'
      );
      trackSel.innerHTML = '';
      compatibleTracks.forEach(tr => {
        const opt = document.createElement('option');
        opt.value = tr.id;
        opt.textContent = tr.name || tr.id;
        trackSel.appendChild(opt);
      });
      trackSel.value = caption.trackId || (sel.itemType === 'text' ? 'T1' : 'C1');
    }

    const behindChk = document.getElementById('capBehindPersonInput');
    if (behindChk) behindChk.checked = caption.behindPerson !== false;

    const kRole = caption.kineticRole || (sel.itemType === 'text' ? 'emphasis' : 'supporting');
    document.querySelectorAll('#kineticRoleGroup [data-kinetic-role]').forEach(b => {
      b.classList.toggle('active', b.dataset.kineticRole === kRole);
    });
    const curAccent = String(caption.color || '').toUpperCase();
    document.querySelectorAll('#kineticAccentSwatches .kinetic-accent-swatch').forEach(b => {
      b.classList.toggle('active', String(b.dataset.accent || '').toUpperCase() === curAccent);
    });
    setVal('inspKineticKickerInput', caption.kickerText || '');
    const streakChk = document.getElementById('inspMotionStreakToggle');
    if (streakChk) streakChk.checked = Boolean(caption.hasMotionStreak);
    const lockChk = document.getElementById('inspStyleLockedToggle');
    if (lockChk) lockChk.checked = Boolean(caption.styleLocked);

    // Transform Section
    setVal('posXInput', caption.x !== undefined ? Math.round(caption.x) : 50);
    setVal('posYInput', caption.y !== undefined ? Math.round(caption.y) : (sel.itemType === 'text' ? 28 : 80));
    setVal('scaleInput', caption.scale || 1.0);
    setLabel('scaleValueLabel', `${(caption.scale || 1.0).toFixed(2)}x`);
    setVal('rotationInput', caption.rotation || 0);
    setLabel('rotationValueLabel', `${caption.rotation || 0}°`);

    const opacityPct = Math.round((caption.opacity !== undefined ? caption.opacity : 1) * 100);
    setVal('opacityInput', opacityPct);
    setLabel('opacityValueLabel', `${opacityPct}%`);

    // Typography Section
    setVal('fontSizeInput', caption.fontSize || 28);
    setLabel('fontSizeValueLabel', `${caption.fontSize || 28}px`);
    const resolvedFont = caption.fontFamily || "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif";
    setVal('fontFamilySelect', resolvedFont);
    const fontSel = document.getElementById('fontFamilySelect');
    const kLbl = document.getElementById('kalakarFontTriggerLabel');
    if (kLbl) {
      const matchedOpt = fontSel && Array.from(fontSel.options).find(o => o.value === resolvedFont);
      kLbl.textContent = matchedOpt ? matchedOpt.textContent : resolvedFont.split(',')[0].replace(/['"]/g, '');
      kLbl.style.fontFamily = resolvedFont;
    }
    setVal('fontWeightSelect', caption.fontWeight || '800');
    const italicChk = document.getElementById('fontItalicToggle');
    if (italicChk) italicChk.checked = caption.fontStyle === 'italic';
    const textAlignVal = caption.textAlign || 'center';
    document.querySelectorAll('[data-text-align]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.textAlign === textAlignVal);
    });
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

    // Appearance Section
    setVal('textColorInput', caption.color || '#ffffff');
    setLabel('textColorHex', caption.color || '#ffffff');
    setVal('highlightColorInput', caption.highlightColor || '#facc15');
    setLabel('highlightColorHex', caption.highlightColor || '#facc15');

    const hlStyle = caption.highlightStyle || 'color';
    document.querySelectorAll('[data-highlight-style]').forEach(b => {
      b.classList.toggle('active', b.dataset.highlightStyle === hlStyle);
    });

    const threeDToggle = document.getElementById('threeDExtrusionToggle');
    const threeDRow = document.getElementById('threeDControlsRow');
    if (threeDToggle) threeDToggle.checked = Boolean(caption.has3D);
    if (threeDRow) threeDRow.style.display = caption.has3D ? 'block' : 'none';
    setVal('threeDDepthInput', caption.threeDDepth || 4);
    setLabel('threeDDepthLabel', `${caption.threeDDepth || 4}px`);

    const outlineToggle = document.getElementById('outlineEnableToggle');
    if (outlineToggle) outlineToggle.checked = caption.hasOutline !== false;
    setVal('strokeWidthInput', caption.strokeWidth || 0);
    setLabel('strokeWidthValueLabel', `${caption.strokeWidth || 0}px`);
    setVal('strokeColorInput', caption.strokeColor || '#000000');
    setLabel('strokeColorHex', caption.strokeColor || '#000000');

    const shadowToggle = document.getElementById('shadowEnableToggle');
    if (shadowToggle) shadowToggle.checked = caption.hasShadow !== false;
    setVal('shadowBlurInput', caption.shadowBlur || 0);
    setLabel('shadowBlurValueLabel', `${caption.shadowBlur || 0}px`);
    setLabel('shadowColorHex', caption.shadowColor || 'rgba(0,0,0,0.8)');

    setVal('shadowXInput', caption.shadowX || 0);
    setLabel('shadowXValueLabel', `${caption.shadowX || 0}px`);
    setVal('shadowYInput', caption.shadowY !== undefined ? caption.shadowY : 2);
    setLabel('shadowYValueLabel', `${caption.shadowY !== undefined ? caption.shadowY : 2}px`);

    const glowToggle = document.getElementById('glowEnableToggle');
    if (glowToggle) glowToggle.checked = Boolean(caption.hasGlow);
    setVal('glowBlurInput', caption.glowBlur || 16);
    setLabel('glowBlurValueLabel', `${caption.glowBlur || 16}px`);
    setVal('glowColorInput', caption.glowColor || '#06e2d8');
    setLabel('glowColorHex', caption.glowColor || '#06e2d8');

    // Animation Section
    setVal('animationSelect', caption.animation || 'none');
    setVal('exitSelect', caption.exitAnimation || 'none');
    setVal('animSpeedInput', caption.animSpeed || 1.0);
    setLabel('animSpeedValueLabel', `${(caption.animSpeed || 1.0).toFixed(1)}x`);

    // Bubble Section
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
