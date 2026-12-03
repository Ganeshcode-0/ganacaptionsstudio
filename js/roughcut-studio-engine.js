/**
 * Gana Captions Studio — Client-Side Rough Cut Studio Engine
 *
 * Powers #workspaceRoughCut cleanly in browser & Node test environments:
 *   1. Script Match & Alternate Take Alignment (paste/import script vs recording transcript)
 *   2. Unified Multi-Track Timeline Document (V1, V2, V3, A1, A2 + future tracks)
 *   3. Manual Editing Ops (Split, Trim, Move, Duplicate, Delete, Ripple Delete, Snap, Markers)
 *   4. Jump-Cut Cover & Punch-In framing (1.05x..1.25x, Custom, Alternate, B-roll/Cutaway cover)
 *   5. Isolated IndexedDB Blob Storage for Gallery Assets (never stores blobs in localStorage)
 *   6. Composite Preview Box Calculator matching backend FFmpeg renderMultiTrackRoughCut
 */

(function initRoughCutStudioEngine(globalScope) {
  'use strict';

  const MIN_CLIP_DURATION_SEC = 0.08;
  const JUMP_CUT_PRESETS = {
    none: { scale: 1.0, label: 'No Zoom (Original)' },
    subtle_punch: { scale: 1.05, label: 'Subtle Punch-In (1.05x)' },
    punch_110: { scale: 1.10, label: 'Light Punch-In (1.10x)' },
    medium_punch: { scale: 1.15, label: 'Medium Punch-In (1.15x)' },
    strong_punch: { scale: 1.25, label: 'Strong Punch-In (1.25x)' }
  };

  const PIP_CORNER_PRESETS = {
    top_right: { x: 0.66, y: 0.04, widthNorm: 0.30, heightNorm: 0.30 },
    top_left: { x: 0.04, y: 0.04, widthNorm: 0.30, heightNorm: 0.30 },
    bottom_right: { x: 0.66, y: 0.66, widthNorm: 0.30, heightNorm: 0.30 },
    bottom_left: { x: 0.04, y: 0.66, widthNorm: 0.30, heightNorm: 0.30 },
    center: { x: 0.25, y: 0.25, widthNorm: 0.50, heightNorm: 0.50 }
  };

  const OVERLAY_MODES = ['base', 'pip', 'fullscreen_broll', 'split_screen', 'custom', 'cutaway'];

  const FUZZY_SYNONYMS = {
    "we're": 'we', were: 'we', going: 'go', gonna: 'go', wanna: 'want',
    editing: 'edit', edited: 'edit', videos: 'video', captions: 'caption',
    exporting: 'export', save: 'export', launch: 'open', select: 'choose', pick: 'choose'
  };

  function round3(v) {
    return Math.round((Number(v) || 0) * 1000) / 1000;
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function createId(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function normalizeScriptTokens(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .split(/\s+/)
      .map(t => t.replace(/[^\p{L}\p{M}\p{N}]/gu, ''))
      .filter(Boolean)
      .map(t => FUZZY_SYNONYMS[t] || t);
  }

  // ─── 1. Script Match & Alternate Take Alignment ────────────────────────────

  function parseScriptDocument(rawScript, meta = {}) {
    if (typeof rawScript !== 'string' || !rawScript.trim()) {
      throw new Error('Script text must be non-empty.');
    }
    const cleaned = rawScript
      .replace(/^\d+\r?\n\d{1,2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*[^\r\n]+\r?\n/gm, '')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\r\n/g, '\n')
      .trim();

    const rawParagraphs = cleaned.split(/\n\s*\n+/).map(p => p.replace(/\n+/g, ' ').trim()).filter(Boolean);
    const paragraphs = [];
    const sentences = [];

    rawParagraphs.forEach((paraText, pIdx) => {
      const paragraphId = `para_${pIdx + 1}`;
      const rawSents = paraText.split(/(?<=[.!?।])\s+/).map(s => s.trim()).filter(Boolean);
      const paraSentenceIds = [];

      rawSents.forEach((sentText) => {
        const scriptSentenceId = `scr_${sentences.length + 1}`;
        paraSentenceIds.push(scriptSentenceId);
        sentences.push({
          scriptSentenceId,
          paragraphId,
          orderIndex: sentences.length,
          text: sentText,
          tokens: normalizeScriptTokens(sentText)
        });
      });

      paragraphs.push({
        paragraphId,
        orderIndex: pIdx,
        text: paraText,
        sentenceIds: paraSentenceIds,
        tokens: normalizeScriptTokens(paraText)
      });
    });

    return {
      scriptId: meta.scriptId || createId('scr'),
      title: meta.title || 'Attached Script',
      rawText: rawScript,
      paragraphs,
      sentences,
      attachedAt: new Date().toISOString()
    };
  }

  function computeTokenAlignment(scriptTokens, spokenTokens) {
    const m = scriptTokens.length;
    const n = spokenTokens.length;
    if (m === 0 || n === 0) {
      return { lcs: 0, sharedPrefix: 0, scriptCoverage: 0, spokenPrecision: 0, score: 0, isPrefixOnly: false };
    }
    const dp = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
    for (let i = 1; i <= m; i++) {
      for (let j = 1; j <= n; j++) {
        if (scriptTokens[i - 1] === spokenTokens[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
        else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
    const lcs = dp[m][n];
    const scriptCoverage = lcs / m;
    const spokenPrecision = lcs / n;
    const f1 = (scriptCoverage + spokenPrecision) > 0 ? (2 * scriptCoverage * spokenPrecision) / (scriptCoverage + spokenPrecision) : 0;

    let sharedPrefix = 0;
    for (let k = 0; k < Math.min(m, n); k++) {
      if (scriptTokens[k] === spokenTokens[k]) sharedPrefix++;
      else break;
    }
    const isPrefixOnly = sharedPrefix >= 2 && scriptCoverage < 0.62 && n < m;
    const score = isPrefixOnly
      ? Math.max(f1, 0.45 * (sharedPrefix / Math.max(2, Math.min(m, n))) + 0.35 * spokenPrecision)
      : (0.55 * f1 + 0.30 * scriptCoverage + 0.15 * spokenPrecision);

    return {
      lcs,
      sharedPrefix,
      scriptCoverage: round3(scriptCoverage),
      spokenPrecision: round3(spokenPrecision),
      score: round3(Math.min(1, score)),
      isPrefixOnly
    };
  }

  function alignScriptToTranscript({ script, transcript, manualOverrides = {} } = {}) {
    const parsedScript = script && Array.isArray(script.sentences)
      ? script
      : parseScriptDocument(typeof script === 'string' ? script : script?.rawText || '');

    const spokenSentences = Array.isArray(transcript?.sentences) ? transcript.sentences : [];
    const words = Array.isArray(transcript?.words) ? transcript.words : [];

    const matches = [];
    const candidatesPerScript = new Map();
    const extraSpeech = [];
    const uncertainMatches = [];

    for (let spIdx = 0; spIdx < spokenSentences.length; spIdx++) {
      const sp = spokenSentences[spIdx];
      const spTokens = normalizeScriptTokens(sp.text);
      const spWords = words.filter(w => (w.startSec >= sp.startSec - 0.05 && w.endSec <= sp.endSec + 0.05));
      const avgConf = spWords.length > 0
        ? spWords.reduce((sum, w) => sum + (Number(w.confidence) || 0.85), 0) / spWords.length
        : 0.85;
      const isTruncatedPunct = /(?:\.\.\.|…|--|—)$/.test(String(sp.text || '').trim());

      const manualId = manualOverrides[sp.sentenceId] || null;
      let bestScript = null;
      let bestAlign = { score: 0, scriptCoverage: 0, spokenPrecision: 0, isPrefixOnly: false };

      if (manualId) {
        bestScript = parsedScript.sentences.find(s => s.scriptSentenceId === manualId) || null;
        if (bestScript) {
          bestAlign = computeTokenAlignment(bestScript.tokens, spTokens);
          bestAlign.score = Math.max(0.85, bestAlign.score);
        }
      } else {
        for (const sc of parsedScript.sentences) {
          const al = computeTokenAlignment(sc.tokens, spTokens);
          if (al.score > bestAlign.score) {
            bestAlign = al;
            bestScript = sc;
          }
        }
        for (const para of parsedScript.paragraphs) {
          if (para.sentenceIds.length < 2) continue;
          const alP = computeTokenAlignment(para.tokens, spTokens);
          if (alP.score > bestAlign.score + 0.05) {
            const firstS = parsedScript.sentences.find(s => s.scriptSentenceId === para.sentenceIds[0]);
            bestAlign = alP;
            bestScript = { ...firstS, text: para.text, coveredSentenceIds: para.sentenceIds };
          }
        }
      }

      if (bestScript && bestAlign.score >= 0.42) {
        const isTruncated = manualId ? Boolean(isTruncatedPunct) : Boolean(isTruncatedPunct || bestAlign.isPrefixOnly || bestAlign.scriptCoverage < 0.58);
        const isUncertain = !manualId && bestAlign.score >= 0.42 && bestAlign.score < 0.62 && !bestAlign.isPrefixOnly;
        const status = isTruncated ? 'incomplete_take' : (isUncertain ? 'uncertain_match' : 'matched');

        const rec = {
          matchId: `sm_${sp.sentenceId}`,
          spokenSentenceId: sp.sentenceId,
          spokenOrderIndex: spIdx,
          sourceStartSec: sp.startSec,
          sourceEndSec: sp.endSec,
          transcriptExcerpt: sp.text,
          scriptSentenceId: bestScript.scriptSentenceId,
          coveredSentenceIds: bestScript.coveredSentenceIds || [bestScript.scriptSentenceId],
          scriptOrderIndex: bestScript.orderIndex,
          scriptExcerpt: bestScript.text,
          status,
          confidence: bestAlign.score,
          scriptCoverage: bestAlign.scriptCoverage,
          isTruncated,
          avgConfidence: round3(avgConf),
          explanation: isTruncated
            ? `Incomplete take covering ${Math.round(bestAlign.scriptCoverage * 100)}% of script line.`
            : (isUncertain
              ? `Uncertain fuzzy match (${Math.round(bestAlign.score * 100)}%); assign manually if needed.`
              : `Matched script sentence (${Math.round(bestAlign.score * 100)}% match).`),
          suggestedAction: isTruncated ? 'cut' : 'keep',
          reviewStatus: 'pending'
        };
        matches.push(rec);
        if (isUncertain) uncertainMatches.push(rec);
        for (const cid of rec.coveredSentenceIds) {
          if (!candidatesPerScript.has(cid)) candidatesPerScript.set(cid, []);
          candidatesPerScript.get(cid).push(rec);
        }
      } else {
        const extra = {
          matchId: `sm_extra_${sp.sentenceId}`,
          spokenSentenceId: sp.sentenceId,
          spokenOrderIndex: spIdx,
          sourceStartSec: sp.startSec,
          sourceEndSec: sp.endSec,
          transcriptExcerpt: sp.text,
          scriptSentenceId: null,
          coveredSentenceIds: [],
          scriptOrderIndex: null,
          scriptExcerpt: null,
          status: 'extra_speech',
          confidence: bestAlign.score,
          scriptCoverage: 0,
          isTruncated: false,
          avgConfidence: round3(avgConf),
          explanation: 'Unscripted speech outside script; flagged for review and never auto-deleted.',
          suggestedAction: 'review_extra',
          reviewStatus: 'pending'
        };
        matches.push(extra);
        extraSpeech.push(extra);
      }
    }

    const missingScriptSentences = parsedScript.sentences
      .filter(sc => !candidatesPerScript.has(sc.scriptSentenceId))
      .map(sc => ({
        scriptSentenceId: sc.scriptSentenceId,
        orderIndex: sc.orderIndex,
        scriptExcerpt: sc.text,
        status: 'missing_script',
        suggestedAction: 'info_missing',
        explanation: 'Script line not detected in recording (informational only; never produces a cut).'
      }));

    const alternateTakeGroups = [];
    const seenSigs = new Set();
    for (const [scId, takes] of candidatesPerScript.entries()) {
      if (takes.length < 2) continue;
      const sig = takes.map(t => t.spokenSentenceId).join('|');
      if (seenSigs.has(sig)) continue;
      seenSigs.add(sig);

      const ranked = takes.map((t, i) => ({
        takeNumber: i + 1,
        matchId: t.matchId,
        spokenSentenceId: t.spokenSentenceId,
        sourceStartSec: t.sourceStartSec,
        sourceEndSec: t.sourceEndSec,
        transcriptExcerpt: t.transcriptExcerpt,
        scriptCoverage: t.scriptCoverage,
        isTruncated: t.isTruncated,
        avgConfidence: t.avgConfidence,
        compositeScore: round3(0.45 * t.scriptCoverage + 0.55 * t.avgConfidence - (t.isTruncated ? 0.25 : 0))
      })).sort((a, b) => b.compositeScore - a.compositeScore);

      const preferred = ranked[0];
      alternateTakeGroups.push({
        groupId: `alt_${scId}`,
        scriptSentenceId: scId,
        scriptExcerpt: takes[0].scriptExcerpt,
        preferredTakeId: preferred.spokenSentenceId,
        preferredMatchId: preferred.matchId,
        recommendationReason: `Prefer Take #${preferred.takeNumber} (${preferred.sourceStartSec.toFixed(2)}s-${preferred.sourceEndSec.toFixed(2)}s) for highest script coverage & clarity.`,
        takes: ranked
      });

      for (const take of takes) {
        if (take.spokenSentenceId !== preferred.spokenSentenceId) {
          if (!take.isTruncated) {
            take.status = 'possible_repetition';
            take.suggestedAction = 'review_duplicate';
          }
          take.preferredTakeId = preferred.spokenSentenceId;
        } else {
          take.isBestMatchingTake = true;
        }
      }
    }

    const outOfOrderSections = [];
    let maxSeen = -1;
    for (const m of matches) {
      if (m.scriptOrderIndex === null || m.status === 'incomplete_take' || m.status === 'possible_repetition') continue;
      if (m.scriptOrderIndex < maxSeen) {
        m.isOutOfOrder = true;
        outOfOrderSections.push(m);
      } else {
        maxSeen = m.scriptOrderIndex;
      }
    }

    return {
      script: parsedScript,
      matches,
      missingScriptSentences,
      extraSpeech,
      alternateTakeGroups,
      outOfOrderSections,
      uncertainMatches,
      summary: {
        matchedCount: matches.filter(m => m.status === 'matched').length,
        missingScriptCount: missingScriptSentences.length,
        extraSpeechCount: extraSpeech.length,
        alternateTakeGroupCount: alternateTakeGroups.length,
        incompleteTakeCount: matches.filter(m => m.status === 'incomplete_take').length,
        outOfOrderCount: outOfOrderSections.length,
        uncertainMatchCount: uncertainMatches.length
      }
    };
  }

  // ─── 2. Unified Multi-Track Timeline Document & Manual Ops ─────────────────

  function checkJumpCutCropSafety(transform = {}) {
    const scale = Number(transform.scale ?? 1.0);
    const x = Math.abs(Number(transform.x ?? 0));
    const y = Math.abs(Number(transform.y ?? 0));
    const crop = transform.crop || { x: 0, y: 0, width: 1, height: 1 };
    if (crop.width < 0.45 || crop.height < 0.45) {
      return 'Aggressive crop (<45% frame area): verify subject remains in view (manual framing).';
    }
    if (scale > 1.28) {
      return `Strong zoom (${scale.toFixed(2)}x) reduces headroom; check X/Y framing in preview (manual framing; no automatic face tracking).`;
    }
    if (scale > 1.0 && (x > 0.38 || y > 0.38)) {
      return 'Pan offset pushes crop near frame edge; verify framing in preview (manual framing; no automatic face tracking).';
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
      crop: { x: round3(cropX), y: round3(cropY), width: round3(cropW), height: round3(cropH) }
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
      jumpCutCover
    };
  }

  function createTimelineDocument({ sourceDurationSec = 0, primaryAssetId = 'primary_source', primaryAssetMeta = null, fps = 30, width = 1920, height = 1080 } = {}) {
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
        processingState: 'ready'
      });
    }

    return {
      schemaVersion: 2,
      primaryAssetId,
      sourceDurationSec: dur,
      fps: Number(fps) || 30,
      width: Number(width) || 1920,
      height: Number(height) || 1080,
      mediaLibrary,
      tracks: [
        { trackId: 'V1', kind: 'video', role: 'main', name: 'V1 — Main Video', order: 1, visible: true, muted: false, solo: false, locked: false, clips: dur >= MIN_CLIP_DURATION_SEC ? [createClip({ trackId: 'V1', assetId: primaryAssetId, label: 'Main Video', sourceInSec: 0, sourceOutSec: dur, timelineStartSec: 0 })] : [] },
        { trackId: 'V2', kind: 'video', role: 'broll', name: 'V2 — B-Roll & Overlays', order: 2, visible: true, muted: true, solo: false, locked: false, clips: [] },
        { trackId: 'V3', kind: 'video', role: 'cutaway', name: 'V3 — Cutaway & Extra Layer', order: 3, visible: true, muted: true, solo: false, locked: false, clips: [] },
        { trackId: 'A1', kind: 'audio', role: 'main_audio', name: 'A1 — Main Audio', order: 4, visible: true, muted: false, solo: false, locked: false, clips: dur >= MIN_CLIP_DURATION_SEC ? [createClip({ trackId: 'A1', assetId: primaryAssetId, kind: 'audio', label: 'Main Audio', sourceInSec: 0, sourceOutSec: dur, timelineStartSec: 0 })] : [] },
        { trackId: 'A2', kind: 'audio', role: 'extra_audio', name: 'A2 — Additional Audio', order: 5, visible: true, muted: false, solo: false, locked: false, clips: [] }
      ],
      markers: [],
      settings: { snapping: true, snapToleranceSec: 0.15, zoom: 1.0, transitionStyle: 'none' }
    };
  }

  function registerMediaAssetInDocument(doc, assetMeta = {}) {
    if (!assetMeta || !assetMeta.fileName) throw new Error('Asset fileName required.');
    const mediaType = ['video', 'image', 'audio'].includes(assetMeta.mediaType) ? assetMeta.mediaType : 'video';
    const asset = {
      assetId: assetMeta.assetId || createId('asset'),
      fileName: String(assetMeta.fileName),
      role: assetMeta.role || (mediaType === 'audio' ? 'extra_audio' : (mediaType === 'image' ? 'image' : 'broll')),
      mediaType,
      durationSec: round3(mediaType === 'image' ? Math.max(0.5, Number(assetMeta.durationSec) || 5.0) : Math.max(0.1, Number(assetMeta.durationSec) || 0)),
      width: Number(assetMeta.width) || (mediaType === 'audio' ? null : 1920),
      height: Number(assetMeta.height) || (mediaType === 'audio' ? null : 1080),
      fps: mediaType === 'video' ? (Number(assetMeta.fps) || doc.fps || 30) : null,
      hasAudio: mediaType === 'video' ? Boolean(assetMeta.hasAudio ?? true) : (mediaType === 'audio'),
      storageMode: ['local-first', 'r2', 'byos'].includes(assetMeta.storageMode) ? assetMeta.storageMode : 'local-first',
      processingState: assetMeta.processingState || 'ready'
    };
    doc.mediaLibrary = doc.mediaLibrary || [];
    const idx = doc.mediaLibrary.findIndex(m => m.assetId === asset.assetId);
    if (idx >= 0) doc.mediaLibrary[idx] = asset;
    else doc.mediaLibrary.push(asset);
    return asset;
  }

  function findClip(doc, clipId) {
    for (const track of doc.tracks || []) {
      const idx = track.clips.findIndex(c => c.clipId === clipId);
      if (idx >= 0) return { track, clip: track.clips[idx], index: idx };
    }
    throw new Error(`Timeline clip "${clipId}" not found.`);
  }

  function syncBaseTracksFromKeepRanges(doc, keepRanges = [], { primaryAssetId } = {}) {
    const assetId = primaryAssetId || doc.primaryAssetId || 'primary_source';
    const v1 = doc.tracks.find(t => t.trackId === 'V1');
    const a1 = doc.tracks.find(t => t.trackId === 'A1');
    if (!v1 || !a1) return doc;

    const prevV1 = new Map(v1.clips.map(c => [round3(c.sourceInSec), c]));
    const prevA1 = new Map(a1.clips.map(c => [round3(c.sourceInSec), c]));
    const nextV1 = [];
    const nextA1 = [];
    let cursor = 0;

    keepRanges.forEach((seg, i) => {
      const startSec = round3(seg.startSec);
      const endSec = round3(seg.endSec);
      const dur = round3(endSec - startSec);
      if (dur < MIN_CLIP_DURATION_SEC) return;
      const pv = prevV1.get(startSec);
      const pa = prevA1.get(startSec);
      nextV1.push(createClip({
        clipId: pv?.clipId,
        trackId: 'V1',
        assetId: pv?.assetId || assetId,
        label: pv?.label || `Main Seg ${i + 1}`,
        sourceInSec: startSec,
        sourceOutSec: endSec,
        timelineStartSec: round3(cursor),
        transform: pv?.transform || {},
        jumpCutCover: pv?.jumpCutCover || {},
        muted: pv?.muted ?? false,
        volume: pv?.volume ?? 1.0,
        visible: pv?.visible ?? true
      }));
      nextA1.push(createClip({
        clipId: pa?.clipId,
        trackId: 'A1',
        assetId: pa?.assetId || assetId,
        kind: 'audio',
        label: pa?.label || `Audio Seg ${i + 1}`,
        sourceInSec: startSec,
        sourceOutSec: endSec,
        timelineStartSec: round3(cursor),
        muted: pa?.muted ?? false,
        volume: pa?.volume ?? 1.0
      }));
      cursor = round3(cursor + dur);
    });

    v1.clips = nextV1;
    a1.clips = nextA1;
    return doc;
  }

  function snapTimeToTimeline(doc, targetSec, ignoreClipId = null) {
    const t = Math.max(0, round3(targetSec));
    if (!doc.settings?.snapping) return t;
    const tol = Number(doc.settings.snapToleranceSec ?? 0.15);
    const points = [0];
    for (const tr of doc.tracks || []) {
      for (const c of tr.clips) {
        if (c.clipId === ignoreClipId) continue;
        points.push(c.timelineStartSec, round3(c.timelineStartSec + c.durationSec));
      }
    }
    for (const m of doc.markers || []) points.push(m.timeSec);
    let best = t;
    let minDiff = tol + 0.0001;
    for (const p of points) {
      const d = Math.abs(p - t);
      if (d < minDiff) { minDiff = d; best = round3(p); }
    }
    return best;
  }

  function applyTimelineOperation(doc, op) {
    if (!op || !op.type) throw new Error('Operation type required.');
    switch (op.type) {
      case 'split_clip': {
        const { track, clip, index } = findClip(doc, op.clipId);
        const splitSec = round3(op.timelineSec);
        const clipEnd = round3(clip.timelineStartSec + clip.durationSec);
        if (splitSec <= clip.timelineStartSec + MIN_CLIP_DURATION_SEC || splitSec >= clipEnd - MIN_CLIP_DURATION_SEC) {
          throw new Error('Split timestamp outside valid clip bounds.');
        }
        const leftDur = round3(splitSec - clip.timelineStartSec);
        const leftClip = createClip({ ...clip, sourceOutSec: round3(clip.sourceInSec + leftDur), timelineStartSec: clip.timelineStartSec });
        const rightClip = createClip({ ...clip, clipId: createId('clip'), sourceInSec: round3(clip.sourceInSec + leftDur), sourceOutSec: clip.sourceOutSec, timelineStartSec: splitSec, label: `${clip.label} (Part 2)` });
        track.clips.splice(index, 1, leftClip, rightClip);
        return { leftClip, rightClip };
      }
      case 'trim_clip': {
        const { track, clip } = findClip(doc, op.clipId);
        const asset = (doc.mediaLibrary || []).find(a => a.assetId === clip.assetId);
        const maxDur = asset?.mediaType === 'image' ? Infinity : (asset?.durationSec || doc.sourceDurationSec || Infinity);
        const newStart = op.timelineStartSec !== undefined
          ? clamp(snapTimeToTimeline(doc, op.timelineStartSec, clip.clipId), 0, round3(clip.timelineStartSec + clip.durationSec - MIN_CLIP_DURATION_SEC))
          : clip.timelineStartSec;
        const delta = round3(newStart - clip.timelineStartSec);
        const newEnd = op.timelineEndSec !== undefined
          ? Math.max(round3(newStart + MIN_CLIP_DURATION_SEC), snapTimeToTimeline(doc, op.timelineEndSec, clip.clipId))
          : round3(clip.timelineStartSec + clip.durationSec);
        const sIn = clamp(round3(clip.sourceInSec + delta), 0, maxDur);
        const sOut = clamp(round3(sIn + (newEnd - newStart)), round3(sIn + MIN_CLIP_DURATION_SEC), maxDur);
        clip.timelineStartSec = newStart;
        clip.sourceInSec = sIn;
        clip.sourceOutSec = sOut;
        clip.durationSec = round3(sOut - sIn);
        track.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
        return { clip };
      }
      case 'move_clip': {
        const { track, clip, index } = findClip(doc, op.clipId);
        let targetTrack = track;
        if (op.targetTrackId && op.targetTrackId !== track.trackId) {
          targetTrack = doc.tracks.find(t => t.trackId === op.targetTrackId);
          if (!targetTrack || targetTrack.kind !== track.kind) throw new Error('Incompatible target track.');
          track.clips.splice(index, 1);
          clip.trackId = targetTrack.trackId;
          targetTrack.clips.push(clip);
        }
        clip.timelineStartSec = op.useSnap === false ? Math.max(0, round3(op.timelineStartSec)) : Math.max(0, snapTimeToTimeline(doc, op.timelineStartSec, clip.clipId));
        targetTrack.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
        return { clip };
      }
      case 'duplicate_clip': {
        const { track, clip } = findClip(doc, op.clipId);
        const start = op.timelineStartSec !== undefined ? Math.max(0, round3(op.timelineStartSec)) : round3(clip.timelineStartSec + clip.durationSec);
        const dup = createClip({ ...clip, clipId: createId('clip'), timelineStartSec: start, label: `${clip.label} (Copy)` });
        track.clips.push(dup);
        track.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
        return { clip: dup };
      }
      case 'delete_clip': {
        const { track, index } = findClip(doc, op.clipId);
        return { removed: track.clips.splice(index, 1)[0] };
      }
      case 'ripple_delete_clip': {
        const { track, clip, index } = findClip(doc, op.clipId);
        const gap = clip.durationSec;
        const pivot = clip.timelineStartSec;
        track.clips.splice(index, 1);
        for (const c of track.clips) if (c.timelineStartSec > pivot) c.timelineStartSec = Math.max(0, round3(c.timelineStartSec - gap));
        if (op.rippleLinkedAudio !== false && track.trackId === 'V1') {
          const a1 = doc.tracks.find(t => t.trackId === 'A1');
          if (a1) {
            a1.clips = a1.clips.filter(ac => !(Math.abs(ac.timelineStartSec - pivot) < 0.05 && Math.abs(ac.durationSec - gap) < 0.05));
            for (const ac of a1.clips) if (ac.timelineStartSec > pivot) ac.timelineStartSec = Math.max(0, round3(ac.timelineStartSec - gap));
          }
        }
        return { removed: clip, shiftedSec: gap };
      }
      case 'add_overlay_clip': {
        const trackId = op.trackId || 'V2';
        const track = doc.tracks.find(t => t.trackId === trackId);
        if (!track) throw new Error(`Track "${trackId}" not found.`);
        const asset = (doc.mediaLibrary || []).find(a => a.assetId === op.assetId);
        if (!asset && op.assetId !== doc.primaryAssetId) throw new Error(`Media asset "${op.assetId}" not registered.`);
        const tlStart = Math.max(0, snapTimeToTimeline(doc, op.timelineStartSec ?? 0));
        const dur = op.durationSec !== undefined ? Number(op.durationSec) : (asset?.durationSec || 4.0);
        const srcIn = Math.max(0, round3(op.sourceInSec ?? 0));
        const maxDur = asset?.mediaType === 'image' ? 3600 : (asset?.durationSec || 3600);
        const srcOut = Math.min(maxDur, round3(op.sourceOutSec ?? (srcIn + dur)));
        const overlayMode = track.kind === 'audio' ? 'base' : (op.overlayMode || 'pip');
        const clip = createClip({
          clipId: op.clipId,
          trackId,
          assetId: op.assetId,
          kind: track.kind === 'audio' ? 'audio' : (asset?.mediaType || op.kind || 'video'),
          label: op.label || asset?.fileName || 'Overlay',
          sourceInSec: srcIn,
          sourceOutSec: srcOut,
          timelineStartSec: tlStart,
          overlayMode,
          pipPreset: op.pipPreset || (overlayMode === 'pip' ? 'top_right' : null),
          transform: op.transform || {},
          muted: op.muted !== undefined ? Boolean(op.muted) : (track.kind === 'video'),
          volume: op.volume ?? (track.kind === 'video' ? 0.0 : 1.0)
        });
        track.clips.push(clip);
        track.clips.sort((a, b) => a.timelineStartSec - b.timelineStartSec);
        return { clip };
      }
      case 'update_clip_transform': {
        const { clip } = findClip(doc, op.clipId);
        if (op.overlayMode && OVERLAY_MODES.includes(op.overlayMode)) clip.overlayMode = op.overlayMode;
        if (op.pipPreset !== undefined) clip.pipPreset = op.pipPreset;
        clip.transform = normalizeTransform({ ...clip.transform, ...(op.transform || {}) }, clip.overlayMode, op.pipPreset || clip.pipPreset);
        if (clip.jumpCutCover) clip.jumpCutCover.warning = checkJumpCutCropSafety(clip.transform);
        return { clip };
      }
      case 'update_clip_audio': {
        const { clip } = findClip(doc, op.clipId);
        if (op.muted !== undefined) clip.muted = Boolean(op.muted);
        if (op.volume !== undefined) clip.volume = round3(clamp(Number(op.volume), 0, 2.0));
        return { clip };
      }
      case 'apply_jump_cut_cover': {
        const mode = op.mode || 'medium_punch';
        if (op.clipId) {
          const { clip } = findClip(doc, op.clipId);
          const nextScale = mode === 'none' ? 1.0 : clamp(Number(op.scale ?? JUMP_CUT_PRESETS[mode]?.scale ?? 1.15), 1.0, 2.5);
          clip.transform = normalizeTransform({ ...clip.transform, scale: nextScale, x: op.x ?? clip.transform.x, y: op.y ?? clip.transform.y }, clip.overlayMode);
          clip.jumpCutCover = { enabled: mode !== 'none', mode, scale: clip.transform.scale, x: clip.transform.x, y: clip.transform.y, transitionStyle: op.transitionStyle || 'hard', warning: checkJumpCutCropSafety(clip.transform) };
          return { clip };
        }
        const v1 = doc.tracks.find(t => t.trackId === 'V1');
        const punchScale = clamp(Number(op.scale ?? JUMP_CUT_PRESETS[mode]?.scale ?? 1.15), 1.0, 2.5);
        for (let i = 0; i < (v1?.clips || []).length; i++) {
          const c = v1.clips[i];
          const useZoom = mode === 'alternate' ? (i % 2 === 1) : (mode !== 'none');
          c.transform = normalizeTransform({ ...c.transform, scale: useZoom ? punchScale : 1.0, x: op.x ?? c.transform.x, y: op.y ?? c.transform.y }, 'base');
          c.jumpCutCover = { enabled: useZoom, mode, scale: c.transform.scale, x: c.transform.x, y: c.transform.y, transitionStyle: op.transitionStyle || 'hard', warning: checkJumpCutCropSafety(c.transform) };
        }
        return { updatedCount: v1?.clips.length || 0 };
      }
      case 'add_marker': {
        doc.markers = doc.markers || [];
        const marker = { markerId: op.markerId || createId('mkr'), timeSec: Math.max(0, round3(op.timeSec ?? 0)), label: String(op.label || 'Marker'), color: op.color || 'CYAN' };
        doc.markers.push(marker);
        doc.markers.sort((a, b) => a.timeSec - b.timeSec);
        return { marker };
      }
      case 'remove_marker':
        doc.markers = (doc.markers || []).filter(m => m.markerId !== op.markerId);
        return { removedMarkerId: op.markerId };
      case 'update_track_state': {
        const track = doc.tracks.find(t => t.trackId === op.trackId);
        if (!track) throw new Error(`Track "${op.trackId}" not found.`);
        if (op.visible !== undefined) track.visible = Boolean(op.visible);
        if (op.muted !== undefined) track.muted = Boolean(op.muted);
        if (op.solo !== undefined) track.solo = Boolean(op.solo);
        if (op.locked !== undefined) track.locked = Boolean(op.locked);
        return { track };
      }
      case 'add_track': {
        const kind = op.kind === 'audio' ? 'audio' : 'video';
        const prefix = kind === 'video' ? 'V' : 'A';
        const trackId = op.trackId || `${prefix}${doc.tracks.filter(t => t.kind === kind).length + 1}`;
        const track = { trackId, kind, role: kind === 'video' ? 'overlay' : 'extra_audio', name: op.name || `${trackId} — Extra Track`, order: doc.tracks.length + 1, visible: true, muted: false, solo: false, locked: false, clips: [] };
        doc.tracks.push(track);
        return { track };
      }
      default:
        throw new Error(`Unsupported timeline op "${op.type}".`);
    }
  }

  function computeTimelineDuration(doc) {
    let maxEnd = 0;
    for (const tr of doc?.tracks || []) {
      if (tr.kind === 'video' && tr.visible === false) continue;
      for (const c of tr.clips || []) maxEnd = Math.max(maxEnd, round3((c.timelineStartSec || 0) + (c.durationSec || 0)));
    }
    return round3(maxEnd);
  }

  function buildCompositingPlan(doc) {
    const tracks = [...(doc?.tracks || [])].sort((a, b) => (a.order || 0) - (b.order || 0));
    const videoLayers = [];
    const audioSegments = [];
    const anySolo = tracks.filter(t => t.kind === 'audio').some(t => t.solo);

    for (const tr of tracks) {
      if (tr.kind === 'video') {
        if (tr.visible === false) continue;
        for (const c of tr.clips) {
          if (c.visible === false) continue;
          videoLayers.push({ ...c, order: tr.order, timelineEndSec: round3(c.timelineStartSec + c.durationSec) });
          if (tr.trackId !== 'V1' && !tr.muted && !c.muted && c.volume > 0 && c.kind === 'video') {
            audioSegments.push(c);
          }
        }
      } else if (tr.kind === 'audio') {
        if (tr.muted || (anySolo && !tr.solo)) continue;
        for (const c of tr.clips) if (!c.muted && c.volume > 0) audioSegments.push(c);
      }
    }
    return { durationSec: computeTimelineDuration(doc), width: doc.width || 1920, height: doc.height || 1080, fps: doc.fps || 30, videoLayers, audioSegments };
  }

  /**
   * Draws composited video frame at timeSec onto a Canvas 2D context using identical transform boxes
   * as backend FFmpeg renderMultiTrackRoughCut (guaranteeing preview/render framing consistency).
   */
  function renderCompositePreviewFrame(ctx, canvasWidth, canvasHeight, plan, timeSec, mediaElementsMap) {
    if (!ctx || !plan) return;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const active = (plan.videoLayers || [])
      .filter(l => timeSec >= l.timelineStartSec && timeSec < l.timelineEndSec)
      .sort((a, b) => (a.order || 0) - (b.order || 0));

    for (const layer of active) {
      const el = mediaElementsMap?.get ? mediaElementsMap.get(layer.assetId) : null;
      if (!el) continue;
      const tf = layer.transform || {};
      const crop = tf.crop || { x: 0, y: 0, width: 1, height: 1 };
      const natW = el.videoWidth || el.naturalWidth || canvasWidth;
      const natH = el.videoHeight || el.naturalHeight || canvasHeight;
      if (!natW || !natH) continue;

      const sx = crop.x * natW;
      const sy = crop.y * natH;
      const sw = crop.width * natW;
      const sh = crop.height * natH;

      ctx.save();
      ctx.globalAlpha = Math.max(0.05, Math.min(1, Number(tf.opacity ?? 1)));

      const mode = layer.overlayMode || 'base';
      if (mode === 'base' || mode === 'fullscreen_broll' || mode === 'cutaway') {
        const z = Math.max(1.0, Math.min(2.5, Number(tf.scale ?? 1.0)));
        const cropZoomW = sw / z;
        const cropZoomH = sh / z;
        const zoomOffsetX = sx + clamp(((sw - cropZoomW) / 2) + (Number(tf.x || 0) * (sw - cropZoomW)), 0, Math.max(0, sw - cropZoomW));
        const zoomOffsetY = sy + clamp(((sh - cropZoomH) / 2) + (Number(tf.y || 0) * (sh - cropZoomH)), 0, Math.max(0, sh - cropZoomH));
        ctx.drawImage(el, zoomOffsetX, zoomOffsetY, cropZoomW, cropZoomH, 0, 0, canvasWidth, canvasHeight);
      } else {
        const boxW = canvasWidth * (tf.widthNorm ?? (mode === 'split_screen' ? 0.5 : 0.3));
        const boxH = canvasHeight * (tf.heightNorm ?? (mode === 'split_screen' ? 1.0 : 0.3));
        const boxX = clamp(canvasWidth * (tf.x ?? (mode === 'split_screen' ? 0.5 : 0.66)), 0, Math.max(0, canvasWidth - boxW));
        const boxY = clamp(canvasHeight * (tf.y ?? 0.04), 0, Math.max(0, canvasHeight - boxH));
        ctx.drawImage(el, sx, sy, sw, sh, boxX, boxY, boxW, boxH);
      }
      ctx.restore();
    }
  }

  // ─── 3. Isolated Browser IndexedDB Blob Store for Gallery Media ──────────

  class RoughCutAssetBlobStore {
    constructor() {
      this.dbName = 'GanaRoughCutAssetsDB';
      this.storeName = 'galleryAssets';
      this.db = null;
      this.objectUrls = new Map();
    }

    async _open() {
      if (this.db) return this.db;
      if (typeof indexedDB === 'undefined') return null;
      this.db = await new Promise((resolve, reject) => {
        const req = indexedDB.open(this.dbName, 1);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(this.storeName)) {
            db.createObjectStore(this.storeName, { keyPath: 'assetId' });
          }
        };
        req.onsuccess = (e) => resolve(e.target.result);
        req.onerror = (e) => reject(e?.target?.error || new Error('IndexedDB open failed'));
      });
      return this.db;
    }

    async putBlob(assetId, blob) {
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        if (this.objectUrls.has(assetId)) URL.revokeObjectURL(this.objectUrls.get(assetId));
        this.objectUrls.set(assetId, URL.createObjectURL(blob));
      }
      const db = await this._open();
      if (!db) return false;
      try {
        await new Promise((resolve, reject) => {
          const tx = db.transaction(this.storeName, 'readwrite');
          tx.objectStore(this.storeName).put({ assetId, blob, updatedAt: Date.now() });
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => reject(tx.error || new Error('IndexedDB write error'));
          tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
        });
        return true;
      } catch (err) {
        if (err && (err.name === 'QuotaExceededError' || /quota/i.test(err.message))) {
          throw new Error('Browser storage quota exceeded for offline gallery media caching. Clip kept in active session memory only.');
        }
        throw err;
      }
    }

    getObjectUrl(assetId) {
      return this.objectUrls.get(assetId) || null;
    }

    async getBlob(assetId) {
      if (!assetId) return null;
      const db = await this._open();
      if (!db) return null;
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readonly');
        const req = tx.objectStore(this.storeName).get(assetId);
        req.onsuccess = () => resolve(req.result?.blob || null);
        req.onerror = () => reject(req.error || new Error('IndexedDB read error'));
      });
    }

    async getAllBlobs() {
      const db = await this._open();
      if (!db) return [];
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readonly');
        const req = tx.objectStore(this.storeName).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error || new Error('IndexedDB getAll error'));
      });
    }

    async deleteBlob(assetId) {
      if (this.objectUrls.has(assetId) && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(this.objectUrls.get(assetId));
        this.objectUrls.delete(assetId);
      }
      const db = await this._open();
      if (!db) return false;
      return new Promise((resolve, reject) => {
        const tx = db.transaction(this.storeName, 'readwrite');
        tx.objectStore(this.storeName).delete(assetId);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('IndexedDB delete error'));
      });
    }

    revokeAll() {
      if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        for (const u of this.objectUrls.values()) URL.revokeObjectURL(u);
      }
      this.objectUrls.clear();
    }
  }

  async function checkBrowserStorageQuota() {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
      return { supported: false, quotaBytes: null, usageBytes: null, availableBytes: null };
    }
    const est = await navigator.storage.estimate();
    const quotaBytes = Number(est.quota) || 0;
    const usageBytes = Number(est.usage) || 0;
    return {
      supported: true,
      quotaBytes,
      usageBytes,
      availableBytes: Math.max(0, quotaBytes - usageBytes)
    };
  }

  /**
   * Probes actual media metadata (durationSec, width, height) in the browser using
   * <video>, <audio>, or <img> without relying on any hardcoded 10s fallback.
   */
  async function probeBrowserMediaMetadata(file, { timeoutMs = 8000 } = {}) {
    if (!file || (typeof file.size === 'number' && file.size === 0)) {
      throw new Error('Cannot import empty media file.');
    }
    const mime = String(file.type || '').toLowerCase();
    const isImg = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name || '');
    const isAud = mime.startsWith('audio/') || /\.(wav|mp3|aac|ogg|m4a|flac)$/i.test(file.name || '');

    if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      return {
        mediaType: isImg ? 'image' : (isAud ? 'audio' : 'video'),
        durationSec: isImg ? 5 : (Number(file.durationSec) || 0),
        width: Number(file.width) || 0,
        height: Number(file.height) || 0
      };
    }

    const probeUrl = URL.createObjectURL(file);
    try {
      if (isImg) {
        const dims = await new Promise((resolve, reject) => {
          const img = new Image();
          const timer = setTimeout(() => reject(new Error('Image metadata probe timed out.')), timeoutMs);
          img.onload = () => {
            clearTimeout(timer);
            resolve({ width: img.naturalWidth || 1280, height: img.naturalHeight || 720 });
          };
          img.onerror = () => {
            clearTimeout(timer);
            reject(new Error(`Corrupt or unsupported image file "${file.name}".`));
          };
          img.src = probeUrl;
        });
        return { mediaType: 'image', durationSec: 5, width: dims.width, height: dims.height };
      }

      const tag = isAud ? 'audio' : 'video';
      const meta = await new Promise((resolve, reject) => {
        const el = document.createElement(tag);
        el.preload = 'metadata';
        const timer = setTimeout(() => reject(new Error(`Metadata probe timed out for "${file.name}".`)), timeoutMs);
        el.onloadedmetadata = () => {
          clearTimeout(timer);
          const dur = Number(el.duration);
          if (!Number.isFinite(dur) || dur <= 0) {
            return reject(new Error(`Media file "${file.name}" reported invalid duration.`));
          }
          resolve({
            durationSec: round3(dur),
            width: Number(el.videoWidth) || 0,
            height: Number(el.videoHeight) || 0
          });
        };
        el.onerror = () => {
          clearTimeout(timer);
          reject(new Error(`Unsupported or corrupt media file "${file.name}".`));
        };
        el.src = probeUrl;
      });
      return { mediaType: tag, ...meta };
    } finally {
      URL.revokeObjectURL(probeUrl);
    }
  }

  const exported = {
    MIN_CLIP_DURATION_SEC,
    JUMP_CUT_PRESETS,
    PIP_CORNER_PRESETS,
    OVERLAY_MODES,
    parseScriptDocument,
    computeTokenAlignment,
    alignScriptToTranscript,
    checkJumpCutCropSafety,
    normalizeTransform,
    createClip,
    createTimelineDocument,
    registerMediaAssetInDocument,
    syncBaseTracksFromKeepRanges,
    snapTimeToTimeline,
    applyTimelineOperation,
    computeTimelineDuration,
    buildCompositingPlan,
    renderCompositePreviewFrame,
    RoughCutAssetBlobStore,
    probeBrowserMediaMetadata,
    checkBrowserStorageQuota
  };

  globalScope.RoughCutStudioEngine = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
