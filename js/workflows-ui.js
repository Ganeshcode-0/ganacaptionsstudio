/**
 * Gana Captions Studio — Independent Frontend Workspaces Controller
 *
 * Enforces strict separation across the three creator products:
 *   1. Caption Studio (#workspaceCaptionStudio) — handled by EditorController / appStore
 *   2. AI Rough Cut Studio (#workspaceRoughCut) — isolated local/backend silence cut review + CMX 3600 EDL
 *   3. NLE Bridge (#workspaceNleBridge) — read-only caption interchange export (SRT, VTT, FCPXML, Premiere Marker CSV)
 *
 * Security & Honesty Rules:
 *   - Rough Cut state is completely isolated from Caption Studio projects.
 *   - No provider refresh tokens in localStorage.
 *   - No fake connected BYOS accounts or desktop plugin claims.
 *   - Server-side Rough Cut FFmpeg analysis / BYOS OAuth show honest unavailable/deferred state when backend auth is deferred.
 */

(function initWorkflowsUI(globalScope) {
  const ROUGH_CUT_STORAGE_KEY = 'gana_rough_cut_projects_v1';

  /**
   * Computes resulting duration after subtracting the union of accepted cut intervals.
   * Matches backend RoughCutStudioService.calculateEditedDuration().
   */
  function calculateIntervalUnionDuration(sourceDurationSec, proposedCuts = []) {
    const srcDur = Math.max(0, Number(sourceDurationSec) || 0);
    const accepted = (proposedCuts || [])
      .filter(c => c && c.accepted)
      .map(c => ({
        start: Math.max(0, Number(c.startSec) || 0),
        end: Math.min(srcDur, Number(c.endSec) || 0)
      }))
      .filter(c => c.end > c.start)
      .sort((a, b) => a.start - b.start);

    if (accepted.length === 0) return srcDur;

    const merged = [];
    let current = { start: accepted[0].start, end: accepted[0].end };
    for (let i = 1; i < accepted.length; i++) {
      const next = accepted[i];
      if (next.start <= current.end) {
        current.end = Math.max(current.end, next.end);
      } else {
        merged.push(current);
        current = { start: next.start, end: next.end };
      }
    }
    merged.push(current);

    const cutSec = merged.reduce((sum, interval) => sum + (interval.end - interval.start), 0);
    return Math.round(Math.max(0, srcDur - cutSec) * 1000) / 1000;
  }

  /**
   * Scans mono/multi-channel PCM samples (from browser Web Audio AudioBuffer) for silent regions.
   */
  function detectPcmSilenceRanges(channelData, sampleRate, { thresholdDb = -30, minSilenceSec = 0.5 } = {}) {
    if (!channelData || !channelData.length || !sampleRate) return [];
    const ampThreshold = Math.pow(10, thresholdDb / 20);
    const windowSize = Math.max(1, Math.floor(sampleRate * 0.05)); // 50ms windows
    const ranges = [];
    let silenceStartSample = null;

    for (let i = 0; i < channelData.length; i += windowSize) {
      const end = Math.min(channelData.length, i + windowSize);
      let peak = 0;
      for (let j = i; j < end; j++) {
        const abs = Math.abs(channelData[j]);
        if (abs > peak) peak = abs;
      }
      if (peak < ampThreshold) {
        if (silenceStartSample === null) silenceStartSample = i;
      } else if (silenceStartSample !== null) {
        const startSec = silenceStartSample / sampleRate;
        const endSec = i / sampleRate;
        if (endSec - startSec >= minSilenceSec) {
          ranges.push({
            startSec: Math.round(startSec * 1000) / 1000,
            endSec: Math.round(endSec * 1000) / 1000,
            durationSec: Math.round((endSec - startSec) * 1000) / 1000,
            reason: 'silence_pause',
            accepted: false
          });
        }
        silenceStartSample = null;
      }
    }

    if (silenceStartSample !== null) {
      const startSec = silenceStartSample / sampleRate;
      const endSec = channelData.length / sampleRate;
      if (endSec - startSec >= minSilenceSec) {
        ranges.push({
          startSec: Math.round(startSec * 1000) / 1000,
          endSec: Math.round(endSec * 1000) / 1000,
          durationSec: Math.round((endSec - startSec) * 1000) / 1000,
          reason: 'silence_pause',
          accepted: false
        });
      }
    }

    return ranges;
  }

  class RoughCutWorkspaceController {
    constructor(options = {}) {
      this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.projects = this._load();
      this.activeProjectId = this.projects[0]?.id || null;
    }

    _load() {
      if (!this.storage) return [];
      try {
        const raw = this.storage.getItem(ROUGH_CUT_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (_) {
        return [];
      }
    }

    _save() {
      if (!this.storage) return;
      try {
        this.storage.setItem(ROUGH_CUT_STORAGE_KEY, JSON.stringify(this.projects));
      } catch (_) {}
    }

    getActiveProject() {
      return this.projects.find(p => p.id === this.activeProjectId) || null;
    }

    createProject({ title = 'Untitled Rough Cut', sourceDurationSec = 0, sourceFileName = '' } = {}) {
      const dur = Number(sourceDurationSec);
      if (!dur || dur <= 0) throw new Error('Valid sourceDurationSec > 0 is required.');
      const id = `rc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const project = {
        id,
        workflowType: 'rough_cut',
        title,
        sourceFileName,
        sourceDurationSec: dur,
        proposedCuts: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      this.projects.unshift(project);
      this.activeProjectId = id;
      this._save();
      return project;
    }

    setProposedCuts(projectId, ranges = []) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      proj.proposedCuts = (ranges || []).map((r, idx) => {
        const startSec = Math.max(0, Number(r.startSec) || 0);
        const endSec = Math.min(proj.sourceDurationSec, Number(r.endSec) || 0);
        if (endSec <= startSec) {
          throw new Error(`Invalid cut range ${startSec}..${endSec}`);
        }
        return {
          cutId: r.cutId || `cut_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
          startSec: Math.round(startSec * 1000) / 1000,
          endSec: Math.round(endSec * 1000) / 1000,
          durationSec: Math.round((endSec - startSec) * 1000) / 1000,
          reason: r.reason || 'silence_pause',
          accepted: false
        };
      });
      proj.updatedAt = new Date().toISOString();
      this._save();
      return proj;
    }

    reviewCut(projectId, cutId, accepted) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const cut = proj.proposedCuts.find(c => c.cutId === cutId);
      if (!cut) throw new Error('Cut not found.');
      cut.accepted = Boolean(accepted);
      cut.reviewedAt = new Date().toISOString();
      proj.updatedAt = new Date().toISOString();
      this._save();
      return {
        cut,
        editedDurationSec: calculateIntervalUnionDuration(proj.sourceDurationSec, proj.proposedCuts)
      };
    }

    generateCmx3600Edl(projectId, fps = 30) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      const accepted = proj.proposedCuts.filter(c => c.accepted);
      const title = (proj.title || 'GANA_ROUGH_CUT').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);

      const toTc = (sec) => {
        const totalFrames = Math.round((Number(sec) || 0) * fps);
        const ff = (totalFrames % fps).toString().padStart(2, '0');
        const totalSec = Math.floor(totalFrames / fps);
        const ss = (totalSec % 60).toString().padStart(2, '0');
        const mm = (Math.floor(totalSec / 60) % 60).toString().padStart(2, '0');
        const hh = Math.floor(totalSec / 3600).toString().padStart(2, '0');
        return `${hh}:${mm}:${ss}:${ff}`;
      };

      const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];
      accepted.forEach((c, idx) => {
        const num = (idx + 1).toString().padStart(3, '0');
        lines.push(`${num}  AX       V     C        ${toTc(c.startSec)} ${toTc(c.endSec)} ${toTc(c.startSec)} ${toTc(c.endSec)}`);
        lines.push(`* FROM CLIP NAME: ${proj.sourceFileName || 'SOURCE'}`);
        lines.push(`* COMMENT: ${c.reason || 'silence_pause'}`);
        lines.push('');
      });
      return lines.join('\n');
    }

    async promoteToCaptionStudio(projectId, appStore) {
      const proj = this.projects.find(p => p.id === projectId);
      if (!proj) throw new Error('Rough cut project not found.');
      if (!appStore || typeof appStore.createProject !== 'function') {
        throw new Error('Caption Studio store is unavailable.');
      }
      const editedDuration = calculateIntervalUnionDuration(proj.sourceDurationSec, proj.proposedCuts);
      const created = await appStore.createProject({
        title: `${proj.title} (Captions)`,
        aspectRatio: '9:16',
        duration: editedDuration,
        captions: [],
        originRoughCutId: proj.id
      });
      return created;
    }
  }

  class NleBridgeWorkspaceController {
    /**
     * Read-only subtitle/caption interchange formatter.
     * Supports srt, vtt, fcpxml, premiere_marker_csv.
     * Strictly rejects CMX 3600 EDL (which belongs to Rough Cut Studio).
     */
    formatCaptionInterchange(format, captions = [], options = {}) {
      const norm = String(format || '').toLowerCase().trim();
      if (norm === 'cmx3600' || norm === 'cmx3600_edl' || norm === 'edl') {
        throw new Error('CMX 3600 EDL is a rough-cut edit decision format, not a caption export format. Use AI Rough Cut Studio for EDL.');
      }

      const list = Array.isArray(captions) ? captions : [];
      if (norm === 'srt') {
        const fmt = (sec) => {
          const s = Math.max(0, Number(sec) || 0);
          const h = Math.floor(s / 3600).toString().padStart(2, '0');
          const m = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
          const sc = Math.floor(s % 60).toString().padStart(2, '0');
          const ms = Math.floor((s % 1) * 1000).toString().padStart(3, '0');
          return `${h}:${m}:${sc},${ms}`;
        };
        return list.map((c, i) => `${i + 1}\n${fmt(c.startSec ?? c.start)} --> ${fmt(c.endSec ?? c.end)}\n${c.text || ''}\n`).join('\n');
      }

      if (norm === 'vtt') {
        const fmt = (sec) => {
          const s = Math.max(0, Number(sec) || 0);
          const h = Math.floor(s / 3600).toString().padStart(2, '0');
          const m = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
          const sc = Math.floor(s % 60).toString().padStart(2, '0');
          const ms = Math.floor((s % 1) * 1000).toString().padStart(3, '0');
          return `${h}:${m}:${sc}.${ms}`;
        };
        const body = list.map((c, i) => `${i + 1}\n${fmt(c.startSec ?? c.start)} --> ${fmt(c.endSec ?? c.end)}\n${c.text || ''}`).join('\n\n');
        return `WEBVTT\n\n${body}\n`;
      }

      if (norm === 'premiere_marker_csv' || norm === 'premiere_csv') {
        const header = 'Marker Name,Description,In,Out,Duration,Marker Type';
        const rows = list.map((c, i) => {
          const start = Number(c.startSec ?? c.start) || 0;
          const end = Number(c.endSec ?? c.end) || 0;
          const dur = Math.max(0, end - start);
          const text = String(c.text || '').replace(/"/g, '""');
          return `"Marker Comment ${i + 1}","${text}",${start.toFixed(3)},${end.toFixed(3)},${dur.toFixed(3)},Comment`;
        });
        return [header, ...rows].join('\n');
      }

      if (norm === 'fcpxml') {
        const fps = Number(options.fps) || 30;
        const title = String(options.title || 'Gana Captions').replace(/[<>&'"]/g, '');
        const cues = list.map((c, i) => {
          const startFrames = Math.round((Number(c.startSec ?? c.start) || 0) * fps);
          const durFrames = Math.max(1, Math.round(((Number(c.endSec ?? c.end) || 0) - (Number(c.startSec ?? c.start) || 0)) * fps));
          const txt = String(c.text || '').replace(/[<>&'"]/g, '');
          return `      <title name="Caption ${i + 1}" offset="${startFrames}/${fps}s" duration="${durFrames}/${fps}s" start="0s">\n        <text>${txt}</text>\n      </title>`;
        }).join('\n');
        return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n  <resources>\n    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="1/${fps}s" width="1920" height="1080"/>\n  </resources>\n  <library>\n    <event name="${title}">\n      <project name="${title}">\n        <sequence format="r1">\n          <spine>\n${cues}\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n`;
      }

      throw new Error(`Unsupported NLE caption format "${format}". Supported: srt, vtt, fcpxml, premiere_marker_csv.`);
    }
  }

  function switchSuiteWorkspace(workspaceName) {
    const map = {
      captions: 'workspaceCaptionStudio',
      'rough-cut': 'workspaceRoughCut',
      'nle-bridge': 'workspaceNleBridge'
    };
    const targetName = map[workspaceName] ? workspaceName : 'captions';

    if (typeof document !== 'undefined') {
      Object.entries(map).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (el) el.style.display = key === targetName ? 'block' : 'none';
      });
      document.querySelectorAll('[data-suite-workspace]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.suiteWorkspace === targetName);
      });
    }
    return targetName;
  }

  function initDOMBindings() {
    if (typeof document === 'undefined') return;
    const rcController = new RoughCutWorkspaceController();
    const nleController = new NleBridgeWorkspaceController();
    globalScope.roughCutController = rcController;
    globalScope.nleBridgeController = nleController;

    document.querySelectorAll('[data-suite-workspace]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.suiteWorkspace;
        globalScope.switchView?.('editor');
        switchSuiteWorkspace(target);
        if (target === 'rough-cut') renderRoughCutWorkspace();
        if (target === 'nle-bridge') renderNleBridgeWorkspace();
      });
    });

    function renderRoughCutWorkspace() {
      const proj = rcController.getActiveProject();
      const summaryEl = document.getElementById('rcProjectSummary');
      const listEl = document.getElementById('rcCutsList');
      const edlBtn = document.getElementById('rcExportEdlBtn');
      const promoteBtn = document.getElementById('rcPromoteBtn');
      if (!summaryEl || !listEl) return;

      if (!proj) {
        summaryEl.textContent = 'Select a local video/audio file to run browser PCM silence detection, or create a manual rough cut timeline.';
        listEl.innerHTML = '<div style="color:var(--text-muted); font-size:0.86rem;">No Rough Cut project loaded yet.</div>';
        if (edlBtn) edlBtn.disabled = true;
        if (promoteBtn) promoteBtn.disabled = true;
        return;
      }

      const editedDur = calculateIntervalUnionDuration(proj.sourceDurationSec, proj.proposedCuts);
      const acceptedCount = proj.proposedCuts.filter(c => c.accepted).length;
      summaryEl.innerHTML = `<strong>${proj.title}</strong> • Source: ${proj.sourceDurationSec.toFixed(2)}s • Edited (Accepted Union): <strong>${editedDur.toFixed(2)}s</strong> (${acceptedCount}/${proj.proposedCuts.length} cuts accepted)`;
      if (edlBtn) edlBtn.disabled = acceptedCount === 0;
      if (promoteBtn) promoteBtn.disabled = false;

      if (proj.proposedCuts.length === 0) {
        listEl.innerHTML = '<div style="color:var(--text-muted); font-size:0.86rem;">No silence ranges detected above threshold.</div>';
        return;
      }

      listEl.innerHTML = '';
      proj.proposedCuts.forEach((cut) => {
        const row = document.createElement('div');
        row.className = 'rc-cut-row';
        row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border:1px solid rgba(255,255,255,0.1); border-radius:8px; margin-bottom:8px; background:rgba(255,255,255,0.03);';
        row.innerHTML = `
          <div>
            <strong>${cut.startSec.toFixed(2)}s → ${cut.endSec.toFixed(2)}s</strong> (${cut.durationSec.toFixed(2)}s)
            <div style="font-size:0.78rem; color:var(--text-muted);">Reason: ${cut.reason} • Status: ${cut.accepted ? 'ACCEPTED FOR CUT' : 'KEPT IN TIMELINE'}</div>
          </div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="btn btn-sm ${cut.accepted ? 'btn-primary' : 'btn-ghost'}" data-rc-accept="${cut.cutId}">Accept Cut</button>
            <button type="button" class="btn btn-sm ${!cut.accepted ? 'btn-secondary' : 'btn-ghost'}" data-rc-reject="${cut.cutId}">Reject</button>
          </div>
        `;
        row.querySelector(`[data-rc-accept="${cut.cutId}"]`)?.addEventListener('click', () => {
          rcController.reviewCut(proj.id, cut.cutId, true);
          renderRoughCutWorkspace();
        });
        row.querySelector(`[data-rc-reject="${cut.cutId}"]`)?.addEventListener('click', () => {
          rcController.reviewCut(proj.id, cut.cutId, false);
          renderRoughCutWorkspace();
        });
        listEl.appendChild(row);
      });
    }

    function renderNleBridgeWorkspace() {
      const selectEl = document.getElementById('nleSourceProjectSelect');
      if (!selectEl || !globalScope.appStore) return;
      const projects = globalScope.appStore.getAllProjects();
      selectEl.innerHTML = '';
      if (projects.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'No Caption Studio projects yet';
        selectEl.appendChild(opt);
      } else {
        projects.forEach((p) => {
          const opt = document.createElement('option');
          opt.value = p.id;
          opt.textContent = `${p.title} (${(p.captions || []).length} cues)`;
          selectEl.appendChild(opt);
        });
      }
    }

    document.getElementById('rcLocalAnalyzeFileInput')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const arrayBuf = await file.arrayBuffer();
        const AudioCtx = globalScope.AudioContext || globalScope.webkitAudioContext;
        if (!AudioCtx) throw new Error('Web Audio API unavailable in this browser.');
        const ctx = new AudioCtx();
        const audioBuffer = await ctx.decodeAudioData(arrayBuf.slice(0));
        const channelData = audioBuffer.getChannelData(0);
        const ranges = detectPcmSilenceRanges(channelData, audioBuffer.sampleRate, { thresholdDb: -32, minSilenceSec: 0.5 });
        const proj = rcController.createProject({
          title: file.name.replace(/\.[^.]+$/, ''),
          sourceDurationSec: audioBuffer.duration,
          sourceFileName: file.name
        });
        rcController.setProposedCuts(proj.id, ranges);
        if (typeof ctx.close === 'function') await ctx.close();
        renderRoughCutWorkspace();
        globalScope.showToast?.(`Analyzed local file "${file.name}": found ${ranges.length} candidate silence pause(s).`);
      } catch (err) {
        globalScope.showToast?.(`Local audio analysis error: ${err.message}`, 'error');
      }
    });

    document.getElementById('rcExportEdlBtn')?.addEventListener('click', () => {
      const proj = rcController.getActiveProject();
      if (!proj) return;
      const edlText = rcController.generateCmx3600Edl(proj.id);
      const preview = document.getElementById('rcEdlPreview');
      if (preview) preview.value = edlText;
      const blob = new Blob([edlText], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(proj.title || 'rough_cut').replace(/[^a-z0-9_-]/gi, '_')}.edl`;
      a.click();
      URL.revokeObjectURL(url);
    });

    document.getElementById('rcPromoteBtn')?.addEventListener('click', async () => {
      const proj = rcController.getActiveProject();
      if (!proj || !globalScope.appStore) return;
      const created = await rcController.promoteToCaptionStudio(proj.id, globalScope.appStore);
      if (globalScope.editorController) await globalScope.editorController.loadProject(created);
      switchSuiteWorkspace('captions');
      globalScope.showToast?.(`Promoted accepted rough cut to new Caption Studio project "${created.title}".`);
    });

    document.getElementById('nleGenerateExportBtn')?.addEventListener('click', () => {
      const projId = document.getElementById('nleSourceProjectSelect')?.value;
      const format = document.getElementById('nleFormatSelect')?.value || 'srt';
      const outEl = document.getElementById('nleExportOutput');
      const project = globalScope.appStore?.getAllProjects().find(p => p.id === projId);
      const captions = (project?.captions || []).map(c => ({
        startSec: c.start,
        endSec: c.end,
        text: globalScope.transliterationEngine
          ? globalScope.transliterationEngine.getCaptionText(c, project.scriptMode)
          : c.text
      }));
      try {
        const output = nleController.formatCaptionInterchange(format, captions, { title: project?.title || 'Gana Captions' });
        if (outEl) outEl.value = output;
      } catch (err) {
        globalScope.showToast?.(err.message, 'error');
      }
    });

    document.getElementById('nleDownloadExportBtn')?.addEventListener('click', () => {
      const format = document.getElementById('nleFormatSelect')?.value || 'srt';
      const outEl = document.getElementById('nleExportOutput');
      if (!outEl?.value) {
        document.getElementById('nleGenerateExportBtn')?.click();
      }
      if (!outEl?.value) return;
      const extMap = { srt: 'srt', vtt: 'vtt', fcpxml: 'fcpxml', premiere_marker_csv: 'csv' };
      const ext = extMap[format] || 'txt';
      const blob = new Blob([outEl.value], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gana_nle_captions.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  globalScope.switchSuiteWorkspace = switchSuiteWorkspace;
  globalScope.RoughCutWorkspaceController = RoughCutWorkspaceController;
  globalScope.NleBridgeWorkspaceController = NleBridgeWorkspaceController;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initDOMBindings);
    } else {
      initDOMBindings();
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      RoughCutWorkspaceController,
      NleBridgeWorkspaceController,
      calculateIntervalUnionDuration,
      detectPcmSilenceRanges,
      switchSuiteWorkspace
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
