/**
 * Gana Captions Studio — Unified Multi-Track Timeline Document & Non-Destructive Edit Engine
 *
 * Single source of truth shared by:
 *   - AI Rough Cut suggestions (accepted/adjusted cuts, Script Match edits, jump-cut covers)
 *   - Manual Rough Cut editing (split, trim, move, duplicate, delete, ripple delete, markers, zoom, snapping)
 *   - B-roll / PiP / Split-Screen / Cutaway / Extra Audio overlays
 *   - Browser Canvas/Video preview & Backend FFmpeg multi-track MP4 rendering
 *
 * Design references (MIT): MakeMyClip/editor ops pattern & transcriptcut cutaway transforms.
 */

'use strict';

const crypto = require('crypto');
const { ValidationError, NotFoundError } = require('../errors/app-errors');

const MIN_CLIP_DURATION_SEC = 0.08;

const JUMP_CUT_PRESETS = Object.freeze({
  none: { scale: 1.0, label: 'No Zoom (Original Framing)' },
  subtle_punch: { scale: 1.05, label: 'Subtle Punch-In (1.05x)' },
  punch_110: { scale: 1.10, label: 'Light Punch-In (1.10x)' },
  medium_punch: { scale: 1.15, label: 'Medium Punch-In (1.15x)' },
  strong_punch: { scale: 1.25, label: 'Strong Punch-In (1.25x)' }
});

const PIP_CORNER_PRESETS = Object.freeze({
  top_right: { x: 0.66, y: 0.04, widthNorm: 0.30, heightNorm: 0.30 },
  top_left: { x: 0.04, y: 0.04, widthNorm: 0.30, heightNorm: 0.30 },
  bottom_right: { x: 0.66, y: 0.66, widthNorm: 0.30, heightNorm: 0.30 },
  bottom_left: { x: 0.04, y: 0.66, widthNorm: 0.30, heightNorm: 0.30 },
  center: { x: 0.25, y: 0.25, widthNorm: 0.50, heightNorm: 0.50 }
});

const OVERLAY_MODES = Object.freeze([
  'base',
  'pip',
  'fullscreen_broll',
  'split_screen',
  'custom',
  'cutaway'
]);

