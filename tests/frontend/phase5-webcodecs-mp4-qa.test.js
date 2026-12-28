'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');

function findChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

function findTool(name) {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const first = out.split(/\r?\n/).map(s => s.trim()).find(Boolean);
    return first && fs.existsSync(first) ? first : null;
  } catch {
    return null;
  }
}

function startStaticServer(rootDir) {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml'
  };
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const safePath = reqPath === '/' ? 'studio-v2.html' : reqPath.replace(/^\/+/, '');
    const absPath = path.resolve(rootDir, safePath);
    if (!absPath.startsWith(rootDir) || !fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(absPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    fs.createReadStream(absPath).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async close() {
    try { this.ws.close(); } catch (_) {}
  }
}

async function launchChrome(targetUrl) {
  const chromePath = findChromePath();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase5-chrome-'));
  const proc = spawn(chromePath, [
    '--headless=new',
    '--no-sandbox',
    '--remote-debugging-port=0',
    '--autoplay-policy=no-user-gesture-required',
    `--user-data-dir=${userDataDir}`,
    targetUrl
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const wsEndpoint = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Chrome DevTools startup timeout')), 15000);
    const onData = (chunk) => {
      const match = String(chunk).match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    };
    proc.stderr.on('data', onData);
    proc.stdout.on('data', onData);
    proc.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Chrome exited early with code ${code}`));
    });
  });

  const port = new URL(wsEndpoint).port;
  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    const list = await res.json();
    pageTarget = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
    if (pageTarget) break;
    await new Promise(r => setTimeout(r, 150));
  }
  const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  return {
    cdp,
    async dispose() {
      await cdp.close();
      try { proc.kill('SIGKILL'); } catch (_) {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

function extractRawGrayFrame(ffmpegPath, mediaPath, timeSeconds, width = 540, height = 960) {
  const out = spawnSync(ffmpegPath, [
    '-v', 'error',
    '-i', mediaPath,
    '-ss', String(timeSeconds),
    '-frames:v', '1',
    '-vf', `scale=${width}:${height}:flags=bilinear,format=gray`,
    '-f', 'rawvideo',
    '-pix_fmt', 'gray',
    'pipe:1'
  ], { encoding: null, maxBuffer: width * height + 1024 });
  if (out.error) throw out.error;
  if (out.status !== 0) {
    throw new Error(`FFmpeg frame extraction failed at ${timeSeconds}s: ${String(out.stderr || '')}`);
  }
  const frame = Buffer.from(out.stdout || []);
  if (frame.length !== width * height) {
    throw new Error(`Expected ${width * height} grayscale pixels at ${timeSeconds}s, got ${frame.length}`);
  }
  return frame;
}

function countBrightPixels(frame, threshold = 180) {
  let count = 0;
  for (const value of frame) if (value >= threshold) count++;
  return count;
}

function saveVideoFramePng(ffmpegPath, mediaPath, timeSeconds, outputPath) {
  const out = spawnSync(ffmpegPath, [
    '-y', '-v', 'error',
    '-i', mediaPath,
    '-ss', String(timeSeconds),
    '-frames:v', '1',
    outputPath
  ], { encoding: 'utf8' });
  if (out.error) throw out.error;
  if (out.status !== 0 || !fs.existsSync(outputPath)) {
    throw new Error(`Could not save encoded-video evidence frame at ${timeSeconds}s: ${out.stderr || ''}`);
  }
}

function saveDataUrlPng(dataUrl, outputPath) {
  const prefix = 'data:image/png;base64,';
  if (!String(dataUrl || '').startsWith(prefix)) throw new Error('Stage preview did not return a PNG data URL.');
  fs.writeFileSync(outputPath, Buffer.from(String(dataUrl).slice(prefix.length), 'base64'));
}

function extractRawRgb(ffmpegPath, mediaPath, timeSeconds = null, width = 540, height = 960) {
  const args = ['-v', 'error', '-i', mediaPath];
  if (timeSeconds !== null && timeSeconds !== undefined) args.push('-ss', String(timeSeconds));
  args.push('-frames:v', '1', '-vf', `scale=${width}:${height}:flags=bilinear,format=rgb24`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');
  const out = spawnSync(ffmpegPath, args, { encoding: null, maxBuffer: width * height * 3 + 4096 });
  if (out.error) throw out.error;
  if (out.status !== 0) throw new Error(`FFmpeg RGB decode failed for ${mediaPath}: ${String(out.stderr || '')}`);
  const frame = Buffer.from(out.stdout || []);
  const expected = width * height * 3;
  if (frame.length !== expected) throw new Error(`Expected ${expected} RGB bytes, got ${frame.length} for ${mediaPath}`);
  return frame;
}

function comparePreviewAndExportRgb(preview, exported, threshold = 100, width = 540, height = 960) {
  if (preview.length !== exported.length || preview.length !== width * height * 3) {
    throw new Error('Preview/export frame buffers have different sizes.');
  }
  let union = 0, intersection = 0, absoluteError = 0, comparedChannels = 0;
  let pMinX = width, pMinY = height, pMaxX = -1, pMaxY = -1;
  let eMinX = width, eMinY = height, eMaxX = -1, eMaxY = -1;
  for (let pixel = 0, i = 0; pixel < width * height; pixel++, i += 3) {
    const x = pixel % width, y = Math.floor(pixel / width);
    const previewActive = Math.max(preview[i], preview[i + 1], preview[i + 2]) >= threshold;
    const exportActive = Math.max(exported[i], exported[i + 1], exported[i + 2]) >= threshold;
    if (previewActive) {
      pMinX = Math.min(pMinX, x); pMaxX = Math.max(pMaxX, x);
      pMinY = Math.min(pMinY, y); pMaxY = Math.max(pMaxY, y);
    }
    if (exportActive) {
      eMinX = Math.min(eMinX, x); eMaxX = Math.max(eMaxX, x);
      eMinY = Math.min(eMinY, y); eMaxY = Math.max(eMaxY, y);
    }
    if (previewActive || exportActive) {
      union++;
      if (previewActive && exportActive) intersection++;
      absoluteError += Math.abs(preview[i] - exported[i]);
      absoluteError += Math.abs(preview[i + 1] - exported[i + 1]);
      absoluteError += Math.abs(preview[i + 2] - exported[i + 2]);
      comparedChannels += 3;
    }
  }
  const p = pMaxX >= pMinX ? { x: pMinX, y: pMinY, width: pMaxX - pMinX + 1, height: pMaxY - pMinY + 1 } : null;
  const e = eMaxX >= eMinX ? { x: eMinX, y: eMinY, width: eMaxX - eMinX + 1, height: eMaxY - eMinY + 1 } : null;
  let boundingBoxIoU = 0, centerOffsetPx = Infinity, widthRelativeError = Infinity, heightRelativeError = Infinity;
  if (p && e) {
    const ix = Math.max(0, Math.min(p.x + p.width, e.x + e.width) - Math.max(p.x, e.x));
    const iy = Math.max(0, Math.min(p.y + p.height, e.y + e.height) - Math.max(p.y, e.y));
    const intersectionArea = ix * iy;
    const unionArea = p.width * p.height + e.width * e.height - intersectionArea;
    boundingBoxIoU = unionArea ? intersectionArea / unionArea : 0;
    const pcx = p.x + p.width / 2, pcy = p.y + p.height / 2;
    const ecx = e.x + e.width / 2, ecy = e.y + e.height / 2;
    centerOffsetPx = Math.hypot(pcx - ecx, pcy - ecy);
    widthRelativeError = Math.abs(p.width - e.width) / p.width;
    heightRelativeError = Math.abs(p.height - e.height) / p.height;
  }
  return {
    activeUnionPixels: union,
    intersectionOverUnion: union ? intersection / union : 0,
    meanAbsoluteRgbErrorOnActiveUnion: comparedChannels ? absoluteError / comparedChannels : 0,
    previewCaptionBounds: p,
    decodedMp4CaptionBounds: e,
    boundingBoxIoU,
    centerOffsetPx,
    widthRelativeError,
    heightRelativeError,
    threshold
  };
}
function getSilenceLogs(ffmpegPath, mediaPath) {
  const { spawnSync } = require('node:child_process');
  const out = spawnSync(ffmpegPath, [
    '-i', mediaPath,
    '-af', 'silencedetect=noise=-35dB:d=0.1',
    '-f', 'null', '-'
  ], { encoding: 'utf8' });
  const stderr = out.stderr || '';
  const onsets = [];
  for (const m of stderr.matchAll(/silence_end:\s*([0-9.]+)/g)) {
    onsets.push(Number(m[1]));
  }
  return onsets;
}

test('Phase 5 Real WebCodecs video-only MP4 Export and Preview/Decoded-Frame Parity', async (t) => {
  if (process.env.GANA_RUN_WEB_CODECS_MP4 !== '1') {
    t.skip('Dedicated WebCodecs MP4 integration test; run with GANA_RUN_WEB_CODECS_MP4=1.');
    return;
  }
  const chromePath = findChromePath();
  const ffmpegPath = findTool('ffmpeg');
  const ffprobePath = findTool('ffprobe');
  if (!chromePath || !ffmpegPath || !ffprobePath) {
    t.skip(`Missing required tools: chrome=${!!chromePath}, ffmpeg=${!!ffmpegPath}, ffprobe=${!!ffprobePath}`);
    return;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase5-mp4-'));
  const sourceVideoPath = path.join(workDir, 'mp4-parity-source.mp4');
  const sourceSrtPath = path.join(workDir, 'mp4-parity.srt');
  const exportedVideoPath = path.join(workDir, 'mp4-parity-exported.mp4');

  fs.writeFileSync(sourceSrtPath, [
    '1',
    '00:00:00,400 --> 00:00:01,400',
    'CAPTION EXPORT ONE',
    '',
    '2',
    '00:00:01,450 --> 00:00:02,400',
    'CAPTION EXPORT TWO',
    ''
  ].join('\n'), 'utf8');

  // 3.0s 540x960 30fps video-only source. Phase 4 separately tests audio muxing on WebM.
  execFileSync(ffmpegPath, [
    '-y',
    '-f', 'lavfi', '-i', 'color=c=0x101010:s=540x960:r=30:d=3',
    '-an',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    sourceVideoPath
  ], { stdio: 'ignore' });

  const srcProbe = JSON.parse(execFileSync(ffprobePath, [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', sourceVideoPath
  ], { encoding: 'utf8' }));
  assert.ok(srcProbe.streams.some(stream => stream.codec_type === 'video'), 'Synthetic source has no video.');
  assert.equal(srcProbe.streams.some(stream => stream.codec_type === 'audio'), false, 'MP4 test source must be video-only.');

  const server = await startStaticServer(root);
  const port = server.address().port;
  const chrome = await launchChrome(`http://127.0.0.1:${port}/studio-v2.html`);
  const { cdp } = chrome;

  try {
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {
      urls: ['*cdn.tailwindcss.com*', '*cdn.jsdelivr.net*', '*unpkg.com*', '*fonts.googleapis.com*', '*fonts.gstatic.com*', '*accounts.google.com*']
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__ganaCapturedBlobs = [];
        window.__ganaMediaRecorderConstructed = 0;
        // Keep this Phase 5 fixture video-only because hosted Chrome lacks AAC WebCodecs.
        const NativeAudioContext = window.AudioContext || window.webkitAudioContext;
        if (NativeAudioContext?.prototype?.createMediaStreamDestination) {
          const nativeCreateDestination = NativeAudioContext.prototype.createMediaStreamDestination;
          NativeAudioContext.prototype.createMediaStreamDestination = function(...args) {
            const destination = nativeCreateDestination.apply(this, args);
            destination.stream.getAudioTracks = () => [];
            return destination;
          };
        }
        const NativeMediaRecorder = window.MediaRecorder;
        if (NativeMediaRecorder) {
          window.MediaRecorder = class GanaMediaRecorderSpy extends NativeMediaRecorder {
            constructor(...args) {
              super(...args);
              window.__ganaMediaRecorderConstructed++;
            }
          };
        }
        const origCreateObjectURL = URL.createObjectURL.bind(URL);
        URL.createObjectURL = function(obj) {
          if (obj instanceof Blob && (obj.type.includes('webm') || obj.type.includes('mp4'))) {
            window.__ganaCapturedBlobs.push(obj);
          }
          return origCreateObjectURL(obj);
        };
      `
    });
    await cdp.send('Page.reload', { ignoreCache: true });

    let ready = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.GanaRenderSpec && document.getElementById('homeVideoInput'))`,
        returnByValue: true
      });
      if (res?.result?.value === true) { ready = true; break; }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'Studio V2 failed to initialize');

    const doc = await cdp.send('DOM.getDocument');
    const fileInput = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#homeVideoInput' });
    await cdp.send('DOM.setFileInputFiles', { nodeId: fileInput.nodeId, files: [sourceVideoPath] });

    let editorLoaded = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(!document.getElementById('editorView')?.classList.contains('hidden') && document.getElementById('stageVideo')?.duration > 2)`,
        returnByValue: true
      });
      if (res?.result?.value === true) { editorLoaded = true; break; }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(editorLoaded, true, 'Source video did not load');

    const srtInput = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#srtFileInput' });
    await cdp.send('DOM.setFileInputFiles', { nodeId: srtInput.nodeId, files: [sourceSrtPath] });
    await new Promise(r => setTimeout(r, 300));
    const previewCapture = await cdp.send('Runtime.evaluate', {
      awaitPromise: true, returnByValue: true,
      expression: "(async () => {\n  if (!window.GanaWebCodecsExport?.createSession) throw new Error('WebCodecs adapter missing.');\n  const api = window.GanaWebCodecsExport;\n  const originalCreateSession = api.createSession.bind(api);\n  api.createSession = async (...args) => {\n    try {\n      const session = await originalCreateSession(...args);\n      window.__ganaWebCodecsSessionInfo = session ? { supported: Boolean(session.supported), format: session.format || null, mimeType: session.mimeType || null, videoCodec: session.videoCodec || null, audioCodec: session.audioCodec || null, reason: session.reason || null } : { supported: false, reason: 'Adapter returned no session.' };\n      return session;\n    } catch (error) { window.__ganaWebCodecsCreateError = String(error?.stack || error); throw error; }\n  };\n  const encoders = { videoEncoder: typeof VideoEncoder === 'function', audioEncoder: typeof AudioEncoder === 'function', offscreenCanvas: typeof OffscreenCanvas === 'function' };\n  if (!encoders.videoEncoder || !encoders.audioEncoder || !encoders.offscreenCanvas) throw new Error('WebCodecs primitives missing: ' + JSON.stringify(encoders));\n  const videoProbe = await VideoEncoder.isConfigSupported({ codec: 'avc1.420028', width: 1080, height: 1920, bitrate: 5000000, framerate: 30 });\n  if (!videoProbe.supported) throw new Error('AVC encoder unsupported: ' + JSON.stringify(videoProbe));\n  const video = document.getElementById('stageVideo'), ruler = document.getElementById('timelineRuler'), timeline = document.getElementById('timelineCanvas');\n  const front = document.getElementById('captionStageFrontCanvas'), behind = document.getElementById('captionStageBehindCanvas');\n  if (!video || !ruler || !timeline || !front || !behind) throw new Error('Missing stage/timeline/overlay elements.');\n  const pxPerSec = Number.parseFloat(ruler?.children?.[1]?.style?.left || '') || 80, rect = timeline.getBoundingClientRect();\n  const compositeFrames = [];\n  for (const timeSec of [0.8, 2.0]) {\n    const seeked = new Promise(resolve => { let settled = false; const done = () => { if (!settled) { settled = true; resolve(); } }; video.addEventListener('seeked', done, { once: true }); setTimeout(done, 1800); });\n    ruler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: rect.left + timeSec * pxPerSec, clientY: ruler.getBoundingClientRect().top + 5 }));\n    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); await seeked;\n    if (Math.abs(video.currentTime - timeSec) > 0.12) throw new Error('Stage seek missed ' + timeSec + 's; got ' + video.currentTime);\n    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));\n    const preview = document.createElement('canvas'); preview.width = 540; preview.height = 960; const ctx = preview.getContext('2d');\n    ctx.drawImage(video, 0, 0, preview.width, preview.height); ctx.drawImage(behind, 0, 0, preview.width, preview.height); ctx.drawImage(front, 0, 0, preview.width, preview.height);\n    const pixels = front.getContext('2d').getImageData(0, 0, front.width, front.height).data; let captionAlpha = 0;\n    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 10) captionAlpha++;\n    compositeFrames.push({ label: timeSec < 1 ? 'cue-one' : 'cue-two', timeSec, previewDataUrl: preview.toDataURL('image/png'), captionAlphaPixels: captionAlpha, stageCanvasWidth: front.width, stageCanvasHeight: front.height, visibleDomFallbackNodes: (document.getElementById('captionRenderLayer')?.childElementCount || 0) + (document.getElementById('captionBehindLayer')?.childElementCount || 0) });\n  }\n  return { encoders, videoProbe: videoProbe.config, compositeFrames };\n})()"
    });
    const previewData = previewCapture?.result?.value;
    assert.ok(previewData?.compositeFrames?.length === 2, 'Could not capture two preview reference frames: ' + JSON.stringify(previewCapture));
    for (const sample of previewData.compositeFrames) {
      assert.ok(sample.captionAlphaPixels > 50, 'Canonical stage canvas has no caption ink at ' + sample.timeSec + 's.');
      assert.equal(sample.visibleDomFallbackNodes, 0, 'Expected canonical Canvas captions, not DOM fallback nodes.');
      assert.equal(sample.stageCanvasWidth, 1080, 'Stage caption canvas must rasterize at export-equivalent width.');
      assert.equal(sample.stageCanvasHeight, 1920, 'Stage caption canvas must rasterize at export-equivalent height.');
    }

    await cdp.send('Runtime.evaluate', {
      userGesture: true,
      expression: `(() => {
        window.__ganaCapturedBlobs = [];
        document.getElementById('btnOpenExport').click();
        document.getElementById('btnExportVideo').click();
      })()`
    });

    let exportedDataUrl = null;
    for (let i = 0; i < 120; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        awaitPromise: true,
        returnByValue: true,
        expression: `(() => {
          const blobs = window.__ganaCapturedBlobs || [];
          if (!blobs.length) return null;
          return new Promise((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve({ type: blobs[0].type, size: blobs[0].size, dataUrl: fr.result });
            fr.readAsDataURL(blobs[0]);
          });
        })()`
      });
      if (res?.result?.value?.dataUrl) { exportedDataUrl = res.result.value; break; }
      await new Promise(r => setTimeout(r, 250));
    }
    assert.ok(exportedDataUrl, 'Exported blob missing');
    const browserExportState = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: "({ webCodecsSessionInfo: window.__ganaWebCodecsSessionInfo || null, webCodecsCreateError: window.__ganaWebCodecsCreateError || null, mediaRecorderConstructed: window.__ganaMediaRecorderConstructed || 0 })" });
    const exportState = browserExportState?.result?.value || {};
    assert.ok(exportState.webCodecsSessionInfo?.supported, 'No supported WebCodecs session: ' + JSON.stringify(exportState));
    assert.equal(exportState.webCodecsSessionInfo.format, 'mp4', 'WebCodecs did not select MP4: ' + JSON.stringify(exportState));
    assert.ok(String(exportState.webCodecsSessionInfo.mimeType || '').includes('mp4'), 'WebCodecs session MIME is not MP4.');
    assert.equal(exportState.mediaRecorderConstructed, 0, 'MediaRecorder fallback was used in the MP4 test.');
    assert.ok(String(exportedDataUrl.type || '').includes('mp4'), 'Browser export Blob is not MP4.');
    assert.equal(exportState.webCodecsSessionInfo.videoCodec, 'avc', 'Expected AVC/H.264 video encoding.');
    assert.equal(exportState.webCodecsSessionInfo.audioCodec, null, 'Video-only MP4 must not configure an audio encoder.');

    const marker = ';base64,';
    const base64 = exportedDataUrl.dataUrl.slice(exportedDataUrl.dataUrl.indexOf(marker) + marker.length);
    fs.writeFileSync(exportedVideoPath, Buffer.from(base64, 'base64'));

    const expProbe = JSON.parse(execFileSync(ffprobePath, [
      '-v', 'error', '-show_format', '-show_streams', '-of', 'json', exportedVideoPath
    ], { encoding: 'utf8' }));
    const expV = expProbe.streams.find(s => s.codec_type === 'video');
    const expA = expProbe.streams.find(s => s.codec_type === 'audio');
    assert.ok(expV, 'Exported MP4 missing video stream');
    assert.equal(Boolean(expA), false, 'Video-only MP4 unexpectedly contains an audio stream.');
    assert.equal(expV.codec_name, 'h264', 'Expected H.264 video in WebCodecs MP4.');

    const expDuration = Number(expProbe.format.duration || 0);
    assert.ok(String(exportedDataUrl.type || '').includes('mp4'), 'The WebCodecs export should produce MP4.');

    // Verify frames after WebCodecs has encoded the real MP4 Blob. The source is
    // deliberately near-black, so bright pixels in the active samples must come from
    // burned-in caption glyphs, not from the source footage or the editor UI.
    const artifactDir = path.join(root, 'test-results', 'phase5-export');
    fs.rmSync(artifactDir, { recursive: true, force: true });
    fs.mkdirSync(artifactDir, { recursive: true });
    const frameSamples = [
      { label: 'cue-one-active', timeSec: 0.8 },
      { label: 'cue-two-active', timeSec: 2.0 },
      { label: 'no-cue-after-end', timeSec: 2.65 }
    ];
    const captionFrameMetrics = [];
    const parityMetrics = [];
    for (const sample of frameSamples) {
      const grayFrame = extractRawGrayFrame(ffmpegPath, exportedVideoPath, sample.timeSec);
      const brightPixels = countBrightPixels(grayFrame, 180);
      const pngName = sample.label + '.png';
      saveVideoFramePng(ffmpegPath, exportedVideoPath, sample.timeSec, path.join(artifactDir, pngName));
      const previewSample = previewData.compositeFrames.find(item => Math.abs(item.timeSec - sample.timeSec) < 0.001);
      if (previewSample) {
        const previewPng = sample.label + '-stage-preview.png';
        const decodedPng = sample.label + '-decoded-mp4.png';
        const previewPath = path.join(artifactDir, previewPng);
        saveDataUrlPng(previewSample.previewDataUrl, previewPath);
        fs.copyFileSync(path.join(artifactDir, pngName), path.join(artifactDir, decodedPng));
        const comparison = comparePreviewAndExportRgb(
          extractRawRgb(ffmpegPath, previewPath),
          extractRawRgb(ffmpegPath, exportedVideoPath, sample.timeSec)
        );
        parityMetrics.push({ label: sample.label, timeSec: sample.timeSec, previewPng, decodedPng, ...comparison });
      }
      captionFrameMetrics.push({
        label: sample.label,
        timeSec: sample.timeSec,
        brightPixelsAtLuma180: brightPixels,
        evidencePng: pngName
      });
    }
    assert.equal(parityMetrics.length, 2, 'Expected preview/export pairs for both active cues.');
    for (const metric of parityMetrics) {
      assert.ok(metric.activeUnionPixels > 500, 'No active caption pixels in parity comparison: ' + JSON.stringify(metric));
      assert.ok(metric.intersectionOverUnion >= 0.64, 'Preview/export caption mask overlap is too low: ' + JSON.stringify(metric));
      assert.ok(metric.boundingBoxIoU >= 0.90, 'Preview/export caption bounds differ materially: ' + JSON.stringify(metric));
      assert.ok(metric.centerOffsetPx <= 8, 'Preview/export caption center shifted: ' + JSON.stringify(metric));
      assert.ok(metric.widthRelativeError <= 0.06 && metric.heightRelativeError <= 0.08, 'Preview/export caption scale diverged: ' + JSON.stringify(metric));
    }
    const activeOne = captionFrameMetrics[0].brightPixelsAtLuma180;
    const activeTwo = captionFrameMetrics[1].brightPixelsAtLuma180;
    const inactive = captionFrameMetrics[2].brightPixelsAtLuma180;
    assert.ok(activeOne > inactive + 200, `First active caption frame has no convincing burned-in text signal: ${JSON.stringify(captionFrameMetrics)}`);
    assert.ok(activeTwo > inactive + 200, `Second active caption frame has no convincing burned-in text signal: ${JSON.stringify(captionFrameMetrics)}`);

    fs.writeFileSync(path.join(artifactDir, 'manifest.json'), JSON.stringify({
      exportMimeType: exportedDataUrl.type,
      exportBytes: exportedDataUrl.size,
      container: expProbe.format.format_name,
      durationSec: expDuration,
      video: { codec: expV.codec_name, width: expV.width, height: expV.height },
      audio: { included: false, reason: 'Hosted Chrome does not expose AAC WebCodecs support; audio muxing is tested separately on WebM.' },
      captionFrameMetrics,
      webCodecsSessionInfo: exportState.webCodecsSessionInfo,
      mediaRecorderConstructed: exportState.mediaRecorderConstructed,
      previewExportParity: parityMetrics,
      brightnessThreshold: 180,
      comparisonNote: "Video-only AVC MP4 generated through the editor WebCodecs path and decoded with FFmpeg. Preview composites and decoded MP4 frames are compared at matching timestamps after downscaling to 540x960; geometry/overlap determine layout parity, while RGB edge error is retained as a diagnostic because the preview and export render at different resolutions."
    }, null, 2));

    console.log('PHASE5_AV_METRICS:', JSON.stringify({
      source: { duration: Number(srcProbe.format.duration), audio: false },
      exported: {
        formatDuration: expDuration,
        videoCodec: expV.codec_name,
        audioIncluded: false,
        width: expV.width,
        height: expV.height,
        webCodecsSessionInfo: exportState.webCodecsSessionInfo,
        mediaRecorderConstructed: exportState.mediaRecorderConstructed,
        previewExportParity: parityMetrics,
        captionFrameMetrics
      }
    }));

    assert.ok(expDuration >= 2.2, `Export duration too short: ${expDuration}`);
    assert.ok(expV.width > 0 && expV.height > 0, 'Exported video dimensions are invalid.');
    assert.ok(Math.abs((expV.width / expV.height) - (540 / 960)) < 0.02, `Exported aspect ratio changed: ${expV.width}x${expV.height}`);
    assert.ok(expV.width === 1080 && expV.height === 1920, `Unexpected WebCodecs MP4 size: ${expV.width}x${expV.height}`);
  } finally {
    await chrome.dispose();
    await new Promise(r => server.close(r));
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
});
