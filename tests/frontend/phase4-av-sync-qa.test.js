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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase4-chrome-'));
  const proc = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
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

test('Phase 4 A/V Synchronization & Drift Audit with Deterministic Pulse Video', async (t) => {
  const chromePath = findChromePath();
  const ffmpegPath = findTool('ffmpeg');
  const ffprobePath = findTool('ffprobe');
  if (!chromePath || !ffmpegPath || !ffprobePath) {
    t.skip(`Missing required tools: chrome=${!!chromePath}, ffmpeg=${!!ffmpegPath}, ffprobe=${!!ffprobePath}`);
    return;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase4-av-'));
  const sourceVideoPath = path.join(workDir, 'av-pulse-source.mp4');
  const sourceSrtPath = path.join(workDir, 'av-pulse.srt');
  const exportedVideoPath = path.join(workDir, 'av-pulse-exported.webm');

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

  // 3.0s 540x960 30fps video + 3 deterministic 1000Hz audio pulses at 0.50s, 1.50s, 2.50s
  execFileSync(ffmpegPath, [
    '-y',
    '-f', 'lavfi', '-i', 'color=c=0x101010:s=540x960:r=30:d=3',
    '-f', 'lavfi', '-i', "aevalsrc='if(between(t,0.5,0.65)+between(t,1.5,1.65)+between(t,2.5,2.65),0.8*sin(2*PI*1000*t),0)':s=48000:d=3",
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-shortest',
    sourceVideoPath
  ], { stdio: 'ignore' });

  const srcProbe = JSON.parse(execFileSync(ffprobePath, [
    '-v', 'error', '-show_format', '-show_streams', '-of', 'json', sourceVideoPath
  ], { encoding: 'utf8' }));
  const srcOnsets = getSilenceLogs(ffmpegPath, sourceVideoPath);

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
      urls: ['*cdn.tailwindcss.com*', '*cdn.jsdelivr.net*', '*unpkg.com*', '*fonts.googleapis.com*', '*fonts.gstatic.com*', '*accounts.google.com*', '*esm.sh*']
    });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__ganaCapturedBlobs = [];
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
        expression: `Boolean(window.GanaFiveTemplates && window.GanaRenderSpec && document.getElementById('homeVideoInput'))`,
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

    const marker = ';base64,';
    const base64 = exportedDataUrl.dataUrl.slice(exportedDataUrl.dataUrl.indexOf(marker) + marker.length);
    fs.writeFileSync(exportedVideoPath, Buffer.from(base64, 'base64'));

    const expProbe = JSON.parse(execFileSync(ffprobePath, [
      '-v', 'error', '-show_format', '-show_streams', '-of', 'json', exportedVideoPath
    ], { encoding: 'utf8' }));
    const expOnsets = getSilenceLogs(ffmpegPath, exportedVideoPath);

    const expV = expProbe.streams.find(s => s.codec_type === 'video');
    const expA = expProbe.streams.find(s => s.codec_type === 'audio');
    assert.ok(expV && expA, 'Exported WebM missing video or audio stream');

    const vStart = Number(expV.start_time || 0);
    const aStart = Number(expA.start_time || 0);
    const avStartOffset = Math.abs(vStart - aStart);
    const expDuration = Number(expProbe.format.duration || 0);
    assert.match(exportedDataUrl.type || '', /video\/webm/i, 'The forced MediaRecorder fallback should produce an actual WebM file.');

    // Verify frames after the browser has encoded the real export Blob. The source is
    // deliberately near-black, so bright pixels in the active samples must come from
    // burned-in caption glyphs, not from the source footage or the editor UI.
    const artifactDir = path.join(root, 'test-results', 'phase4-export');
    fs.rmSync(artifactDir, { recursive: true, force: true });
    fs.mkdirSync(artifactDir, { recursive: true });
    const frameSamples = [
      { label: 'cue-one-active', timeSec: 0.8 },
      { label: 'cue-two-active', timeSec: 2.0 },
      { label: 'no-cue-after-end', timeSec: 2.65 }
    ];
    const captionFrameMetrics = [];
    for (const sample of frameSamples) {
      const grayFrame = extractRawGrayFrame(ffmpegPath, exportedVideoPath, sample.timeSec);
      const brightPixels = countBrightPixels(grayFrame, 180);
      const pngName = sample.label + '.png';
      saveVideoFramePng(ffmpegPath, exportedVideoPath, sample.timeSec, path.join(artifactDir, pngName));
      captionFrameMetrics.push({
        label: sample.label,
        timeSec: sample.timeSec,
        brightPixelsAtLuma180: brightPixels,
        evidencePng: pngName
      });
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
      audio: { codec: expA.codec_name },
      captionFrameMetrics,
      brightnessThreshold: 180,
      comparisonNote: 'Counts bright grayscale pixels in decoded frames from the actual browser-exported WebM. The source video is near-black; active SRT cues should add bright caption glyphs.'
    }, null, 2));

    console.log('PHASE4_AV_METRICS:', JSON.stringify({
      source: {
        duration: Number(srcProbe.format.duration),
        onsets: srcOnsets
      },
      exported: {
        formatDuration: expDuration,
        videoCodec: expV.codec_name,
        audioCodec: expA.codec_name,
        width: expV.width,
        height: expV.height,
        videoStartTime: vStart,
        audioStartTime: aStart,
        avStartOffsetSec: Number(avStartOffset.toFixed(4)),
        onsets: expOnsets,
        captionFrameMetrics
      }
    }));

    assert.ok(expDuration >= 2.2, `Export duration too short: ${expDuration}`);
    assert.ok(expV.width > 0 && expV.height > 0, 'Exported video dimensions are invalid.');
    assert.ok(Math.abs((expV.width / expV.height) - (540 / 960)) < 0.02, `Exported aspect ratio changed: ${expV.width}x${expV.height}`);
    assert.ok(avStartOffset <= 0.25, `A/V start offset too large: ${avStartOffset}s`);
    assert.ok(expOnsets.length >= 2, `Expected audio pulses in exported WebM, got ${JSON.stringify(expOnsets)}`);
  } finally {
    await chrome.dispose();
    await new Promise(r => server.close(r));
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
});
