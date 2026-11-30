/**
 * Gana Captions Studio — Three Independent Core Workflows
 *
 * Demonstrates and enforces strict architectural separation between:
 *   1. Workflow A: Caption Studio (Caption editing, styling, multilingual, export; preserves source duration)
 *   2. Workflow B: AI Rough Cut Studio (Independent workspace, silence/filler cut decisions, EDL generation, accept/reject)
 *   3. Workflow C: NLE Bridge (File exchange for external NLEs: FCPXML, CMX3600 EDL, Premiere Markers CSV, SRT, VTT; does not own rough-cut decisions)
 *
 * ISOLATION GUARANTEE:
 *   - Operations in Workflow A never mutate Workflow B.
 *   - Operations in Workflow B never mutate Workflow A.
 *   - Workflow C is purely a read-only translation bridge to standard file exchange formats.
 *   - Promoting a rough cut to a caption project requires an explicit user action that generates
 *     a NEW, distinct project rather than silently merging.
 */

'use strict';

const crypto = require('crypto');
const { ValidationError, NotFoundError, ForbiddenError } = require('../errors/app-errors');

// ─── WORKFLOW A: CAPTION STUDIO SERVICE ──────────────────────────────────────

class CaptionStudioService {
  constructor(projectRepo) {
    this.projectRepo = projectRepo;
  }

  async getProject(userId, projectId) {
    return this.projectRepo.getOwnedProject(userId, projectId);
  }

  async updateCaptions(userId, projectId, segments) {
    if (!Array.isArray(segments)) throw new ValidationError('Segments must be an array.');
    const project = await this.projectRepo.getOwnedProject(userId, projectId);
    return this.projectRepo.saveTranscript(userId, projectId, segments);
  }

  async updateStyling(userId, projectId, { templateId, brandKitId, styleOverrides }) {
    return this.projectRepo.updateOwnedProject(userId, projectId, {
      templateId,
      brandKitId,
      editorState: { styleOverrides }
    });
  }
}

// ─── WORKFLOW B: AI ROUGH CUT STUDIO SERVICE ─────────────────────────────────

class RoughCutStudioService {
  constructor(options = {}) {
    this.roughCutProjects = new Map(); // In-memory cache keyed by projectId
    this.projectRepo = options.projectRepo;
    this.mediaTools = options.mediaTools;
  }

  /**
   * Creates a new rough-cut project, persisted in the project repository.
   */
  async createRoughCutProject(userId, { sourceMediaId, sourceDurationSec, title = 'Rough Cut Project' }) {
    if (!sourceDurationSec || sourceDurationSec <= 0) {
      throw new ValidationError('Valid sourceDurationSec > 0 is required.');
    }

    let id = crypto.randomUUID();
    let createdAt = new Date().toISOString();
    let updatedAt = createdAt;

    if (this.projectRepo && typeof this.projectRepo.createProject === 'function') {
      const repoProject = await this.projectRepo.createProject(userId, {
        title,
        language: 'auto',
        editorState: {
          workflowType: 'rough_cut',
          sourceMediaId,
          sourceDurationSec,
          status: 'analyzed',
          proposedCuts: []
        }
      });
      id = repoProject.id;
      createdAt = repoProject.createdAt || createdAt;
      updatedAt = repoProject.updatedAt || updatedAt;
    }

    const project = {
      id,
      workflowType: 'rough_cut',
      userId,
      title,
      sourceMediaId,
      sourceDurationSec,
      status: 'analyzed',
      proposedCuts: [],
      createdAt,
      updatedAt
    };
    this.roughCutProjects.set(id, project);
    return project;
  }

