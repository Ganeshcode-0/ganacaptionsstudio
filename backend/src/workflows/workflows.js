/**
 * Gana Captions Studio — Three Independent Core Workflows
 *
 * Enforces strict architectural separation between:
 *   1. Workflow A: Caption Studio (Caption editing, styling, multilingual, export; preserves source duration)
 *   2. Workflow B: AI Rough Cut Studio (Transcript-aware Rough Cut Intelligence: repeated takes, semantic
 *      duplicates, false starts, fillers, pauses, best takes, topic/scenes, undo/redo, real MP4 rendering)
 *   3. Workflow C: NLE Bridge (Standard file interchange: FCPXML, Premiere Markers CSV, SRT, VTT; OTIO timeline)
 */

'use strict';

const crypto = require('crypto');
const { ValidationError, NotFoundError, ForbiddenError, AppError } = require('../errors/app-errors');
const { analyzeRoughCutIntelligence, analyzeRoughCutIntelligenceHybrid } = require('../roughcut/roughcut-engine');
const {
  REVIEW_STATUSES,
  computeKeepRanges,
  checkCutBoundaryQuality,
  remapCaptionsToEditedTimeline,
  getEffectiveCutRange
} = require('../roughcut/suggestion-schema');
const {
  TranscriptPipeline,
  renameSpeakerInTranscript,
  reassignSentenceSpeaker,
  excludeUncertainSpeakerBoundaries
} = require('../roughcut/transcript-pipeline');
const { parseScriptDocument, alignScriptToTranscript } = require('../roughcut/script-matcher');
const {
  createTimelineDocument,
  registerMediaAssetInDocument,
  syncBaseTracksFromKeepRanges,
  applyTimelineOperation,
  computeTimelineDuration,
  buildCompositingPlan
} = require('../roughcut/timeline-document');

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
    this.roughCutProjects = new Map();
    this.projectRepo = options.projectRepo;
    this.mediaTools = options.mediaTools;
    this.storage = options.storage || null;
    this.modelRegistry = options.modelRegistry || null;
    this.sidecarClient = options.sidecarClient || null;
    this.transcriptPipeline = options.transcriptPipeline || new TranscriptPipeline({
      providerRegistry: options.providerRegistry || null,
      modelRegistry: this.modelRegistry,
      sidecarClient: this.sidecarClient
    });
  }

  _buildStateSnapshot(project) {
    return {
      workflowType: 'rough_cut',
      sourceMediaId: project.sourceMediaId,
      sourceDurationSec: project.sourceDurationSec,
      status: project.status,
      proposedCuts: project.proposedCuts,
      transcript: project.transcript || null,
      suggestions: project.suggestions || [],
      categoryCounts: project.categoryCounts || {},
      attachedScript: project.attachedScript || null,
      scriptMatch: project.scriptMatch || null,
      manualScriptOverrides: project.manualScriptOverrides || {},
      timelineDocument: project.timelineDocument || null,
      undoStack: project.undoStack || [],
      redoStack: project.redoStack || [],
      lastRenderMeta: project.lastRenderMeta || null
    };
  }

  _ensureTimelineDocument(project) {
    if (!project.timelineDocument || !Array.isArray(project.timelineDocument.tracks)) {
      project.timelineDocument = createTimelineDocument({
        sourceDurationSec: project.sourceDurationSec,
        primaryAssetId: project.sourceMediaId || 'primary_source'
      });
    }
    return project.timelineDocument;
  }

  _syncTimelineWithSuggestions(project) {
    const doc = this._ensureTimelineDocument(project);
    const keepRanges = computeKeepRanges(project.sourceDurationSec, [
      ...(project.suggestions || []),
      ...(project.proposedCuts || [])
        .filter(c => c.accepted)
        .map(c => ({ suggestedAction: 'cut', reviewStatus: 'accepted', sourceStartSec: c.startSec, sourceEndSec: c.endSec }))
    ]);
    syncBaseTracksFromKeepRanges(doc, keepRanges, { primaryAssetId: doc.primaryAssetId || project.sourceMediaId || 'primary_source' });
    return keepRanges;
  }

  async _persistProject(userId, project) {
    project.updatedAt = new Date().toISOString();
    this.roughCutProjects.set(project.id, project);
    if (this.projectRepo && typeof this.projectRepo.updateOwnedProject === 'function') {
      await this.projectRepo.updateOwnedProject(userId, project.id, {
        editorState: this._buildStateSnapshot(project)
      });
    }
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

    if (!rawState || rawState.workflowType !== 'rough_cut') {
      throw new ValidationError('Requested project is not a Rough Cut Studio project (workflowType must be "rough_cut").');
    }

    const ownerId = repoProject.userId ?? repoProject.user_id ?? fallbackUserId;
    if (ownerId !== fallbackUserId) {
      throw new ForbiddenError('Cannot access another user rough cut project.');
    }

    const timelineDocument = (rawState.timelineDocument && Array.isArray(rawState.timelineDocument.tracks))
      ? rawState.timelineDocument
      : createTimelineDocument({
        sourceDurationSec: Number(rawState.sourceDurationSec) || 0,
        primaryAssetId: rawState.sourceMediaId || 'primary_source'
      });

    return {
      id: repoProject.id,
      workflowType: 'rough_cut',
      userId: ownerId,
      title: repoProject.title,
      sourceMediaId: rawState.sourceMediaId || null,
      sourceDurationSec: Number(rawState.sourceDurationSec) || 0,
      status: rawState.status || 'analyzed',
      proposedCuts: Array.isArray(rawState.proposedCuts) ? rawState.proposedCuts : [],
      transcript: rawState.transcript || null,
      suggestions: Array.isArray(rawState.suggestions) ? rawState.suggestions : [],
      categoryCounts: rawState.categoryCounts || {},
      attachedScript: rawState.attachedScript || null,
      scriptMatch: rawState.scriptMatch || null,
      manualScriptOverrides: rawState.manualScriptOverrides || {},
      timelineDocument,
      undoStack: Array.isArray(rawState.undoStack) ? rawState.undoStack : [],
      redoStack: Array.isArray(rawState.redoStack) ? rawState.redoStack : [],
      lastRenderMeta: rawState.lastRenderMeta || null,
      createdAt: repoProject.createdAt ?? repoProject.created_at ?? new Date().toISOString(),
      updatedAt: repoProject.updatedAt ?? repoProject.updated_at ?? new Date().toISOString()
    };
  }

  /**
   * Creates a new rough-cut project, persisted in the project repository.
   */
  async createRoughCutProject(userId, { sourceMediaId, sourceDurationSec, title = 'Rough Cut Project', primaryAssetMeta = null }) {
    if (!sourceDurationSec || sourceDurationSec <= 0) {
      throw new ValidationError('Valid sourceDurationSec > 0 is required.');
    }

    let id = crypto.randomUUID();
    let createdAt = new Date().toISOString();
    let updatedAt = createdAt;
    const primaryAssetId = sourceMediaId || 'primary_source';
    const timelineDocument = createTimelineDocument({
      sourceDurationSec,
      primaryAssetId,
      primaryAssetMeta
    });

    const initialState = {
      workflowType: 'rough_cut',
      sourceMediaId: sourceMediaId || null,
      sourceDurationSec,
      status: 'analyzed',
      proposedCuts: [],
      transcript: null,
      suggestions: [],
      categoryCounts: {},
      attachedScript: null,
      scriptMatch: null,
      manualScriptOverrides: {},
      timelineDocument,
      undoStack: [],
      redoStack: [],
      lastRenderMeta: null
    };

    if (this.projectRepo && typeof this.projectRepo.createProject === 'function') {
      const repoProject = await this.projectRepo.createProject(userId, {
        title,
        language: 'auto',
        editorState: initialState
      });
      id = repoProject.id;
      createdAt = repoProject.createdAt || repoProject.created_at || createdAt;
      updatedAt = repoProject.updatedAt || repoProject.updated_at || updatedAt;
    }

    const project = {
      id,
      userId,
      title,
      ...initialState,
      createdAt,
      updatedAt
    };
    this.roughCutProjects.set(id, project);
    return project;
  }

  /**
   * Retrieves an owned rough-cut project from repository or session cache.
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
   * Resolves an owned media asset into a safe storage input descriptor.
   * Strictly rejects arbitrary filesystem paths, remote URLs, or forged object keys.
   */
  async _resolveOwnedMediaSpec(userId, project, sourceSpec) {
    if (
      typeof sourceSpec === 'string' ||
      (sourceSpec && (sourceSpec.filePath || sourceSpec.url || sourceSpec.mediaUrl || sourceSpec.objectKey))
    ) {
      throw new ValidationError('Arbitrary file paths, remote URLs, and raw object keys are forbidden. Provide an owned assetId.');
    }

    if (Buffer.isBuffer(sourceSpec)) {
      return { mediaInput: sourceSpec, storage: null };
    }

    const assetId = (sourceSpec && sourceSpec.assetId) || project.sourceMediaId;
    if (!assetId || typeof assetId !== 'string') {
      throw new ValidationError('An owned media assetId is required.');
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
        `Source media resides in BYOS provider "${storageProvider}", whose server OAuth authorization is currently deferred. Analyze or render locally in the browser.`,
        {
          code: 'BYOS_SOURCE_UNAVAILABLE',
          statusCode: 501,
          expose: true
        }
      );
    }

    if (storageProvider === 'local' || !this.storage) {
      throw new AppError(
        'Source media is stored local-first on your device or server archive storage is disabled.',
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

    return { mediaInput: { objectKey, bucket }, storage: this.storage, asset };
  }

  /**
   * Generates candidate silence cuts based on silence threshold ranges.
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
        accepted: false
      };
    });

    project.proposedCuts = cuts;
    await this._persistProject(userId, project);
    return project;
  }

  /**
   * Performs real FFmpeg silence analysis exclusively against an owned project media asset.
   */
  async analyzeMediaSilence(userId, roughCutId, sourceSpec, options = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!this.mediaTools || typeof this.mediaTools.detectSilence !== 'function') {
      throw new ValidationError('FFmpeg media pipeline is not configured for rough-cut silence detection.');
    }

    const resolved = await this._resolveOwnedMediaSpec(userId, project, sourceSpec);
    const detected = await this.mediaTools.detectSilence(resolved.mediaInput, {
      ...options,
      storage: resolved.storage,
      sourceDurationSec: project.sourceDurationSec
    });

    return this.detectSilenceCuts(userId, roughCutId, detected);
  }

  /**
   * Runs the full AI Rough Cut Intelligence pipeline (repeated takes, semantic repetitions,
   * false starts, fillers/stutters, speech-aware pauses, best takes, topic/scene markers).
   */
  async analyzeTranscriptIntelligence(userId, roughCutId, { assetId, sourceBuffer, transcript, silenceRanges = [], sceneChanges = [], audioMetrics = null, options = {} } = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    let resolvedTranscript = transcript || null;
    let resolvedSilence = Array.isArray(silenceRanges) ? [...silenceRanges] : [];
    let resolvedScenes = Array.isArray(sceneChanges) ? [...sceneChanges] : [];

    // If an assetId or internal sourceBuffer is given alongside FFmpeg without pre-supplied signals, inspect media cleanly
    if ((assetId || Buffer.isBuffer(sourceBuffer)) && this.mediaTools) {
      const resolved = await this._resolveOwnedMediaSpec(userId, project, Buffer.isBuffer(sourceBuffer) ? sourceBuffer : { assetId });

      if (resolvedSilence.length === 0 && typeof this.mediaTools.detectSilence === 'function') {
        resolvedSilence = await this.mediaTools.detectSilence(resolved.mediaInput, {
          ...(options.pause || {}),
          storage: resolved.storage,
          sourceDurationSec: project.sourceDurationSec
        });
      }
      if (resolvedScenes.length === 0 && options.detectVisualScenes && typeof this.mediaTools.detectSceneChanges === 'function') {
        resolvedScenes = await this.mediaTools.detectSceneChanges(resolved.mediaInput, {
          storage: resolved.storage
        });
      }
      if (!resolvedTranscript && options.transcribe && typeof this.mediaTools.extractAudio === 'function') {
        const extracted = await this.mediaTools.extractAudio(resolved.mediaInput, { storage: resolved.storage });
        resolvedTranscript = await this.transcriptPipeline.transcribeBuffer(extracted.audioBuffer, {
          mediaAssetId: assetId || project.sourceMediaId,
          provider: options.provider || 'whisper-cpp',
          language: options.language || 'auto',
          durationSec: project.sourceDurationSec
        });
      }
    }

    const analysis = await analyzeRoughCutIntelligenceHybrid({
      projectId: project.id,
      transcript: resolvedTranscript,
      silenceRanges: resolvedSilence,
      sceneChanges: resolvedScenes,
      audioMetrics,
      sourceDurationSec: project.sourceDurationSec,
      sidecarClient: this.sidecarClient,
      options
    });

    project.transcript = analysis.transcript;
    project.suggestions = analysis.suggestions;
    project.categoryCounts = analysis.categoryCounts;
    project.embeddingModelStatus = analysis.embeddingModelStatus || 'lexical_fallback';
    project.status = 'intelligence_analyzed';
    project.undoStack = [];
    project.redoStack = [];
    this._syncTimelineWithSuggestions(project);

    await this._persistProject(userId, project);
    return project;
  }

  /**
   * Attaches a planned script and aligns it against the project's time-aligned transcript.
   * Missing script sentences & unscripted speech are never automatically cut.
   */
  async attachAndMatchScript(userId, roughCutId, { scriptText, title, transcript, audioMetrics, manualOverrides } = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    const activeTranscript = transcript
      ? this._ensureTranscriptNormalized(transcript)
      : project.transcript;

    if (!activeTranscript) {
      throw new ValidationError('A time-aligned recording transcript is required before matching a script.');
    }

    const parsedScript = parseScriptDocument(scriptText, { title: title || `${project.title} Script` });
    const nextOverrides = { ...(project.manualScriptOverrides || {}), ...(manualOverrides || {}) };
    const alignment = alignScriptToTranscript({
      script: parsedScript,
      transcript: activeTranscript,
      audioMetrics,
      manualOverrides: nextOverrides
    });

    project.transcript = activeTranscript;
    project.attachedScript = alignment.script;
    project.scriptMatch = alignment;
    project.manualScriptOverrides = nextOverrides;

    // Emit topic_scene markers / incomplete script take cut suggestions only when timestamped in transcript
    const nonScriptSugs = (project.suggestions || []).filter(s => !s.metadata?.fromScriptMatch);
    const scriptCutSugs = alignment.matches
      .filter(m => m.status === 'incomplete_take' && m.sourceEndSec > m.sourceStartSec)
      .map(m => ({
        suggestionId: `sug_sm_${m.spokenSentenceId}`,
        projectId: project.id,
        analysisType: 'false_start',
        sourceStartSec: m.sourceStartSec,
        sourceEndSec: m.sourceEndSec,
        transcriptStartWordId: null,
        transcriptEndWordId: null,
        originalText: m.transcriptExcerpt,
        proposedReplacement: m.scriptExcerpt,
        suggestedAction: 'cut',
        reason: m.explanation,
        confidence: m.confidence,
        severity: 'medium',
        alternativeTakeIds: m.preferredTakeId ? [m.preferredTakeId] : [],
        reviewStatus: 'pending',
        adjustedStartSec: null,
        adjustedEndSec: null,
        cutQualityWarning: null,
        metadata: { fromScriptMatch: true, matchId: m.matchId },
        createdAt: new Date().toISOString()
      }));

    project.suggestions = [...nonScriptSugs, ...scriptCutSugs]
      .sort((a, b) => (a.sourceStartSec - b.sourceStartSec) || (a.sourceEndSec - b.sourceEndSec));

    await this._persistProject(userId, project);
    return alignment;
  }

  _ensureTranscriptNormalized(rawTranscript) {
    if (Array.isArray(rawTranscript.sentences) && Array.isArray(rawTranscript.words)) {
      return rawTranscript;
    }
    const { normalizeTranscript } = require('../roughcut/transcript-pipeline');
    return normalizeTranscript(rawTranscript);
  }

  /**
   * Manual creator correction for an uncertain or reassigned script-to-transcript match.
   */
  async correctScriptMatch(userId, roughCutId, spokenSentenceId, targetScriptSentenceId) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!project.attachedScript) {
      throw new ValidationError('No script attached to this Rough Cut project.');
    }
    project.manualScriptOverrides = project.manualScriptOverrides || {};
    project.manualScriptOverrides[spokenSentenceId] = targetScriptSentenceId;
    const alignment = alignScriptToTranscript({
      script: project.attachedScript,
      transcript: project.transcript,
      manualOverrides: project.manualScriptOverrides
    });
    project.scriptMatch = alignment;
    await this._persistProject(userId, project);
    return alignment;
  }

  /**
   * Registers a user-selected gallery media asset in the project's timeline mediaLibrary.
   */
  async registerProjectMedia(userId, roughCutId, assetMeta) {
    const project = await this.getOwnedProject(userId, roughCutId);
    const doc = this._ensureTimelineDocument(project);
    const asset = registerMediaAssetInDocument(doc, assetMeta);
    await this._persistProject(userId, project);
    return { asset, mediaLibrary: doc.mediaLibrary };
  }

  /**
   * Executes a validated manual timeline edit (split, trim, move, duplicate, delete, ripple_delete,
   * add_overlay_clip, update_clip_transform, update_clip_audio, apply_jump_cut_cover, markers, tracks)
   * on the unified timelineDocument with full undo/redo snapshots.
   */
  async applyTimelineEdit(userId, roughCutId, op) {
    const project = await this.getOwnedProject(userId, roughCutId);
    const doc = this._ensureTimelineDocument(project);
    const prevTimeline = JSON.parse(JSON.stringify(doc));

    const result = applyTimelineOperation(doc, op);
    const nextTimeline = JSON.parse(JSON.stringify(doc));

    project.undoStack.push({
      type: 'timeline_op',
      opType: op.type,
      prevTimeline,
      nextTimeline
    });
    project.redoStack = [];
    await this._persistProject(userId, project);

    return {
      result,
      timelineDocument: doc,
      compositingPlan: buildCompositingPlan(doc),
      editedDurationSec: computeTimelineDuration(doc)
    };
  }

  /**
   * Reviews a specific suggestion (accept, reject, or adjust start/end times) with Undo/Redo support.
   */
  async reviewSuggestion(userId, roughCutId, suggestionId, { reviewStatus, adjustedStartSec, adjustedEndSec }) {
    if (!REVIEW_STATUSES.includes(reviewStatus)) {
      throw new ValidationError(`Invalid reviewStatus "${reviewStatus}".`);
    }

    const project = await this.getOwnedProject(userId, roughCutId);
    const sug = (project.suggestions || []).find(s => s.suggestionId === suggestionId);
    if (!sug) throw new NotFoundError(`Suggestion "${suggestionId}" not found.`);

    const prevSnapshot = {
      suggestionId,
      prevStatus: sug.reviewStatus,
      prevAdjustedStartSec: sug.adjustedStartSec,
      prevAdjustedEndSec: sug.adjustedEndSec
    };

    if (reviewStatus === 'adjusted') {
      const aStart = Number(adjustedStartSec);
      const aEnd = Number(adjustedEndSec);
      if (Number.isNaN(aStart) || Number.isNaN(aEnd) || aStart < 0 || aEnd <= aStart || aEnd > project.sourceDurationSec) {
        throw new ValidationError('Invalid adjustedStartSec/adjustedEndSec bounds.');
      }
      sug.adjustedStartSec = Math.round(aStart * 1000) / 1000;
      sug.adjustedEndSec = Math.round(aEnd * 1000) / 1000;
    }

    sug.reviewStatus = reviewStatus;
    sug.reviewedAt = new Date().toISOString();

    const words = project.transcript?.words || [];
    const eff = getEffectiveCutRange(sug);
    const qualityWarnings = sug.suggestedAction === 'cut'
      ? checkCutBoundaryQuality(eff.startSec, eff.endSec, words.filter(w => w.startSec >= eff.endSec || w.endSec <= eff.startSec))
      : [];
    sug.cutQualityWarning = qualityWarnings.length > 0 ? qualityWarnings[0] : sug.cutQualityWarning;

    project.undoStack.push({
      type: 'review_batch',
      prevTimeline: JSON.parse(JSON.stringify(this._ensureTimelineDocument(project))),
      changes: [{
        ...prevSnapshot,
        nextStatus: sug.reviewStatus,
        nextAdjustedStartSec: sug.adjustedStartSec,
        nextAdjustedEndSec: sug.adjustedEndSec
      }]
    });
    project.redoStack = [];
    this._syncTimelineWithSuggestions(project);

    await this._persistProject(userId, project);
    return {
      suggestion: sug,
      keepRanges: computeKeepRanges(project.sourceDurationSec, project.suggestions),
      timelineDocument: project.timelineDocument,
      editedDurationSec: this.calculateEditedDuration(project)
    };
  }

  /**
   * Bulk review suggestions by analysisType category (e.g. accept all filler_disfluency), undoable as a single op.
   */
  async bulkReviewByCategory(userId, roughCutId, { analysisType, reviewStatus }) {
    if (!['accepted', 'rejected', 'pending'].includes(reviewStatus)) {
      throw new ValidationError(`Bulk reviewStatus must be accepted, rejected, or pending.`);
    }
    const project = await this.getOwnedProject(userId, roughCutId);
    const changes = [];
    for (const s of project.suggestions || []) {
      if (s.analysisType === analysisType) {
        changes.push({
          suggestionId: s.suggestionId,
          prevStatus: s.reviewStatus,
          prevAdjustedStartSec: s.adjustedStartSec,
          prevAdjustedEndSec: s.adjustedEndSec,
          nextStatus: reviewStatus,
          nextAdjustedStartSec: s.adjustedStartSec,
          nextAdjustedEndSec: s.adjustedEndSec
        });
        s.reviewStatus = reviewStatus;
        s.reviewedAt = new Date().toISOString();
      }
    }

    if (changes.length > 0) {
      const prevTimeline = JSON.parse(JSON.stringify(this._ensureTimelineDocument(project)));
      this._syncTimelineWithSuggestions(project);
      project.undoStack.push({ type: 'review_batch', prevTimeline, changes });
      project.redoStack = [];
      await this._persistProject(userId, project);
    }

    return {
      updatedCount: changes.length,
      keepRanges: computeKeepRanges(project.sourceDurationSec, project.suggestions),
      timelineDocument: project.timelineDocument,
      editedDurationSec: this.calculateEditedDuration(project)
    };
  }

  async undo(userId, roughCutId) {
    const project = await this.getOwnedProject(userId, roughCutId);
    const op = project.undoStack.pop();
    if (!op) return { undone: false, editedDurationSec: this.calculateEditedDuration(project) };

    if (op.changes) {
      for (const ch of op.changes) {
        const sug = (project.suggestions || []).find(s => s.suggestionId === ch.suggestionId);
        if (sug) {
          sug.reviewStatus = ch.prevStatus;
          sug.adjustedStartSec = ch.prevAdjustedStartSec;
          sug.adjustedEndSec = ch.prevAdjustedEndSec;
        }
      }
    }
    if (op.prevTimeline) {
      op.nextTimeline = op.nextTimeline || JSON.parse(JSON.stringify(this._ensureTimelineDocument(project)));
      project.timelineDocument = JSON.parse(JSON.stringify(op.prevTimeline));
    } else {
      this._syncTimelineWithSuggestions(project);
    }
    project.redoStack.push(op);
    await this._persistProject(userId, project);
    return {
      undone: true,
      keepRanges: computeKeepRanges(project.sourceDurationSec, project.suggestions),
      editedDurationSec: op.prevTimeline ? computeTimelineDuration(project.timelineDocument) : this.calculateEditedDuration(project),
      timelineDocument: project.timelineDocument,
      suggestions: project.suggestions
    };
  }

  async redo(userId, roughCutId) {
    const project = await this.getOwnedProject(userId, roughCutId);
    const op = project.redoStack.pop();
    if (!op) return { redone: false, editedDurationSec: this.calculateEditedDuration(project) };

    if (op.changes) {
      for (const ch of op.changes) {
        const sug = (project.suggestions || []).find(s => s.suggestionId === ch.suggestionId);
        if (sug) {
          sug.reviewStatus = ch.nextStatus;
          sug.adjustedStartSec = ch.nextAdjustedStartSec;
          sug.adjustedEndSec = ch.nextAdjustedEndSec;
        }
      }
    }
    if (op.nextTimeline) {
      project.timelineDocument = JSON.parse(JSON.stringify(op.nextTimeline));
    } else {
      this._syncTimelineWithSuggestions(project);
    }
    project.undoStack.push(op);
    await this._persistProject(userId, project);
    return {
      redone: true,
      keepRanges: computeKeepRanges(project.sourceDurationSec, project.suggestions),
      editedDurationSec: op.nextTimeline ? computeTimelineDuration(project.timelineDocument) : this.calculateEditedDuration(project),
      timelineDocument: project.timelineDocument,
      suggestions: project.suggestions
    };
  }

  /**
   * Reviews a legacy silence cut (backwards-compatible endpoint).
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
    project.status = 'reviewed';
    this._syncTimelineWithSuggestions(project);

    await this._persistProject(userId, project);

    return {
      cutId,
      accepted: cut.accepted,
      cut,
      editedDurationSec: this.calculateEditedDuration(project)
    };
  }

  /**
   * Computes surviving duration combining legacy accepted proposedCuts + accepted/adjusted cut suggestions.
   */
  calculateEditedDuration(project) {
    const acceptedSuggestions = (project.suggestions || [])
      .filter(s => (s.reviewStatus === 'accepted' || s.reviewStatus === 'adjusted') && s.suggestedAction === 'cut')
      .map(s => getEffectiveCutRange(s));

    const acceptedLegacyCuts = (project.proposedCuts || [])
      .filter(c => c.accepted)
      .map(c => ({ startSec: Number(c.startSec) || 0, endSec: Number(c.endSec) || 0 }));

    const allCuts = [...acceptedSuggestions, ...acceptedLegacyCuts]
      .map(c => ({
        start: Math.max(0, c.startSec),
        end: Math.min(project.sourceDurationSec, c.endSec)
      }))
      .filter(c => c.end > c.start)
      .sort((a, b) => a.start - b.start);

    if (allCuts.length === 0) return project.sourceDurationSec;

    const merged = [];
    let current = { start: allCuts[0].start, end: allCuts[0].end };
    for (let i = 1; i < allCuts.length; i++) {
      if (allCuts[i].start <= current.end) {
        current.end = Math.max(current.end, allCuts[i].end);
      } else {
        merged.push(current);
        current = { start: allCuts[i].start, end: allCuts[i].end };
      }
    }
    merged.push(current);

    const totalCutSec = merged.reduce((sum, int) => sum + (int.end - int.start), 0);
    return Math.round(Math.max(0, project.sourceDurationSec - totalCutSec) * 1000) / 1000;
  }

  /**
   * Computes keepRanges, OTIO timeline JSON, cut-quality warnings, and remapped captions.
   */
  async getTimelinePlan(userId, roughCutId, { sourceCaptions = [] } = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    // Merge suggestion cuts + legacy cuts cleanly into fake suggestion objects for computeKeepRanges
    const combinedCutSuggestions = [
      ...(project.suggestions || []),
      ...(project.proposedCuts || [])
        .filter(c => c.accepted)
        .map(c => ({
          suggestedAction: 'cut',
          reviewStatus: 'accepted',
          sourceStartSec: c.startSec,
          sourceEndSec: c.endSec
        }))
    ];

    const keepRanges = computeKeepRanges(project.sourceDurationSec, combinedCutSuggestions);
    const doc = this._ensureTimelineDocument(project);
    const compositingPlan = buildCompositingPlan(doc);
    const editedDurationSec = compositingPlan.durationSec > 0
      ? compositingPlan.durationSec
      : Math.round(keepRanges.reduce((s, r) => s + r.durationSec, 0) * 1000) / 1000;
    const warnings = (project.suggestions || [])
      .filter(s => (s.reviewStatus === 'accepted' || s.reviewStatus === 'adjusted') && s.cutQualityWarning)
      .map(s => ({ suggestionId: s.suggestionId, ...s.cutQualityWarning }));

    const remappedCaptions = remapCaptionsToEditedTimeline(sourceCaptions, keepRanges);
    const otioTimeline = NleBridgeService.exportOtioTimeline(project, keepRanges);

    return {
      roughCutId: project.id,
      sourceDurationSec: project.sourceDurationSec,
      editedDurationSec,
      keepRanges,
      cutQualityWarnings: warnings,
      remappedCaptions,
      otioTimeline,
      timelineDocument: doc,
      compositingPlan
    };
  }

  /**
   * Renders an actual playable MP4 file from accepted rough-cut keepRanges OR
   * full multi-track timeline compositing plan (V1 punch-ins, V2/V3 B-roll, A1/A2 audio).
   */
  async renderEditedVideo(userId, roughCutId, sourceSpec, options = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!this.mediaTools || typeof this.mediaTools.renderRoughCut !== 'function') {
      throw new ValidationError('FFmpeg renderRoughCut pipeline is not configured.');
    }

    const plan = await this.getTimelinePlan(userId, roughCutId);
    const doc = plan.timelineDocument;
    const compPlan = plan.compositingPlan;

    const hasOverlayOrMultiTrack = Boolean(
      sourceSpec?.assetIds ||
      options.assetMap ||
      compPlan.videoLayers.some(l => l.trackId !== 'V1' || (l.transform && (l.transform.scale > 1.005 || l.transform.crop?.width < 0.999 || l.transform.crop?.height < 0.999))) ||
      compPlan.audioSegments.some(a => a.trackId !== 'A1' || a.muted || a.volume !== 1.0)
    );

    let renderOut;
    if (hasOverlayOrMultiTrack && typeof this.mediaTools.renderMultiTrackRoughCut === 'function') {
      const resolvedMap = new Map();
      let sharedStorage = this.storage;

      if (sourceSpec?.assetIds && typeof sourceSpec.assetIds === 'object') {
        for (const [tlAssetId, val] of Object.entries(sourceSpec.assetIds)) {
          if (Buffer.isBuffer(val)) {
            resolvedMap.set(tlAssetId, val);
          } else {
            const resAsset = await this._resolveOwnedMediaSpec(userId, project, { assetId: val });
            resolvedMap.set(tlAssetId, resAsset.mediaInput);
            if (resAsset.storage) sharedStorage = resAsset.storage;
          }
        }
      }
      if (options.assetMap) {
        const entries = options.assetMap instanceof Map ? options.assetMap.entries() : Object.entries(options.assetMap);
        for (const [tlAssetId, val] of entries) {
          if (Buffer.isBuffer(val)) {
            resolvedMap.set(tlAssetId, val);
          } else {
            const resAsset = await this._resolveOwnedMediaSpec(userId, project, { assetId: val });
            resolvedMap.set(tlAssetId, resAsset.mediaInput);
            if (resAsset.storage) sharedStorage = resAsset.storage;
          }
        }
      }

      const primaryTlId = doc.primaryAssetId || 'primary_source';
      if (!resolvedMap.has(primaryTlId) && (sourceSpec?.assetId || Buffer.isBuffer(sourceSpec) || project.sourceMediaId)) {
        const resPrimary = await this._resolveOwnedMediaSpec(userId, project, Buffer.isBuffer(sourceSpec) ? sourceSpec : { assetId: sourceSpec?.assetId || project.sourceMediaId });
        resolvedMap.set(primaryTlId, resPrimary.mediaInput);
        if (resPrimary.storage) sharedStorage = resPrimary.storage;
      }

      renderOut = await this.mediaTools.renderMultiTrackRoughCut(compPlan, resolvedMap, {
        ...options,
        storage: sharedStorage
      });
    } else {
      if (plan.keepRanges.length === 0) {
        throw new ValidationError('Cannot render video: all segments have been cut (zero keep ranges).');
      }
      const resolved = await this._resolveOwnedMediaSpec(userId, project, sourceSpec);
      renderOut = await this.mediaTools.renderRoughCut(resolved.mediaInput, plan.keepRanges, {
        ...options,
        storage: resolved.storage
      });
    }

    project.lastRenderMeta = {
      renderedAt: new Date().toISOString(),
      durationSec: renderOut.durationSec,
      expectedDurationSec: renderOut.expectedDurationSec,
      sizeBytes: renderOut.sizeBytes,
      keepRangesCount: plan.keepRanges.length,
      multiTrack: hasOverlayOrMultiTrack
    };
    await this._persistProject(userId, project);

    return renderOut;
  }

  /**
   * Asynchronously generates a non-destructive CMX 3600 EDL structure
   * strictly from accepted Rough Cut decisions loaded from the repository.
   */
  async generateEdl(userId, roughCutId) {
    const project = await this.getOwnedProject(userId, roughCutId);

    const acceptedSugCuts = (project.suggestions || [])
      .filter(s => (s.reviewStatus === 'accepted' || s.reviewStatus === 'adjusted') && s.suggestedAction === 'cut')
      .map(s => {
        const eff = getEffectiveCutRange(s);
        return {
          cutId: s.suggestionId,
          startSec: eff.startSec,
          endSec: eff.endSec,
          durationSec: Math.round((eff.endSec - eff.startSec) * 1000) / 1000,
          reason: `${s.analysisType}: ${s.reason}`
        };
      });

    const acceptedLegacy = (project.proposedCuts || []).filter(c => c.accepted);
    const acceptedCuts = [...acceptedSugCuts, ...acceptedLegacy];

    return {
      edlType: 'CMX_3600_EDL',
      roughCutId: project.id,
      title: project.title,
      sourceDurationSec: project.sourceDurationSec,
      editedDurationSec: this.calculateEditedDuration(project),
      totalCuts: (project.proposedCuts?.length || 0) + (project.suggestions?.filter(s => s.suggestedAction === 'cut').length || 0),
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
   * Explicit user action: Creates a NEW Caption Studio project from the edited result
   * and remaps captions onto the edited timeline without mutating the rough cut project.
   */
  async promoteToCaptionStudioProject(userId, roughCutId, { newTitle, sourceCaptions = [] } = {}) {
    const roughProject = await this.getOwnedProject(userId, roughCutId);
    if (!this.projectRepo) {
      throw new Error('Project repository is required for promotion.');
    }

    const plan = await this.getTimelinePlan(userId, roughCutId, { sourceCaptions });
    const title = newTitle || `${roughProject.title} (Captions)`;

    const captionProject = await this.projectRepo.createProject(userId, {
      title,
      language: roughProject.transcript?.language || 'auto',
      editorState: {
        workflowType: 'caption_studio',
        originRoughCutId: roughProject.id,
        durationSec: plan.editedDurationSec,
        keepRanges: plan.keepRanges,
        isRoughCutPromotion: true
      }
    });

    if (plan.remappedCaptions.length > 0 && typeof this.projectRepo.saveTranscript === 'function') {
      await this.projectRepo.saveTranscript(userId, captionProject.id, plan.remappedCaptions);
    }

    return {
      promoted: true,
      captionProject,
      sourceRoughCutId: roughProject.id,
      remappedCaptions: plan.remappedCaptions
    };
  }

  /**
   * Speaker management helper: rename speaker label, reassign a sentence's speaker,
   * or mark low-confidence speaker boundary turns for human review.
   */
  async updateSpeakerAssignments(userId, roughCutId, { action, speakerId, newLabel, sentenceId, minConfidence } = {}) {
    const project = await this.getOwnedProject(userId, roughCutId);
    if (!project.transcript) {
      throw new ValidationError('No transcript attached to this rough cut project.');
    }

    if (action === 'rename') {
      if (!speakerId || !newLabel) throw new ValidationError('speakerId and newLabel are required for speaker rename.');
      renameSpeakerInTranscript(project.transcript, speakerId, newLabel);
    } else if (action === 'reassign') {
      if (!sentenceId || !speakerId) throw new ValidationError('sentenceId and speakerId are required for speaker reassignment.');
      reassignSentenceSpeaker(project.transcript, sentenceId, speakerId, newLabel || speakerId);
    } else if (action === 'exclude_uncertain') {
      excludeUncertainSpeakerBoundaries(project.transcript, Number(minConfidence) || 0.6);
    } else {
      throw new ValidationError('action must be "rename", "reassign", or "exclude_uncertain".');
    }

    await this._persistProject(userId, project);
    return { roughCutId: project.id, transcript: project.transcript };
  }
}

// ─── WORKFLOW C: NLE BRIDGE SERVICE ──────────────────────────────────────────

class NleBridgeService {
  /**
   * Formats caption cues into standard NLE caption interchange formats (SRT, VTT, FCPXML, Premiere Marker CSV).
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

  static formatCaptions(format, captions = [], options = {}) {
    return NleBridgeService.exportCaptions(format, captions, options);
  }

  static exportEdl(cuts = [], options = {}) {
    return NleBridgeService.toCmx3600Edl(cuts, options);
  }

  /**
   * Generates an OpenTimelineIO (Apache-2.0 schema) JSON timeline from surviving keepRanges
   * and topic/scene markers without embedding raw media bytes.
   */
  static exportOtioTimeline(roughCutProject, keepRanges = [], options = {}) {
    const fps = Number(options.fps) || 30;
    const toRational = (sec) => ({
      OTIO_SCHEMA: 'RationalTime.1',
      rate: fps,
      value: Math.round((Number(sec) || 0) * fps)
    });

    const markers = (roughCutProject.suggestions || [])
      .filter(s => s.analysisType === 'topic_scene')
      .map(s => ({
        OTIO_SCHEMA: 'Marker.2',
        name: s.originalText,
        color: 'CYAN',
        marked_range: {
          OTIO_SCHEMA: 'TimeRange.1',
          start_time: toRational(s.sourceStartSec),
          duration: toRational(Math.max(0.1, s.sourceEndSec - s.sourceStartSec))
        },
        metadata: { reason: s.reason }
      }));

    const children = keepRanges.map((r, i) => ({
      OTIO_SCHEMA: 'Clip.2',
      name: `${roughCutProject.title || 'Source'}_Keep_${i + 1}`,
      media_reference: {
        OTIO_SCHEMA: 'MissingReference.1',
        available_range: {
          OTIO_SCHEMA: 'TimeRange.1',
          start_time: toRational(0),
          duration: toRational(roughCutProject.sourceDurationSec)
        }
      },
      source_range: {
        OTIO_SCHEMA: 'TimeRange.1',
        start_time: toRational(r.startSec),
        duration: toRational(r.durationSec)
      }
    }));

    return {
      OTIO_SCHEMA: 'Timeline.1',
      name: roughCutProject.title || 'Gana Rough Cut',
      tracks: {
        OTIO_SCHEMA: 'Stack.1',
        name: 'tracks',
        children: [
          {
            OTIO_SCHEMA: 'Track.1',
            name: 'Video Main',
            kind: 'Video',
            markers,
            children
          }
        ]
      }
    };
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
      return `${i + 1}\n${formatTime(c.startSec ?? c.start)} --> ${formatTime(c.endSec ?? c.end)}\n${text}\n`;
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
      return `${i + 1}\n${formatTime(c.startSec ?? c.start)} --> ${formatTime(c.endSec ?? c.end)}\n${text}`;
    }).join('\n\n');

    return `WEBVTT\n\n${cues}\n`;
  }

  static toPremiereMarkerCsv(captions) {
    const header = 'Marker Name,Description,In,Out,Duration,Marker Type';
    const rows = captions.map((c, i) => {
      const inSec = (Number(c.startSec ?? c.start) || 0).toFixed(3);
      const outSec = (Number(c.endSec ?? c.end) || 0).toFixed(3);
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
      const startFrames = Math.round((Number(c.startSec ?? c.start) || 0) * fps);
      const durationFrames = Math.max(1, Math.round(((Number(c.endSec ?? c.end) || 0) - (Number(c.startSec ?? c.start) || 0)) * fps));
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
