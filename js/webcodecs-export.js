/* Gana Studio V2 WebCodecs export adapter.
 * Mediabunny is pinned to an exact version; MediaRecorder remains the fallback.
 * No media is uploaded by this adapter. All encoding happens in the creator's browser.
 */
(function (root) {
  'use strict';

  const MEDIABUNNY_VERSION = '1.66.8';
  const MEDIABUNNY_URL = 'https://esm.sh/mediabunny@' + MEDIABUNNY_VERSION;
  let libraryPromise = null;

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

  async function loadLibrary(importer) {
    if (typeof importer === 'function') return importer(MEDIABUNNY_URL);
    if (!libraryPromise) {
      libraryPromise = import(MEDIABUNNY_URL).catch(error => {
        libraryPromise = null;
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

    const lib = await loadLibrary(deps.importer);
    const required = [
      'Output', 'BufferTarget', 'CanvasSource', 'Quality',
      'Mp4OutputFormat', 'WebMOutputFormat',
      'getFirstEncodableVideoCodec', 'getFirstEncodableAudioCodec'
    ];
    const missing = required.filter(key => typeof lib[key] !== 'function');
    if (missing.length) throw new Error('Mediabunny is missing required exports: ' + missing.join(', '));

    const formats = [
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

    const fps = Math.max(1, Number(opts.fps) || 30);
    const bitrate = Math.max(300000, Number(opts.bitrate) || 5000000);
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
        if (opts.audioTrack) {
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
        if (opts.audioTrack) {
          if (typeof lib.MediaStreamAudioTrackSource !== 'function') {
            throw new Error('This Mediabunny build cannot encode the original audio track.');
          }
          audioSource = new lib.MediaStreamAudioTrackSource(opts.audioTrack, {
            codec: audioCodec,
            quality: new lib.Quality({ bitrate: 128000 })
          });
          if (audioSource.errorPromise && typeof audioSource.errorPromise.catch === 'function') {
            audioSource.errorPromise.catch(error => { audioError = error; });
          }
          output.addAudioTrack(audioSource);
        }

        let state = 'ready';
        let previousTimestamp = null;
        const session = {
          supported: true,
          format: candidate.id,
          mimeType: candidate.format.mimeType,
          fileExtension: String(candidate.format.fileExtension || (candidate.id === 'mp4' ? '.mp4' : '.webm')).replace(/^\./, ''),
          videoCodec,
          audioCodec,
          get state() { return state; },
          async start() {
            if (state !== 'ready') throw new Error('WebCodecs export cannot be started from state ' + state + '.');
            await output.start();
            state = 'recording';
            return true;
          },
          async addFrame(timestampSeconds, durationSeconds) {
            if (state !== 'recording') throw new Error('WebCodecs export is not recording.');
            const inputTimestamp = Number(timestampSeconds);
            const timestamp = Number.isFinite(inputTimestamp) ? Math.max(0, inputTimestamp) : 0;
            const monotonicTimestamp = previousTimestamp === null
              ? 0
              : Math.max(timestamp, previousTimestamp + 0.000001);
            const requestedDuration = Number(durationSeconds);
            const duration = Number.isFinite(requestedDuration)
              ? Math.max(0.001, Math.min(1, requestedDuration))
              : 1 / fps;
            await videoSource.add(monotonicTimestamp, duration);
            previousTimestamp = monotonicTimestamp;
          },
          async finalize() {
            if (state !== 'recording') throw new Error('WebCodecs export cannot be finalized from state ' + state + '.');
            state = 'finalizing';
            try {
              videoSource.close();
              if (opts.audioTrack && opts.audioTrack.readyState !== 'ended') opts.audioTrack.stop();
              if (audioSource && typeof audioSource.close === 'function') audioSource.close();
              await output.finalize();
              if (audioError) throw audioError;
              const buffer = target.buffer;
              if (!buffer || !buffer.byteLength) throw new Error('The WebCodecs encoder produced an empty file.');
              state = 'inactive';
              return new Blob([buffer], { type: candidate.format.mimeType });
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
        : 'No supported AVC/AAC MP4 or VP9/VP8 + Opus WebCodecs combination was found.'
    };
  }

  const api = {
    version: MEDIABUNNY_VERSION,
    supportsWebCodecs,
    preferredCodecs,
    normalizeFrameTimestamp,
    createSession
  };
  root.GanaWebCodecsExport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