  /**
   * Retrieves an owned rough-cut project, resolving from repository if not in memory.
   */
  async getOwnedProject(userId, roughCutId) {
    let project = this.roughCutProjects.get(roughCutId);
    if (!project && this.projectRepo && typeof this.projectRepo.getOwnedProject === 'function') {
      const repoProject = await this.projectRepo.getOwnedProject(userId, roughCutId);
      if (repoProject) {
        const state = repoProject.editorState || {};
        project = {
          id: repoProject.id,
          workflowType: state.workflowType || 'rough_cut',
          userId: repoProject.userId || userId,
          title: repoProject.title,
          sourceMediaId: state.sourceMediaId || null,
          sourceDurationSec: state.sourceDurationSec || 0,
          status: state.status || 'analyzed',
          proposedCuts: state.proposedCuts || [],
          createdAt: repoProject.createdAt || new Date().toISOString(),
          updatedAt: repoProject.updatedAt || new Date().toISOString()
        };
        this.roughCutProjects.set(repoProject.id, project);
      }
    }

    if (!project) throw new NotFoundError('Rough cut project not found.');
    if (project.userId !== userId) throw new ForbiddenError('Cannot access another user rough cut project.');
    return project;
  }

  /**
   * Synchronous accessor for in-memory / preloaded projects (e.g. for synchronous format calls).
   */
  _getProjectSync(userId, roughCutId) {
    const project = this.roughCutProjects.get(roughCutId);
    if (!project) throw new NotFoundError('Rough cut project not found in active session.');
    if (project.userId !== userId) throw new ForbiddenError('Cannot access another user rough cut project.');
    return project;
  }

