/**
 * Gana Captions Studio — Three Independent Core Workflows
 *
 * Demonstrates and enforces strict architectural separation between:
 *   1. Workflow A: Caption Studio (Caption editing, styling, multilingual, export; preserves source duration)
 *   2. Workflow B: AI Rough Cut Studio (Independent workspace, silence/filler cut decisions, EDL generation, accept/reject)
 *   3. Workflow C: NLE Bridge (File exchange for external NLEs: FCPXML, Premiere Markers CSV, SRT, VTT; does not own rough-cut decisions)
 *
 * ISOLATION GUARANTEE:
 *   - Operations in Workflow A never mutate Workflow B.
 *   - Operations in Workflow B never mutate Workflow A.
 *   - Regular Caption Studio projects cannot be treated as Rough Cut projects.
 *   - Workflow C is purely a read-only caption interchange bridge.
 *   - Promoting a rough cut to a caption project requires an explicit user action that generates
 *     a NEW, distinct project rather than silently merging.
 */

'use strict';

const crypto = require('crypto');
const { ValidationError, NotFoundError, ForbiddenError, AppError } = require('../errors/app-errors');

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
    await this.projectRepo.getOwnedProject(userId, projectId);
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
    this.roughCutProjects = new Map(); // Session cache keyed by projectId
    this.projectRepo = options.projectRepo;
    this.mediaTools = options.mediaTools;
    this.storage = options.storage || null;
  }

  _hydrateProjectFromRepoRow(repoProject, fallbackUserId) {
    let rawState = repoProject.editorState ?? repoProject.editor_state_json ?? {};
    if (typeof rawState === 'string') {
      try {
        rawState = JSON.parse(rawState);
      } catch (_) {
        rawState = {};
      }
    }

    // Strict workflow boundary: regular Caption Studio projects must never be silently interpreted as Rough Cut projects.
    if (!rawState || rawState.workflowType !== 'rough_cut') {
      throw new ValidationError('Requested project is not a Rough Cut Studio project (workflowType must be "rough_cut").');
    }

    const ownerId = repoProject.userId ?? repoProject.user_id ?? fallbackUserId;
    if (ownerId !== fallbackUserId) {
      throw new ForbiddenError('Cannot access another user rough cut project.');
    }

    return {
      id: repoProject.id,
      workflowType: 'rough_cut',
      userId: ownerId,
      title: repoProject.title,
      sourceMediaId: rawState.sourceMediaId || null,
      sourceDurationSec: Number(rawState.sourceDurationSec) || 0,
      status: rawState.status || 'analyzed',
      proposedCuts: Array.isArray(rawState.proposedCuts) ? rawState.proposedCuts : [],
      createdAt: repoProject.createdAt ?? repoProject.created_at ?? new Date().toISOString(),
      updatedAt: repoProject.updatedAt ?? repoProject.updated_at ?? new Date().toISOString()
    };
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
          sourceMediaId: sourceMediaId || null,
          sourceDurationSec,
          status: 'analyzed',
          proposedCuts: []
        }
      });
      id = repoProject.id;
      createdAt = repoProject.createdAt || repoProject.created_at || createdAt;
      updatedAt = repoProject.updatedAt || repoProject.updated_at || updatedAt;
    }

    const project = {
      id,
      workflowType: 'rough_cut',
      userId,
      title,
      sourceMediaId: sourceMediaId || null,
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
   * Retrieves an owned rough-cut project from repository or session cache.
   * Verifies user ownership and strictly enforces workflowType === 'rough_cut'.
   */
  async getOwnedProject(userId, roughCutId) {
    if (this.projectRepo && typeof this.projectRepo.getOwnedProject === 'function') {
      const repoProject = await this.projectRepo.getOwnedProject(userId, roughCutId);
      const hydrated = this._hydrateProjectFromRepoRow(repoProject, userId);
      this.roughCutProjects.set(hydrated.id, hydrated);
      return hydrated;
    }

    const cached = this.roughCutProjects.get(roughCutId);
    if (!cached) throw new NotFoundError('Rough cut project not found.');
    if (cached.userId !== userId) throw new ForbiddenError('Cannot access another user rough cut project.');
    if (cached.workflowType !== 'rough_cut') {
      throw new ValidationError('Requested project is not a Rough Cut Studio project.');
    }
    return cached;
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
    this.roughCutProjects.set(project.id, project);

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
   * Performs real FFmpeg silence analysis exclusively against an owned project media asset
   * (or an internal Buffer in direct unit tests).
   * Arbitrary filesystem paths, remote URLs, and raw client-supplied object keys are strictly rejected.
   */
  async analyzeMediaSilence(userId, roughCutId, sourceSpec, options = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!this.mediaTools || typeof this.mediaTools.detectSilence !== 'function') {
      throw new ValidationError('FFmpeg media pipeline is not configured for rough-cut silence detection.');
    }

    // Strictly reject arbitrary strings, file paths, remote URLs, or forged object keys
    if (
      typeof sourceSpec === 'string' ||
      (sourceSpec && (sourceSpec.filePath || sourceSpec.url || sourceSpec.mediaUrl || sourceSpec.objectKey))
    ) {
      throw new ValidationError('Arbitrary file paths, remote URLs, and raw object keys are forbidden. Provide an owned assetId.');
    }

    let resolvedMediaInput;
    let resolvedStorage = null;

    if (Buffer.isBuffer(sourceSpec)) {
      // Direct Buffer path reserved strictly for internal unit/media-pipeline invocations
      resolvedMediaInput = sourceSpec;
    } else {
      const assetId = (sourceSpec && sourceSpec.assetId) || project.sourceMediaId;
      if (!assetId || typeof assetId !== 'string') {
        throw new ValidationError('An owned media assetId is required for rough-cut silence analysis.');
      }
      if (!this.projectRepo || typeof this.projectRepo.getOwnedMediaAsset !== 'function') {
        throw new ValidationError('Project repository is required to verify media asset ownership.');
      }

      const asset = await this.projectRepo.getOwnedMediaAsset(userId, assetId);
      const storageProvider = asset.storageProvider ?? asset.storage_provider ?? 'local';

      if (storageProvider === 'supabase') {
        throw new AppError('Supabase Storage is restricted to database metadata and cannot store or serve source videos.', {
          code: 'SUPABASE_VIDEO_STORAGE_BLOCKED',
          statusCode: 400,
          expose: true
        });
      }

      if (storageProvider === 'byos' || ['google-drive', 'onedrive', 'dropbox'].includes(storageProvider)) {
        throw new AppError(
          `Source media resides in BYOS provider "${storageProvider}", whose server OAuth authorization is currently deferred. Analyze media locally in the browser or enable authorized storage.`,
          {
            code: 'BYOS_SOURCE_UNAVAILABLE',
            statusCode: 501,
            expose: true
          }
        );
      }

      if (storageProvider === 'local' || !this.storage) {
        throw new AppError(
          'Source media is stored local-first on your device or server archive storage is disabled. Use local browser silence analysis.',
          {
            code: 'LOCAL_FIRST_SOURCE_UNAVAILABLE_ON_SERVER',
            statusCode: 400,
            expose: true
          }
        );
      }

      const objectKey = asset.r2ObjectKey ?? asset.r2_object_key;
      const bucket = asset.r2Bucket ?? asset.r2_bucket;
      if (!objectKey) {
        throw new ValidationError('Owned media asset does not have a valid storage key.');
      }

      resolvedMediaInput = { objectKey, bucket };
      resolvedStorage = this.storage;
    }

    const detected = await this.mediaTools.detectSilence(resolvedMediaInput, {
      ...options,
      storage: resolvedStorage,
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
    this.roughCutProjects.set(project.id, project);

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
   * Asynchronously generates a non-destructive CMX 3600 EDL structure
   * strictly from accepted Rough Cut decisions loaded from the repository.
   */
  async generateEdl(userId, roughCutId) {
    const project = await this.getOwnedProject(userId, roughCutId);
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
      })),
      cmx3600Text: NleBridgeService.exportEdl(acceptedCuts, { title: project.title })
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

    const captionProject = await this.projectRepo.createProject(userId, {
      title,
      language: 'auto',
      editorState: {
        workflowType: 'caption_studio',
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
   * Strictly rejects CMX 3600 EDL so caption cues cannot enter rough-cut EDL formatters.
   * NOTE: These are standard text interchange files, NOT proprietary desktop plugins.
   */
  static exportCaptions(format, captions = [], options = {}) {
    if (!Array.isArray(captions)) {
      throw new ValidationError('captions must be an array.');
    }
    const norm = (format || '').toLowerCase().trim();

    if (norm === 'cmx3600' || norm === 'cmx3600_edl' || norm === 'edl') {
      throw new ValidationError('CMX 3600 EDL is an edit decision format for rough cuts, not a caption format. Use Rough Cut Studio EDL export instead.');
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
   * Strict alias for caption export only (never routes to CMX 3600 EDL).
   */
  static formatCaptions(format, captions = [], options = {}) {
    return NleBridgeService.exportCaptions(format, captions, options);
  }

  /**
   * Generates CMX 3600 EDL strictly representing accepted Rough Cut edit decisions.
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
   * NOTE: Produces timeline Comment Markers (CSV), NOT native closed caption tracks.
   */
  static toPremiereMarkerCsv(captions) {
    const header = 'Marker Name,Description,In,Out,Duration,Marker Type';
    const rows = captions.map((c, i) => {
      const inSec = (Number(c.startSec || c.start) || 0).toFixed(3);
      const outSec = (Number(c.endSec || c.end) || 0).toFixed(3);
      const dur = (outSec - inSec).toFixed(3);
      const text = (c.text || c.content || '').replace(/"/g, '""');
      return `"Marker Comment ${i + 1}","${text}",${inSec},${outSec},${dur},Comment`;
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
      const comment = item.reason || item.cutId || 'ROUGH_CUT';
      lines.push(`${eventNum}  AX       V     C        ${inTc} ${outTc} ${inTc} ${outTc}`);
      lines.push(`* FROM CLIP NAME: ${options.clipName || 'SOURCE'}`);
      lines.push(`* COMMENT: ${comment}`);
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
