'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '../..');
const STORAGE_KEY = 'gana_studio_real_projects_v1';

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
    '.svg': 'image/svg+xml',
    '.woff2': 'font/woff2'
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
    this.events = [];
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
      } else if (msg.method) {
        this.events.push(msg);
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
  assert.ok(chromePath, 'Chrome executable not found');
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase3-chrome-'));
  const proc = spawn(chromePath, [
    '--headless=new',
    '--window-size=1440,720',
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
  assert.ok(pageTarget, 'No Chrome page target found');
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

test('Phase 3 Real Editor Workflow, Canonical Template Catalogue QA, Timeline Scroll/Layers, Persistence, and Muxed Audio+Video Export', async (t) => {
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

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-phase3-media-'));
  const sourceVideoPath = path.join(workDir, 'test-source-540x960.mp4');
  const sourceSrtPath = path.join(workDir, 'test-transcript.srt');
  const exportedVideoPath = path.join(workDir, 'exported-output.webm');

  fs.writeFileSync(sourceSrtPath, [
    '1',
    '00:00:00,000 --> 00:00:01,200',
    'Nenu తెలుగు super, bro!',
    '',
    '2',
    '00:00:01,200 --> 00:00:02,800',
    'Amazing editing workflow today with crystal clear captions.',
    ''
  ].join('\n'), 'utf8');

  // Generate 3.0s 540x960 30fps MP4 with a moving test pattern and a real 440Hz audio tone
  execFileSync(ffmpegPath, [
    '-y',
    '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30:duration=3',
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k',
    '-shortest',
    sourceVideoPath
  ], { stdio: 'ignore' });

  const server = await startStaticServer(root);
  const port = server.address().port;
  const studioUrl = `http://127.0.0.1:${port}/studio-v2.html`;
  const chrome = await launchChrome(studioUrl);
  const { cdp } = chrome;

  try {
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {
      urls: ['*cdn.tailwindcss.com*', '*cdn.jsdelivr.net*', '*unpkg.com*', '*fonts.googleapis.com*', '*fonts.gstatic.com*', '*accounts.google.com*', '*esm.sh*']
    });

    // Hook Blob export downloads so we can inspect the exact exported bytes with ffprobe
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__ganaCapturedBlobs = [];
        window.__ganaMrDiag = [];
        const origCreateObjectURL = URL.createObjectURL.bind(URL);
        URL.createObjectURL = function(obj) {
          if (obj instanceof Blob && (obj.type.includes('webm') || obj.type.includes('mp4'))) {
            window.__ganaCapturedBlobs.push(obj);
          }
          return origCreateObjectURL(obj);
        };
        const OrigMR = window.MediaRecorder;
        if (OrigMR) {
          window.MediaRecorder = class extends OrigMR {
            constructor(stream, opts) {
              super(stream, opts);
              const d = { tracks: stream.getTracks().map(t => t.kind + ':' + t.readyState), opts, chunks: [], events: [] };
              window.__ganaMrDiag.push(d);
              this.addEventListener('dataavailable', e => d.chunks.push(e.data ? e.data.size : -1));
              this.addEventListener('stop', () => d.events.push('stop:' + Date.now()));
              this.addEventListener('error', e => d.events.push('error:' + (e.error?.message || 'err')));
            }
          };
        }
      `
    });
    await cdp.send('Page.reload', { ignoreCache: true });

    // Wait for Studio V2 initialization
    let ready = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.GanaFiveTemplates && window.GanaRenderSpec && document.getElementById('homeVideoInput'))`,
        returnByValue: true
      });
      if (res?.result?.value === true) {
        ready = true;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    if (!ready) {
      const diag = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `({ href: location.href, readyState: document.readyState, ft: !!window.GanaFiveTemplates, rs: !!window.GanaRenderSpec, hvi: !!document.getElementById('homeVideoInput') })`
      });
      const excs = cdp.events.filter(e => e.method === 'Runtime.exceptionThrown').map(e => e.params?.exceptionDetails);
      assert.fail(`Studio V2 failed to initialize: ${JSON.stringify(diag?.result?.value)} exceptions=${JSON.stringify(excs)}`);
    }

    // 1. Upload real muxed MP4 via #homeVideoInput
    const doc = await cdp.send('DOM.getDocument');
    const fileInput = await cdp.send('DOM.querySelector', {
      nodeId: doc.root.nodeId,
      selector: '#homeVideoInput'
    });
    assert.ok(fileInput.nodeId, 'Missing #homeVideoInput');
    await cdp.send('DOM.setFileInputFiles', {
      nodeId: fileInput.nodeId,
      files: [sourceVideoPath]
    });

    // Wait for editorView to open and stageVideo metadata to load
    let editorLoaded = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const ev = document.getElementById('editorView');
          const vid = document.getElementById('stageVideo');
          return Boolean(ev && !ev.classList.contains('hidden') && vid && vid.readyState >= 1 && vid.duration > 2);
        })()`,
        returnByValue: true
      });
      if (res?.result?.value === true) {
        editorLoaded = true;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(editorLoaded, true, 'Editor view or source video metadata did not load after upload');

    // 2. Import multi-script transcript via #srtFileInput (no paid APIs)
    // File upload can replace the document's backend DOM node IDs; reacquire the root after the editor opens.
    const editorDoc = await cdp.send('DOM.getDocument');
    const srtInput = await cdp.send('DOM.querySelector', {
      nodeId: editorDoc.root.nodeId,
      selector: '#srtFileInput'
    });
    assert.ok(srtInput.nodeId, 'Missing #srtFileInput');
    await cdp.send('DOM.setFileInputFiles', {
      nodeId: srtInput.nodeId,
      files: [sourceSrtPath]
    });

    let scriptRun = null;
    for (let i = 0; i < 30; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
          const proj = raw[0];
          if (!proj || !proj.captions || proj.captions.length < 2) return null;
          return {
            projId: proj.id,
            cueCount: proj.captions.length,
            wordCountBefore: proj.captions.reduce((acc, c) => acc + (c.words ? c.words.length : 0), 0),
            firstText: proj.captions[0].text
          };
        })()`
      });
      if (res?.result?.value) {
        scriptRun = res.result.value;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.ok(scriptRun && scriptRun.cueCount >= 2, `Expected cues from SRT import, got ${JSON.stringify(scriptRun)}`);

    // 3. Edit caption text & individual word timestamps in UI
    const editRun = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const cuePanel = document.getElementById('panelCueList');
        if (!cuePanel) throw new Error('Current cue-list panel is unavailable');
        const textInput = cuePanel.querySelector('input[data-edit-cue], textarea');
        if (textInput) {
          textInput.value = 'Nenu తెలుగు ultra!';
          textInput.dispatchEvent(new Event('input', { bubbles: true }));
          textInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        const wordChip = document.querySelector('#panelCueList [data-word-edit]');
        if (!wordChip) return { editedText: Boolean(textInput), editedWord: false };
        wordChip.click();
        const sIn = document.getElementById('selectedWordStartMsInput');
        const eIn = document.getElementById('selectedWordEndMsInput');
        const vCb = document.getElementById('selectedWordTimingVerified');
        const wIn = document.getElementById('selectedWordTextInput');
        if (wIn) wIn.value = 'NenuEdited';
        sIn.value = '50';
        eIn.value = '480';
        if (vCb) vCb.checked = true;
        document.getElementById('btnSaveWordTimingEdit').click();

        const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const w0 = raw[0]?.captions?.[0]?.words?.[0];
        return {
          editedText: Boolean(textInput),
          editedWord: true,
          savedWordText: w0?.text,
          savedStartMs: w0?.startMs,
          savedEndMs: w0?.endMs
        };
      })()`
    });
    if (editRun.exceptionDetails) {
      const detail = editRun.exceptionDetails.exception?.description || editRun.exceptionDetails.text || 'Unknown browser evaluation exception';
      assert.fail(`Word timing UI evaluation threw: ${detail}`);
    }
    assert.ok(editRun.result?.value, 'Word timing UI evaluation returned no result');
    assert.equal(editRun.result.value.editedWord, true, 'Word timing chip editor did not open');
    assert.equal(editRun.result.value.savedStartMs, 50);
    assert.equal(editRun.result.value.savedEndMs, 480);

    // 4. Full canonical template catalogue QA + verify timestamps never mutate + distinct visual identity
    const templateQa = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const btns = [...document.querySelectorAll('[data-apply-tpl]')];
        const ids = btns.map(b => b.getAttribute('data-apply-tpl'));
        const catalogIds = window.GanaFiveTemplates.getCustomerFacing().map(t => t.id);
        if (new Set(ids).size !== ids.length) throw new Error('Duplicate template buttons were rendered');
        const beforeRaw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const beforeTimes = JSON.stringify(beforeRaw[0].captions.map(c => (c.words || []).map(w => [w.startMs, w.endMs])));

        const signatures = new Set();
        const pixelEvidence = [];
        for (const btn of btns) {
          btn.click();
          const canvas = document.getElementById('captionFrontTemplateCanvas');
          if (!canvas || !canvas.width || !canvas.height) {
            throw new Error('Template ' + btn.getAttribute('data-apply-tpl') + ' did not initialize the canonical preview canvas');
          }
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Template ' + btn.getAttribute('data-apply-tpl') + ' has no 2D preview context');
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let hash = 2166136261;
          let visibleSamples = 0;
          for (let i = 3; i < pixels.length; i += 64) {
            const alpha = pixels[i];
            if (alpha > 12) visibleSamples++;
            hash = Math.imul(hash ^ pixels[i - 3], 16777619);
            hash = Math.imul(hash ^ pixels[i - 2], 16777619);
            hash = Math.imul(hash ^ pixels[i - 1], 16777619);
            hash = Math.imul(hash ^ alpha, 16777619);
          }
          if (!visibleSamples) throw new Error('Template ' + btn.getAttribute('data-apply-tpl') + ' produced no visible caption pixels');
          const signature = (hash >>> 0).toString(16);
          signatures.add(signature);
          pixelEvidence.push({ id: btn.getAttribute('data-apply-tpl'), signature, visibleSamples });
        }
        const afterRaw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const afterTimes = JSON.stringify(afterRaw[0].captions.map(c => (c.words || []).map(w => [w.startMs, w.endMs])));
        if (beforeTimes !== afterTimes) throw new Error('Template switch mutated word timestamps!');
        return { count: ids.length, ids, catalogIds, distinctSignatures: signatures.size, pixelEvidence };
      })()`
    });
    assert.ok(templateQa.result.value.catalogIds.length > 0, 'Canonical template catalogue is empty');
    assert.deepEqual(
      [...templateQa.result.value.ids].sort(),
      [...templateQa.result.value.catalogIds].sort(),
      `Rendered template buttons do not match the complete customer-facing catalogue: ${JSON.stringify(templateQa.result.value)}`
    );
    assert.equal(
      templateQa.result.value.distinctSignatures,
      templateQa.result.value.catalogIds.length,
      'Canonical templates did not produce distinct visible preview styles'
    );

    // 5. Aspect ratio switching QA
    const aspectQa = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const sel = document.getElementById('aspectSelect');
        const dims = {};
        for (const r of ['9:16', '16:9', '1:1', '4:5']) {
          sel.value = r;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          const frame = document.getElementById('videoFrame');
          dims[r] = {
            w: Number(frame.dataset.computedWidth || frame.clientWidth),
            h: Number(frame.dataset.computedHeight || frame.clientHeight)
          };
        }
        sel.value = '9:16';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return dims;
      })()`
    });
    assert.ok(aspectQa.result.value['16:9'].w > aspectQa.result.value['16:9'].h, '16:9 width should exceed height');
    assert.ok(aspectQa.result.value['9:16'].h > aspectQa.result.value['9:16'].w, '9:16 height should exceed width');

    // 6. Timeline vertical & horizontal scrolling + Layer creation/zoom QA
    const timelineQa = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const addBtn = document.getElementById('btnAddTimelineLayer');
        for (let i = 0; i < 5; i++) addBtn.click();
        const zoom = document.getElementById('tlZoomRange');
        zoom.value = '200';
        zoom.dispatchEvent(new Event('input', { bubbles: true }));

        const scroller = document.getElementById('timelineScroll');
        const extraTracks = document.getElementById('timelineExtraTracks');
        const trackCount = extraTracks.children.length;

        scroller.scrollTop = scroller.scrollHeight;
        const scrolledTop = scroller.scrollTop;
        scroller.scrollLeft = 200;
        const scrolledLeft = scroller.scrollLeft;

        return {
          trackCount,
          scrollHeight: scroller.scrollHeight,
          clientHeight: scroller.clientHeight,
          scrolledTop,
          scrollWidth: scroller.scrollWidth,
          clientWidth: scroller.clientWidth,
          scrolledLeft
        };
      })()`
    });
    assert.equal(timelineQa.result.value.trackCount, 5, 'Expected 5 extra timeline layers');
    assert.ok(
      timelineQa.result.value.scrollHeight > timelineQa.result.value.clientHeight && timelineQa.result.value.scrolledTop > 0,
      `Timeline did not scroll vertically to reach extra layers: ${JSON.stringify(timelineQa.result.value)}`
    );

    // 6b. Real pointer drag from the main text lane onto a separate text track.
    const dragCoords = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const scroller = document.getElementById('timelineScroll');
        scroller.scrollTop = 0;
        scroller.scrollLeft = 0;
        const clip = document.querySelector('#trackCaptions .tl-clip[data-caption-id]');
        const lanes = [...document.querySelectorAll('#timelineExtraTracks .timeline-extra-track[data-extra-track]')];
        const lane = lanes[lanes.length - 1];
        if (!clip || !lane) return null;
        const cr = clip.getBoundingClientRect();
        const sr = scroller.getBoundingClientRect();
        const x = cr.left + Math.min(Math.max(12, cr.width / 2), Math.max(12, cr.width - 8));
        const y = cr.top + cr.height / 2;
        const hit = document.elementFromPoint(x, y);
        return {
          captionId: clip.dataset.captionId, x, y,
          sourceClipRect: { left: cr.left, top: cr.top, right: cr.right, bottom: cr.bottom, width: cr.width, height: cr.height },
          hitTag: hit?.tagName || null, hitId: hit?.id || null, hitClass: String(hit?.className || ''),
          hitCaptionId: hit?.closest?.('.tl-clip')?.dataset?.captionId || null,
          clipPointerEvents: getComputedStyle(clip).pointerEvents, clipPosition: getComputedStyle(clip).position,
          dropX: Math.min(sr.right - 42, Math.max(sr.left + 130, cr.left + 24)),
          dropY: sr.bottom - 12,
          trackId: lane.dataset.extraTrack,
          scrollTop: scroller.scrollTop, scrollLeft: scroller.scrollLeft,
          scrollBottom: sr.bottom
        };
      })()`
    });
    assert.ok(dragCoords.result.value, 'Could not locate a caption clip and target text track for drag QA');
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: dragCoords.result.value.x, y: dragCoords.result.value.y
    });
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mousePressed', x: dragCoords.result.value.x, y: dragCoords.result.value.y, button: 'left', buttons: 1, clickCount: 1
    });
    await new Promise(r => setTimeout(r, 40));
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: dragCoords.result.value.dropX, y: dragCoords.result.value.dropY, button: 'left', buttons: 1
    });
    await new Promise(r => setTimeout(r, 2400));
    const visibleDrop = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const scroller = document.getElementById('timelineScroll');
        const lane = [...document.querySelectorAll('#timelineExtraTracks .timeline-extra-track[data-extra-track]')].at(-1);
        if (!lane) return null;
        const sr = scroller.getBoundingClientRect(), lr = lane.getBoundingClientRect();
        return { x: Math.min(lr.right - 12, Math.max(lr.left + 12, ${dragCoords.result.value.dropX})),
          y: lr.top + lr.height / 2, visible: lr.bottom > sr.top && lr.top < sr.bottom,
          scrollTop: scroller.scrollTop, maxScrollTop: scroller.scrollHeight - scroller.clientHeight,
          scrollTopEdge: sr.top, scrollBottomEdge: sr.bottom, laneTop: lr.top, laneBottom: lr.bottom };
      })()`
    });
    assert.ok(visibleDrop.result.value?.visible, `Vertical auto-scroll did not reveal the target track: ${JSON.stringify({ ...visibleDrop.result.value, dragCoords: dragCoords.result.value })}`);
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: visibleDrop.result.value.x, y: visibleDrop.result.value.y, button: 'left', buttons: 1
    });
    await new Promise(r => setTimeout(r, 40));
    await cdp.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased', x: visibleDrop.result.value.x, y: visibleDrop.result.value.y, button: 'left', buttons: 0, clickCount: 1
    });
    const dragResult = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const caption = raw[0]?.captions?.find(c => c.id === '${dragCoords.result.value.captionId}');
        return { trackId: caption?.trackId || null, expectedTrackId: '${dragCoords.result.value.trackId}' };
      })()`
    });
    assert.equal(
      dragResult.result.value.trackId,
      dragResult.result.value.expectedTrackId,
      `Dragging a caption onto another text lane did not change its track: ${JSON.stringify({ result: dragResult.result.value, coords: dragCoords.result.value })}`
    );

    // 7. Persistence across browser refresh
    await cdp.send('Page.reload', { ignoreCache: true });
    let reloaded = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.GanaFiveTemplates && document.querySelector('[data-open-proj]'))`,
        returnByValue: true
      });
      if (res?.result?.value === true) {
        reloaded = true;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(reloaded, true, 'Saved project card did not appear after browser reload');

    const reopenQa = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const card = document.querySelector('[data-open-proj]');
        card.click();
        const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        return {
          viewOpen: !document.getElementById('editorView').classList.contains('hidden'),
          wordStartMs: raw[0]?.captions?.[0]?.words?.[0]?.startMs,
          extraTracks: raw[0]?.timelineTracks?.length || 0
        };
      })()`
    });
    assert.equal(reopenQa.result.value.viewOpen, true);
    assert.equal(reopenQa.result.value.wordStartMs, 50);
    assert.equal(reopenQa.result.value.extraTracks, 5);

    // Re-attach source video for real audio+video export after reload
    const doc2 = await cdp.send('DOM.getDocument');
    const editorFileInput = await cdp.send('DOM.querySelector', {
      nodeId: doc2.root.nodeId,
      selector: '#editorVideoInput'
    });
    await cdp.send('DOM.setFileInputFiles', {
      nodeId: editorFileInput.nodeId,
      files: [sourceVideoPath]
    });
    let reattached = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(() => { const v = document.getElementById('stageVideo'); const b = document.getElementById('btnExportVideo'); return Boolean(v && v.readyState >= 2 && v.duration > 2 && b && !b.disabled); })()`,
        returnByValue: true
      });
      if (res?.result?.value === true) {
        reattached = true;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(reattached, true, 'Re-attached source video did not load');
    await new Promise(r => setTimeout(r, 250));

    // 8. Real video + audio export via UI button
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
      if (res?.result?.value?.dataUrl) {
        exportedDataUrl = res.result.value;
        break;
      }
      await new Promise(r => setTimeout(r, 250));
    }
    if (!exportedDataUrl) {
      const diag = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const v = document.getElementById('stageVideo');
          return {
            pct: document.getElementById('exportProgressPct')?.textContent,
            btnDisabled: document.getElementById('btnExportVideo')?.disabled,
            vid: v ? { src: !!v.src, t: v.currentTime, dur: v.duration, paused: v.paused, ended: v.ended, rs: v.readyState } : null,
            mrDiag: window.__ganaMrDiag,
            blobs: (window.__ganaCapturedBlobs || []).length
          };
        })()`
      });
      assert.fail(`Real export did not produce a captured media Blob: ${JSON.stringify(diag?.result?.value)}`);
    }

    const marker = ';base64,';
    const markerIdx = exportedDataUrl.dataUrl.indexOf(marker);
    const base64 = markerIdx >= 0 ? exportedDataUrl.dataUrl.slice(markerIdx + marker.length) : '';
    const buf = Buffer.from(base64, 'base64');
    fs.writeFileSync(exportedVideoPath, buf);
    if (buf.length <= 500) {
      const mrDiag = await cdp.send('Runtime.evaluate', { returnByValue: true, expression: `window.__ganaMrDiag` });
      assert.fail(`Exported blob too small: type=${exportedDataUrl.type} size=${buf.length} hex=${buf.subarray(0, 16).toString('hex')} mrDiag=${JSON.stringify(mrDiag?.result?.value)}`);
    }

    const probeJson = execFileSync(ffprobePath, [
      '-v', 'error',
      '-show_format',
      '-show_streams',
      '-of', 'json',
      exportedVideoPath
    ], { encoding: 'utf8' });
    const probe = JSON.parse(probeJson);
    const vStream = (probe.streams || []).find(s => s.codec_type === 'video');
    const aStream = (probe.streams || []).find(s => s.codec_type === 'audio');
    assert.ok(vStream, `Exported file missing video stream: ${probeJson}`);
    assert.ok(aStream, `Exported file missing audio stream! Streams: ${JSON.stringify(probe.streams)}`);
    assert.ok(Number(probe.format.duration) >= 2.0, `Exported duration too short: ${probe.format.duration}`);

    // Check console errors (ignoring expected offline external CDN errors)
    const runtimeErrors = cdp.events
      .filter(e => e.method === 'Runtime.exceptionThrown')
      .map(e => e.params?.exceptionDetails?.text || 'exception');
    assert.deepEqual(runtimeErrors, [], `Unexpected runtime exceptions: ${JSON.stringify(runtimeErrors)}`);
  } finally {
    await chrome.dispose();
    await new Promise(r => server.close(r));
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch (_) {}
  }
});
