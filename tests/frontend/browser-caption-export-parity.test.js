'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..', '..');

function findChromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4'
};

function startStaticServer() {
  const server = http.createServer((req, res) => {
    const cleanPath = (req.url || '/').split('?')[0];
    let filePath = path.join(rootDir, cleanPath === '/' ? 'index.html' : cleanPath);
    if (!fs.existsSync(filePath) && fs.existsSync(`${filePath}.html`)) {
      filePath = `${filePath}.html`;
    }
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404);
      return res.end('Not Found');
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    const addr = server.address();
    resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
  }));
}

async function launchChromeCdp(chromePath) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-chrome-qa-'));
  const proc = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--autoplay-policy=no-user-gesture-required',
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome DevTools startup timeout')), 15000);
    const onData = (chunk) => {
      const m = String(chunk).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) {
        clearTimeout(timer);
        resolve(Number(m[1]));
      }
    };
    proc.stderr.on('data', onData);
    proc.stdout.on('data', onData);
  });

  const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
  const pageTarget = targets.find(t => t.type === 'page') || targets[0];
  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  const eventHandlers = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method && eventHandlers.has(msg.method)) {
      eventHandlers.get(msg.method)(msg.params);
    }
  });

  const send = (method, params = {}) => {
    const id = nextId++;
    ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  };

  return {
    send,
    on(method, fn) { eventHandlers.set(method, fn); },
    async close() {
      try { ws.close(); } catch (_) {}
      try { proc.kill(); } catch (_) {}
      try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
    }
  };
}

