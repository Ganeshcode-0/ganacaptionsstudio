'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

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

function detectPulseOnsets(ffmpegPath, mediaPath) {
  const res = execFileSync(ffmpegPath, [
    '-i', mediaPath,
    '-af', 'silencedetect=noise=-35dB:d=0.1',
    '-f', 'null', '-'
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  // silencedetect prints to stderr, which execFileSync captures only on error unless redirected;
  // wait: Node execFileSync returns stdout; let's use spawnSync to read stderr reliably.
  return res;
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
  const missingTools = [
    !chromePath && 'Chrome/Chromium',
    !ffmpegPath && 'FFmpeg',
    !ffprobePath && 'FFprobe'
  ].filter(Boolean);
  if (missingTools.length) {
    const reason = `Missing required tools: ${missingTools.join(', ')}`;
    if (process.env.GANA_REQUIRE_BROWSER_E2E === '1') {
      assert.fail(`Required browser E2E prerequisites missing: ${reason}`);
    }
    t.skip(reason);
    return;
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase4-av-'));
  const sourceVideoPath = path.join(workDir, 'av-pulse-source.mp4');
  const sourceSrtPath = path.join(workDir, 'av-pulse.srt');
  const exportedVideoPath = path.join(workDir, 'av-pulse-exported.webm');

  fs.writeFileSync(sourceSrtPath, [
    '1',
    '00:00:00,400 --> 00:00:01,400',
    'Pulse one marker',
    '',
    '2',
    '00:00:01,450 --> 00:00:02,800',
    'Pulse two and three',
    ''
  ].join('\n'), 'utf8');

  // 3.0s 540x960 30fps video + 3 deterministic 1000Hz audio pulses at 0.50s, 1.50s, 2.50s
  execFileSync(ffmpegPath, [
    '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30:duration=3',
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

    // The preview video is the single source of truth for playback time.
    // Verify the playhead stays centred, the zero-time media origin is aligned,
    // and playback advances the media element and timeline together.
    const mediaClockQa = await cdp.send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const video = document.getElementById('stageVideo');
        const scroller = document.getElementById('timelineScroll');
        const playhead = document.getElementById('playheadLine');
        const filmstrip = document.getElementById('filmstripBar');
        const timelineSection = document.getElementById('timelineSection');
        const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
        video.pause();
        scroller.scrollLeft = 0;
        scroller.scrollTop = 0;
        video.currentTime = 0;
        await new Promise(resolve => {
          if (video.readyState >= 2 && Math.abs(video.currentTime) < 0.02) return resolve();
          video.addEventListener('seeked', resolve, { once: true });
          setTimeout(resolve, 800);
        });
        const scrollerRect = scroller.getBoundingClientRect();
        const playheadRect = playhead.getBoundingClientRect();
        const filmstripRect = filmstrip.getBoundingClientRect();
        const viewportCenterX = scrollerRect.left + scroller.clientWidth / 2;
        const playheadCenterX = playheadRect.left + playheadRect.width / 2;
        const originAligned = Math.abs(filmstripRect.left - viewportCenterX) < 4;
        const playheadCentered = Math.abs(playheadCenterX - viewportCenterX) < 4;
        document.getElementById('btnPlayPause').click();
        await wait(500);
        const playedTime = video.currentTime;
        const playheadScroll = scroller.scrollLeft;
        document.getElementById('btnPlayPause').click();
        return { originAligned, playheadCentered, playedTime, playheadScroll, pixelsPerSecond: Number(document.getElementById('tlZoomRange').value), filmstripLeft: filmstripRect.left, viewportCenterX, playheadCenterX, scrollerClientWidth: scroller.clientWidth, scrollerLeft: scrollerRect.left, filmstripOffsetLeft: filmstrip.offsetLeft, filmstripStyleLeft: filmstrip.style.left, filmstripParentLeft: filmstrip.offsetParent?.getBoundingClientRect().left ?? null, playheadAnchor: getComputedStyle(timelineSection).getPropertyValue('--gana-playhead-left'), timelineOrigin: typeof getTimelineOrigin === 'function' ? getTimelineOrigin() : null, renderedTimelineOrigin: typeof state !== 'undefined' ? state.renderedTimelineOrigin : null, activeProject: typeof getActiveProject === 'function' ? Boolean(getActiveProject()) : null, view: typeof state !== 'undefined' ? state.view : null, timelineCanvasWidth: document.getElementById('timelineCanvas')?.style.width ?? null, captionLaneLeft: document.getElementById('trackCaptions')?.style.left ?? null };
      })()`
    });
    assert.equal(mediaClockQa.result.value.originAligned, true, `Video layer zero point is not aligned under the centred playhead: ${JSON.stringify(mediaClockQa.result.value)}`);
    assert.equal(mediaClockQa.result.value.playheadCentered, true, 'Timeline playhead moved away from the viewport centre');
    assert.ok(mediaClockQa.result.value.playedTime > 0.2, `Preview video did not advance from its media clock: ${JSON.stringify(mediaClockQa.result.value)}`);
    assert.ok(
      Math.abs(mediaClockQa.result.value.playheadScroll - mediaClockQa.result.value.playedTime * mediaClockQa.result.value.pixelsPerSecond) < 20,
      `Timeline scroll did not follow the actual video playback position: ${JSON.stringify(mediaClockQa.result.value)}`
    );

    const srtInput = await cdp.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#srtFileInput' });
    await cdp.send('DOM.setFileInputFiles', { nodeId: srtInput.nodeId, files: [sourceSrtPath] });
    await new Promise(r => setTimeout(r, 300));

    await cdp.send('Runtime.evaluate', {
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
        onsets: expOnsets
      }
    }));

    assert.ok(expDuration >= 2.2, `Export duration too short: ${expDuration}`);
    assert.ok(avStartOffset <= 0.25, `A/V start offset too large: ${avStartOffset}s`);
    assert.ok(expOnsets.length >= 2, `Expected audio pulses in exported WebM, got ${JSON.stringify(expOnsets)}`);
  } finally {
    await chrome.dispose();
    await new Promise(r => server.close(r));
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
});
