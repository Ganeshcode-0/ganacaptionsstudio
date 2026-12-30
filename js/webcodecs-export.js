/* Gana Studio V2 WebCodecs export adapter & Studio V2 export contract.
 * Mediabunny is pinned to an exact version (1.66.8, MPL-2.0).
 * Local bundling note: mediabunny@1.66.8 is ~12.04 MB unpacked across 298 files
 * with multi-file browser ESM entrypoints (dist/modules/src/index.js) and no JS
 * bundler in package.json (build:pages is a raw directory copy). Therefore it is
 * loaded on demand from esm.sh (or an optional local vendor URL via libraryUrl)
 * with MediaRecorder as fallback. No media is uploaded by this adapter.
 */
(function (root) {
  'use strict';

  const MEDIABUNNY_VERSION = '1.66.8';
  const MEDIABUNNY_URL = 'https://esm.sh/mediabunny@' + MEDIABUNNY_VERSION;
  const SUPPORTED_EXPORT_FPS = Object.freeze([24, 25, 30, 50, 60]);
  const RESOLUTION_TIERS = Object.freeze([
    { id: '360p', label: '360p', shortSide: 360 },
    { id: '480p', label: '480p', shortSide: 480 },
    { id: '720p', label: '720p HD', shortSide: 720 },
    { id: '1080p', label: '1080p Full HD', shortSide: 1080 },
    { id: '4k', label: '4K Ultra HD', shortSide: 2160 }
  ]);
  const ASPECT_RATIO_DIMENSIONS = Object.freeze({
    '9:16': [1080, 1920],
    '4:5': [1080, 1350],
    '1:1': [1080, 1080],
    '16:9': [1920, 1080]
  });
  const QUALITY_PROFILES = Object.freeze({
    recommended: Object.freeze({
      id: 'recommended',
      label: 'Recommended',
      description: 'Balanced quality and file size',
      bppScale: 1.0,
      audioBitrate: 128000,
      vbrEfficiency: 0.88
    }),
    higher: Object.freeze({
      id: 'higher',
      label: 'Higher',
      description: 'Crisper detail for fast motion',
      bppScale: 1.5,
      audioBitrate: 192000,
      vbrEfficiency: 0.9
    }),
    maximum: Object.freeze({
      id: 'maximum',
      label: 'Maximum',
      description: 'Highest detail for archival export',
      bppScale: 2.25,
      audioBitrate: 256000,
      vbrEfficiency: 0.92
    })
  });
  const EXCLUDED_STANDARD_PANEL_ITEMS = Object.freeze([
    'srt', 'ass', 'premiere_xml', 'ae_jsx', 'web_render', 'webm',
    'mediabunny', 'webcodecs', 'mediarecorder'
  ]);
  let libraryPromise = null;
  let loadedLibraryUrl = null;

  function supportsWebCodecs(runtime) {
    const env = runtime || root;
    return Boolean(
      env &&
      typeof env.VideoEncoder === 'function' &&
      typeof env.OffscreenCanvas === 'function'
    );
  }

  function preferredCodecs(supported, preferred) {
    const available = new Set(Array.isArray(supported) ? supported : []);
    return (Array.isArray(preferred) ? preferred : []).filter(codec => available.has(codec));
  }

  function normalizeFrameTimestamp(timestampSeconds, previousTimestampSeconds, fps) {
    const rate = Math.max(1, Number(fps) || 30);
    const input = Number(timestampSeconds);
    const current = Number.isFinite(input) ? Math.max(0, input) : 0;
    if (previousTimestampSeconds === null || previousTimestampSeconds === undefined || !Number.isFinite(Number(previousTimestampSeconds))) {
      return { timestamp: 0, duration: 1 / rate };
    }
    const previous = Math.max(0, Number(previousTimestampSeconds));
    const timestamp = Math.max(current, previous + 0.000001);
    return {
      timestamp,
      duration: Math.max(0.001, Math.min(1, timestamp - previous))
    };
  }

  function ensureEvenDimension(value, min = 2) {
    const n = Number(value);
    const safeMin = Math.max(2, Math.round((Number(min) || 2) / 2) * 2);
    if (!Number.isFinite(n) || n <= 0) return safeMin;
    return Math.max(safeMin, Math.round(n / 2) * 2);
  }

  function detectMixedResolutionClips(clips) {
    if (!Array.isArray(clips) || clips.length < 2) {
      return { isMixed: false, resolutions: [], warning: null };
    }
    const seen = new Map();
    for (const clip of clips) {
      const w = Number(clip && (clip.width || clip.videoWidth || clip.originalWidth));
      const h = Number(clip && (clip.height || clip.videoHeight || clip.originalHeight));
      if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        const key = `${Math.round(w)}x${Math.round(h)}`;
        if (!seen.has(key)) seen.set(key, { width: Math.round(w), height: Math.round(h), label: `${Math.round(w)}×${Math.round(h)}` });
      }
    }
    const resolutions = Array.from(seen.values());
    if (resolutions.length <= 1) {
      return { isMixed: false, resolutions, warning: null };
    }
    const listText = resolutions.slice(0, 3).map(r => r.label).join(', ');
    return {
      isMixed: true,
      resolutions,
      warning: `This project mixes clips of different resolutions (${listText}). Export will standardize all frames to the selected output size.`
    };
  }

  function resolveExportResolution(options) {
    const opts = options || {};
    const sourceW = Number(opts.sourceWidth);
    const sourceH = Number(opts.sourceHeight);
    const hasSource = Number.isFinite(sourceW) && sourceW > 0 && Number.isFinite(sourceH) && sourceH > 0;
    const sourceShortSide = hasSource ? Math.min(sourceW, sourceH) : null;
    const aspectRatio = opts.aspectRatio || (hasSource ? 'original' : '9:16');
    const requestedTier = String(opts.requestedTier || (hasSource ? 'original' : '1080p')).toLowerCase();

    let baseW;
    let baseH;
    if (aspectRatio === 'custom' && Number(opts.customWidth) > 0 && Number(opts.customHeight) > 0) {
      baseW = Number(opts.customWidth);
      baseH = Number(opts.customHeight);
    } else if ((aspectRatio === 'original' || !ASPECT_RATIO_DIMENSIONS[aspectRatio]) && hasSource) {
      baseW = sourceW;
      baseH = sourceH;
    } else {
      const dims = ASPECT_RATIO_DIMENSIONS[aspectRatio] || ASPECT_RATIO_DIMENSIONS['9:16'];
      baseW = dims[0];
      baseH = dims[1];
    }

    const tierObj = RESOLUTION_TIERS.find(t => t.id === requestedTier);
    let targetShort = requestedTier === 'original'
      ? (hasSource ? sourceShortSide : Math.min(baseW, baseH))
      : (tierObj ? tierObj.shortSide : Math.min(baseW, baseH));

    let wasCappedToSource = false;
    let effectiveTier = requestedTier === 'original' || !tierObj ? 'original' : tierObj.id;
    const warnings = [];

    // Never silently upscale or present 360p/720p input as genuine 4K/1080p
    if (hasSource && targetShort > sourceShortSide) {
      targetShort = sourceShortSide;
      wasCappedToSource = true;
      effectiveTier = 'original';
      const reqLabel = tierObj ? tierObj.label : requestedTier.toUpperCase();
      warnings.push(
        `Requested ${reqLabel} exceeds source resolution (${Math.round(sourceW)}×${Math.round(sourceH)}); capped to source size to avoid upscaling.`
      );
    }

    const baseShort = Math.min(baseW, baseH);
    const scale = targetShort / Math.max(1, baseShort);
    const width = ensureEvenDimension(baseW * scale, 2);
    const height = ensureEvenDimension(baseH * scale, 2);

    const mixed = detectMixedResolutionClips(opts.clips);
    if (mixed.isMixed && mixed.warning) {
      warnings.push(mixed.warning);
    }

    return {
      width,
      height,
      aspectRatio,
      requestedTier,
      effectiveTier,
      sourceWidth: hasSource ? Math.round(sourceW) : null,
      sourceHeight: hasSource ? Math.round(sourceH) : null,
      sourceShortSide,
      wasCappedToSource,
      hasMixedResolutions: mixed.isMixed,
      mixedResolutionWarning: mixed.warning,
      warnings
    };
  }

  function getResolutionOptions(sourceInfo) {
    const info = sourceInfo || {};
    const sourceW = Number(info.sourceWidth);
    const sourceH = Number(info.sourceHeight);
    const hasSource = Number.isFinite(sourceW) && sourceW > 0 && Number.isFinite(sourceH) && sourceH > 0;
    const sourceShortSide = hasSource ? Math.min(sourceW, sourceH) : null;

    const options = [{
      id: 'original',
      label: hasSource ? `Original (${ensureEvenDimension(sourceW)}×${ensureEvenDimension(sourceH)})` : 'Original Quality',
      shortSide: sourceShortSide,
      available: true,
      disabled: false,
      reason: null
    }];

    for (const tier of RESOLUTION_TIERS) {
      const exceedsSource = Boolean(hasSource && tier.shortSide > sourceShortSide + 24);
      options.push({
        id: tier.id,
        label: exceedsSource ? `${tier.label} (Exceeds Source)` : tier.label,
        shortSide: tier.shortSide,
        available: !exceedsSource,
        disabled: exceedsSource,
        reason: exceedsSource ? 'Exceeds source resolution' : null
      });
    }
    return options;
  }

  function matchSupportedFps(rawFps) {
    const n = Number(rawFps);
    if (!Number.isFinite(n) || n <= 0) return 30;
    let best = 30;
    let bestDiff = Infinity;
    for (const candidate of SUPPORTED_EXPORT_FPS) {
      const diff = Math.abs(n - candidate);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = candidate;
      }
    }
    // Snap NTSC rates (23.976->24, 29.97->30, 59.94->60) or close matches; otherwise default 30
    return bestDiff <= 2 ? best : 30;
  }

  function resolveExportFps(options) {
    const opts = options || {};
    const defaultFps = opts.sourceFps ? matchSupportedFps(opts.sourceFps) : 30;
    const hasRequested = opts.requestedFps !== undefined && opts.requestedFps !== null && opts.requestedFps !== '';
    const fps = hasRequested ? matchSupportedFps(opts.requestedFps) : defaultFps;
    return {
      fps,
      defaultFps,
      sourceFps: Number.isFinite(Number(opts.sourceFps)) && Number(opts.sourceFps) > 0 ? Number(opts.sourceFps) : null,
      supportedFps: [...SUPPORTED_EXPORT_FPS]
    };
  }

  function getFpsOptions(sourceFps) {
    const defaultFps = sourceFps ? matchSupportedFps(sourceFps) : 30;
    return SUPPORTED_EXPORT_FPS.map(fps => ({
      value: fps,
      label: fps === defaultFps && sourceFps ? `${fps} fps (Source)` : `${fps} fps`,
      isSourceDefault: fps === defaultFps
    }));
  }

  function resolveQualityProfile(profileId) {
    const key = String(profileId || 'recommended').toLowerCase();
    return QUALITY_PROFILES[key] || QUALITY_PROFILES.recommended;
  }

  function getQualityProfiles() {
    return [QUALITY_PROFILES.recommended, QUALITY_PROFILES.higher, QUALITY_PROFILES.maximum];
  }

  function computeVideoBitrate(width, height, fps, profile) {
    const w = Math.max(2, Number(width) || 1280);
    const h = Math.max(2, Number(height) || 720);
    const rate = Math.max(1, Number(fps) || 30);
    const pixels = w * h;
    // Reference: 1920x1080 (2,073,600 px) @ 30fps Recommended -> ~5.0 Mbps
    const pixelRatio = pixels / (1920 * 1080);
    const fpsFactor = Math.pow(rate / 30, 0.65);
    const baseBps = 5000000 * Math.pow(pixelRatio, 0.85) * fpsFactor;
    const scaled = baseBps * (profile ? profile.bppScale : 1.0);
    return Math.round(Math.max(400000, Math.min(60000000, scaled)));
  }

  function estimateExportFileSize(options) {
    const opts = options || {};
    const width = ensureEvenDimension(opts.width || 1920);
    const height = ensureEvenDimension(opts.height || 1080);
    const fps = resolveExportFps({ requestedFps: opts.fps, sourceFps: opts.sourceFps }).fps;
    const durationSec = Math.max(0, Number(opts.durationSec) || 0);
    const profile = resolveQualityProfile(opts.qualityProfile || opts.quality);
    const includeAudio = opts.includeAudio !== false;
    const container = String(opts.container || 'mp4').toLowerCase() === 'webm' ? 'webm' : 'mp4';

    const videoBitrate = computeVideoBitrate(width, height, fps, profile);
    const audioBitrate = includeAudio ? profile.audioBitrate : 0;
    const containerOverheadRatio = container === 'mp4' ? 1.015 : 1.02;

    // Realistic VBR: average bitrate is vbrEfficiency * target peak video bitrate + audio + container overhead
    const effectiveVideoBitrate = videoBitrate * profile.vbrEfficiency;
    const totalAverageBitrate = (effectiveVideoBitrate + audioBitrate) * containerOverheadRatio;
    const estimatedBytes = Math.round((durationSec * totalAverageBitrate) / 8);
    const estimatedMB = estimatedBytes / (1024 * 1024);
    const formattedSize = estimatedMB >= 1024
      ? `${(estimatedMB / 1024).toFixed(2)} GB`
      : `${estimatedMB.toFixed(1)} MB`;

    return {
      width,
      height,
      fps,
      durationSec,
      container,
      profile,
      videoBitrate,
      audioBitrate,
      totalAverageBitrate: Math.round(totalAverageBitrate),
      containerOverheadRatio,
      estimatedBytes,
      estimatedMB: Number(estimatedMB.toFixed(2)),
      formattedSize,
      summary: `Estimated ${width}×${height} · ${fps} fps · ${profile.label} · ~${formattedSize}`
    };
  }

  function resolveExportFormatContract(options) {
    const opts = options || {};
    const runtime = opts.runtime || root;
    const webCodecsOk = opts.webCodecsSupported !== undefined
      ? Boolean(opts.webCodecsSupported)
      : supportsWebCodecs(runtime);
    const recorder = opts.recorder || (typeof MediaRecorder !== 'undefined' ? MediaRecorder : null);
    const recorderSupportsMp4 = Boolean(
      recorder && typeof recorder.isTypeSupported === 'function' && (() => {
        try { return recorder.isTypeSupported('video/mp4'); } catch (_) { return false; }
      })()
    );

    const canMp4 = webCodecsOk || recorderSupportsMp4;
    return {
      format: 'mp4',
      container: 'mp4',
      extension: 'mp4',
      mimeType: 'video/mp4',
      label: 'MP4 (.mp4)',
      buttonLabel: 'Export Video (.MP4)',
      mp4Supported: canMp4,
      canExportVideo: canMp4,
      unsupportedReason: canMp4
        ? null
        : 'MP4 video export is not supported in this browser. Please use a recent Chrome, Edge, or Safari browser.'
    };
  }

  function getExportPanelContract(options) {
    const opts = options || {};
    const formatContract = resolveExportFormatContract(opts);
    const resolution = resolveExportResolution(opts);
    const fps = resolveExportFps(opts);
    const profile = resolveQualityProfile(opts.qualityProfile);
    const sizeEstimate = estimateExportFileSize({
      width: resolution.width,
      height: resolution.height,
      fps: fps.fps,
      durationSec: opts.durationSec,
      qualityProfile: profile.id,
      includeAudio: opts.includeAudio !== false,
      container: formatContract.container
    });

    return {
      primaryFormat: {
        id: 'mp4',
        label: 'MP4 (.mp4)',
        extension: 'mp4',
        mimeType: 'video/mp4',
        isDefault: true
      },
      activeFormat: formatContract,
      resolution,
      resolutionOptions: getResolutionOptions({
        sourceWidth: opts.sourceWidth,
        sourceHeight: opts.sourceHeight
      }),
      fps,
      fpsOptions: getFpsOptions(opts.sourceFps),
      qualityProfile: profile,
      qualityProfiles: getQualityProfiles(),
      sizeEstimate,
      excludedFromStandardPanel: [...EXCLUDED_STANDARD_PANEL_ITEMS]
    };
  }

  async function loadLibrary(importer, libraryUrl) {
    const url = libraryUrl || MEDIABUNNY_URL;
    if (typeof importer === 'function') return importer(url);
    if (!libraryPromise || loadedLibraryUrl !== url) {
      loadedLibraryUrl = url;
      libraryPromise = import(url).catch(error => {
        libraryPromise = null;
        loadedLibraryUrl = null;
        throw error;
      });
    }
    return libraryPromise;
  }

  async function createSession(options, dependencies) {
    const opts = options || {};
    const deps = dependencies || {};
    const runtime = deps.runtime || root;
    if (!supportsWebCodecs(runtime)) {
      return { supported: false, reason: 'WebCodecs or OffscreenCanvas is unavailable.' };
    }
    if (!opts.canvas || !Number(opts.width) || !Number(opts.height)) {
      throw new Error('A sized render canvas is required for WebCodecs export.');
    }

    const lib = await loadLibrary(deps.importer, opts.libraryUrl);
    const required = [
      'Output', 'BufferTarget', 'CanvasSource', 'Quality',
      'Mp4OutputFormat', 'WebMOutputFormat',
      'getFirstEncodableVideoCodec', 'getFirstEncodableAudioCodec'
    ];
    const missing = required.filter(key => typeof lib[key] !== 'function');
    if (missing.length) throw new Error('Mediabunny is missing required exports: ' + missing.join(', '));

    const allFormats = [
      {
        id: 'mp4',
        format: new lib.Mp4OutputFormat(),
        videoCodecs: ['avc'],
        audioCodecs: ['aac']
      },
      {
        id: 'webm',
        format: new lib.WebMOutputFormat(),
        videoCodecs: ['vp9', 'vp8'],
        audioCodecs: ['opus']
      }
    ];
    const preferredFormat = String(opts.preferredFormat || 'mp4').toLowerCase();
    const allowWebmFallback = opts.allowWebmFallback === true || preferredFormat === 'auto' || preferredFormat === 'webm';
    const formats = preferredFormat === 'webm'
      ? [allFormats[1], allFormats[0]]
      : (allowWebmFallback ? allFormats : [allFormats[0]]);

    const fps = Math.max(1, Number(opts.fps) || 30);
    const profile = opts.qualityProfile ? resolveQualityProfile(opts.qualityProfile) : null;
    const bitrate = Math.max(
      300000,
      Number(opts.bitrate) || (profile ? computeVideoBitrate(opts.width, opts.height, fps, profile) : 5000000)
    );
    const audioBitrate = Math.max(64000, Number(opts.audioBitrate) || (profile ? profile.audioBitrate : 128000));
    const errors = [];

    for (const candidate of formats) {
      let output = null;
      try {
        const supportedVideo = preferredCodecs(
          candidate.format.getSupportedVideoCodecs(),
          candidate.videoCodecs
        );
        const videoCodec = await lib.getFirstEncodableVideoCodec(
          supportedVideo,
          { width: Number(opts.width), height: Number(opts.height) }
        );
        if (!videoCodec) continue;

        let audioCodec = null;
        const useAudioBuffer = Boolean(opts.audioBuffer && typeof lib.AudioBufferSource === 'function');
        const hasAudioInput = Boolean(useAudioBuffer || opts.audioTrack);
        if (hasAudioInput) {
          const supportedAudio = preferredCodecs(
            candidate.format.getSupportedAudioCodecs(),
            candidate.audioCodecs
          );
          audioCodec = await lib.getFirstEncodableAudioCodec(supportedAudio);
          if (!audioCodec) continue;
        }

        const target = new lib.BufferTarget();
        output = new lib.Output({ format: candidate.format, target });
        const quality = new lib.Quality({ bitrate });
        const videoSource = new lib.CanvasSource(opts.canvas, {
          codec: videoCodec,
          quality,
          latencyMode: 'quality',
          hardwareAcceleration: 'no-preference'
        });
        output.addVideoTrack(videoSource);

        let audioSource = null;
        let audioError = null;
        let audioBufferPending = false;
        if (useAudioBuffer) {
          audioSource = new lib.AudioBufferSource({
            codec: audioCodec,
            quality: new lib.Quality({ bitrate: audioBitrate })
          });
          output.addAudioTrack(audioSource);
          audioBufferPending = true;
        } else if (opts.audioTrack) {
          if (typeof lib.MediaStreamAudioTrackSource !== 'function') {
            throw new Error('This Mediabunny build cannot encode the original audio track.');
          }
          audioSource = new lib.MediaStreamAudioTrackSource(opts.audioTrack, {
            codec: audioCodec,
            quality: new lib.Quality({ bitrate: audioBitrate })
          });
          if (audioSource.errorPromise && typeof audioSource.errorPromise.catch === 'function') {
            audioSource.errorPromise.catch(error => { audioError = error; });
          }
          output.addAudioTrack(audioSource);
        }

        const resolvedMimeType = candidate.format.mimeType || (candidate.id === 'mp4' ? 'video/mp4' : 'video/webm');
        const resolvedExtension = String(
          candidate.format.fileExtension || (candidate.id === 'mp4' ? '.mp4' : '.webm')
        ).replace(/^\./, '');

        let state = 'ready';
        let previousTimestamp = null;
        const session = {
          supported: true,
          format: candidate.id,
          container: candidate.id,
          mimeType: resolvedMimeType,
          fileExtension: resolvedExtension,
          videoCodec,
          audioCodec,
          audioMode: useAudioBuffer ? 'buffer' : (opts.audioTrack ? 'track' : 'none'),
          get state() { return state; },
          async start() {
            if (state !== 'ready') throw new Error('WebCodecs export cannot be started from state ' + state + '.');
            await output.start();
            state = 'recording';
            if (audioBufferPending && audioSource && typeof audioSource.add === 'function') {
              await audioSource.add(opts.audioBuffer);
              audioBufferPending = false;
            }
            return true;
          },
          async addFrame(timestampSeconds, durationSeconds) {
            if (state !== 'recording') throw new Error('WebCodecs export is not recording.');
            const normalized = normalizeFrameTimestamp(timestampSeconds, previousTimestamp, fps);
            const requestedDuration = Number(durationSeconds);
            const duration = Number.isFinite(requestedDuration)
              ? Math.max(0.001, Math.min(1, requestedDuration))
              : normalized.duration;
            await videoSource.add(normalized.timestamp, duration);
            previousTimestamp = normalized.timestamp;
          },
          async finalize() {
            if (state !== 'recording') throw new Error('WebCodecs export cannot be finalized from state ' + state + '.');
            state = 'finalizing';
            try {
              if (audioBufferPending && audioSource && typeof audioSource.add === 'function') {
                await audioSource.add(opts.audioBuffer);
                audioBufferPending = false;
              }
              videoSource.close();
              if (opts.audioTrack && opts.audioTrack.readyState !== 'ended') opts.audioTrack.stop();
              if (audioSource && typeof audioSource.close === 'function') audioSource.close();
              await output.finalize();
              if (audioError) throw audioError;
              const buffer = target.buffer;
              if (!buffer || !buffer.byteLength) throw new Error('The WebCodecs encoder produced an empty file.');
              state = 'inactive';
              return new Blob([buffer], { type: resolvedMimeType });
            } catch (error) {
              try { await output.cancel(); } catch (_) {}
              state = 'inactive';
              throw error;
            }
          },
          async cancel() {
            if (state === 'inactive' || state === 'cancelled') return;
            state = 'cancelling';
            try {
              if (typeof videoSource.close === 'function') videoSource.close();
              if (audioSource && typeof audioSource.close === 'function') audioSource.close();
              await output.cancel();
            } finally {
              state = 'inactive';
            }
          }
        };
        return session;
      } catch (error) {
        errors.push(candidate.id + ': ' + (error && error.message ? error.message : String(error)));
        if (output && output.state !== 'canceled' && output.state !== 'finalized') {
          try { await output.cancel(); } catch (_) {}
        }
      }
    }

    return {
      supported: false,
      reason: errors.length
        ? errors.join(' · ')
        : (allowWebmFallback
            ? 'No supported AVC/AAC MP4 or VP9/VP8 + Opus WebCodecs combination was found.'
            : 'MP4 (H.264/AAC) WebCodecs encoding is not supported in this browser.')
    };
  }

  const api = {
    version: MEDIABUNNY_VERSION,
    SUPPORTED_EXPORT_FPS,
    QUALITY_PROFILES,
    EXCLUDED_STANDARD_PANEL_ITEMS,
    supportsWebCodecs,
    preferredCodecs,
    normalizeFrameTimestamp,
    ensureEvenDimension,
    detectMixedResolutionClips,
    resolveExportResolution,
    getResolutionOptions,
    resolveExportFps,
    getFpsOptions,
    resolveQualityProfile,
    getQualityProfiles,
    estimateExportFileSize,
    resolveExportFormatContract,
    getExportPanelContract,
    createSession
  };
  root.GanaWebCodecsExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