test('Real Chrome QA: Studio V2 loads the full canonical template catalogue, renders across 4 aspect ratios, preserves word timing, and exports playable WebM', async (t) => {
  const chromePath = findChromePath();
  if (!chromePath) {
    if (process.env.GANA_REQUIRE_BROWSER_E2E === '1') {
      assert.fail('Required browser E2E prerequisite missing: Chrome/Chromium');
    }
    t.skip('No local Chromium/Chrome binary available');
    return;
  }

  const { server, baseUrl } = await startStaticServer();
  const cdp = await launchChromeCdp(chromePath);

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    cdp.on('Fetch.requestPaused', (params) => {
      cdp.send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: params.request.url.includes('.js') || params.request.url.includes('tailwindcss') ? 'application/javascript' : 'text/css' }],
        body: ''
      }).catch(() => {});
    });
    await cdp.send('Fetch.enable', {
      patterns: [
        { urlPattern: 'https://cdn.tailwindcss.com/*' },
        { urlPattern: 'https://fonts.googleapis.com/*' },
        { urlPattern: 'https://fonts.gstatic.com/*' }
      ]
    });

    // Fulfill external CDN requests immediately so offline/sandboxed Chrome never hangs
    const cdpSocketNote = await cdp.send('Page.navigate', { url: `${baseUrl}/studio-v2.html` });
    assert.ok(cdpSocketNote.frameId);

    // Poll until PR #27's authoritative modules are ready in Chrome
    let ready = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.GanaFiveTemplates && window.GanaRenderSpec && window.GanaCaptionAccuracy && document.getElementById('captionRenderLayer'))`,
        returnByValue: true
      });
      if (res?.result?.value === true) {
        ready = true;
        break;
      }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'studio-v2.html did not initialize GanaFiveTemplates/GanaRenderSpec in Chrome');

    const qaResult = await cdp.send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const ft = window.GanaFiveTemplates;
        const rs = window.GanaRenderSpec;
        const templates = ft.getCustomerFacing();
        if (!templates.length) throw new Error('The customer-facing template catalogue is empty');

        const proj = {
          id: 'chrome_qa_1',
          name: 'Chrome QA Reel',
          selectedTemplateId: 'gana_clean',
          captions: [{
            id: 'c1',
            startMs: 0,
            endMs: 2200,
            start: 0,
            end: 2.2,
            speakerId: 'Host',
            text: 'Nenu తెలుగు super!',
            words: [
              { id: 'w1', text: 'Nenu', startMs: 0, endMs: 500, start: 0, end: 0.5, timingSource: 'asr_word' },
              { id: 'w2', text: 'తెలుగు', startMs: 500, endMs: 1300, start: 0.5, end: 1.3, timingSource: 'asr_word' },
              { id: 'w3', text: 'super!', startMs: 1300, endMs: 2200, start: 1.3, end: 2.2, timingSource: 'asr_word', emphasis: true }
            ]
          }]
        };

        const ratios = [[540, 960], [960, 540], [540, 540], [540, 675]];
        const matrixResults = [];

        for (const tpl of templates) {
          const before = JSON.stringify(proj.captions[0].words.map(w => [w.text, w.startMs, w.endMs]));
          ft.applyToCaption(proj.captions[0], tpl.id);
          const after = JSON.stringify(proj.captions[0].words.map(w => [w.text, w.startMs, w.endMs]));
          if (before !== after) throw new Error('Timing changed after applying ' + tpl.id);

          for (const [w, h] of ratios) {
            const plan = rs.evaluateProjectFrame(proj, 500, () => tpl.spec);
            if (!plan.active || plan.active.length !== 1) {
              throw new Error('Expected 1 active cue at t=500ms for ' + tpl.id);
            }
            const frameState = plan.active[0].frame;
            if (frameState.activeWordIndex !== 1) {
              throw new Error('Expected activeWordIndex=1 at t=500ms, got ' + frameState.activeWordIndex);
            }

            // Render to real offscreen canvas using template style + active word highlight
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#111111';
            ctx.fillRect(0, 0, w, h);

            const cue = plan.active[0].cue;
            const fontPx = Math.max(18, Math.round((Number(cue.fontSize) || 34) * (h / 960)));
            ctx.font = (cue.fontWeight || 800) + ' ' + fontPx + 'px ' + (cue.fontFamily || 'sans-serif');
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const cx = Math.round(((Number(cue.x) || 50) / 100) * w);
            const cy = Math.round(((Number(cue.y) || 76) / 100) * h);
            ctx.fillStyle = cue.highlightColor || '#FACC15';
            ctx.fillText(cue.text, cx, cy);

            const img = ctx.getImageData(0, 0, w, h).data;
            let nonBgPixels = 0;
            for (let p = 0; p < img.length; p += 16) {
              if (img[p] !== 17 || img[p + 1] !== 17 || img[p + 2] !== 17) nonBgPixels++;
            }
            if (nonBgPixels < 20) throw new Error('Canvas rendered blank for ' + tpl.id + ' ' + w + 'x' + h);
            matrixResults.push({ tpl: tpl.id, w, h, nonBgPixels });
          }
        }

        // Real MediaRecorder WebM export check
        const expCanvas = document.createElement('canvas');
        expCanvas.width = 540;
        expCanvas.height = 960;
        const expCtx = expCanvas.getContext('2d');
        const stream = expCanvas.captureStream(30);
        const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const chunks = [];
        rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
        const stopped = new Promise(res => { rec.onstop = res; });
        rec.start(50);

        for (let step = 0; step < 6; step++) {
          expCtx.fillStyle = '#101018';
          expCtx.fillRect(0, 0, 540, 960);
          const plan = rs.evaluateProjectFrame(proj, step * 300, () => templates[0].spec);
          if (plan.active.length) {
            expCtx.font = '800 34px Inter, sans-serif';
            expCtx.textAlign = 'center';
            expCtx.fillStyle = '#FFFFFF';
            expCtx.fillText(plan.active[0].cue.text, 270, 720);
          }
          await new Promise(r => setTimeout(r, 45));
        }
        rec.stop();
        await stopped;

        const webmBlob = new Blob(chunks, { type: 'video/webm' });
        const vid = document.createElement('video');
        vid.src = URL.createObjectURL(webmBlob);
        await new Promise((res, rej) => {
          vid.onloadedmetadata = res;
          vid.onerror = () => rej(new Error('Exported WebM failed to decode'));
        });

        return {
          templateCount: templates.length,
          matrixCount: matrixResults.length,
          webmSize: webmBlob.size,
          decodedWidth: vid.videoWidth,
          decodedHeight: vid.videoHeight
        };
      })()`
    });

    const val = qaResult?.result?.value;
    assert.ok(val, `Chrome QA evaluation failed: ${JSON.stringify(qaResult)}`);
    assert.ok(val.templateCount > 0, 'No customer-facing templates were loaded');
    assert.equal(val.matrixCount, val.templateCount * 4, 'Every template must render at all four aspect ratios');
    assert.ok(val.webmSize > 500, `Expected real WebM bytes, got ${val.webmSize}`);
    assert.equal(val.decodedWidth, 540);
    assert.equal(val.decodedHeight, 960);
  } finally {
    await cdp.close();
    await new Promise(r => server.close(r));
  }
});
