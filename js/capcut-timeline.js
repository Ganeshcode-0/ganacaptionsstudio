/**
 * Gana Captions Studio — CapCut Mobile Canvas Timeline Engine
 * Direct canvas-based timeline replacing legacy DOM tracks:
 * - Center-locked white playhead with 7px top dot
 * - Adaptive 6-tier LOD ruler (10s -> 5s -> 2s -> 1s -> 15f -> 10f/20f)
 * - Left quick rail (Mute, Auto Captions, + Audio, + Text) anchored left of t = 0
 * - Virtualized video filmstrip track + real audio waveform lane
 * - Collision-free multi-row caption/text clips (#D9930F amber-gold) with [≡] badge
 * - Thick white selection frame + trim handles, 2D drag, magnetic cyan snap guide
 * - Smooth inertial scrub, 2-finger pinch-to-zoom, and wheel zoom/scrub/lane-scroll
 */
(function (root) {
  'use strict';

  const MAIN_Y = 12;
  const MAIN_H = 52;
  const RAIL_W = 160;
  const SNAP_PX = 9;
  const MIN_CLIP_DUR = 0.15;
  const DRAG_DEADZONE_PX = 8;
  const SCRUB_DEADZONE_PX = 4;
  const FPS = 30;

  function formatTime(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function createEngine(hooks) {
    let rulerCanvas = null;
    let rCtx = null;
    let tracksCanvas = null;
    let tCtx = null;
    let timelineContainer = null;
    let tracksViewport = null;
    let timeReadout = null;
    let zoomPill = null;
    let snapLineEl = null;
    let addMainBtn = null;

    let subScrollY = 0;
    let inertiaVel = 0;
    let zoomPillTimer = null;
    let dragOp = null;
    let pinchState = null;
    const activePointers = new Map();
    let hitTargets = [];
    let rafHandle = 0;

    // Preloaded filmstrip Image cache keyed by URL/dataURL
    const thumbCache = new Map();
    let cachedFilmstrip = [];
    let cachedWaveform = [];

    function getState() { return hooks.getState(); }
    function getProject() { return hooks.getProject(); }
    function getDuration() {
      const st = getState();
      const proj = getProject();
      const captions = Array.isArray(proj?.captions) ? proj.captions : [];
      let maxEnd = 0;
      for (const c of captions) {
        const e = Number(c?.end);
        if (Number.isFinite(e) && e > maxEnd) maxEnd = e;
      }
      return Math.max(Number(proj?.durationSec) || Number(st?.duration) || 10, maxEnd + 0.5);
    }

    function getPps() {
      return Math.max(12, Math.min(480, Number(getState()?.pxPerSec) || 80));
    }

    function getPlayheadTime() {
      return Math.max(0, Number(getState()?.currentTime) || 0);
    }

    function setPlayheadTime(t) {
      const st = getState();
      if (!st) return;
      const dur = getDuration();
      st.duration = dur;
      st.currentTime = Math.max(0, Math.min(dur, +Number(t).toFixed(3)));
      hooks.onSeek?.(st.currentTime);
    }

    function getTimelineWidth() {
      return tracksViewport?.clientWidth || 420;
    }

    function screenX(t) {
      return (getTimelineWidth() / 2) + (t - getPlayheadTime()) * getPps();
    }

    function timeAt(x) {
      return getPlayheadTime() + (x - getTimelineWidth() / 2) / getPps();
    }

    function setMedia(filmstrip, waveform) {
      cachedFilmstrip = Array.isArray(filmstrip) ? filmstrip : [];
      cachedWaveform = Array.isArray(waveform) ? waveform : [];
      for (const src of cachedFilmstrip) {
        if (src && !thumbCache.has(src)) {
          const img = new Image();
          img.onload = () => scheduleRender();
          img.src = src;
          thumbCache.set(src, img);
        }
      }
      scheduleRender();
    }

    function showZoomPill() {
      if (!zoomPill) return;
      zoomPill.textContent = `${Math.round(getPps())} px/s`;
      zoomPill.classList.add('visible');
      clearTimeout(zoomPillTimer);
      zoomPillTimer = setTimeout(() => zoomPill?.classList.remove('visible'), 900);
    }

    function setZoom(newPps) {
      const st = getState();
      if (!st) return;
      st.pxPerSec = Math.max(12, Math.min(480, Number(newPps) || 80));
      const slider = document.getElementById('tlZoomRange');
      if (slider) slider.value = String(Math.round(st.pxPerSec));
      showZoomPill();
      scheduleRender();
    }

    function fitToView() {
      const w = Math.max(240, getTimelineWidth() - 48);
      const dur = Math.max(2, getDuration());
      setZoom(Math.max(12, Math.min(240, w / dur)));
    }

    function resolveSubTrackCollisions(captions, movedClip = null, desiredLane = null) {
      const timed = captions.filter(c => c && Number.isFinite(Number(c.start)) && Number.isFinite(Number(c.end)) && Number(c.end) > Number(c.start));
      if (movedClip && desiredLane !== null) {
        movedClip.timelineRow = Math.max(0, desiredLane);
      }
      const laneEnds = [];
      const sorted = [...timed].sort((a, b) => {
        if (movedClip) {
          if (a === movedClip) return -1;
          if (b === movedClip) return 1;
        } else {
          const ra = Number.isInteger(a.timelineRow) && a.timelineRow >= 0 ? a.timelineRow : 999;
          const rb = Number.isInteger(b.timelineRow) && b.timelineRow >= 0 ? b.timelineRow : 999;
          if (ra !== rb) return ra - rb;
        }
        return (Number(a.start) - Number(b.start)) || (Number(a.end) - Number(b.end));
      });
      for (const c of sorted) {
        const s = Number(c.start) || 0;
        const e = Math.max(s + 0.05, Number(c.end) || s + 0.5);
        const pref = Number.isInteger(c.timelineRow) && c.timelineRow >= 0 ? c.timelineRow : 0;
        let lane = pref;
        while (laneEnds.length <= lane) laneEnds.push(-Infinity);
        if (laneEnds[lane] > s + 0.01) {
          let found = -1;
          for (let i = 0; i < laneEnds.length; i++) {
            if (laneEnds[i] <= s + 0.01) { found = i; break; }
          }
          lane = found >= 0 ? found : laneEnds.length;
          while (laneEnds.length <= lane) laneEnds.push(-Infinity);
        }
        c.timelineRow = lane;
        laneEnds[lane] = e;
      }
    }

    function getMaxSubScrollY() {
      const captions = Array.isArray(getProject()?.captions) ? getProject().captions : [];
      let maxLane = 0;
      for (const c of captions) {
        if (Number.isInteger(c?.timelineRow) && c.timelineRow > maxLane) maxLane = c.timelineRow;
      }
      const vh = tracksViewport?.clientHeight || 160;
      const needed = 12 + 52 + 12 + 26 + 8 + (maxLane + 1) * 40 + 16;
      return Math.max(0, needed - vh);
    }

    function renderRuler() {
      if (!rulerCanvas || !rCtx) return;
      const rect = rulerCanvas.parentElement.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.min(4096, rect.width), h = Math.min(128, rect.height);
      const targetW = Math.round(w * dpr), targetH = Math.round(h * dpr);
      if (rulerCanvas.width !== targetW || rulerCanvas.height !== targetH) {
        rulerCanvas.width = targetW;
        rulerCanvas.height = targetH;
      }

      const pps = getPps();
      const totalDur = getDuration();
      rCtx.save();
      rCtx.scale(dpr, dpr);
      rCtx.clearRect(0, 0, w, h);

      let majorStep = 2, minorType = 'dot';
      if (pps < 24) { majorStep = 10; minorType = 'dot'; }
      else if (pps < 55) { majorStep = 5; minorType = 'dot'; }
      else if (pps < 115) { majorStep = 2; minorType = 'dot'; }
      else if (pps < 210) { majorStep = 1; minorType = 'dot'; }
      else if (pps < 340) { majorStep = 1; minorType = 'frame15'; }
      else { majorStep = 1; minorType = 'frame10'; }

      const tStart = Math.max(0, Math.floor(timeAt(0) / majorStep) * majorStep);
      const tEnd = Math.min(totalDur + 60, timeAt(w) + majorStep);

      rCtx.font = '500 10px "SF Mono", Menlo, monospace';
      rCtx.textAlign = 'center';
      rCtx.textBaseline = 'middle';

      for (let t = tStart; t <= tEnd; t += majorStep) {
        const x = screenX(t);
        if (x >= -30 && x <= w + 30) {
          rCtx.fillStyle = '#8E8E98';
          rCtx.fillText(formatTime(t), x, h * 0.54);
        }
        if (minorType === 'dot') {
          const mx = screenX(t + majorStep / 2);
          if (mx >= 0 && mx <= w) {
            rCtx.fillStyle = '#52525B';
            rCtx.beginPath();
            rCtx.arc(mx, h * 0.54, 1.3, 0, Math.PI * 2);
            rCtx.fill();
          }
        } else if (minorType === 'frame15') {
          const fx = screenX(t + 0.5);
          if (fx >= 0 && fx <= w) {
            rCtx.fillStyle = '#6E6E77';
            rCtx.fillText('15f', fx, h * 0.54);
          }
        } else if (minorType === 'frame10') {
          for (const f of [10, 20]) {
            const fx = screenX(t + f / FPS);
            if (fx >= 0 && fx <= w) {
              rCtx.fillStyle = '#6E6E77';
              rCtx.fillText(`${f}f`, fx, h * 0.54);
            }
          }
        }
      }
      rCtx.restore();

      const timeStr = formatTime(getPlayheadTime());
      const durStr = formatTime(totalDur);
      if (timeReadout) {
        timeReadout.innerHTML = `${timeStr} <span class="muted">/ ${durStr}</span>`;
      }
      const headerTc = document.getElementById('timecodeDisplay');
      const fullTc = `${timeStr} / ${durStr}`;
      if (headerTc && headerTc.textContent !== fullTc) headerTc.textContent = fullTc;
    }

    function drawSelectionFrame(ctx, x, y, w, h, clip) {
      const handleW = 14;
      ctx.save();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x, y, Math.max(handleW * 2, w), h, 6);
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(x - handleW + 2, y, handleW, h, [6, 0, 0, 6]);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(x + w - 2, y, handleW, h, [0, 6, 6, 0]);
      ctx.fill();

      ctx.fillStyle = '#141416';
      ctx.fillRect(x - handleW / 2, y + h / 2 - 7, 2.2, 14);
      ctx.fillRect(x + w + handleW / 2 - 2, y + h / 2 - 7, 2.2, 14);
      ctx.restore();

      hitTargets.push({ kind: 'trim_l', clip, x: x - handleW - 8, y: y - 4, w: handleW + 12, h: h + 8 });
      hitTargets.push({ kind: 'trim_r', clip, x: x + w - 4, y: y - 4, w: handleW + 12, h: h + 8 });
    }

    function renderTracks() {
      if (!tracksCanvas || !tCtx || !tracksViewport) return;
      const rect = tracksViewport.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.min(4096, rect.width), h = Math.min(1024, rect.height);
      const targetW = Math.round(w * dpr), targetH = Math.round(h * dpr);
      if (tracksCanvas.width !== targetW || tracksCanvas.height !== targetH) {
        tracksCanvas.width = targetW;
        tracksCanvas.height = targetH;
      }

      const st = getState();
      const proj = getProject();
      const pps = getPps();
      const totalDur = getDuration();
      const captions = Array.isArray(proj?.captions) ? proj.captions : [];
      const timedCaptions = captions.filter(c => c && Number.isFinite(Number(c.start)) && Number.isFinite(Number(c.end)) && Number(c.end) > Number(c.start));
      resolveSubTrackCollisions(timedCaptions);

      hitTargets = [];
      tCtx.save();
      tCtx.scale(dpr, dpr);
      tCtx.clearRect(0, 0, w, h);

      const x0 = screenX(0);
      const cardH = 34;
      const laneGap = 6;
      const audioTop = MAIN_Y + MAIN_H + 12;
      const audioH = 26;
      const visualTop = audioTop + audioH + 8;

      // A. Left Quick Rail (anchored left of t = 0)
      if (x0 > 0) {
        const railX = x0 - RAIL_W;
        const muteRect = { x: railX + 10, y: MAIN_Y + 4, w: 46, h: 44 };
        tCtx.fillStyle = st?.muted ? 'rgba(239, 68, 68, 0.22)' : '#18181D';
        tCtx.beginPath();
        tCtx.roundRect(muteRect.x, muteRect.y, muteRect.w, muteRect.h, 8);
        tCtx.fill();
        tCtx.fillStyle = st?.muted ? '#F87171' : '#D4D4D8';
        tCtx.font = '600 9.5px -apple-system, sans-serif';
        tCtx.textAlign = 'center';
        tCtx.fillText(st?.muted ? '🔇' : '🔊', muteRect.x + 23, muteRect.y + 19);
        tCtx.fillText(st?.muted ? 'Muted' : 'Mute', muteRect.x + 23, muteRect.y + 34);
        hitTargets.push({ kind: 'mute_btn', ...muteRect });

        const aiRect = { x: railX + 62, y: MAIN_Y + 4, w: 46, h: 44 };
        tCtx.fillStyle = '#18181D';
        tCtx.beginPath();
        tCtx.roundRect(aiRect.x, aiRect.y, aiRect.w, aiRect.h, 8);
        tCtx.fill();
        tCtx.fillStyle = '#4CD4E9';
        tCtx.font = '600 13px -apple-system, sans-serif';
        tCtx.fillText('✦', aiRect.x + 23, aiRect.y + 20);
        tCtx.fillStyle = '#A1A1AA';
        tCtx.font = '500 9px -apple-system, sans-serif';
        tCtx.fillText('Auto', aiRect.x + 23, aiRect.y + 34);
        hitTargets.push({ kind: 'ai_btn', ...aiRect });

        const aIcon = { x: railX + 118, y: audioTop - subScrollY, w: 34, h: audioH };
        tCtx.fillStyle = '#18181D';
        tCtx.beginPath();
        tCtx.roundRect(aIcon.x, aIcon.y, aIcon.w, aIcon.h, 7);
        tCtx.fill();
        tCtx.fillStyle = '#A1A1AA';
        tCtx.font = '600 13px -apple-system, sans-serif';
        tCtx.fillText('♪', aIcon.x + 17, aIcon.y + 17);

        const tIcon = { x: railX + 118, y: visualTop - subScrollY, w: 34, h: cardH };
        tCtx.fillStyle = '#18181D';
        tCtx.beginPath();
        tCtx.roundRect(tIcon.x, tIcon.y, tIcon.w, tIcon.h, 7);
        tCtx.fill();
        tCtx.fillStyle = '#A1A1AA';
        tCtx.font = '700 13px -apple-system, sans-serif';
        tCtx.fillText('T', tIcon.x + 17, tIcon.y + 21);
        hitTargets.push({ kind: 'quick_text', ...tIcon });
      }

      // B. Main Video Filmstrip Track
      const mx1 = screenX(0);
      const mx2 = screenX(Number(proj?.durationSec) || totalDur);
      const mcw = Math.max(40, mx2 - mx1);
      if (mx2 >= -10 && mx1 <= w + 10) {
        tCtx.save();
        tCtx.beginPath();
        tCtx.roundRect(mx1, MAIN_Y, mcw, MAIN_H, 6);
        tCtx.clip();
        tCtx.fillStyle = '#1E1E24';
        tCtx.fillRect(mx1, MAIN_Y, mcw, MAIN_H);

        const tileW = 46;
        const visX1 = Math.max(0, mx1);
        const visX2 = Math.min(w, mx2);
        const firstTile = Math.max(0, Math.floor((visX1 - mx1) / tileW));
        const lastTile = Math.ceil((visX2 - mx1) / tileW);
        const film = cachedFilmstrip.length ? cachedFilmstrip : (Array.isArray(proj?.filmstrip) ? proj.filmstrip : []);
        for (let k = firstTile; k < lastTile; k++) {
          const tx = mx1 + k * tileW;
          const frac = mcw > 0 ? Math.max(0, Math.min(0.999, (tx - mx1) / mcw)) : 0;
          const src = film.length ? film[Math.min(film.length - 1, Math.floor(frac * film.length))] : null;
          const img = src ? thumbCache.get(src) : null;
          if (img && img.complete && img.naturalWidth > 0) {
            tCtx.drawImage(img, tx, MAIN_Y, tileW + 0.5, MAIN_H);
          } else {
            tCtx.fillStyle = k % 2 === 0 ? '#23232A' : '#1B1B21';
            tCtx.fillRect(tx, MAIN_Y, tileW, MAIN_H);
          }
        }
        tCtx.restore();
      }

      // Position floating '+' button right after video clip end (or pinned right edge)
      if (addMainBtn) {
        const clampedRight = Math.max(12, Math.min(w - 42, mx2 + 8));
        addMainBtn.style.left = `${Math.round(clampedRight)}px`;
        addMainBtn.style.right = 'auto';
      }

      // C. Sub-Tracks (Audio Waveform + Collision-Free Caption Cards)
      tCtx.save();
      tCtx.beginPath();
      tCtx.rect(0, MAIN_Y + MAIN_H + 6, w, h - (MAIN_Y + MAIN_H + 6));
      tCtx.clip();

      // Audio Waveform Lane
      const ay = audioTop - subScrollY;
      tCtx.save();
      tCtx.fillStyle = '#1E6F7D';
      tCtx.beginPath();
      tCtx.roundRect(mx1, ay, mcw, audioH, 6);
      tCtx.fill();
      tCtx.clip();
      const peaks = cachedWaveform.length ? cachedWaveform : (Array.isArray(proj?.waveform) ? proj.waveform : []);
      if (peaks.length) {
        tCtx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
        tCtx.lineWidth = 1.2;
        tCtx.beginPath();
        const startDraw = Math.max(mx1, 0);
        const endDraw = Math.min(mx2, w);
        for (let px = startDraw; px < endDraw; px += 4) {
          const frac = Math.max(0, Math.min(0.999, (px - mx1) / Math.max(1, mcw)));
          const pk = Math.max(0.05, Math.min(1, Number(peaks[Math.floor(frac * peaks.length)]) || 0.1));
          const amp = pk * (audioH * 0.42);
          tCtx.moveTo(px, ay + audioH / 2 - amp);
          tCtx.lineTo(px, ay + audioH / 2 + amp);
        }
        tCtx.stroke();
      } else {
        tCtx.fillStyle = 'rgba(255,255,255,0.35)';
        tCtx.fillRect(mx1 + 4, ay + audioH / 2, Math.max(0, mcw - 8), 1);
      }
      tCtx.restore();

      // Caption / Text Clips
      for (const sc of timedCaptions) {
        const x1 = screenX(Number(sc.start));
        const x2 = screenX(Number(sc.end));
        const cw = Math.max(18, x2 - x1);
        if (x2 < -20 || x1 > w + 20) continue;

        const lane = Number.isInteger(sc.timelineRow) ? sc.timelineRow : 0;
        const cy = visualTop + lane * (cardH + laneGap) - subScrollY;

        tCtx.save();
        tCtx.fillStyle = '#D9930F';
        tCtx.beginPath();
        tCtx.roundRect(x1, cy, cw, cardH, 6);
        tCtx.fill();
        tCtx.clip();

        tCtx.fillStyle = 'rgba(0,0,0,0.22)';
        tCtx.beginPath();
        tCtx.roundRect(x1 + 5, cy + (cardH - 18) / 2, 18, 18, 4);
        tCtx.fill();
        tCtx.fillStyle = '#FFFFFF';
        tCtx.font = '700 11px -apple-system, sans-serif';
        tCtx.textAlign = 'center';
        tCtx.fillText('≡', x1 + 14, cy + cardH / 2 + 4);

        if (cw > 34) {
          tCtx.textAlign = 'left';
          tCtx.font = '600 11.5px -apple-system, sans-serif';
          tCtx.fillText(String(sc.text || 'Text'), x1 + 28, cy + cardH / 2 + 4);
        }
        tCtx.restore();

        hitTargets.push({ kind: 'clip', clip: sc, x: x1, y: cy, w: cw, h: cardH });
        if (sc.id === st?.selectedId) {
          drawSelectionFrame(tCtx, x1, cy, cw, cardH, sc);
        }
      }

      tCtx.restore();
      tCtx.restore();
    }

    function snapTime(rawTime, excludeId) {
      const proj = getProject();
      const captions = Array.isArray(proj?.captions) ? proj.captions : [];
      const candidates = [{ t: 0 }, { t: getPlayheadTime() }];
      for (const c of captions) {
        if (!c || c.id === excludeId) continue;
        const s = Number(c.start), e = Number(c.end);
        if (Number.isFinite(s)) candidates.push({ t: s });
        if (Number.isFinite(e)) candidates.push({ t: e });
      }
      const rawX = screenX(rawTime);
      let best = null, bestDist = SNAP_PX;
      for (const cand of candidates) {
        const d = Math.abs(screenX(cand.t) - rawX);
        if (d < bestDist) { bestDist = d; best = cand; }
      }
      if (best && snapLineEl) {
        snapLineEl.style.display = 'block';
        snapLineEl.style.left = `${screenX(best.t)}px`;
        return best.t;
      }
      if (snapLineEl) snapLineEl.style.display = 'none';
      return rawTime;
    }

    function clearSnapGuide() {
      if (snapLineEl) snapLineEl.style.display = 'none';
    }

    function hitTest(x, y) {
      for (let i = hitTargets.length - 1; i >= 0; i--) {
        const t = hitTargets[i];
        if (x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h) return t;
      }
      return null;
    }

    function scheduleRender() {
      if (rafHandle) return;
      rafHandle = requestAnimationFrame(() => {
        rafHandle = 0;
        renderRuler();
        renderTracks();
      });
    }

    function startInertiaTick() {
      if (Math.abs(inertiaVel) <= 0.002 || dragOp) {
        inertiaVel = 0;
        return;
      }
      setPlayheadTime(getPlayheadTime() + inertiaVel);
      inertiaVel *= 0.90;
      scheduleRender();
      requestAnimationFrame(startInertiaTick);
    }

    function isLaneOccupied(captions, lane, start, end, excludeId) {
      return captions.some(other => {
        if (!other || other.id === excludeId) return false;
        const oLane = Number.isInteger(other.timelineRow) ? other.timelineRow : 0;
        if (oLane !== lane) return false;
        const os = Number(other.start), oe = Number(other.end);
        return Number.isFinite(os) && Number.isFinite(oe) && os < end - 0.01 && oe > start + 0.01;
      });
    }

    let autoScrollEdgeTimer = 0;
    function applyDragAtPointer(clientX, clientY) {
      if (!dragOp) return;
      if (!dragOp.hasMoved) {
        if (Math.hypot(clientX - dragOp.startX, clientY - dragOp.startY) < DRAG_DEADZONE_PX) return;
        dragOp.hasMoved = true;
        hooks.onPushUndo?.();
      }
      const pps = getPps();
      if (dragOp.type === 'trim_l' || dragOp.type === 'trim_r') {
        const c = dragOp.clip;
        const anchorTime = dragOp.anchorPlayhead ?? getPlayheadTime();
        const dt = (clientX - dragOp.startX) / pps + (getPlayheadTime() - anchorTime);
        if (dragOp.type === 'trim_l') {
          const rawStart = Math.max(0, Math.min(Number(c.end) - MIN_CLIP_DUR, dragOp.origStart + dt));
          const nextStart = Math.max(0, Math.min(Number(c.end) - MIN_CLIP_DUR, snapTime(rawStart, c.id)));
          hooks.onUpdateClipTiming?.(c, +nextStart.toFixed(3), Number(c.end));
        } else {
          const rawEnd = Math.max(Number(c.start) + MIN_CLIP_DUR, dragOp.origEnd + dt);
          const nextEnd = Math.max(Number(c.start) + MIN_CLIP_DUR, snapTime(rawEnd, c.id));
          hooks.onUpdateClipTiming?.(c, Number(c.start), +nextEnd.toFixed(3));
        }
        scheduleRender();
      } else if (dragOp.type === 'move_sub') {
        const c = dragOp.clip;
        const dur = dragOp.origEnd - dragOp.origStart;
        const anchorTime = dragOp.anchorPlayhead ?? getPlayheadTime();
        const rawDx = clientX - dragOp.startX;
        const dy = clientY - dragOp.startY + (subScrollY - (dragOp.origSubScrollY ?? subScrollY));
        // Lock horizontal drift when user is purely dragging vertically between tracks
        const isPureVerticalTrackChange = Math.abs(dy) >= 20 && Math.abs(rawDx) < 14 && Math.abs(getPlayheadTime() - anchorTime) < 0.01;
        const dt = isPureVerticalTrackChange ? 0 : (rawDx / pps + (getPlayheadTime() - anchorTime));
        const rawStart = Math.max(0, dragOp.origStart + dt);
        const snappedStart = isPureVerticalTrackChange ? dragOp.origStart : Math.max(0, snapTime(rawStart, c.id));
        const nextEnd = +(snappedStart + dur).toFixed(3);
        const captions = Array.isArray(getProject()?.captions) ? getProject().captions : [];
        const targetLane = Math.max(0, dragOp.origLane + Math.round(dy / 40));
        // If targetLane already has a clip at this timecode, do NOT bump it — keep c on lastValidLane
        if (!isLaneOccupied(captions, targetLane, snappedStart, nextEnd, c.id)) {
          c.timelineRow = targetLane;
          dragOp.lastValidLane = targetLane;
          hooks.onUpdateClipTiming?.(c, +snappedStart.toFixed(3), nextEnd);
        } else {
          c.timelineRow = dragOp.lastValidLane ?? dragOp.origLane;
          if (!isLaneOccupied(captions, c.timelineRow, snappedStart, nextEnd, c.id)) {
            hooks.onUpdateClipTiming?.(c, +snappedStart.toFixed(3), nextEnd);
          }
        }
        scheduleRender();
      }
    }

    function tickEdgeAutoScroll() {
      autoScrollEdgeTimer = 0;
      if (!dragOp || (dragOp.type !== 'move_sub' && dragOp.type !== 'trim_l' && dragOp.type !== 'trim_r')) return;
      const rect = tracksViewport?.getBoundingClientRect();
      if (!rect) return;
      const edge = 28;
      const lx = dragOp.lastClientX;
      let deltaT = 0;
      if (lx < rect.left + edge) deltaT = -0.04;
      else if (lx > rect.right - edge) deltaT = 0.04;
      if (deltaT !== 0) {
        setPlayheadTime(getPlayheadTime() + deltaT);
        applyDragAtPointer(dragOp.lastClientX, dragOp.lastClientY);
        autoScrollEdgeTimer = requestAnimationFrame(tickEdgeAutoScroll);
      }
    }

    function bindEvents() {
      if (!timelineContainer || !tracksViewport) return;

      timelineContainer.addEventListener('pointerdown', (e) => {
        if (e.target.id === 'add-main-btn') return;
        try { timelineContainer.setPointerCapture(e.pointerId); } catch (_) {}
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePointers.size === 2) {
          dragOp = null;
          const pts = [...activePointers.values()];
          pinchState = { dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y), startPps: getPps() };
          return;
        }

        if (getState()?.playing) hooks.onPause?.();
        inertiaVel = 0;

        const rect = tracksViewport.getBoundingClientRect();
        const lx = e.clientX - rect.left;
        const ly = e.clientY - rect.top;
        if (ly < 0) {
          dragOp = { type: 'scrub', startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, hasMoved: false, vx: 0 };
          return;
        }

        const hit = hitTest(lx, ly);
        if (!hit) {
          hooks.onSelectClip?.(null);
          dragOp = { type: 'scrub', startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastY: e.clientY, hasMoved: false, vx: 0 };
          return;
        }
        if (hit.kind === 'mute_btn') {
          document.getElementById('btnToggleMute')?.click();
          scheduleRender();
          return;
        }
        if (hit.kind === 'ai_btn') {
          hooks.onOpenAutoCaptions?.();
          return;
        }
        if (hit.kind === 'quick_text') {
          hooks.onAddText?.();
          return;
        }
        if (hit.kind === 'trim_l' || hit.kind === 'trim_r') {
          dragOp = {
            type: hit.kind,
            clip: hit.clip,
            startX: e.clientX,
            startY: e.clientY,
            lastClientX: e.clientX,
            lastClientY: e.clientY,
            hasMoved: false,
            anchorPlayhead: getPlayheadTime(),
            origStart: Number(hit.clip.start) || 0,
            origEnd: Number(hit.clip.end) || 1
          };
          return;
        }
        if (hit.kind === 'clip') {
          hooks.onSelectClip?.(hit.clip.id);
          const origLane = Number.isInteger(hit.clip.timelineRow) ? hit.clip.timelineRow : 0;
          dragOp = {
            type: 'move_sub',
            clip: hit.clip,
            startX: e.clientX,
            startY: e.clientY,
            lastClientX: e.clientX,
            lastClientY: e.clientY,
            hasMoved: false,
            anchorPlayhead: getPlayheadTime(),
            origSubScrollY: subScrollY,
            origStart: Number(hit.clip.start) || 0,
            origEnd: Number(hit.clip.end) || 1,
            origLane,
            lastValidLane: origLane
          };
        }
      });

      timelineContainer.addEventListener('pointermove', (e) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (pinchState && activePointers.size === 2) {
          const pts = [...activePointers.values()];
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          setZoom(pinchState.startPps * (dist / Math.max(10, pinchState.dist)));
          return;
        }
        if (!dragOp) return;

        const pps = getPps();
        if (dragOp.type === 'scrub') {
          if (!dragOp.hasMoved) {
            if (Math.hypot(e.clientX - dragOp.startX, e.clientY - dragOp.startY) < SCRUB_DEADZONE_PX) return;
            dragOp.hasMoved = true;
            dragOp.lastX = dragOp.startX;
            dragOp.lastY = dragOp.startY;
          }
          const dx = e.clientX - dragOp.lastX;
          const dy = e.clientY - (dragOp.lastY ?? e.clientY);
          if (Math.abs(dy) > Math.abs(dx) * 1.15) {
            subScrollY = Math.max(0, Math.min(getMaxSubScrollY(), subScrollY - dy));
            dragOp.vx = 0;
          } else {
            setPlayheadTime(getPlayheadTime() - dx / pps);
            dragOp.vx = -dx / pps;
          }
          dragOp.lastX = e.clientX;
          dragOp.lastY = e.clientY;
          scheduleRender();
        } else if (dragOp.type === 'trim_l' || dragOp.type === 'trim_r' || dragOp.type === 'move_sub') {
          dragOp.lastClientX = e.clientX;
          dragOp.lastClientY = e.clientY;
          applyDragAtPointer(e.clientX, e.clientY);
          const rect = tracksViewport?.getBoundingClientRect();
          if (dragOp.hasMoved && rect && (e.clientX < rect.left + 28 || e.clientX > rect.right - 28) && !autoScrollEdgeTimer) {
            autoScrollEdgeTimer = requestAnimationFrame(tickEdgeAutoScroll);
          }
        }
      });

      const endPointer = (e) => {
        activePointers.delete(e.pointerId);
        if (activePointers.size < 2) pinchState = null;
        if (autoScrollEdgeTimer) { cancelAnimationFrame(autoScrollEdgeTimer); autoScrollEdgeTimer = 0; }
        if (dragOp) {
          if (dragOp.type === 'scrub' && dragOp.hasMoved && Math.abs(dragOp.vx) > 0.004) {
            inertiaVel = Math.max(-0.8, Math.min(0.8, dragOp.vx));
            requestAnimationFrame(startInertiaTick);
          } else if (dragOp.hasMoved && (dragOp.type === 'trim_l' || dragOp.type === 'trim_r' || dragOp.type === 'move_sub')) {
            hooks.onCommitClipEdit?.();
          }
          clearSnapGuide();
          dragOp = null;
        }
      };
      timelineContainer.addEventListener('pointerup', endPointer);
      timelineContainer.addEventListener('pointercancel', endPointer);

      timelineContainer.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.ctrlKey || e.metaKey || e.target.closest('#ruler-row')) {
          setZoom(getPps() * Math.exp(-e.deltaY * 0.003));
        } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
          setPlayheadTime(getPlayheadTime() + e.deltaX / getPps());
          scheduleRender();
        } else {
          subScrollY = Math.max(0, Math.min(getMaxSubScrollY(), subScrollY + e.deltaY * 0.5));
          scheduleRender();
        }
      }, { passive: false });
    }

    function init() {
      timelineContainer = document.getElementById('timeline-container');
      tracksViewport = document.getElementById('tracks-viewport');
      rulerCanvas = document.getElementById('ruler-canvas');
      tracksCanvas = document.getElementById('tracks-canvas');
      timeReadout = document.getElementById('time-readout');
      zoomPill = document.getElementById('zoom-pill');
      snapLineEl = document.getElementById('snap-line');
      addMainBtn = document.getElementById('add-main-btn');
      rCtx = rulerCanvas?.getContext('2d') || null;
      tCtx = tracksCanvas?.getContext('2d') || null;
      bindEvents();
      if (typeof ResizeObserver === 'function' && tracksViewport) {
        let lastObsW = 0, lastObsH = 0;
        new ResizeObserver((entries) => {
          const cr = entries?.[0]?.contentRect;
          const nw = Math.round(cr?.width || 0);
          const nh = Math.round(cr?.height || 0);
          if (nw >= 10 && nh >= 10 && (nw !== lastObsW || nh !== lastObsH)) {
            lastObsW = nw;
            lastObsH = nh;
            scheduleRender();
          }
        }).observe(tracksViewport);
      }
      scheduleRender();
    }

    return {
      init,
      render: scheduleRender,
      setMedia,
      setZoom,
      fitToView
    };
  }

  root.GanaCapCutTimeline = { createEngine };
})(typeof window !== 'undefined' ? window : globalThis);
