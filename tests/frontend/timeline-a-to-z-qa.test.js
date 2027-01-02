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

function startStaticServer(rootDir) {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.woff2': 'font/woff2',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm'
  };
  const server = http.createServer((req, res) => {
    const cleanUrl = (req.url || '/').split('?')[0];
    let filePath = path.join(rootDir, cleanUrl === '/' ? 'studio-v2.html' : cleanUrl.replace(/^\/+/, ''));
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      if (fs.existsSync(filePath + '.html')) filePath += '.html';
      else { res.writeHead(404); res.end('Not found'); return; }
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(filePath).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function createCdpClient(port) {
  let target = null;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json());
      target = list.find(t => t.type === 'page') || list[0];
      if (target) break;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 150));
  }
  if (!target) throw new Error('Chrome CDP target not found');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message));
      else p.resolve(msg.result);
    } else if (msg.method) {
      events.push(msg);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const reqId = ++id;
    pending.set(reqId, { resolve, reject });
    ws.send(JSON.stringify({ id: reqId, method, params }));
  });
  return { send, events, close: () => ws.close() };
}

test('Timeline A-to-Z Real Chrome QA (Mobile 390x844 & Desktop 1280x800)', { timeout: 90000 }, async (t) => {
  const chrome = findChromePath();
  if (!chrome) { t.skip('Chrome not found'); return; }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-tl-qa-'));
  const sampleVideo = path.join(tmpDir, 'test sample video.mp4');
  try {
    execFileSync('ffmpeg', [
      '-y', '-f', 'lavfi', '-i', 'testsrc=duration=12:size=360x640:rate=30',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', sampleVideo
    ], { stdio: 'ignore' });
  } catch (e) {
    t.skip('ffmpeg fixture generation failed: ' + e.message);
    return;
  }

  const server = await startStaticServer(root);
  const port = server.address().port;
  const cdpPort = 9300 + Math.floor(Math.random() * 400);
  const userDataDir = path.join(tmpDir, 'chrome-profile');
  const proc = spawn(chrome, [
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    '--disable-gpu',
    `http://127.0.0.1:${port}/studio-v2.html`
  ], { stdio: 'ignore' });

  let cdp = null;
  try {
    cdp = await createCdpClient(cdpPort);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {
      urls: ['*cdn.tailwindcss.com*', '*cdn.jsdelivr.net*', '*unpkg.com*', '*fonts.googleapis.com*', '*fonts.gstatic.com*', '*accounts.google.com*', '*esm.sh*']
    });

    // Mobile 390x844
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true
    });
    await cdp.send('Page.reload', { ignoreCache: true });
    await new Promise(r => setTimeout(r, 1200));

    // 1. Import real video file via #homeVideoInput
    const doc = await cdp.send('DOM.getDocument', { depth: -1 });
    const fileInput = await cdp.send('DOM.querySelector', {
      nodeId: doc.root.nodeId,
      selector: '#homeVideoInput'
    });
    assert.ok(fileInput.nodeId, '#homeVideoInput not found');
    await cdp.send('DOM.setFileInputFiles', {
      nodeId: fileInput.nodeId,
      files: [sampleVideo]
    });

    // Wait for #editorView to open
    let opened = false;
    for (let i = 0; i < 30; i++) {
      const r = await cdp.send('Runtime.evaluate', {
        returnByValue: true,
        expression: `(() => { const ev = document.getElementById('editorView'); return Boolean(ev && !ev.classList.contains('hidden')); })()`
      });
      if (r.result.value) { opened = true; break; }
      await new Promise(r => setTimeout(r, 200));
    }
    assert.equal(opened, true, 'Editor view did not open after real video upload');
    await new Promise(r => setTimeout(r, 800));

    // Seed 3 captions (2 overlapping, 1 separate) into the active project via real storage + re-render
    await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const list = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        if (list[0]) {
          list[0].captions = [
            { id: 'c1', start: 0.5, end: 3.0, startMs: 500, endMs: 3000, text: 'First caption', x: 50, y: 72 },
            { id: 'c2', start: 1.5, end: 4.0, startMs: 1500, endMs: 4000, text: 'Overlap caption', x: 50, y: 55 },
            { id: 'c3', start: 5.0, end: 7.5, startMs: 5000, endMs: 7500, text: 'Third caption', x: 50, y: 72 }
          ];
          localStorage.setItem('${STORAGE_KEY}', JSON.stringify(list));
        }
        location.reload();
      })()`
    });
    await new Promise(r => setTimeout(r, 1200));
    const openRes = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const card = document.querySelector('[data-open-proj]');
        if (card) card.click();
        const ev = document.getElementById('editorView');
        return {
          foundCard: Boolean(card),
          editorVisible: Boolean(ev && !ev.classList.contains('hidden'))
        };
      })()`
    });
    assert.equal(openRes.result.value.foundCard, true, 'Project card not rendered after reload');
    assert.equal(openRes.result.value.editorVisible, true, 'Editor view did not reopen after reload');
    await new Promise(r => setTimeout(r, 500));

    // Check layout & console errors
    const layout = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const rc = document.getElementById('ruler-canvas')?.getBoundingClientRect();
        const tc = document.getElementById('tracks-canvas')?.getBoundingClientRect();
        const ph = document.getElementById('playhead')?.getBoundingClientRect();
        const container = document.getElementById('timeline-container')?.getBoundingClientRect();
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          rc: rc ? { w: Math.round(rc.width), h: Math.round(rc.height) } : null,
          tc: tc ? { w: Math.round(tc.width), h: Math.round(tc.height) } : null,
          phLeft: ph ? Math.round(ph.left + ph.width / 2) : null,
          containerMid: container ? Math.round(container.left + container.width / 2) : null
        };
      })()`
    });
    const L = layout.result.value;
    assert.ok(L.scrollWidth <= L.innerWidth + 1, `Horizontal overflow on mobile: ${L.scrollWidth} > ${L.innerWidth}`);
    assert.ok(L.rc && L.rc.h === 28 && L.rc.w >= 380, `Bad ruler canvas: ${JSON.stringify(L.rc)}`);
    assert.ok(L.tc && L.tc.h >= 120 && L.tc.h <= 400, `Bad tracks canvas: ${JSON.stringify(L.tc)}`);
    assert.ok(Math.abs(L.phLeft - L.containerMid) <= 2, `Playhead not centered: ${L.phLeft} vs ${L.containerMid}`);

    // Verify zero console exceptions
    const runtimeExceptions = cdp.events.filter(e => e.method === 'Runtime.exceptionThrown');
    assert.equal(runtimeExceptions.length, 0, 'Console exceptions: ' + JSON.stringify(runtimeExceptions));

    // Test zoom + real pointer scrub + real pointer clip drag + reload persistence
    const box = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        window.ganaCapCutTimeline.setZoom(200);
        const zoomedInText = document.getElementById('zoom-pill')?.textContent;
        window.ganaCapCutTimeline.setZoom(80);
        const r = document.getElementById('tracks-viewport').getBoundingClientRect();
        return { zoomedInText, left: r.left, top: r.top, width: r.width, height: r.height };
      })()`
    });
    assert.equal(box.result.value.zoomedInText, '200 px/s');

    // Real pointer drag on c1 (at t=0, 0.5..3.0s -> x = midX+40..midX+240, lane 0 -> y = tracksTop + 110 + 17) down by 80px to lane 2
    const c1Y = box.result.value.top + 118;
    const c1X = box.result.value.left + box.result.value.width / 2 + 100;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c1X, y: c1Y, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c1X, y: c1Y + 80, button: 'left' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c1X, y: c1Y + 80, button: 'left', clickCount: 1 });
    await new Promise(r => setTimeout(r, 300));

    const afterDrag = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const caps = raw[0]?.captions || [];
        return {
          c1Row: caps.find(x => x.id === 'c1')?.timelineRow,
          c2Row: caps.find(x => x.id === 'c2')?.timelineRow,
          c3Row: caps.find(x => x.id === 'c3')?.timelineRow
        };
      })()`
    });
    assert.equal(afterDrag.result.value.c1Row, 2, 'Dragging c1 vertically did not persist lane 2!');
    assert.notEqual(afterDrag.result.value.c1Row, afterDrag.result.value.c2Row, 'Overlapping captions merged onto same lane!');

    // Real pointer scrub right-to-left on empty tracks-viewport to advance playhead
    const midX = box.result.value.left + box.result.value.width / 2;
    const scrubY = box.result.value.top + 30;
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: midX + 100, y: scrubY, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: midX - 200, y: scrubY, button: 'left' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: midX - 200, y: scrubY, button: 'left', clickCount: 1 });
    await new Promise(r => setTimeout(r, 250));

    const afterScrub = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `document.getElementById('time-readout')?.textContent || ''`
    });
    assert.ok(!afterScrub.result.value.startsWith('00:00'), `Scrubbing did not advance playhead: ${afterScrub.result.value}`);

    // Switch to Desktop 1280x800 and check overflow & ruler/tracks
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280, height: 800, deviceScaleFactor: 1, mobile: false
    });
    await new Promise(r => setTimeout(r, 400));
    const desk = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        rcH: Math.round(document.getElementById('ruler-canvas')?.getBoundingClientRect()?.height || 0),
        tcH: Math.round(document.getElementById('tracks-canvas')?.getBoundingClientRect()?.height || 0)
      }))()`
    });
    assert.ok(desk.result.value.scrollWidth <= desk.result.value.innerWidth + 1, 'Desktop overflow');
    assert.equal(desk.result.value.rcH, 28);
    assert.ok(desk.result.value.tcH >= 120 && desk.result.value.tcH <= 500);
  } finally {
    if (cdp) cdp.close();
    try { proc.kill(); } catch (_) {}
    server.close();
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
  }
});