  /**
   * Generates candidate silence cuts based on silence threshold ranges.
   * Enforces strict validation: positive start, valid end, bounded by sourceDurationSec.
   * Cuts remain unaccepted by default until reviewed.
   */
  async detectSilenceCuts(userId, roughCutId, silenceRanges = []) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!Array.isArray(silenceRanges)) {
      throw new ValidationError('silenceRanges must be an array.');
    }

    const cuts = silenceRanges.map((range, index) => {
      const startSec = Number(range.startSec);
      const endSec = Number(range.endSec);

      if (Number.isNaN(startSec) || Number.isNaN(endSec)) {
        throw new ValidationError(`Cut range at index ${index} must have numeric startSec and endSec.`);
      }
      if (startSec < 0) {
        throw new ValidationError(`Cut startSec (${startSec}) cannot be negative.`);
      }
      if (endSec <= startSec) {
        throw new ValidationError(`Cut endSec (${endSec}) must be greater than startSec (${startSec}).`);
      }
      if (endSec > project.sourceDurationSec) {
        throw new ValidationError(`Cut endSec (${endSec}) cannot exceed sourceDurationSec (${project.sourceDurationSec}).`);
      }

      const durationSec = Math.round((endSec - startSec) * 1000) / 1000;
      return {
        cutId: `cut_${index + 1}_${crypto.randomUUID().slice(0, 6)}`,
        startSec: Math.round(startSec * 1000) / 1000,
        endSec: Math.round(endSec * 1000) / 1000,
        durationSec,
        reason: range.reason || 'silence_pause',
        accepted: false // Default to unaccepted (user must review & accept/reject)
      };
    });

    project.proposedCuts = cuts;
    project.updatedAt = new Date().toISOString();

    if (this.projectRepo && typeof this.projectRepo.updateOwnedProject === 'function') {
      await this.projectRepo.updateOwnedProject(userId, project.id, {
        editorState: {
          workflowType: 'rough_cut',
          sourceMediaId: project.sourceMediaId,
          sourceDurationSec: project.sourceDurationSec,
          status: 'analyzed',
          proposedCuts: project.proposedCuts
        }
      });
    }

    return project;
  }

  /**
   * Performs real media silence analysis using FFmpeg silencedetect.
   * Runs non-destructively against the media input and generates proposed cuts.
   */
  async analyzeMediaSilence(userId, roughCutId, mediaInput, options = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!this.mediaTools || typeof this.mediaTools.detectSilence !== 'function') {
      throw new ValidationError('FFmpeg media pipeline is not configured for rough-cut silence detection.');
    }

    const detected = await this.mediaTools.detectSilence(mediaInput, {
      ...options,
      sourceDurationSec: project.sourceDurationSec
    });

    return this.detectSilenceCuts(userId, roughCutId, detected);
  }

  /**
   * Allows user to accept or reject an individual cut.
   * Persists decision in project repository.
   */
  async reviewCut(userId, roughCutId, cutId, { accepted }) {
    if (typeof accepted !== 'boolean') {
      throw new ValidationError('Decision "accepted" must be a boolean.');
    }
    const project = await this.getOwnedProject(userId, roughCutId);
    const cut = project.proposedCuts.find(c => c.cutId === cutId);
    if (!cut) throw new NotFoundError(`Cut "${cutId}" not found in rough cut project.`);

    cut.accepted = accepted;
    cut.reviewedAt = new Date().toISOString();
    project.updatedAt = new Date().toISOString();

    if (this.projectRepo && typeof this.projectRepo.updateOwnedProject === 'function') {
      await this.projectRepo.updateOwnedProject(userId, project.id, {
        editorState: {
          workflowType: 'rough_cut',
          sourceMediaId: project.sourceMediaId,
          sourceDurationSec: project.sourceDurationSec,
          status: 'reviewed',
          proposedCuts: project.proposedCuts
        }
      });
    }

    return {
      cutId,
      accepted: cut.accepted,
      cut,
      editedDurationSec: this.calculateEditedDuration(project)
    };
  }

  /**
   * Calculates the resulting video duration using interval union merge.
   * Prevents double-counting overlapping or duplicate cut ranges.
   */
  calculateEditedDuration(project) {
    const acceptedCuts = (project.proposedCuts || [])
      .filter(c => c.accepted)
      .map(c => ({
        start: Math.max(0, Number(c.startSec) || 0),
        end: Math.min(project.sourceDurationSec, Number(c.endSec) || 0)
      }))
      .filter(c => c.end > c.start)
      .sort((a, b) => a.start - b.start);

    if (acceptedCuts.length === 0) {
      return project.sourceDurationSec;
    }

    // Standard interval union algorithm
    const merged = [];
    let current = { start: acceptedCuts[0].start, end: acceptedCuts[0].end };

    for (let i = 1; i < acceptedCuts.length; i++) {
      const next = acceptedCuts[i];
      if (next.start <= current.end) {
        current.end = Math.max(current.end, next.end);
      } else {
        merged.push(current);
        current = { start: next.start, end: next.end };
      }
    }
    merged.push(current);

    const totalCutSec = merged.reduce((sum, int) => sum + (int.end - int.start), 0);
    const editedDuration = Math.max(0, project.sourceDurationSec - totalCutSec);
    return Math.round(editedDuration * 1000) / 1000;
  }

  /**
   * Generates a non-destructive CMX 3600 / EDL structure representing the accepted cuts.
   */
  generateEdl(userId, roughCutId) {
    const project = this.roughCutProjects.get(roughCutId) || this._getProjectSync(userId, roughCutId);
    const acceptedCuts = (project.proposedCuts || []).filter(c => c.accepted);

    return {
      edlType: 'CMX_3600_EDL',
      roughCutId: project.id,
      title: project.title,
      sourceDurationSec: project.sourceDurationSec,
      editedDurationSec: this.calculateEditedDuration(project),
      totalCuts: project.proposedCuts.length,
      appliedCutsCount: acceptedCuts.length,
      cuts: acceptedCuts.map((c, i) => ({
        eventNumber: i + 1,
        cutId: c.cutId,
        sourceIn: c.startSec,
        sourceOut: c.endSec,
        cutDuration: c.durationSec,
        transition: 'CUT',
        reason: c.reason
      }))
    };
  }

  /**
   * Explicit user action: Creates a NEW Caption Studio project from the edited result.
   * Does NOT alter or merge the rough cut project.
   */
  async promoteToCaptionStudioProject(userId, roughCutId, { newTitle } = {}) {
    const roughProject = await this.getOwnedProject(userId, roughCutId);
    if (!this.projectRepo) {
      throw new Error('Project repository is required for promotion.');
    }

    const title = newTitle || `${roughProject.title} (Captions)`;
    const editedDurationSec = this.calculateEditedDuration(roughProject);

    // Creates an entirely distinct project in project repository
    const captionProject = await this.projectRepo.createProject(userId, {
      title,
      language: 'auto',
      editorState: {
        originRoughCutId: roughProject.id,
        durationSec: editedDurationSec,
        isRoughCutPromotion: true
      }
    });

    return {
      promoted: true,
      captionProject,
      sourceRoughCutId: roughProject.id
    };
  }
}

