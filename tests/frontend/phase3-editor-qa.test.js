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

test('Phase 3 Real Editor Workflow, 5-Template Visual QA, Timeline Scroll/Layers, Persistence, and Muxed Audio+Video Export', async (t) => {
  const chromePath = findChromePath();
  const ffmpegPath = findTool('ffmpeg');
  const ffprobePath = findTool('ffprobe');
  if (!chromePath || !ffmpegPath || !ffprobePath) {
    t.skip(`Missing required tools: chrome=${!!chromePath}, ffmpeg=${!!ffmpegPath}, ffprobe=${!!ffprobePath}`);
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
    const srtInput = await cdp.send('DOM.querySelector', {
      nodeId: doc.root.nodeId,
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
        document.getElementById('subTabCueList').click();
        const textInput = document.querySelector('#panelCueList input[data-cue-text], #panelCueList textarea');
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
    assert.equal(editRun.result.value.editedWord, true, 'Word timing chip editor did not open');
    assert.equal(editRun.result.value.savedStartMs, 50);
    assert.equal(editRun.result.value.savedEndMs, 480);

    // 4. Five-template visual QA + verify timestamps never mutate + distinct visual identity
    const templateQa = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const btns = [...document.querySelectorAll('[data-apply-tpl]')];
        const ids = btns.map(b => b.getAttribute('data-apply-tpl'));
        const beforeRaw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const beforeTimes = JSON.stringify(beforeRaw[0].captions.map(c => (c.words || []).map(w => [w.startMs, w.endMs])));

        const signatures = new Set();
        for (const btn of btns) {
          btn.click();
          const layer = document.getElementById('captionRenderLayer');
          const child = layer.firstElementChild;
          if (!child) throw new Error('Template ' + btn.getAttribute('data-apply-tpl') + ' rendered empty DOM');
          const cs = getComputedStyle(child);
          signatures.add([cs.fontFamily, cs.fontWeight, cs.textTransform, child.style.backgroundColor, child.dataset.templateId || ''].join('|'));
        }
        const afterRaw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const afterTimes = JSON.stringify(afterRaw[0].captions.map(c => (c.words || []).map(w => [w.startMs, w.endMs])));
        if (beforeTimes !== afterTimes) throw new Error('Template switch mutated word timestamps!');
        return { count: ids.length, ids, distinctSignatures: signatures.size };
      })()`
    });
    assert.equal(templateQa.result.value.count, 5, `Expected 5 template buttons, got ${JSON.stringify(templateQa.result.value)}`);
    assert.ok(templateQa.result.value.distinctSignatures >= 3, 'Templates did not produce distinct visual styles');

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
    const previousVideoSource = await cdp.send('Runtime.evaluate', {
      expression: `(() => { const v = document.getElementById('stageVideo'); return v?.currentSrc || v?.src || ''; })()`,
      returnByValue: true
    });
    await cdp.send('DOM.setFileInputFiles', {
      nodeId: editorFileInput.nodeId,
      files: [sourceVideoPath]
    });
    let reattached = false;
    let reattachDiag = null;
    for (let i = 0; i < 80; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `(() => {
          const v = document.getElementById('stageVideo');
          return {
            currentSrc: v?.currentSrc || '',
            src: v?.src || '',
            readyState: v?.readyState || 0,
            duration: v?.duration || 0,
            replacementPending: Boolean(document.getElementById('btnExportVideo')?.disabled)
          };
        })()`,
        returnByValue: true
      });
      reattachDiag = res?.result?.value || null;
      const previousSrc = previousVideoSource?.result?.value || "";
      if (
        reattachDiag?.currentSrc &&
        reattachDiag.currentSrc !== previousSrc &&
        reattachDiag.readyState >= 2 &&
        reattachDiag.duration > 2 &&
        !reattachDiag.replacementPending
      ) {
        reattached = true;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(
      reattached,
      true,
      `Replacement video did not finish attaching: previous=${JSON.stringify(previousVideoSource?.result?.value)} current=${JSON.stringify(reattachDiag)}`
    );

    // 8. Real video + audio export via actual browser input.
    // Element.click() called from Runtime.evaluate does not reliably grant
    // transient user activation in headless Chrome. AudioContext.resume() and
    // HTMLMediaElement.play() are therefore rejected on some CI runners.
    await cdp.send('Runtime.evaluate', {
      expression: `
        window.__ganaCapturedBlobs = [];
        window.__ganaPlaybackDiag = [];
        const media = document.getElementById('stageVideo');
        if (media && !media.__ganaDiagWrapped) {
          media.__ganaDiagWrapped = true;
          window.__ganaFrameDiag = [];
          window.__ganaMediaSourceDiag = [];
          const mediaObserver = new MutationObserver((records) => {
            for (const record of records) {
              if (record.attributeName === 'src') {
                window.__ganaMediaSourceDiag.push({
                  kind: 'src-attribute',
                  src: media.getAttribute('src'),
                  currentSrc: media.currentSrc,
                  at: Number(performance.now().toFixed(1))
                });
              }
            }
          });
          mediaObserver.observe(media, { attributes: true, attributeFilter: ['src'] });
          const nativeLoad = media.load.bind(media);
          media.load = function() {
            window.__ganaMediaSourceDiag.push({
              kind: 'load-call', src: media.getAttribute('src'),
              currentSrc: media.currentSrc, stack: new Error().stack,
              at: Number(performance.now().toFixed(1))
            });
            return nativeLoad();
          };
          const nativeRevokeObjectURL = URL.revokeObjectURL.bind(URL);
          URL.revokeObjectURL = function(url) {
            if (url === media.src || url === media.currentSrc) {
              window.__ganaMediaSourceDiag.push({
                kind: 'revoke-current-media-url', url,
                stack: new Error().stack, at: Number(performance.now().toFixed(1))
              });
            }
            return nativeRevokeObjectURL(url);
          };
          for (const eventName of ['play', 'playing', 'pause', 'waiting', 'stalled', 'ended', 'error', 'seeking', 'seeked', 'timeupdate', 'loadeddata', 'canplay', 'canplaythrough', 'suspend', 'emptied', 'abort']) {
            media.addEventListener(eventName, () => window.__ganaPlaybackDiag.push({
              kind: 'event', event: eventName, time: Number(media.currentTime.toFixed(3)),
              paused: media.paused, readyState: media.readyState, networkState: media.networkState,
              muted: media.muted, src: media.getAttribute('src'), currentSrc: media.currentSrc,
              at: Number(performance.now().toFixed(1))
            }));
          }
          if (typeof media.requestVideoFrameCallback === 'function') {
            const nativeRequestVideoFrameCallback = media.requestVideoFrameCallback.bind(media);
            media.requestVideoFrameCallback = function(callback) {
              return nativeRequestVideoFrameCallback((now, metadata) => {
                window.__ganaFrameDiag.push({
                  time: Number(media.currentTime.toFixed(3)),
                  mediaTime: Number(metadata?.mediaTime || 0),
                  presentedFrames: metadata?.presentedFrames,
                  paused: media.paused,
                  at: Number(performance.now().toFixed(1))
                });
                callback(now, metadata);
              });
            };
          }
          const nativePlay = media.play.bind(media);
          media.play = function() {
            window.__ganaPlaybackDiag.push({ kind: 'play-call', time: Number(media.currentTime.toFixed(3)), at: Number(performance.now().toFixed(1)), stack: new Error().stack });
            const pending = nativePlay();
            Promise.resolve(pending).then(() => window.__ganaPlaybackDiag.push({ kind: 'play-resolved', time: Number(media.currentTime.toFixed(3)), paused: media.paused, at: Number(performance.now().toFixed(1)) })).catch(error => window.__ganaPlaybackDiag.push({ kind: 'play-rejected', name: error.name, message: error.message, at: Number(performance.now().toFixed(1)) }));
            return pending;
          };
          const nativePause = media.pause.bind(media);
          media.pause = function() {
            window.__ganaPlaybackDiag.push({ kind: 'pause-call', time: Number(media.currentTime.toFixed(3)), at: Number(performance.now().toFixed(1)), stack: new Error().stack });
            return nativePause();
          };
        }
      `
    });
    const getElementCenter = async (selector) => {
      const result = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => {
          const element = document.querySelector(${JSON.stringify(selector)});
          if (!element) return null;
          element.scrollIntoView({ block: 'center', inline: 'center' });
          const rect = element.getBoundingClientRect();
          return {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            width: rect.width,
            height: rect.height,
            viewportWidth: window.innerWidth,
            viewportHeight: window.innerHeight,
            visible: rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.right > 0 &&
              rect.top < window.innerHeight && rect.left < window.innerWidth &&
              !element.closest('.hidden'),
            disabled: Boolean(element.disabled)
          };
        })()`
      });
      const center = result?.result?.value;
      assert.ok(center && Number.isFinite(center.x) && Number.isFinite(center.y), `Could not locate ${selector} for real input`);
      assert.ok(center.visible, `${selector} is not visible after scrollIntoView: ${JSON.stringify(center)}`);
      assert.equal(center.disabled, false, `${selector} should be enabled before clicking`);
      return center;
    };
    const clickWithUserGesture = async (center) => {
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved', x: center.x, y: center.y, button: 'none'
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mousePressed', x: center.x, y: center.y, button: 'left', clickCount: 1
      });
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased', x: center.x, y: center.y, button: 'left', clickCount: 1
      });
    };
    await clickWithUserGesture(await getElementCenter('#btnOpenExport'));
    await new Promise(resolve => setTimeout(resolve, 150));
    const exportModalState = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `!document.getElementById('modalExport').classList.contains('hidden')`
    });
    assert.equal(exportModalState.result.value, true, 'Export modal did not open after a real user click');
    await clickWithUserGesture(await getElementCenter('#btnExportVideo'));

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
            playbackDiag: window.__ganaPlaybackDiag,
            frameDiag: window.__ganaFrameDiag,
            mediaSourceDiag: window.__ganaMediaSourceDiag,
            videoStyle: v ? { display:getComputedStyle(v).display, visibility:getComputedStyle(v).visibility, opacity:getComputedStyle(v).opacity, rect:(()=>{const r=v.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};})(), videoWidth:v.videoWidth,videoHeight:v.videoHeight,playbackRate:v.playbackRate,networkState:v.networkState } : null,
            page: { visibility:document.visibilityState, hidden:document.hidden, focused:document.hasFocus() },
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
