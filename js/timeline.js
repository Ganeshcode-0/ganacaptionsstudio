/**
 * Gana Caption Studio — Premiere-Inspired Multi-Track Interactive Timeline
 *
 * Independent Track Stack:
 *   V1 — Original Video reference lane
 *   A1 — Original Audio real PCM waveform + Mute
 *   C1+ — Generated / edited caption tracks
 *   T1, T2, T3+ — Independent text overlay tracks
 *
 * Tools: Selection (V), Razor (C), Text (T), Hand (H)
 * Features: Playhead-centered zoom, Fit Timeline, Ctrl+Wheel zoom, vertical resize handle,
 *           horizontal move, vertical cross-track move, edge trimming, magnetic snapping.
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
    this.tracksContainer = document.getElementById('timelineTracks');
    this.headersList = document.getElementById('timelineTrackHeadersList');
    this.scrollArea = document.getElementById('timelineScrollArea');
    this.playhead = document.getElementById('timelinePlayhead');
    this.snapGuide = document.getElementById('timelineSnapGuide');

    this.zoomLevel = 1.0;
    this.pixelsPerSecond = 60;
    this.activeTool = 'select'; // 'select' | 'razor' | 'text' | 'hand'
    this.snappingEnabled = true;
    this.snapToleranceSec = 0.14;

    this.isScrubbing = false;
    this.trimmingState = null;
    this.inPoint = null;
    this.outPoint = null;
    this._waveformCache = new Map();

    this.initEvents();
    document.addEventListener('click', () => this._hideClipContextMenu());
  }

  setInPoint(sec) {
    const t = Math.max(0, Number((sec ?? window.editorController?.currentTime ?? 0).toFixed(2)));
    this.inPoint = t;
    if (this.outPoint !== null && this.outPoint < this.inPoint) {
      this.outPoint = null;
    }
    this._renderInOutRange();
    window.showToast?.(`In point set at ${t.toFixed(2)}s (I)`);
  }

  setOutPoint(sec) {
    const t = Math.max(0, Number((sec ?? window.editorController?.currentTime ?? 0).toFixed(2)));
    this.outPoint = t;
    if (this.inPoint !== null && this.outPoint < this.inPoint) {
      this.inPoint = Math.max(0, Number((t - 0.5).toFixed(2)));
    }
    this._renderInOutRange();
    window.showToast?.(`Out point set at ${t.toFixed(2)}s (O)`);
  }

  clearInOutPoints() {
    this.inPoint = null;
    this.outPoint = null;
    this._renderInOutRange();
    window.showToast?.('Cleared In/Out range (Shift+X)');
  }

  _renderInOutRange() {
    if (!this.ruler) return;
    let rangeEl = document.getElementById('timelineInOutRange');
    if (this.inPoint === null && this.outPoint === null) {
      if (rangeEl) rangeEl.style.display = 'none';
      return;
    }
    if (!rangeEl) {
      rangeEl = document.createElement('div');
      rangeEl.id = 'timelineInOutRange';
      rangeEl.className = 'timeline-inout-range';
      this.ruler.appendChild(rangeEl);
    }
    const startSec = this.inPoint ?? 0;
    const endSec = this.outPoint ?? Math.max(startSec + 0.5, window.appStore?.currentProject?.duration || startSec + 2);
    rangeEl.style.display = 'block';
    rangeEl.style.left = `${startSec * this.pixelsPerSecond}px`;
    rangeEl.style.width = `${Math.max(4, (endSec - startSec) * this.pixelsPerSecond)}px`;
  }

  _hideClipContextMenu() {
    document.getElementById('timelineClipContextMenu')?.remove();
  }

  _showClipContextMenu(e, itemType, item, track) {
    e.preventDefault();
    e.stopPropagation();
    this._hideClipContextMenu();
    window.editorController?.selectItem?.(itemType, item.id);

    const menu = document.createElement('div');
    menu.id = 'timelineClipContextMenu';
    menu.className = 'timeline-context-menu';
    menu.style.left = `${Math.min(window.innerWidth - 190, e.clientX)}px`;
    menu.style.top = `${Math.min(window.innerHeight - 210, e.clientY)}px`;

    const actions = [
      { label: '✂️ Split at Playhead (S)', fn: () => window.editorController?.splitSelectedAtPlayhead?.() },
      { label: '⧉ Duplicate (Ctrl+D)', fn: () => window.editorController?.duplicateSelectedItem?.() },
      ...(itemType === 'caption' ? [{ label: '🔗 Merge Next', fn: () => window.editorController?.mergeCaptionWithNext?.(item.id) }] : []),
      { label: '🧹 Ripple Delete', fn: () => window.editorController?.rippleDeleteSelectedItem?.() },
      { label: '🗑️ Delete (Del)', danger: true, fn: () => window.editorController?.deleteSelectedItem?.() }
    ];

    actions.forEach((act) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `timeline-ctx-btn ${act.danger ? 'danger' : ''}`;
      btn.textContent = act.label;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this._hideClipContextMenu();
        act.fn();
      });
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);
  }

  initEvents() {
    this._initResizeHandle();
    this._initToolAndActionButtons();
    this._initZoomControls();

    if (!this.scrollArea) return;

    // Wheel: Ctrl/Meta zooms centered on playhead
    this.scrollArea.addEventListener('wheel', (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : (1 / 1.15);
        this.setZoom(this.zoomLevel * factor, { anchorToPlayhead: true });
      }
    }, { passive: false });

    // Ruler scrub
    this.ruler?.addEventListener('mousedown', (e) => {
      this._beginScrub(e);
    });

    // Playhead handle scrub
    this.playhead?.addEventListener('mousedown', (e) => {
      if (e.target.classList.contains('playhead-handle')) {
        e.stopPropagation();
        this._beginScrub(e);
      }
    });

    // ScrollArea hand-tool pan OR scrub on empty area
    this.scrollArea.addEventListener('mousedown', (e) => {
      if (this.activeTool === 'hand') {
        e.preventDefault();
        const startX = e.clientX;
        const initScrollLeft = this.scrollArea.scrollLeft;
        const onMove = (mv) => {
          this.scrollArea.scrollLeft = Math.max(0, initScrollLeft - (mv.clientX - startX));
        };
        const onUp = () => {
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
        };
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        return;
      }

      if (e.target.closest('.caption-block, .text-layer-block, .block-trim-handle, .playhead-handle')) return;

      if (this.activeTool === 'text') {
        const lane = e.target.closest('.timeline-track-lane');
        if (lane && lane.dataset.trackKind === 'text' && window.editorController) {
          const track = this._findTrack(lane.dataset.trackId);
          if (track?.locked) {
            window.showToast?.(`Track "${track.name}" is locked.`, 'info');
            return;
          }
          const t = this._timeFromClientX(e.clientX);
          window.editorController.addTextLayer({ trackId: lane.dataset.trackId, start: t });
          return;
        }
      }

      this._beginScrub(e);
    });

    // Touch scrubbing support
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
  }

  _initResizeHandle() {
    const handle = document.getElementById('timelineResizeHandle');
    if (!handle || !this.container) return;
    handle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = this.container.getBoundingClientRect().height || 245;
      handle.classList.add('dragging');
      const onMove = (mv) => {
        const next = Math.max(165, Math.min(460, startHeight + (startY - mv.clientY)));
        this.container.style.height = `${Math.round(next)}px`;
      };
      const onUp = () => {
        handle.classList.remove('dragging');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  _initToolAndActionButtons() {
    document.querySelectorAll('[data-editor-tool]').forEach((btn) => {
      btn.addEventListener('click', () => this.setTool(btn.dataset.editorTool));
    });

    const snapToggle = document.getElementById('timelineSnapToggle');
    if (snapToggle) {
      this.snappingEnabled = snapToggle.checked;
      snapToggle.addEventListener('change', (e) => {
        this.snappingEnabled = Boolean(e.target.checked);
        window.editorController?.setSnapping?.(this.snappingEnabled);
      });
    }

    document.getElementById('timelineAddCaptionBtn')?.addEventListener('click', () => {
      window.editorController?.addCaptionAtCurrentTime();
    });
    document.getElementById('timelineAddTextBtn')?.addEventListener('click', () => {
      window.editorController?.addTextLayer({ presetKind: 'text' });
    });
    document.getElementById('timelineAddTrackBtn')?.addEventListener('click', () => {
      this.addTextTrack();
    });
    document.getElementById('timelineSplitBtn')?.addEventListener('click', () => {
      window.editorController?.splitSelectedAtPlayhead();
    });
    document.getElementById('toolbarSplitPlayheadBtn')?.addEventListener('click', () => {
      window.editorController?.splitSelectedAtPlayhead();
    });
    document.getElementById('toolbarDuplicateBtn')?.addEventListener('click', () => {
      window.editorController?.duplicateSelectedItem();
    });
    document.getElementById('toolbarDeleteBtn')?.addEventListener('click', () => {
      window.editorController?.deleteSelectedItem();
    });
    document.getElementById('toolbarRippleDeleteBtn')?.addEventListener('click', () => {
      window.editorController?.rippleDeleteSelectedItem();
    });
  }

  _initZoomControls() {
    const slider = document.getElementById('timelineZoomSlider');
    document.getElementById('zoomInBtn')?.addEventListener('click', () => {
      this.setZoom(this.zoomLevel * 1.25, { anchorToPlayhead: true });
    });
    document.getElementById('zoomOutBtn')?.addEventListener('click', () => {
      this.setZoom(this.zoomLevel / 1.25, { anchorToPlayhead: true });
    });
    document.getElementById('timelineFitBtn')?.addEventListener('click', () => {
      this.fitTimeline();
    });
    slider?.addEventListener('input', (e) => {
      this.setZoom(Number(e.target.value), { anchorToPlayhead: true });
    });
  }

  setTool(toolName) {
    const valid = ['select', 'razor', 'text', 'hand'].includes(toolName) ? toolName : 'select';
    this.activeTool = valid;
    document.querySelectorAll('[data-editor-tool]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.editorTool === valid);
    });
    if (this.scrollArea) {
      this.scrollArea.classList.remove('tool-select', 'tool-razor', 'tool-text', 'tool-hand');
      this.scrollArea.classList.add(`tool-${valid}`);
    }
    return valid;
  }

  _beginScrub(e) {
    this.isScrubbing = true;
    this.handleSeekFromEvent(e);
    const onMove = (mv) => {
      if (this.isScrubbing) this.handleSeekFromEvent(mv);
    };
    const onUp = () => {
      this.isScrubbing = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  _timeFromClientX(clientX) {
    const refEl = this.tracksContainer || this.scrollArea;
    const rect = refEl.getBoundingClientRect();
    const clickX = clientX - rect.left;
    return Math.max(0, Number((clickX / this.pixelsPerSecond).toFixed(2)));
  }

  setZoom(newZoom, { anchorToPlayhead = true } = {}) {
    const clamped = Math.max(0.25, Math.min(4.0, Number(newZoom) || 1.0));
    const currentTime = window.editorController ? window.editorController.currentTime : 0;
    const oldPx = currentTime * this.pixelsPerSecond;
    const prevScroll = this.scrollArea ? this.scrollArea.scrollLeft : 0;
    const offsetInView = oldPx - prevScroll;
    const viewW = this.scrollArea ? this.scrollArea.clientWidth : 800;

    this.zoomLevel = clamped;
    this.pixelsPerSecond = 60 * this.zoomLevel;

    const slider = document.getElementById('timelineZoomSlider');
    const label = document.getElementById('timelineZoomLabel');
    if (slider) slider.value = String(this.zoomLevel.toFixed(2));
    if (label) label.textContent = `${Math.round(this.zoomLevel * 100)}%`;

    this.render();

    if (anchorToPlayhead && this.scrollArea) {
      const nextPx = currentTime * this.pixelsPerSecond;
      // Keep playhead at same relative offset when in viewport, otherwise center it cleanly
      const targetOffset = (offsetInView >= 0 && offsetInView <= viewW) ? offsetInView : (viewW * 0.45);
      this.scrollArea.scrollLeft = Math.max(0, nextPx - targetOffset);
    }
  }

  fitTimeline() {
    const project = window.appStore?.currentProject;
    const dur = Math.max(1, Number(project?.duration) || 10);
    const viewW = Math.max(300, (this.scrollArea?.clientWidth || 700) - 48);
    const idealZoom = viewW / (dur * 60);
    this.setZoom(idealZoom, { anchorToPlayhead: false });
    if (this.scrollArea) this.scrollArea.scrollLeft = 0;
  }

  handleSeekFromEvent(e) {
    const time = this._timeFromClientX(e.clientX);
    if (window.editorController) {
      window.editorController.seek(time);
    }
  }

  updatePlayhead(currentTime) {
    if (!this.playhead) return;
    this.playhead.style.left = `${currentTime * this.pixelsPerSecond}px`;
  }

  _ensureProjectTracks(project) {
    if (Array.isArray(project?.captionTracks) && project.captionTracks.length > 0) {
      return project.captionTracks;
    }
    if (typeof window.normalizeProjectMultiTrack === 'function') {
      return window.normalizeProjectMultiTrack(project).captionTracks;
    }
    if (!Array.isArray(project.captionTracks) || project.captionTracks.length === 0) {
      project.captionTracks = [
        { id: 'V1', kind: 'video', name: 'V1 Video', visible: true, locked: false, muted: false },
        { id: 'A1', kind: 'audio', name: 'A1 Audio', visible: true, locked: false, muted: false },
        { id: 'C1', kind: 'caption', name: 'C1 Captions', visible: true, locked: false },
        { id: 'T1', kind: 'text', name: 'T1 Text 1', visible: true, locked: false },
        { id: 'T2', kind: 'text', name: 'T2 Text 2', visible: true, locked: false }
      ];
    }
    return project.captionTracks;
  }

  _findTrack(trackId) {
    const project = window.appStore?.currentProject;
    return (project?.captionTracks || []).find(t => t.id === trackId) || null;
  }

  addTextTrack() {
    const project = window.appStore?.currentProject;
    if (!project) return null;
    const tracks = this._ensureProjectTracks(project);
    const textNums = tracks
      .filter(t => t.kind === 'text')
      .map(t => parseInt(String(t.id).replace(/\D/g, ''), 10) || 0);
    const nextNum = (textNums.length ? Math.max(...textNums) : 2) + 1;
    const newTrack = {
      id: `T${nextNum}`,
      kind: 'text',
      name: `T${nextNum} Text ${nextNum}`,
      visible: true,
      locked: false
    };
    tracks.push(newTrack);
    window.appStore.updateCurrentProject({ captionTracks: tracks });
    this.render();
    window.editorController?.syncInspectorValues?.();
    window.showToast?.(`Added independent text track ${newTrack.id}`);
    return newTrack;
  }

  toggleTrackProperty(trackId, prop) {
    const project = window.appStore?.currentProject;
    if (!project) return;
    const tracks = this._ensureProjectTracks(project);
    const track = tracks.find(t => t.id === trackId);
    if (!track) return;

    track[prop] = !track[prop];
    if (track.kind === 'audio' && prop === 'muted') {
      const vid = document.getElementById('mainVideoPlayer');
      if (vid) vid.muted = Boolean(track.muted);
      if (window.editorController) {
        window.editorController.isMuted = Boolean(track.muted);
        const hudMuteBtn = document.getElementById('hudMuteBtn');
        if (hudMuteBtn) hudMuteBtn.textContent = track.muted ? '🔇 Sound: OFF' : '🔊 Sound: ON';
      }
    }

    window.appStore.updateCurrentProject({ captionTracks: tracks });
    this.render();
    window.editorController?.renderCaptionOverlay?.();
  }

  _collectSnapPoints(project, excludeId) {
    const pts = [0];
    if (window.editorController) pts.push(window.editorController.currentTime);
    for (const c of project.captions || []) {
      if (c.id === excludeId) continue;
      pts.push(c.start, c.end);
    }
    for (const t of project.textLayers || []) {
      if (t.id === excludeId) continue;
      pts.push(t.start, t.end);
    }
    return pts;
  }

  _snapTime(rawSec, snapPoints) {
    if (!this.snappingEnabled) return { time: rawSec, snappedAt: null };
    let best = rawSec;
    let snappedAt = null;
    let minDiff = this.snapToleranceSec;
    for (const p of snapPoints) {
      const diff = Math.abs(p - rawSec);
      if (diff <= minDiff) {
        minDiff = diff;
        best = p;
        snappedAt = p;
      }
    }
    return { time: best, snappedAt };
  }

  _showSnapGuide(sec) {
    if (!this.snapGuide) return;
    if (sec === null || sec === undefined) {
      this.snapGuide.style.display = 'none';
      return;
    }
    this.snapGuide.style.left = `${sec * this.pixelsPerSecond}px`;
    this.snapGuide.style.display = 'block';
  }

  render() {
    const project = window.appStore?.currentProject;
    if (!project || !this.tracksContainer || !this.ruler) return;

    const tracks = this._ensureProjectTracks(project);
    const duration = Math.max(1, Number(project.duration) || 10);
    const scrollW = this.scrollArea ? this.scrollArea.clientWidth : 700;
    const totalWidth = Math.max(duration * this.pixelsPerSecond + 140, scrollW);

    const canvasContainer = document.getElementById('timelineCanvasContainer');
    if (canvasContainer) canvasContainer.style.width = `${totalWidth}px`;

    // 1. Render Ruler Marks
    this.ruler.innerHTML = '';
    const step = this.zoomLevel < 0.55 ? 5 : (this.zoomLevel < 0.85 ? 2 : (this.zoomLevel > 1.8 ? 0.5 : 1));
    for (let sec = 0; sec <= duration; sec += step) {
      const mark = document.createElement('div');
      mark.className = 'ruler-mark';
      mark.style.left = `${sec * this.pixelsPerSecond}px`;
      mark.textContent = `${Number(sec.toFixed(1))}s`;
      this.ruler.appendChild(mark);
    }

    // 2. Render Fixed Track Headers Column
    if (this.headersList) {
      this.headersList.innerHTML = '';
      const countBadge = document.getElementById('timelineTrackCountBadge');
      if (countBadge) countBadge.textContent = String(tracks.length);

      tracks.forEach((tr) => {
        const hdr = document.createElement('div');
        hdr.className = 'timeline-track-header-row';
        hdr.dataset.trackId = tr.id;

        const nameEl = document.createElement('span');
        nameEl.className = 'timeline-track-header-name';
        nameEl.textContent = tr.name || tr.id;
        nameEl.title = `${tr.name || tr.id} (${tr.kind})`;
        hdr.appendChild(nameEl);

        const acts = document.createElement('div');
        acts.className = 'timeline-track-header-actions';

        if (tr.kind === 'audio') {
          const muteBtn = document.createElement('button');
          muteBtn.type = 'button';
          muteBtn.className = `timeline-hdr-btn ${tr.muted ? 'muted' : ''}`;
          muteBtn.title = tr.muted ? 'Unmute Audio Track' : 'Mute Audio Track';
          muteBtn.textContent = tr.muted ? '🔇' : '🔊';
          muteBtn.addEventListener('click', () => this.toggleTrackProperty(tr.id, 'muted'));
          acts.appendChild(muteBtn);
        }

        const visBtn = document.createElement('button');
        visBtn.type = 'button';
        visBtn.className = `timeline-hdr-btn ${tr.visible === false ? 'hidden-track' : ''}`;
        visBtn.title = tr.visible === false ? 'Show Track' : 'Hide Track';
        visBtn.textContent = tr.visible === false ? '🚫' : '👁';
        visBtn.addEventListener('click', () => this.toggleTrackProperty(tr.id, 'visible'));
        acts.appendChild(visBtn);

        const lockBtn = document.createElement('button');
        lockBtn.type = 'button';
        lockBtn.className = `timeline-hdr-btn ${tr.locked ? 'locked-track' : ''}`;
        lockBtn.title = tr.locked ? 'Unlock Track' : 'Lock Track';
        lockBtn.textContent = tr.locked ? '🔒' : '🔓';
        lockBtn.addEventListener('click', () => this.toggleTrackProperty(tr.id, 'locked'));
        acts.appendChild(lockBtn);

        hdr.appendChild(acts);
        this.headersList.appendChild(hdr);
      });
    }

    // 3. Render Track Lanes & Clips
    this.tracksContainer.innerHTML = '';
    const selType = window.editorController?.selectedItemType || 'caption';
    const selId = window.editorController?.selectedItemId || window.editorController?.selectedCaptionId || null;

    tracks.forEach((tr) => {
      const lane = document.createElement('div');
      lane.className = `timeline-track-lane ${tr.locked ? 'is-locked' : ''} ${tr.visible === false ? 'is-hidden' : ''}`;
      lane.dataset.trackId = tr.id;
      lane.dataset.trackKind = tr.kind;

      if (tr.kind === 'video') {
        const vBar = document.createElement('div');
        vBar.className = 'video-track-bar';
        vBar.style.width = `${duration * this.pixelsPerSecond}px`;
        vBar.textContent = `${project.videoFileName || 'Original Video'} (${duration.toFixed(1)}s) — edit video cuts in Rough Cut`;
        lane.appendChild(vBar);
      } else if (tr.kind === 'audio') {
        const aBar = document.createElement('div');
        aBar.className = `audio-track-bar ${tr.muted ? 'is-muted' : ''}`;
        aBar.style.width = `${duration * this.pixelsPerSecond}px`;

        const waveCanvas = document.createElement('canvas');
        waveCanvas.id = 'timelineWaveformCanvas';
        waveCanvas.className = 'timeline-waveform-canvas';
        aBar.appendChild(waveCanvas);
        lane.appendChild(aBar);
        this.renderAudioWaveformOnCanvas(waveCanvas, duration, duration * this.pixelsPerSecond);
      } else if (tr.kind === 'caption') {
        const laneCaptions = (project.captions || []).filter(c => (c.trackId || 'C1') === tr.id);
        laneCaptions.forEach((cap) => {
          const displayText = window.transliterationEngine
            ? window.transliterationEngine.getCaptionText(cap, project.scriptMode)
            : (cap.text || 'Caption');
          const block = this._buildClipBlock({
            item: cap,
            itemType: 'caption',
            track: tr,
            label: displayText || 'Caption',
            isSelected: selType === 'caption' && selId === cap.id
          });
          lane.appendChild(block);
        });
      } else if (tr.kind === 'text') {
        const laneTexts = (project.textLayers || []).filter(t => (t.trackId || 'T1') === tr.id);
        laneTexts.forEach((txt) => {
          const block = this._buildClipBlock({
            item: txt,
            itemType: 'text',
            track: tr,
            label: txt.text || 'Text Overlay',
            isSelected: selType === 'text' && selId === txt.id
          });
          lane.appendChild(block);
        });
      }

      this.tracksContainer.appendChild(lane);
    });

    if (window.editorController) {
      this.updatePlayhead(window.editorController.currentTime);
    }
    this._renderInOutRange();
  }

  _buildClipBlock({ item, itemType, track, label, isSelected }) {
    const block = document.createElement('div');
    block.className = `${itemType === 'text' ? 'text-layer-block' : 'caption-block'} ${isSelected ? 'selected' : ''}`;
    if (itemType === 'text') block.dataset.textId = item.id;
    else block.dataset.captionId = item.id;
    block.dataset.itemType = itemType;
    block.dataset.trackId = track.id;
    block.setAttribute('aria-label', `${itemType === 'text' ? 'Text layer' : 'Caption'}: ${label}`);
    block.addEventListener('contextmenu', (e) => this._showClipContextMenu(e, itemType, item, track));

    const left = (item.start || 0) * this.pixelsPerSecond;
    const width = Math.max(22, ((item.end || 0) - (item.start || 0)) * this.pixelsPerSecond);
    block.style.left = `${left}px`;
    block.style.width = `${width}px`;

    const labelSpan = document.createElement('span');
    labelSpan.className = 'caption-block-label';
    labelSpan.textContent = label;
    block.appendChild(labelSpan);

    const leftHandle = document.createElement('div');
    leftHandle.className = 'block-trim-handle trim-left';
    leftHandle.title = 'Drag to trim start time';
    leftHandle.addEventListener('mousedown', (e) => this.startTrim(e, itemType, item.id, 'left', block));
    block.appendChild(leftHandle);

    const rightHandle = document.createElement('div');
    rightHandle.className = 'block-trim-handle trim-right';
    rightHandle.title = 'Drag to trim end time';
    rightHandle.addEventListener('mousedown', (e) => this.startTrim(e, itemType, item.id, 'right', block));
    block.appendChild(rightHandle);

    block.addEventListener('pointerdown', (e) => {
      if (this.activeTool === 'hand') return; // let scrollArea pan
      if (this.activeTool === 'razor') {
        e.stopPropagation();
        e.preventDefault();
        if (track.locked) {
          window.showToast?.(`Track "${track.name}" is locked.`, 'info');
          return;
        }
        const splitTime = this._timeFromClientX(e.clientX);
        window.editorController?.splitItemAtTime(itemType, item.id, splitTime);
        return;
      }
      if (e.target.classList.contains('block-trim-handle')) return;
      this.startSlide(e, itemType, item.id, block);
    });

    return block;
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

  renderAudioWaveform(duration, trackWidthPx) {
    const canvas = document.getElementById('timelineWaveformCanvas');
    if (canvas) this.renderAudioWaveformOnCanvas(canvas, duration, trackWidthPx);
  }

  renderAudioWaveformOnCanvas(canvas, duration, trackWidthPx) {
    if (!canvas) return;
    const width = Math.max(200, Math.floor(trackWidthPx));
    const height = 30;
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, 'rgba(95, 227, 238, 0.85)');
    gradient.addColorStop(0.5, 'rgba(139, 92, 246, 0.65)');
    gradient.addColorStop(1, 'rgba(16, 185, 129, 0.45)');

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
        const barHeight = Math.max(3, amp * (height - 4));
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

  startSlide(e, itemType, itemId, blockEl) {
    e.stopPropagation();
    e.preventDefault();

    const project = window.appStore?.currentProject;
    if (!project || !blockEl) return;
    const list = itemType === 'text' ? (project.textLayers || []) : (project.captions || []);
    const item = list.find(x => x.id === itemId);
    if (!item) return;

    const originalTrackId = item.trackId || (itemType === 'text' ? 'T1' : 'C1');
    const originalTrack = this._findTrack(originalTrackId);
    window.editorController?.selectItem?.(itemType, item.id);

    if (originalTrack?.locked) {
      window.showToast?.(`Track "${originalTrack.name}" is locked.`, 'info');
      return;
    }

    const duration = Math.max(0.25, Number(item.end) - Number(item.start));
    const projectDuration = Math.max(duration + 1, Number(project.duration) || 60);
    const compatibleKind = itemType === 'text' ? 'text' : 'caption';
    const snapPoints = this._collectSnapPoints(project, item.id);
    const blockRect = blockEl.getBoundingClientRect();
    const pointerOffsetX = e.clientX - blockRect.left;
    const pointerOffsetY = e.clientY - blockRect.top;
    const initialStart = Number(item.start) || 0;
    const pointerId = e.pointerId;

    let finalStart = initialStart;
    let targetTrackId = originalTrackId;
    let dropAllowed = true;
    let moved = false;
    let finished = false;

    // A fixed-position ghost can cross lane DOM boundaries while the real clip
    // stays in place until the drop is committed.
    const ghost = blockEl.cloneNode(true);
    ghost.removeAttribute('id');
    ghost.classList.add('timeline-drag-ghost');
    ghost.classList.remove('selected');
    ghost.querySelectorAll('.block-trim-handle').forEach(handle => handle.remove());
    ghost.style.width = `${blockRect.width}px`;
    ghost.style.height = `${blockRect.height}px`;
    ghost.style.left = `${blockRect.left}px`;
    ghost.style.top = `${blockRect.top}px`;
    document.body.appendChild(ghost);
    blockEl.classList.add('is-sliding-source');

    const clearDropHighlights = () => {
      this.tracksContainer?.querySelectorAll('.timeline-track-lane.drag-drop-target').forEach(lane => {
        lane.classList.remove('drag-drop-target');
      });
    };

    const cleanup = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      ghost.remove();
      blockEl.classList.remove('is-sliding-source');
      clearDropHighlights();
      this._showSnapGuide(null);
    };

    const onPointerMove = (moveEvent) => {
      if (moveEvent.pointerId !== pointerId || finished) return;
      moveEvent.preventDefault();

      const tracksRect = this.tracksContainer?.getBoundingClientRect();
      if (!tracksRect) return;

      // Use the current content origin on every move so horizontal scrolling
      // during a drag does not introduce a time jump.
      const contentX = moveEvent.clientX - tracksRect.left;
      const rawStart = Math.max(0, Math.min(
        projectDuration - duration,
        (contentX - pointerOffsetX) / this.pixelsPerSecond
      ));
      const snapStart = this._snapTime(rawStart, snapPoints);
      const snapEnd = this._snapTime(rawStart + duration, snapPoints);

      if (snapStart.snappedAt !== null) {
        finalStart = snapStart.time;
        this._showSnapGuide(snapStart.snappedAt);
      } else if (snapEnd.snappedAt !== null) {
        finalStart = Math.max(0, snapEnd.time - duration);
        this._showSnapGuide(snapEnd.snappedAt);
      } else {
        finalStart = rawStart;
        this._showSnapGuide(null);
      }

      if (Math.abs(moveEvent.clientX - e.clientX) > 3 ||
          Math.abs(moveEvent.clientY - e.clientY) > 3) moved = true;

      clearDropHighlights();
      targetTrackId = originalTrackId;
      dropAllowed = false;
      const lanes = this.tracksContainer?.querySelectorAll(
        `.timeline-track-lane[data-track-kind="${compatibleKind}"]`
      ) || [];
      for (const lane of lanes) {
        const rect = lane.getBoundingClientRect();
        if (moveEvent.clientY < rect.top || moveEvent.clientY > rect.bottom) continue;
        const candidate = this._findTrack(lane.dataset.trackId);
        if (candidate && !candidate.locked) {
          targetTrackId = candidate.id;
          dropAllowed = true;
          lane.classList.add('drag-drop-target');
        }
        break;
      }

      // Follow the pointer directly; no inertia or long easing transition.
      ghost.style.left = `${tracksRect.left + finalStart * this.pixelsPerSecond}px`;
      ghost.style.top = `${moveEvent.clientY - pointerOffsetY}px`;
    };

    const onPointerUp = (upEvent) => {
      if (upEvent.pointerId !== pointerId || finished) return;
      // Apply the final pointer position even if the browser did not dispatch
      // a last pointermove immediately before pointerup.
      onPointerMove(upEvent);
      const finalTrack = this._findTrack(targetTrackId);
      const canDrop = dropAllowed;
      cleanup();

      if (!canDrop) return;
      if (!moved && targetTrackId === originalTrackId) return;
      if (!finalTrack || finalTrack.locked || finalTrack.kind !== compatibleKind) {
        window.showToast?.('That clip cannot be dropped on this track.', 'info');
        return;
      }

      const delta = finalStart - initialStart;
      item.start = Number(finalStart.toFixed(2));
      item.end = Number((finalStart + duration).toFixed(2));
      item.trackId = targetTrackId;

      if (itemType === 'caption' && Array.isArray(item.words)) {
        item.words.forEach(word => {
          if (Number.isFinite(Number(word.start))) word.start = Number((Number(word.start) + delta).toFixed(3));
          if (Number.isFinite(Number(word.end))) word.end = Number((Number(word.end) + delta).toFixed(3));
          if (Number.isFinite(Number(word.startMs))) word.startMs = Math.round(Number(word.startMs) + delta * 1000);
          if (Number.isFinite(Number(word.endMs))) word.endMs = Math.round(Number(word.endMs) + delta * 1000);
        });
      }

      if (itemType === 'text') {
        window.appStore.updateCurrentProject({ textLayers: project.textLayers });
      } else {
        window.appStore.updateCurrentProject({ captions: project.captions });
      }
      this.render();
      if (window.editorController) {
        window.editorController.seek(item.start);
        window.editorController.renderCaptionOverlay();
        window.editorController.syncInspectorValues();
      }
    };

    const onPointerCancel = (cancelEvent) => {
      if (cancelEvent.pointerId !== pointerId || finished) return;
      cleanup();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  startTrim(e, itemType, itemId, edge, blockEl) {
    e.stopPropagation();
    e.preventDefault();

    const project = window.appStore?.currentProject;
    if (!project) return;
    const list = itemType === 'text' ? (project.textLayers || []) : (project.captions || []);
    const item = list.find(x => x.id === itemId);
    if (!item || !blockEl) return;

    const track = this._findTrack(item.trackId || (itemType === 'text' ? 'T1' : 'C1'));
    if (track?.locked) {
      window.showToast?.(`Track "${track.name}" is locked.`, 'info');
      return;
    }

    const projectDur = Math.max(item.end + 1, project.duration || 60);
    const snapPoints = this._collectSnapPoints(project, item.id);

    this.trimmingState = {
      itemType,
      itemId,
      edge,
      startX: e.clientX,
      initialStart: item.start,
      initialEnd: item.end,
      blockEl
    };

    let rafPending = false;
    let finalStart = item.start;
    let finalEnd = item.end;

    const onMouseMove = (moveEvent) => {
      if (!this.trimmingState) return;
      const deltaTime = (moveEvent.clientX - this.trimmingState.startX) / this.pixelsPerSecond;

      if (this.trimmingState.edge === 'left') {
        const raw = Math.max(0, Math.min(this.trimmingState.initialEnd - 0.25, this.trimmingState.initialStart + deltaTime));
        const snapped = this._snapTime(raw, snapPoints);
        finalStart = Math.max(0, Math.min(this.trimmingState.initialEnd - 0.25, snapped.time));
        this._showSnapGuide(snapped.snappedAt);
      } else {
        const raw = Math.max(this.trimmingState.initialStart + 0.25, Math.min(projectDur, this.trimmingState.initialEnd + deltaTime));
        const snapped = this._snapTime(raw, snapPoints);
        finalEnd = Math.max(this.trimmingState.initialStart + 0.25, Math.min(projectDur, snapped.time));
        this._showSnapGuide(snapped.snappedAt);
      }

      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          const leftPx = finalStart * this.pixelsPerSecond;
          const widthPx = Math.max(20, (finalEnd - finalStart) * this.pixelsPerSecond);
          blockEl.style.left = `${leftPx}px`;
          blockEl.style.width = `${widthPx}px`;
        });
      }
    };

    const onMouseUp = () => {
      this._showSnapGuide(null);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);

      if (this.trimmingState) {
        item.start = Number(finalStart.toFixed(2));
        item.end = Number(finalEnd.toFixed(2));
        if (itemType === 'text') {
          window.appStore.updateCurrentProject({ textLayers: project.textLayers });
        } else {
          window.appStore.updateCurrentProject({ captions: project.captions });
        }
        this.trimmingState = null;
        this.render();
        window.editorController?.renderCaptionOverlay?.();
        window.editorController?.syncInspectorValues?.();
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