// ─── WORKFLOW C: NLE BRIDGE SERVICE ──────────────────────────────────────────

class NleBridgeService {
  /**
   * Formats caption cues into standard NLE caption interchange formats (SRT, VTT, FCPXML, Premiere Marker CSV).
   * Note: These are standard text interchange files, NOT proprietary desktop plugins.
   */
  static exportCaptions(format, captions = [], options = {}) {
    const norm = (format || '').toLowerCase().trim();

    if (norm === 'cmx3600' || norm === 'cmx3600_edl' || norm === 'edl') {
      throw new ValidationError('CMX 3600 EDL is an edit decision format for rough cuts, not a caption format. Use NleBridgeService.exportEdl() instead.');
    }

    switch (norm) {
      case 'fcpxml':
      case 'fcp_xml':
        return NleBridgeService.toFcpxml(captions, options);

      case 'premiere_csv':
      case 'premiere_marker_csv':
      case 'premiere_markers':
        return NleBridgeService.toPremiereMarkerCsv(captions, options);

      case 'srt':
        return NleBridgeService.toSrt(captions);

      case 'vtt':
        return NleBridgeService.toVtt(captions);

      default:
        throw new ValidationError(`Unsupported caption export format "${format}". Supported: fcpxml, premiere_marker_csv, srt, vtt.`);
    }
  }

  /**
   * Backward-compatible alias for formatCaptions.
   * If format is cmx3600, delegates to exportEdl for backwards compatibility.
   */
  static formatCaptions(format, data = [], options = {}) {
    const norm = (format || '').toLowerCase().trim();
    if (norm === 'cmx3600' || norm === 'cmx3600_edl' || norm === 'edl') {
      return NleBridgeService.exportEdl(data, options);
    }
    return NleBridgeService.exportCaptions(format, data, options);
  }

  /**
   * Generates CMX 3600 EDL representing timeline cut decisions.
   */
  static exportEdl(cuts = [], options = {}) {
    return NleBridgeService.toCmx3600Edl(cuts, options);
  }

  static toSrt(captions) {
    const formatTime = (sec) => {
      const s = Math.max(0, Number(sec) || 0);
      const hrs = Math.floor(s / 3600).toString().padStart(2, '0');
      const mins = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
      const secs = Math.floor(s % 60).toString().padStart(2, '0');
      const ms = Math.floor((s % 1) * 1000).toString().padStart(3, '0');
      return `${hrs}:${mins}:${secs},${ms}`;
    };

    return captions.map((c, i) => {
      const text = c.text || c.content || '';
      return `${i + 1}\n${formatTime(c.startSec || c.start)} --> ${formatTime(c.endSec || c.end)}\n${text}\n`;
    }).join('\n');
  }

  static toVtt(captions) {
    const formatTime = (sec) => {
      const s = Math.max(0, Number(sec) || 0);
      const hrs = Math.floor(s / 3600).toString().padStart(2, '0');
      const mins = Math.floor((s % 3600) / 60).toString().padStart(2, '0');
      const secs = Math.floor(s % 60).toString().padStart(2, '0');
      const ms = Math.floor((s % 1) * 1000).toString().padStart(3, '0');
      return `${hrs}:${mins}:${secs}.${ms}`;
    };

    const cues = captions.map((c, i) => {
      const text = c.text || c.content || '';
      return `${i + 1}\n${formatTime(c.startSec || c.start)} --> ${formatTime(c.endSec || c.end)}\n${text}`;
    }).join('\n\n');

    return `WEBVTT\n\n${cues}\n`;
  }

