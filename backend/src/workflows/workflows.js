/**
 * Gana Captions Studio — Three Independent Core Workflows
 *
 * Demonstrates and enforces strict architectural separation between:
 *   1. Workflow A: Caption Studio (Caption editing, styling, multilingual, export; preserves source duration)
 *   2. Workflow B: AI Rough Cut Studio (Independent workspace, silence/filler cut decisions, EDL generation, accept/reject)
 *   3. Workflow C: NLE Bridge (File exchange for external NLEs: FCPXML, CMX3600 EDL, Premiere CSV, SRT, VTT; does not own rough-cut decisions)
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
    this.roughCutProjects = new Map(); // Keyed by projectId
    this.projectRepo = options.projectRepo;
  }

  /**
   * Analyzes audio/video timeline non-destructively to identify silence, pauses,
   * or filler words and creates proposed cut segments.
   */
  async createRoughCutProject(userId, { sourceMediaId, sourceDurationSec, title = 'Rough Cut Project' }) {
    if (!sourceDurationSec || sourceDurationSec <= 0) {
      throw new ValidationError('Valid sourceDurationSec > 0 is required.');
    }
    const id = crypto.randomUUID();
    const project = {
      id,
      workflowType: 'rough_cut',
      userId,
      title,
      sourceMediaId,
      sourceDurationSec,
      status: 'analyzed',
      proposedCuts: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.roughCutProjects.set(id, project);
    return project;
  }

  /**
   * Generates candidate silence cuts based on silence threshold ranges.
   */
  async detectSilenceCuts(userId, roughCutId, silenceRanges = []) {
    const project = this.getOwnedProject(userId, roughCutId);
    const cuts = silenceRanges.map((range, index) => ({
      cutId: `cut_${index + 1}_${crypto.randomUUID().slice(0, 6)}`,
      startSec: Math.max(0, Number(range.startSec) || 0),
      endSec: Math.min(project.sourceDurationSec, Number(range.endSec) || 0),
      durationSec: Math.max(0, (Number(range.endSec) || 0) - (Number(range.startSec) || 0)),
      reason: range.reason || 'silence_pause',
      accepted: false // Default to unaccepted (user must review & accept/reject)
    }));

    project.proposedCuts = cuts;
    project.updatedAt = new Date().toISOString();
    return project;
  }

  /**
   * Allows user to accept or reject an individual cut.
   */
  async reviewCut(userId, roughCutId, cutId, { accepted }) {
    if (typeof accepted !== 'boolean') {
      throw new ValidationError('Decision "accepted" must be a boolean.');
    }
    const project = this.getOwnedProject(userId, roughCutId);
    const cut = project.proposedCuts.find(c => c.cutId === cutId);
    if (!cut) throw new NotFoundError(`Cut "${cutId}" not found in rough cut project.`);

    cut.accepted = accepted;
    cut.reviewedAt = new Date().toISOString();
    project.updatedAt = new Date().toISOString();

    return {
      cutId,
      accepted: cut.accepted,
      cut,
      editedDurationSec: this.calculateEditedDuration(project)
    };
  }

  /**
   * Calculates the resulting video duration if all currently accepted cuts are applied.
   */
  calculateEditedDuration(project) {
    const totalCutSec = project.proposedCuts
      .filter(c => c.accepted)
      .reduce((sum, c) => sum + c.durationSec, 0);
    return Math.max(0, project.sourceDurationSec - totalCutSec);
  }

  /**
   * Generates a non-destructive CMX 3600 / EDL structure representing the accepted cuts.
   */
  generateEdl(userId, roughCutId) {
    const project = this.getOwnedProject(userId, roughCutId);
    const acceptedCuts = project.proposedCuts.filter(c => c.accepted);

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
    const roughProject = this.getOwnedProject(userId, roughCutId);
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

  getOwnedProject(userId, roughCutId) {
    const project = this.roughCutProjects.get(roughCutId);
    if (!project) throw new NotFoundError('Rough cut project not found.');
    if (project.userId !== userId) throw new ForbiddenError('Cannot access another user rough cut project.');
    return project;
  }
}

// ─── WORKFLOW C: NLE BRIDGE SERVICE ──────────────────────────────────────────

class NleBridgeService {
  /**
   * Formats caption cues into standard NLE exchange formats.
   * NOTE: These are standard interchange files (FCPXML, EDL, CSV, SRT, VTT),
   * NOT proprietary live desktop plugins.
   */
  static formatCaptions(format, captions = [], options = {}) {
    const norm = (format || '').toLowerCase().trim();

    switch (norm) {
      case 'fcpxml':
      case 'fcp_xml':
        return NleBridgeService.toFcpxml(captions, options);

      case 'cmx3600':
      case 'cmx3600_edl':
      case 'edl':
        return NleBridgeService.toCmx3600Edl(captions, options);

      case 'premiere_csv':
      case 'premiere_markers':
        return NleBridgeService.toPremiereMarkerCsv(captions, options);

      case 'srt':
        return NleBridgeService.toSrt(captions);

      case 'vtt':
        return NleBridgeService.toVtt(captions);

      default:
        throw new ValidationError(`Unsupported NLE export format "${format}". Supported: fcpxml, cmx3600_edl, premiere_csv, srt, vtt.`);
    }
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

  static toCmx3600Edl(captions, options = {}) {
    const title = (options.title || 'GANA_CAPTIONS').replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 32);
    const fps = 30;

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

    captions.forEach((c, idx) => {
      const eventNum = (idx + 1).toString().padStart(3, '0');
      const inTc = toTimecode(c.startSec || c.start || 0);
      const outTc = toTimecode(c.endSec || c.end || 0);
      const text = c.text || c.content || '';
      lines.push(`${eventNum}  AX       V     C        ${inTc} ${outTc} ${inTc} ${outTc}`);
      lines.push(`* FROM CLIP NAME: SUBTITLE`);
      lines.push(`* COMMENT: ${text}`);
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