function round3(val) {
  return Math.round((Number(val) || 0) * 1000) / 1000;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function createId(prefix) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Checks whether a punch-in zoom or pan offset risks clipping the subject
 * (manual framing advisory — never claims automated face tracking).
 */
function checkJumpCutCropSafety(transform = {}) {
  const scale = Number(transform.scale ?? 1.0);
  const x = Math.abs(Number(transform.x ?? 0));
  const y = Math.abs(Number(transform.y ?? 0));
  const crop = transform.crop || { x: 0, y: 0, width: 1, height: 1 };

  if (crop.width < 0.45 || crop.height < 0.45) {
    return 'Aggressive crop (<45% frame area): verify subject remains visible in preview (manual framing; no automatic face tracking).';
  }
  if (scale > 1.28) {
    return `Strong zoom (${scale.toFixed(2)}x) reduces visible headroom/margins; check X/Y framing in preview (manual framing; no automatic face tracking).`;
  }
  if (scale > 1.0 && (x > 0.38 || y > 0.38)) {
    return 'Pan offset pushes cropped window close to frame boundary; verify framing in preview (manual framing; no automatic face tracking).';
  }
  return null;
}

function normalizeTransform(input = {}, overlayMode = 'base', pipPreset = null) {
  const presetBox = (overlayMode === 'pip' && pipPreset && PIP_CORNER_PRESETS[pipPreset])
    ? PIP_CORNER_PRESETS[pipPreset]
    : null;

  const cropIn = input.crop || {};
  const cropW = clamp(Number(cropIn.width ?? 1), 0.1, 1);
  const cropH = clamp(Number(cropIn.height ?? 1), 0.1, 1);
  const cropX = clamp(Number(cropIn.x ?? 0), 0, 1 - cropW);
  const cropY = clamp(Number(cropIn.y ?? 0), 0, 1 - cropH);

  const scale = overlayMode === 'base'
    ? clamp(Number(input.scale ?? 1.0), 1.0, 2.5)
    : clamp(Number(input.scale ?? 1.0), 0.1, 2.5);

  let x = Number(input.x ?? presetBox?.x ?? 0);
  let y = Number(input.y ?? presetBox?.y ?? 0);
  let widthNorm = input.widthNorm !== undefined && input.widthNorm !== null
    ? Number(input.widthNorm)
    : (presetBox?.widthNorm ?? (overlayMode === 'split_screen' ? 0.5 : 1.0));
  let heightNorm = input.heightNorm !== undefined && input.heightNorm !== null
    ? Number(input.heightNorm)
    : (presetBox?.heightNorm ?? 1.0);

  if (overlayMode === 'base') {
    x = clamp(x, -0.5, 0.5);
    y = clamp(y, -0.5, 0.5);
  } else {
    widthNorm = clamp(widthNorm, 0.1, 1.0);
    heightNorm = clamp(heightNorm, 0.1, 1.0);
    x = clamp(x, 0, Math.max(0, 1.0 - (overlayMode === 'pip' || overlayMode === 'custom' ? widthNorm : 0)));
    y = clamp(y, 0, Math.max(0, 1.0 - (overlayMode === 'pip' || overlayMode === 'custom' ? heightNorm : 0)));
  }

  return {
    scale: round3(scale),
    x: round3(x),
    y: round3(y),
    widthNorm: round3(widthNorm),
    heightNorm: round3(heightNorm),
    opacity: round3(clamp(Number(input.opacity ?? 1.0), 0.05, 1.0)),
    fitMode: ['contain', 'cover', 'stretch'].includes(input.fitMode) ? input.fitMode : 'cover',
    crop: {
      x: round3(cropX),
      y: round3(cropY),
      width: round3(cropW),
      height: round3(cropH)
    }
  };
}

function createClip(input) {
  const sourceInSec = Math.max(0, round3(input.sourceInSec ?? 0));
  const sourceOutSec = Math.max(sourceInSec + MIN_CLIP_DURATION_SEC, round3(input.sourceOutSec ?? (sourceInSec + (input.durationSec || 2))));
  const durationSec = round3(sourceOutSec - sourceInSec);
  const overlayMode = OVERLAY_MODES.includes(input.overlayMode) ? input.overlayMode : 'base';
  const pipPreset = input.pipPreset || (overlayMode === 'pip' ? 'top_right' : null);
  const transform = normalizeTransform(input.transform || {}, overlayMode, pipPreset);
  const jc = input.jumpCutCover || {};
  const jumpCutCover = {
    enabled: Boolean(jc.enabled),
    mode: jc.mode || (jc.enabled ? 'medium_punch' : 'none'),
    scale: round3(clamp(Number(jc.scale ?? transform.scale ?? 1.0), 1.0, 2.5)),
    x: round3(clamp(Number(jc.x ?? transform.x ?? 0), -0.5, 0.5)),
    y: round3(clamp(Number(jc.y ?? transform.y ?? 0), -0.5, 0.5)),
    transitionStyle: jc.transitionStyle || 'hard',
    warning: checkJumpCutCropSafety({ ...transform, scale: jc.scale ?? transform.scale, x: jc.x ?? transform.x, y: jc.y ?? transform.y })
  };

  return {
    clipId: input.clipId || createId('clip'),
    trackId: input.trackId || 'V1',
    assetId: input.assetId || 'primary_source',
    kind: ['video', 'image', 'audio'].includes(input.kind) ? input.kind : 'video',
    label: String(input.label || 'Clip'),
    sourceInSec,
    sourceOutSec,
    timelineStartSec: Math.max(0, round3(input.timelineStartSec ?? 0)),
    durationSec,
    muted: Boolean(input.muted ?? false),
    volume: round3(clamp(Number(input.volume ?? 1.0), 0, 2.0)),
    fadeInSec: round3(clamp(Number(input.fadeInSec ?? 0), 0, 2.0)),
    fadeOutSec: round3(clamp(Number(input.fadeOutSec ?? 0), 0, 2.0)),
    visible: input.visible !== false,
    overlayMode,
    pipPreset,
    transform,
    jumpCutCover,
    createdFromSuggestionId: input.createdFromSuggestionId || null
  };
}

/**
 * Creates a clean canonical initial multi-track timeline document.
 */
function createTimelineDocument({
  sourceDurationSec = 0,
  primaryAssetId = 'primary_source',
  primaryAssetMeta = null,
  fps = 30,
  width = 1920,
  height = 1080
} = {}) {
  const dur = Math.max(0, round3(sourceDurationSec));
  const mediaLibrary = [];

  if (dur > 0 || primaryAssetMeta) {
    mediaLibrary.push({
      assetId: primaryAssetId,
      fileName: primaryAssetMeta?.fileName || 'primary_recording.mp4',
      role: 'primary',
      mediaType: primaryAssetMeta?.mediaType || 'video',
      durationSec: dur || Number(primaryAssetMeta?.durationSec) || 0,
      width: primaryAssetMeta?.width || width,
      height: primaryAssetMeta?.height || height,
      fps: primaryAssetMeta?.fps || fps,
      hasAudio: primaryAssetMeta?.hasAudio !== false,
      storageMode: primaryAssetMeta?.storageMode || 'local-first',
      processingState: 'ready',
      mimeType: primaryAssetMeta?.mimeType || 'video/mp4'
    });
  }

  const baseVideoClips = dur >= MIN_CLIP_DURATION_SEC
    ? [createClip({ trackId: 'V1', assetId: primaryAssetId, kind: 'video', label: 'Main Video', sourceInSec: 0, sourceOutSec: dur, timelineStartSec: 0, overlayMode: 'base' })]
    : [];

  const baseAudioClips = dur >= MIN_CLIP_DURATION_SEC
    ? [createClip({ trackId: 'A1', assetId: primaryAssetId, kind: 'audio', label: 'Main Audio', sourceInSec: 0, sourceOutSec: dur, timelineStartSec: 0, muted: false, volume: 1.0 })]
    : [];

  return {
    schemaVersion: 2,
    primaryAssetId,
    sourceDurationSec: dur,
    fps: Number(fps) || 30,
    width: Number(width) || 1920,
    height: Number(height) || 1080,
    mediaLibrary,
    tracks: [
      { trackId: 'V1', kind: 'video', role: 'main', name: 'V1 — Main Video', order: 1, visible: true, muted: false, solo: false, locked: false, clips: baseVideoClips },
      { trackId: 'V2', kind: 'video', role: 'broll', name: 'V2 — B-Roll & Overlays', order: 2, visible: true, muted: true, solo: false, locked: false, clips: [] },
      { trackId: 'V3', kind: 'video', role: 'cutaway', name: 'V3 — Cutaway & Extra Layer', order: 3, visible: true, muted: true, solo: false, locked: false, clips: [] },
      { trackId: 'A1', kind: 'audio', role: 'main_audio', name: 'A1 — Main Audio', order: 4, visible: true, muted: false, solo: false, locked: false, clips: baseAudioClips },
      { trackId: 'A2', kind: 'audio', role: 'extra_audio', name: 'A2 — Imported Audio', order: 5, visible: true, muted: false, solo: false, locked: false, clips: [] }
    ],
    markers: [],
    settings: {
      snapping: true,
      snapToleranceSec: 0.15,
      zoom: 1.0,
      transitionStyle: 'none'
    }
  };
}

/**
 * Registers a gallery-selected asset (video, image, or audio) cleanly in project mediaLibrary.
 */
function registerMediaAssetInDocument(doc, assetMeta = {}) {
  if (!assetMeta || !assetMeta.fileName) {
    throw new ValidationError('Media asset fileName is required.');
  }
  const mediaType = ['video', 'image', 'audio'].includes(assetMeta.mediaType)
    ? assetMeta.mediaType
    : 'video';

  const durationSec = mediaType === 'image'
    ? Math.max(0.5, Number(assetMeta.durationSec) || 5.0)
    : Math.max(0.1, Number(assetMeta.durationSec) || 0);

  const storageMode = ['local-first', 'r2', 'byos'].includes(assetMeta.storageMode)
    ? assetMeta.storageMode
    : 'local-first';

  const asset = {
    assetId: assetMeta.assetId || createId('asset'),
    fileName: String(assetMeta.fileName),
    role: assetMeta.role || (mediaType === 'audio' ? 'extra_audio' : (mediaType === 'image' ? 'image' : 'broll')),
    mediaType,
    durationSec: round3(durationSec),
    width: Number(assetMeta.width) || (mediaType === 'audio' ? null : 1920),
    height: Number(assetMeta.height) || (mediaType === 'audio' ? null : 1080),
    fps: mediaType === 'video' ? (Number(assetMeta.fps) || doc.fps || 30) : null,
    hasAudio: mediaType === 'video' ? Boolean(assetMeta.hasAudio ?? true) : (mediaType === 'audio'),
    storageMode,
    processingState: assetMeta.processingState || 'ready',
    mimeType: assetMeta.mimeType || (mediaType === 'video' ? 'video/mp4' : (mediaType === 'image' ? 'image/png' : 'audio/wav'))
  };

  doc.mediaLibrary = doc.mediaLibrary || [];
  const existingIdx = doc.mediaLibrary.findIndex(m => m.assetId === asset.assetId);
  if (existingIdx >= 0) {
    doc.mediaLibrary[existingIdx] = asset;
  } else {
    doc.mediaLibrary.push(asset);
  }
  return asset;
}

/**
 * Finds clip + owning track safely.
 */
function findClip(doc, clipId) {
  for (const track of doc.tracks || []) {
    const idx = track.clips.findIndex(c => c.clipId === clipId);
    if (idx >= 0) return { track, clip: track.clips[idx], index: idx };
  }
  throw new NotFoundError(`Timeline clip "${clipId}" not found.`);
}

/**
 * Rebuilds V1 & A1 clips deterministically from AI keepRanges while preserving
 * previously customized transforms & jump-cut covers where sourceInSec matches.
 */
function syncBaseTracksFromKeepRanges(doc, keepRanges = [], { primaryAssetId } = {}) {
  const assetId = primaryAssetId || doc.primaryAssetId || 'primary_source';
  const v1 = doc.tracks.find(t => t.trackId === 'V1');
  const a1 = doc.tracks.find(t => t.trackId === 'A1');
  if (!v1 || !a1) throw new ValidationError('Timeline missing required base tracks V1/A1.');

  const prevV1ByIn = new Map(v1.clips.map(c => [round3(c.sourceInSec), c]));
  const prevA1ByIn = new Map(a1.clips.map(c => [round3(c.sourceInSec), c]));

  const nextV1 = [];
  const nextA1 = [];
  let cursor = 0;

  for (let i = 0; i < keepRanges.length; i++) {
    const seg = keepRanges[i];
    const startSec = round3(seg.startSec);
    const endSec = round3(seg.endSec);
    const dur = round3(endSec - startSec);
    if (dur < MIN_CLIP_DURATION_SEC) continue;

    const prevV = prevV1ByIn.get(startSec);
    const prevA = prevA1ByIn.get(startSec);

    nextV1.push(createClip({
      clipId: prevV?.clipId,
      trackId: 'V1',
      assetId: prevV?.assetId || assetId,
      kind: 'video',
      label: prevV?.label || `Main Seg ${i + 1}`,
      sourceInSec: startSec,
      sourceOutSec: endSec,
      timelineStartSec: round3(cursor),
      overlayMode: 'base',
      transform: prevV?.transform || {},
      jumpCutCover: prevV?.jumpCutCover || {},
      muted: prevV?.muted ?? false,
      volume: prevV?.volume ?? 1.0,
      visible: prevV?.visible ?? true
    }));

    nextA1.push(createClip({
      clipId: prevA?.clipId,
      trackId: 'A1',
      assetId: prevA?.assetId || assetId,
      kind: 'audio',
      label: prevA?.label || `Audio Seg ${i + 1}`,
      sourceInSec: startSec,
      sourceOutSec: endSec,
      timelineStartSec: round3(cursor),
      muted: prevA?.muted ?? false,
      volume: prevA?.volume ?? 1.0,
      fadeInSec: prevA?.fadeInSec ?? 0.015,
      fadeOutSec: prevA?.fadeOutSec ?? 0.015
    }));

    cursor = round3(cursor + dur);
  }

  v1.clips = nextV1;
  a1.clips = nextA1;
  return doc;
}

/**
 * Snaps a candidate timeline timestamp to nearby clip edges or markers if snapping is enabled.
 */
function snapTimeToTimeline(doc, targetSec, ignoreClipId = null) {
  const t = Math.max(0, round3(targetSec));
  if (!doc.settings?.snapping) return t;
  const tol = Number(doc.settings.snapToleranceSec ?? 0.15);

  const candidates = [0];
  for (const track of doc.tracks || []) {
    for (const c of track.clips) {
      if (c.clipId === ignoreClipId) continue;
      candidates.push(c.timelineStartSec, round3(c.timelineStartSec + c.durationSec));
    }
  }
  for (const m of doc.markers || []) {
    candidates.push(m.timeSec);
  }

  let best = t;
  let minDiff = tol + 0.0001;
  for (const cand of candidates) {
    const diff = Math.abs(cand - t);
    if (diff < minDiff) {
      minDiff = diff;
      best = round3(cand);
    }
  }
  return best;
}

/**
 * Executes a validated manual timeline edit operation on the unified document.
 */
function applyTimelineOperation(doc, op) {
  if (!op || typeof op !== 'object' || !op.type) {
    throw new ValidationError('Timeline operation must include a valid "type".');
  }

  switch (op.type) {
    case 'split_clip': {
      const { track, clip, index } = findClip(doc, op.clipId);
      const splitSec = round3(op.timelineSec);
      const clipEnd = round3(clip.timelineStartSec + clip.durationSec);
      if (splitSec <= clip.timelineStartSec + MIN_CLIP_DURATION_SEC || splitSec >= clipEnd - MIN_CLIP_DURATION_SEC) {
        throw new ValidationError(`Split position ${splitSec}s must lie inside clip bounds (${clip.timelineStartSec}s..${clipEnd}s) with at least ${MIN_CLIP_DURATION_SEC}s on each side.`);
      }
      const leftDur = round3(splitSec - clip.timelineStartSec);
      const leftClip = createClip({
        ...clip,
        clipId: clip.clipId,
        sourceOutSec: round3(clip.sourceInSec + leftDur),
        timelineStartSec: clip.timelineStartSec
      });
      const rightClip = createClip({
        ...clip,
        clipId: createId('clip'),
        sourceInSec: round3(clip.sourceInSec + leftDur),
        sourceOutSec: clip.sourceOutSec,
        timelineStartSec: splitSec,
        label: `${clip.label} (Part 2)`
      });
      track.clips.splice(index, 1, leftClip, rightClip);
      return { leftClip, rightClip };
    }

    case 'trim_clip': {
      const { track, clip } = findClip(doc, op.clipId);
      const asset = (doc.mediaLibrary || []).find(a => a.assetId === clip.assetId);
      const maxAssetDur = asset?.mediaType === 'image' ? Infinity : (asset?.durationSec || doc.sourceDurationSec || Infinity);

      const newStart = op.timelineStartSec !== undefined
        ? clamp(snapTimeToTimeline(doc, op.timelineStartSec, clip.clipId), 0, round3(clip.timelineStartSec + clip.durationSec - MIN_CLIP_DURATION_SEC))
        : clip.timelineStartSec;
      const startDelta = round3(newStart - clip.timelineStartSec);

      const newEnd = op.timelineEndSec !== undefined
        ? Math.max(round3(newStart + MIN_CLIP_DURATION_SEC), snapTimeToTimeline(doc, op.timelineEndSec, clip.clipId))
        : round3(clip.timelineStartSec + clip.durationSec);

      const newSourceIn = clamp(round3(clip.sourceInSec + startDelta), 0, maxAssetDur);
      const rawDur = round3(newEnd - newStart);
      const newSourceOut = clamp(round3(newSourceIn + rawDur), round3(newSourceIn + MIN_CLIP_DURATION_SEC), maxAssetDur);

      clip.timelineStartSec = newStart;
      clip.sourceInSec = newSourceIn;
      clip.sourceOutSec = newSourceOut;
      clip.durationSec = round3(newSourceOut - newSourceIn);
      track.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
      return { clip };
    }

    case 'move_clip': {
      const { track, clip, index } = findClip(doc, op.clipId);
      let targetTrack = track;
      if (op.targetTrackId && op.targetTrackId !== track.trackId) {
        targetTrack = doc.tracks.find(t => t.trackId === op.targetTrackId);
        if (!targetTrack) throw new NotFoundError(`Target track "${op.targetTrackId}" not found.`);
        if (targetTrack.kind !== track.kind) {
          throw new ValidationError(`Cannot move ${track.kind} clip onto ${targetTrack.kind} track.`);
        }
        track.clips.splice(index, 1);
        clip.trackId = targetTrack.trackId;
        targetTrack.clips.push(clip);
      }
      const nextStart = op.useSnap === false
        ? Math.max(0, round3(op.timelineStartSec))
        : Math.max(0, snapTimeToTimeline(doc, op.timelineStartSec, clip.clipId));
      clip.timelineStartSec = nextStart;
      targetTrack.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
      return { clip };
    }

    case 'duplicate_clip': {
      const { track, clip } = findClip(doc, op.clipId);
      const copyStart = op.timelineStartSec !== undefined
        ? Math.max(0, round3(op.timelineStartSec))
        : round3(clip.timelineStartSec + clip.durationSec);
      const dup = createClip({
        ...clip,
        clipId: createId('clip'),
        timelineStartSec: copyStart,
        label: `${clip.label} (Copy)`
      });
      track.clips.push(dup);
      track.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
      return { clip: dup };
    }

    case 'delete_clip': {
      const { track, index } = findClip(doc, op.clipId);
      const [removed] = track.clips.splice(index, 1);
      return { removed };
    }

    case 'ripple_delete_clip': {
      const { track, clip, index } = findClip(doc, op.clipId);
      const gap = clip.durationSec;
      const pivotStart = clip.timelineStartSec;
      track.clips.splice(index, 1);
      for (const c of track.clips) {
        if (c.timelineStartSec > pivotStart) {
          c.timelineStartSec = Math.max(0, round3(c.timelineStartSec - gap));
        }
      }
      // If deleting from V1 and A1 is linked via option (default true), shift A1 matching segments too
      if (op.rippleLinkedAudio !== false && track.trackId === 'V1') {
        const a1 = doc.tracks.find(t => t.trackId === 'A1');
        if (a1) {
          a1.clips = a1.clips.filter(ac => !(Math.abs(ac.timelineStartSec - pivotStart) < 0.05 && Math.abs(ac.durationSec - gap) < 0.05));
          for (const ac of a1.clips) {
            if (ac.timelineStartSec > pivotStart) {
              ac.timelineStartSec = Math.max(0, round3(ac.timelineStartSec - gap));
            }
          }
        }
      }
      return { removed: clip, shiftedSec: gap };
    }

    case 'add_overlay_clip': {
      const trackId = op.trackId || 'V2';
      const track = doc.tracks.find(t => t.trackId === trackId);
      if (!track) throw new NotFoundError(`Track "${trackId}" not found.`);
      const asset = (doc.mediaLibrary || []).find(a => a.assetId === op.assetId);
      if (!asset && op.assetId !== doc.primaryAssetId) {
        throw new NotFoundError(`Media asset "${op.assetId}" not registered in Rough Cut mediaLibrary.`);
      }

      const tlStart = Math.max(0, snapTimeToTimeline(doc, op.timelineStartSec ?? 0));
      const requestedDur = op.durationSec !== undefined
        ? Number(op.durationSec)
        : (op.timelineEndSec !== undefined ? Number(op.timelineEndSec) - tlStart : (asset?.durationSec || 4.0));
      const srcIn = Math.max(0, round3(op.sourceInSec ?? 0));
      const maxAssetDur = asset?.mediaType === 'image' ? 3600 : (asset?.durationSec || 3600);
      const srcOut = Math.min(maxAssetDur, round3(op.sourceOutSec ?? (srcIn + requestedDur)));
      if (srcOut - srcIn < MIN_CLIP_DURATION_SEC) {
        throw new ValidationError('Overlay clip duration must be at least 0.08s.');
      }

      const kind = track.kind === 'audio' ? 'audio' : (asset?.mediaType || op.kind || 'video');
      const overlayMode = track.kind === 'audio' ? 'base' : (op.overlayMode || 'pip');
      const newClip = createClip({
        clipId: op.clipId,
        trackId,
        assetId: op.assetId,
        kind,
        label: op.label || asset?.fileName || 'Overlay',
        sourceInSec: srcIn,
        sourceOutSec: srcOut,
        timelineStartSec: tlStart,
        overlayMode,
        pipPreset: op.pipPreset || (overlayMode === 'pip' ? 'top_right' : null),
        transform: op.transform || {},
        muted: op.muted !== undefined ? Boolean(op.muted) : (track.kind === 'video'), // B-roll muted by default so speaker audio remains clear
        volume: op.volume ?? (track.kind === 'video' ? 0.0 : 1.0)
      });

      track.clips.push(newClip);
      track.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
      return { clip: newClip };
    }

    case 'update_clip_transform': {
      const { clip } = findClip(doc, op.clipId);
      if (op.overlayMode && OVERLAY_MODES.includes(op.overlayMode)) {
        clip.overlayMode = op.overlayMode;
      }
      if (op.pipPreset !== undefined) {
        clip.pipPreset = op.pipPreset;
      }
      clip.transform = normalizeTransform(
        { ...clip.transform, ...(op.transform || {}) },
        clip.overlayMode,
        op.pipPreset || clip.pipPreset
      );
      if (clip.jumpCutCover) {
        clip.jumpCutCover.warning = checkJumpCutCropSafety(clip.transform);
      }
      return { clip };
    }

    case 'update_clip_audio': {
      const { clip } = findClip(doc, op.clipId);
      if (op.muted !== undefined) clip.muted = Boolean(op.muted);
      if (op.volume !== undefined) clip.volume = round3(clamp(Number(op.volume), 0, 2.0));
      if (op.fadeInSec !== undefined) clip.fadeInSec = round3(clamp(Number(op.fadeInSec), 0, 2.0));
      if (op.fadeOutSec !== undefined) clip.fadeOutSec = round3(clamp(Number(op.fadeOutSec), 0, 2.0));
      return { clip };
    }

    case 'apply_jump_cut_cover': {
      const mode = op.mode || 'medium_punch';
      if (op.clipId) {
        const { clip } = findClip(doc, op.clipId);
        const presetScale = JUMP_CUT_PRESETS[mode]?.scale;
        const nextScale = mode === 'none'
          ? 1.0
          : clamp(Number(op.scale ?? presetScale ?? 1.15), 1.0, 2.5);
        const nextX = clamp(Number(op.x ?? clip.transform?.x ?? 0), -0.5, 0.5);
        const nextY = clamp(Number(op.y ?? clip.transform?.y ?? 0), -0.5, 0.5);

        clip.transform = normalizeTransform({ ...clip.transform, scale: nextScale, x: nextX, y: nextY }, clip.overlayMode);
        clip.jumpCutCover = {
          enabled: mode !== 'none',
          mode,
          scale: clip.transform.scale,
          x: clip.transform.x,
          y: clip.transform.y,
          transitionStyle: op.transitionStyle || 'hard',
          warning: checkJumpCutCropSafety(clip.transform)
        };
        return { clip };
      }

      // Alternating wide/close framing pattern across V1 clips
      const v1 = doc.tracks.find(t => t.trackId === 'V1');
      const punchScale = clamp(Number(op.scale ?? JUMP_CUT_PRESETS[mode]?.scale ?? 1.15), 1.0, 2.5);
      const updated = [];
      for (let i = 0; i < (v1?.clips || []).length; i++) {
        const clip = v1.clips[i];
        const useZoom = mode === 'alternate' ? (i % 2 === 1) : (mode !== 'none');
        const nextScale = useZoom ? punchScale : 1.0;
        clip.transform = normalizeTransform({
          ...clip.transform,
          scale: nextScale,
          x: op.x ?? clip.transform.x,
          y: op.y ?? clip.transform.y
        }, 'base');
        clip.jumpCutCover = {
          enabled: useZoom,
          mode,
          scale: clip.transform.scale,
          x: clip.transform.x,
          y: clip.transform.y,
          transitionStyle: op.transitionStyle || 'hard',
          warning: checkJumpCutCropSafety(clip.transform)
        };
        updated.push(clip);
      }
      return { updatedCount: updated.length, clips: updated };
    }

    case 'add_marker': {
      doc.markers = doc.markers || [];
      const marker = {
        markerId: op.markerId || createId('mkr'),
        timeSec: Math.max(0, round3(op.timeSec ?? 0)),
        label: String(op.label || 'Marker'),
        color: op.color || 'CYAN',
        source: op.source || 'manual'
      };
      doc.markers.push(marker);
      doc.markers.sort((a, b) => a.timeSec - b.timeSec);
      return { marker };
    }

    case 'remove_marker': {
      doc.markers = (doc.markers || []).filter(m => m.markerId !== op.markerId);
      return { removedMarkerId: op.markerId };
    }

    case 'update_track_state': {
      const track = doc.tracks.find(t => t.trackId === op.trackId);
      if (!track) throw new NotFoundError(`Track "${op.trackId}" not found.`);
      if (op.visible !== undefined) track.visible = Boolean(op.visible);
      if (op.muted !== undefined) track.muted = Boolean(op.muted);
      if (op.solo !== undefined) track.solo = Boolean(op.solo);
      if (op.locked !== undefined) track.locked = Boolean(op.locked);
      if (op.name !== undefined) track.name = String(op.name);
      return { track };
    }

    case 'add_track': {
      const kind = op.kind === 'audio' ? 'audio' : 'video';
      const prefix = kind === 'video' ? 'V' : 'A';
      const countOfKind = (doc.tracks || []).filter(t => t.kind === kind).length;
      const trackId = op.trackId || `${prefix}${countOfKind + 1}`;
      if (doc.tracks.some(t => t.trackId === trackId)) {
        throw new ValidationError(`Track "${trackId}" already exists.`);
      }
      const nextOrder = Math.max(0, ...(doc.tracks || []).map(t => t.order || 0)) + 1;
      const track = {
        trackId,
        kind,
        role: op.role || (kind === 'video' ? 'overlay' : 'extra_audio'),
        name: op.name || `${trackId} — Extra ${kind === 'video' ? 'Video' : 'Audio'}`,
        order: op.order ?? nextOrder,
        visible: true,
        muted: false,
        solo: false,
        locked: false,
        clips: []
      };
      doc.tracks.push(track);
      return { track };
    }

    default:
      throw new ValidationError(`Unsupported timeline operation type "${op.type}".`);
  }
}

/**
 * Total edited timeline duration across all visible/active clips.
 */
function computeTimelineDuration(doc) {
  let maxEnd = 0;
  for (const track of doc?.tracks || []) {
    if (track.kind === 'video' && track.visible === false) continue;
    for (const c of track.clips || []) {
      const end = round3((c.timelineStartSec || 0) + (c.durationSec || 0));
      if (end > maxEnd) maxEnd = end;
    }
  }
  return round3(maxEnd);
}

/**
 * Maps a source primary recording timestamp to edited timeline coordinates using V1 clips.
 */
function mapSourceTimeToTimeline(doc, sourceTimeSec) {
  const v1 = (doc?.tracks || []).find(t => t.trackId === 'V1');
  if (!v1 || v1.clips.length === 0) return 0;
  for (const c of v1.clips) {
    if (sourceTimeSec < c.sourceInSec) return round3(c.timelineStartSec);
    if (sourceTimeSec <= c.sourceOutSec) {
      return round3(c.timelineStartSec + (sourceTimeSec - c.sourceInSec));
    }
  }
  const last = v1.clips[v1.clips.length - 1];
  return round3(last.timelineStartSec + last.durationSec);
}

/**
 * Builds deterministic video & audio compositing plan shared by Frontend preview & FFmpeg render.
 */
function buildCompositingPlan(doc) {
  const tracks = [...(doc?.tracks || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
  const videoLayers = [];
  const audioTracksAll = tracks.filter(t => t.kind === 'audio');
  const anyAudioSolo = audioTracksAll.some(t => t.solo);
  const audioSegments = [];

  for (const track of tracks) {
    if (track.kind === 'video') {
      if (track.visible === false) continue;
      for (const clip of track.clips) {
        if (clip.visible === false) continue;
        videoLayers.push({
          trackId: track.trackId,
          order: track.order,
          clipId: clip.clipId,
          assetId: clip.assetId,
          kind: clip.kind,
          sourceInSec: clip.sourceInSec,
          sourceOutSec: clip.sourceOutSec,
          timelineStartSec: clip.timelineStartSec,
          timelineEndSec: round3(clip.timelineStartSec + clip.durationSec),
          durationSec: clip.durationSec,
          overlayMode: clip.overlayMode,
          pipPreset: clip.pipPreset,
          transform: clip.transform
        });
        // Include audio from V2/V3 B-roll clips only when explicitly unmuted AND track not muted
        if (track.trackId !== 'V1' && !track.muted && !clip.muted && clip.volume > 0 && clip.kind === 'video') {
          const asset = (doc.mediaLibrary || []).find(a => a.assetId === clip.assetId);
          if (!asset || asset.hasAudio !== false) {
            audioSegments.push({
              trackId: track.trackId,
              clipId: clip.clipId,
              assetId: clip.assetId,
              sourceInSec: clip.sourceInSec,
              sourceOutSec: clip.sourceOutSec,
              timelineStartSec: clip.timelineStartSec,
              durationSec: clip.durationSec,
              volume: clip.volume,
              fadeInSec: clip.fadeInSec || 0.015,
              fadeOutSec: clip.fadeOutSec || 0.015
            });
          }
        }
      }
    } else if (track.kind === 'audio') {
      if (track.muted) continue;
      if (anyAudioSolo && !track.solo) continue;
      for (const clip of track.clips) {
        if (clip.muted || clip.volume <= 0) continue;
        audioSegments.push({
          trackId: track.trackId,
          clipId: clip.clipId,
          assetId: clip.assetId,
          sourceInSec: clip.sourceInSec,
          sourceOutSec: clip.sourceOutSec,
          timelineStartSec: clip.timelineStartSec,
          durationSec: clip.durationSec,
          volume: clip.volume,
          fadeInSec: clip.fadeInSec ?? 0.015,
          fadeOutSec: clip.fadeOutSec ?? 0.015
        });
      }
    }
  }

  return {
    durationSec: computeTimelineDuration(doc),
    width: doc.width || 1920,
    height: doc.height || 1080,
    fps: doc.fps || 30,
    videoLayers,
    audioSegments
  };
}

module.exports = {
  MIN_CLIP_DURATION_SEC,
  JUMP_CUT_PRESETS,
  PIP_CORNER_PRESETS,
  OVERLAY_MODES,
  checkJumpCutCropSafety,
  normalizeTransform,
  createClip,
  createTimelineDocument,
  registerMediaAssetInDocument,
  syncBaseTracksFromKeepRanges,
  snapTimeToTimeline,
  applyTimelineOperation,
  computeTimelineDuration,
  mapSourceTimeToTimeline,
  buildCompositingPlan
};