  /**
   * Generates a Premiere Pro Marker CSV.
   * NOTE: This produces timeline comment markers (CSV), NOT native closed caption tracks.
   */
  static toPremiereMarkerCsv(captions) {
    const header = 'Marker Name,Description,In,Out,Duration,Marker Type';
    const rows = captions.map((c, i) => {
      const inSec = (Number(c.startSec || c.start) || 0).toFixed(3);
      const outSec = (Number(c.endSec || c.end) || 0).toFixed(3);
      const dur = (outSec - inSec).toFixed(3);
      const text = (c.text || c.content || '').replace(/"/g, '""');
      return `"Caption ${i + 1}","${text}",${inSec},${outSec},${dur},Comment`;
    });
    return [header, ...rows].join('\n');
  }

  static toFcpxml(captions, options = {}) {
    const fps = options.fps || 30;
    const title = (options.title || 'Gana Captions Subtitles').replace(/[<>&'"]/g, '');

    const cuesXml = captions.map((c, i) => {
      const startFrames = Math.round((Number(c.startSec || c.start) || 0) * fps);
      const durationFrames = Math.max(1, Math.round(((Number(c.endSec || c.end) || 0) - (Number(c.startSec || c.start) || 0)) * fps));
      const text = (c.text || c.content || '').replace(/[<>&'"]/g, '');
      return `      <title name="Caption ${i + 1}" offset="${startFrames}/${fps}s" duration="${durationFrames}/${fps}s" start="0s">\n` +
             `        <text>${text}</text>\n` +
             `      </title>`;
    }).join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>\n` +
           `<!DOCTYPE fcpxml>\n` +
           `<fcpxml version="1.9">\n` +
           `  <resources>\n` +
           `    <format id="r1" name="FFVideoFormat1080p${fps}" frameDuration="1/${fps}s" width="1920" height="1080"/>\n` +
           `  </resources>\n` +
           `  <library>\n` +
           `    <event name="${title}">\n` +
           `      <project name="${title}">\n` +
           `        <sequence format="r1">\n` +
           `          <spine>\n` +
           `${cuesXml}\n` +
           `          </spine>\n` +
           `        </sequence>\n` +
           `      </project>\n` +
           `    </event>\n` +
           `  </library>\n` +
           `</fcpxml>\n`;
  }

  static toCmx3600Edl(events = [], options = {}) {
    const title = (options.title || 'GANA_CUTS').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
    const fps = options.fps || 30;

    const toTimecode = (sec) => {
      const totalFrames = Math.round((Number(sec) || 0) * fps);
      const ff = (totalFrames % fps).toString().padStart(2, '0');
      const totalSec = Math.floor(totalFrames / fps);
      const ss = (totalSec % 60).toString().padStart(2, '0');
      const mm = (Math.floor(totalSec / 60) % 60).toString().padStart(2, '0');
      const hh = Math.floor(totalSec / 3600).toString().padStart(2, '0');
      return `${hh}:${mm}:${ss}:${ff}`;
    };

    const lines = [`TITLE: ${title}`, 'FCM: NON-DROP FRAME', ''];

    events.forEach((item, idx) => {
      const eventNum = (idx + 1).toString().padStart(3, '0');
      const inTc = toTimecode(item.startSec || item.start || item.sourceIn || 0);
      const outTc = toTimecode(item.endSec || item.end || item.sourceOut || 0);
      const comment = item.text || item.reason || item.cutId || '';
      lines.push(`${eventNum}  AX       V     C        ${inTc} ${outTc} ${inTc} ${outTc}`);
      lines.push(`* FROM CLIP NAME: ${options.clipName || 'SOURCE'}`);
      if (comment) lines.push(`* COMMENT: ${comment}`);
      lines.push('');
    });

    return lines.join('\n');
  }
}

module.exports = {
  CaptionStudioService,
  RoughCutStudioService,
  NleBridgeService
};
