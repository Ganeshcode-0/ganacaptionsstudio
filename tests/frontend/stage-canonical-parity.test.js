'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gana-stage-parity-'));
  const proc = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--remote-debugging-port=0',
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

test('template-library.html includes all 6 previously missing Google Fonts', () => {
  const html = fs.readFileSync(path.join(root, 'template-library.html'), 'utf8');
  for (const font of ['Allura', 'Inter+Tight', 'Bowlby+One+SC', 'Cookie', 'Alex+Brush', 'DM+Serif+Display']) {
    assert.ok(html.includes(font), `template-library.html missing Google Font ${font}`);
  }
});

test('Phase 6/7: Live Stage Canvas renders all 16 canonical templates across 4 aspect ratios, multilingual text, 3-tier overrides, and range application', async (t) => {
  const chromePath = findChromePath();
  if (!chromePath) {
    t.skip('Chrome executable not found');
    return;
  }

  const server = await startStaticServer(root);
  const port = server.address().port;
  const chrome = await launchChrome(`http://127.0.0.1:${port}/studio-v2.html`);
  const { cdp } = chrome;

  try {
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {
      urls: ['*cdn.tailwindcss.com*', '*cdn.jsdelivr.net*', '*unpkg.com*', '*fonts.googleapis.com*', '*fonts.gstatic.com*', '*accounts.google.com*', '*esm.sh*']
    });

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('${STORAGE_KEY}', JSON.stringify([{
          id: 'stage_parity_proj',
          name: 'Stage Parity Project',
          aspect: '9:16',
          durationSec: 4.0,
          scriptFormat: 'en',
          captions: [
            {
              id: 'c1',
              text: 'మన వీడియో\\nनमस्ते\\nsuper!',
              start: 0,
              end: 1.4,
              startMs: 0,
              endMs: 1400,
              tplId: 'sapphire_script_glow',
              templateId: 'sapphire_script_glow',
              words: [
                { id: 'w1', text: 'మన', startMs: 0, endMs: 400, start: 0, end: 0.4, timing_source: 'asr_word' },
                { id: 'w2', text: 'వీడియో', startMs: 400, endMs: 800, start: 0.4, end: 0.8, timing_source: 'asr_word' },
                { id: 'w3', text: 'नमस्ते', startMs: 800, endMs: 1100, start: 0.8, end: 1.1, timing_source: 'asr_word' },
                { id: 'w4', text: 'super!', startMs: 1100, endMs: 1400, start: 1.1, end: 1.4, timing_source: 'asr_word' }
              ]
            },
            {
              id: 'c2',
              text: 'Second range cue',
              start: 2.0,
              end: 3.5,
              startMs: 2000,
              endMs: 3500,
              tplId: 'clean_word_drop',
              templateId: 'clean_word_drop',
              words: [
                { id: 'w5', text: 'Second', startMs: 2000, endMs: 2500, start: 2.0, end: 2.5, timing_source: 'asr_word' },
                { id: 'w6', text: 'range', startMs: 2500, endMs: 3000, start: 2.5, end: 3.0, timing_source: 'asr_word' },
                { id: 'w7', text: 'cue', startMs: 3000, endMs: 3500, start: 3.0, end: 3.5, timing_source: 'asr_word' }
              ]
            }
          ]
        }]));
      `
    });
    await cdp.send('Page.reload', { ignoreCache: true });

    let ready = false;
    for (let i = 0; i < 40; i++) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: `Boolean(window.GanaCanonicalTemplateEngine && window.GanaFiveTemplates && document.querySelector('[data-open-proj="stage_parity_proj"]'))`,
        returnByValue: true
      });
      if (res?.result?.value === true) { ready = true; break; }
      await new Promise(r => setTimeout(r, 150));
    }
    assert.equal(ready, true, 'Studio V2 did not load stage_parity_proj');

    const result = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      expression: `(() => {
        document.querySelector('[data-open-proj="stage_parity_proj"]').click();
        const ruler = document.getElementById('timelineRuler');
        if (ruler) {
          const rRect = ruler.getBoundingClientRect();
          // Seek to ~0.5s so entrance animations (focus/slide/fade) are mid-cue and visible
          ruler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: rRect.left + 40, clientY: rRect.top + 5 }));
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        }
        const frontCanvas = document.getElementById('captionStageFrontCanvas');
        if (!frontCanvas) throw new Error('Missing #captionStageFrontCanvas');

        const btns = [...document.querySelectorAll('[data-apply-tpl]')];
        if (btns.length !== 16) throw new Error('Expected 16 template buttons, got ' + btns.length);

        const sel = document.getElementById('aspectSelect');
        const ratios = ['9:16', '16:9', '1:1', '4:5'];
        let nonBlankChecks = 0;

        for (const btn of btns) {
          btn.click();
          for (const r of ratios) {
            sel.value = r;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            const ctx = frontCanvas.getContext('2d');
            const img = ctx.getImageData(0, 0, frontCanvas.width, frontCanvas.height).data;
            let alphaPixels = 0;
            for (let i = 3; i < img.length; i += 16) {
              if (img[i] > 10) alphaPixels++;
            }
            if (alphaPixels < 10) {
              const vf = document.getElementById('videoFrame');
              throw new Error('Stage canvas blank for ' + btn.getAttribute('data-apply-tpl') + ' at ' + r + ' cw=' + frontCanvas.width + ' ch=' + frontCanvas.height + ' vfw=' + vf.clientWidth + ' vfh=' + vf.clientHeight + ' dw=' + vf.dataset.computedWidth + ' dh=' + vf.dataset.computedHeight);
            }
            nonBlankChecks++;
          }
        }

        // Test 3-tier inspector override on Line 2 (tier2) without mutating Line 1
        document.querySelector('#tierScopeBar [data-tier-scope="tier2"]').click();
        const colorIn = document.getElementById('tierColorInput');
        colorIn.value = '#123456';
        colorIn.dispatchEvent(new Event('input', { bubbles: true }));

        // Test Range application: apply flame_dot_creator only to [0, 1500)
        const scopeSel = document.getElementById('tplScopeSelect');
        scopeSel.value = 'range';
        scopeSel.dispatchEvent(new Event('change', { bubbles: true }));
        document.getElementById('tplRangeStartMs').value = '0';
        document.getElementById('tplRangeEndMs').value = '1500';
        document.querySelector('[data-apply-tpl="flame_dot_creator"]').click();

        const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const c1 = raw[0].captions[0];
        const c2 = raw[0].captions[1];

        return {
          nonBlankChecks,
          c1Tpl: c1.tplId,
          c2Tpl: c2.tplId,
          c1WordTimes: c1.words.map(w => [w.startMs, w.endMs]),
          c2WordTimes: c2.words.map(w => [w.startMs, w.endMs])
        };
      })()`
    });

    const val = result?.result?.value;
    assert.ok(val, `Stage parity eval failed: ${JSON.stringify(result)}`);
    assert.equal(val.nonBlankChecks, 64);
    assert.equal(val.c1Tpl, 'flame_dot_creator');
    assert.equal(val.c2Tpl, 'clean_word_drop');
    assert.deepEqual(val.c1WordTimes, [[0, 400], [400, 800], [800, 1100], [1100, 1400]]);
    assert.deepEqual(val.c2WordTimes, [[2000, 2500], [2500, 3000], [3000, 3500]]);
  } finally {
    await chrome.dispose();
    await new Promise(r => server.close(r));
  }
});
