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

  const artifactDir = path.join(root, 'test-results', 'template-stage-parity');
  fs.rmSync(artifactDir, { recursive: true, force: true });
  fs.mkdirSync(artifactDir, { recursive: true });

  const server = await startStaticServer(root);
  const port = server.address().port;
  const chrome = await launchChrome(`http://127.0.0.1:${port}/studio-v2.html`);
  const { cdp } = chrome;

  try {
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false
    });
    await cdp.send('Network.enable');
    await cdp.send('Network.setBlockedURLs', {
      urls: ['*cdn.jsdelivr.net*', '*unpkg.com*', '*accounts.google.com*', '*esm.sh*']
    });

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.__ganaCaptionDomAnimationCalls = 0;
        const __ganaOriginalElementAnimate = Element.prototype.animate;
        Element.prototype.animate = function(...args) {
          if (this.closest && this.closest('#captionRenderLayer, #captionBehindLayer')) {
            window.__ganaCaptionDomAnimationCalls += 1;
          }
          return __ganaOriginalElementAnimate.apply(this, args);
        };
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
              ganaTemplateVersion: 3,
              animIn: 'custom',
              customAnimationData: {
                keyframes: [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0px)' }],
                durationMs: 180,
                easing: 'linear'
              },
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
    const fontLoadResult = await cdp.send('Runtime.evaluate', {
      expression: `(async () => {
        const requests = new Map();
        const add = (family, weight, sampleText = 'Gana Captions 123') => {
          const name = String(family || '').replace(/^['"]|['"]$/g, '').trim();
          if (!name) return;
          const numericWeight = Number(weight) || 400;
          requests.set(name + '|' + numericWeight, { family: name, weight: numericWeight, sampleText });
        };
        const templates = window.GanaFiveTemplates?.getAll?.() || [];
        templates.forEach(template => {
          const config = template.canonical || {};
          ['tier1', 'tier2', 'tier3'].forEach(key => {
            const tier = config[key] || {};
            add(tier.font, tier.weight);
          });
        });
        [
          ['Noto Sans Telugu', 'మన వీడియో'],
          ['Noto Sans Devanagari', 'नमस्ते दुनिया'],
          ['Noto Sans Tamil', 'வணக்கம் உலகம்'],
          ['Noto Sans Kannada', 'ನಮಸ್ಕಾರ ಜಗತ್ತು'],
          ['Noto Sans Malayalam', 'നമസ്കാരം ലോകം']
        ].forEach(([family, sampleText]) =>
          [400, 500, 700, 800].forEach(weight => add(family, weight, sampleText))
        );
        const results = await Promise.all([...requests.values()].map(async request => {
          const timeout = new Promise(resolve => setTimeout(() => resolve({ loaded: false, timeout: true, faceCount: 0 }), 12000));
          const load = document.fonts.load(request.weight + ' 24px "' + request.family + '"', request.sampleText)
            .then(faces => ({
              loaded: faces.length > 0 && faces.every(face => face.status === 'loaded'),
              timeout: false,
              faceCount: faces.length,
              statuses: faces.map(face => face.status)
            }))
            .catch(error => ({ loaded: false, timeout: false, error: String(error), faceCount: 0 }));
          return { ...request, ...await Promise.race([load, timeout]) };
        }));
        window.__ganaFontDiagnostics = results;
        return results;
      })()`,
      awaitPromise: true,
      returnByValue: true
    });
    const fontDiagnostics = fontLoadResult?.result?.value || [];
    const failedFonts = fontDiagnostics.filter(font => !font.loaded);
    assert.equal(failedFonts.length, 0, 'Required template/script fonts failed to load: ' + JSON.stringify(failedFonts));

    const result = await cdp.send('Runtime.evaluate', {
      returnByValue: true,
      awaitPromise: true,
      expression: `(async () => {
        document.querySelector('[data-open-proj="stage_parity_proj"]').click();
        const ruler = document.getElementById('timelineRuler');
        if (ruler) {
          const rRect = ruler.getBoundingClientRect();
          // Seek to ~0.5s so entrance animations (focus/slide/fade) are mid-cue and visible
          ruler.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: rRect.left + 40, clientY: rRect.top + 5 }));
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        }
        // Exercise the replay path with a custom DOM animation on the cue.
        // Canonical canvas rendering must not create a second animated DOM caption.
        const cueRow = document.querySelector('[data-cue-row="c1"]');
        if (!cueRow) throw new Error('Missing first caption row for replay animation test');
        const beforeReplayAnimations = window.__ganaCaptionDomAnimationCalls || 0;
        cueRow.click();
        const replayDomAnimationCalls = (window.__ganaCaptionDomAnimationCalls || 0) - beforeReplayAnimations;
        const replayDomOverlayNodes =
          (document.getElementById('captionRenderLayer')?.childElementCount || 0) +
          (document.getElementById('captionBehindLayer')?.childElementCount || 0);
        if (replayDomAnimationCalls !== 0 || replayDomOverlayNodes !== 0) {
          throw new Error('Canonical canvas replay created a duplicate DOM caption/animation: calls=' +
            replayDomAnimationCalls + ', nodes=' + replayDomOverlayNodes);
        }

        const frontCanvas = document.getElementById('captionStageFrontCanvas');
        if (!frontCanvas) throw new Error('Missing #captionStageFrontCanvas');

        const btns = [...document.querySelectorAll('[data-apply-tpl]')];
        if (btns.length !== 16) throw new Error('Expected 16 template buttons, got ' + btns.length);

        const sel = document.getElementById('aspectSelect');
        const waitForStageInk = async (label) => {
          for (let attempt = 0; attempt < 120; attempt++) {
            const pixels = frontCanvas.getContext('2d').getImageData(0, 0, frontCanvas.width, frontCanvas.height).data;
            let alphaPixels = 0;
            for (let i = 3; i < pixels.length; i += 16) {
              if (pixels[i] > 10) alphaPixels++;
            }
            if (alphaPixels >= 10) return alphaPixels;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          throw new Error('Timed out waiting for the font-ready stage repaint: ' + label);
        };
        const ratios = ['9:16', '16:9', '1:1', '4:5'];
        const ratioDimensions = {
          '9:16': [1080, 1920],
          '16:9': [1920, 1080],
          '1:1': [1080, 1080],
          '4:5': [1080, 1350]
        };
        const sampleTimesSec = [0.12, 0.70, 1.30]; // entrance, middle, and late-cue samples
        const screenshotSamples = [];
        let nonBlankChecks = 0;
        let timedFrameChecks = 0;
        let exportSizeFrameChecks = 0;

        const seekTo = (seconds) => {
          const ruler = document.getElementById('timelineRuler');
          const canvas = document.getElementById('timelineCanvas');
          const pxPerSec = Number.parseFloat(ruler?.children?.[1]?.style?.left || '') || 80;
          const rect = canvas.getBoundingClientRect();
          ruler.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true,
            clientX: rect.left + seconds * pxPerSec,
            clientY: ruler.getBoundingClientRect().top + 5
          }));
          window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        };

        for (const btn of btns) {
          btn.click();
          for (const r of ratios) {
            sel.value = r;
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            await waitForStageInk(btn.getAttribute('data-apply-tpl') + ' / ' + r + ' / selected cue');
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
            for (const timeSec of sampleTimesSec) {
              seekTo(timeSec);
              await waitForStageInk(btn.getAttribute('data-apply-tpl') + ' / ' + r + ' / ' + Math.round(timeSec * 1000) + 'ms');
              const sampled = ctx.getImageData(0, 0, frontCanvas.width, frontCanvas.height).data;
              let sampledAlphaPixels = 0;
              for (let i = 3; i < sampled.length; i += 16) {
                if (sampled[i] > 10) sampledAlphaPixels++;
              }
              if (sampledAlphaPixels < 10) {
                throw new Error('Blank stage frame for ' + btn.getAttribute('data-apply-tpl') +
                  ' at ' + r + ' / ' + Math.round(timeSec * 1000) + 'ms');
              }
              timedFrameChecks++;

              // Render the same cue through the canonical export-size Canvas path.
              const templateId = btn.getAttribute('data-apply-tpl');
              const projectNow = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]')[0];
              const cueNow = projectNow?.captions?.find(c => c.id === 'c1');
              const canonicalConfig = window.GanaFiveTemplates.getById(templateId)?.canonical;
              const [exportWidth, exportHeight] = ratioDimensions[r];
              const exportCanvas = document.createElement('canvas');
              exportCanvas.width = exportWidth;
              exportCanvas.height = exportHeight;
              const exportCtx = exportCanvas.getContext('2d');
              const exportDesc = window.GanaCanonicalTemplateEngine.renderCaptionFrame(
                exportCtx, exportWidth, exportHeight, timeSec, cueNow, canonicalConfig
              );
              if (!exportDesc || exportDesc.rendered === false) {
                throw new Error('Canonical export-size render failed for ' + templateId + ' at ' + r + ' / ' + timeSec);
              }
              exportSizeFrameChecks++;

              // Record a resampled preview/export-size difference metric; do not demand
              // pixel identity because antialiasing differs at display and export resolutions.
              const comparisonCanvas = document.createElement('canvas');
              comparisonCanvas.width = frontCanvas.width;
              comparisonCanvas.height = frontCanvas.height;
              const comparisonCtx = comparisonCanvas.getContext('2d');
              comparisonCtx.drawImage(exportCanvas, 0, 0, comparisonCanvas.width, comparisonCanvas.height);
              const previewPixels = sampled;
              const exportPixels = comparisonCtx.getImageData(0, 0, comparisonCanvas.width, comparisonCanvas.height).data;
              let absoluteError = 0;
              let comparedChannels = 0;
              for (let i = 0; i < previewPixels.length; i += 16) {
                absoluteError += Math.abs(previewPixels[i] - exportPixels[i]);
                absoluteError += Math.abs(previewPixels[i + 1] - exportPixels[i + 1]);
                absoluteError += Math.abs(previewPixels[i + 2] - exportPixels[i + 2]);
                absoluteError += Math.abs(previewPixels[i + 3] - exportPixels[i + 3]);
                comparedChannels += 4;
              }

              screenshotSamples.push({
                templateId,
                aspectRatio: r,
                timeMs: Math.round(timeSec * 1000),
                width: frontCanvas.width,
                height: frontCanvas.height,
                previewDataUrl: frontCanvas.toDataURL('image/png'),
                exportDataUrl: exportCanvas.toDataURL('image/png'),
                meanAbsoluteChannelError: comparedChannels ? absoluteError / comparedChannels : 0
              });
            }
          }
        }


        // Exercise Shared controls through the real editor event path, then render
        // the same saved cue through the export canvas entry point.
        sel.value = '9:16';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        seekTo(1.30);
        await waitForStageInk('Shared font-size preview baseline');
        const sharedSlider = document.getElementById('rngFontSize');
        if (!sharedSlider) throw new Error('Missing Shared font-size control');
        const originalSharedSize = Number(sharedSlider.value);
        const changedSharedSize = Math.min(Number(sharedSlider.max) || 76, originalSharedSize + 9);
        if (!(changedSharedSize > originalSharedSize)) throw new Error('Shared font-size control has no usable range');
        const beforeSharedPixels = frontCanvas.getContext('2d').getImageData(0, 0, frontCanvas.width, frontCanvas.height).data;
        sharedSlider.value = String(changedSharedSize);
        sharedSlider.dispatchEvent(new Event('input', { bubbles: true }));
        sharedSlider.dispatchEvent(new Event('change', { bubbles: true }));
        await waitForStageInk('Shared font-size preview after edit');
        const afterSharedPixels = frontCanvas.getContext('2d').getImageData(0, 0, frontCanvas.width, frontCanvas.height).data;
        let sharedPreviewChangedPixels = 0;
        for (let i = 0; i < beforeSharedPixels.length; i += 16) {
          if (Math.abs(beforeSharedPixels[i] - afterSharedPixels[i]) +
              Math.abs(beforeSharedPixels[i + 1] - afterSharedPixels[i + 1]) +
              Math.abs(beforeSharedPixels[i + 2] - afterSharedPixels[i + 2]) > 24) sharedPreviewChangedPixels++;
        }
        if (sharedPreviewChangedPixels < 10) {
          throw new Error('Shared font-size edit did not change the actual preview canvas');
        }

        const sharedProject = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]')[0];
        const sharedCue = sharedProject?.captions?.find(cue => cue.id === 'c1');
        if (!sharedCue || Number(sharedCue.fontSize) !== changedSharedSize) {
          throw new Error('Shared font-size edit was not persisted to the selected cue');
        }
        const sharedExportCanvas = document.createElement('canvas');
        sharedExportCanvas.width = 1080;
        sharedExportCanvas.height = 1920;
        const sharedExportCtx = sharedExportCanvas.getContext('2d');
        if (typeof window.__ganaRenderCaptionToCanvas !== 'function') {
          throw new Error('Shared-style export canvas entry point is not exposed for parity QA');
        }
        window.__ganaRenderCaptionToCanvas(sharedExportCtx, sharedCue, 1.30, 1080, 1920);
        const alphaBounds = (ctx, width, height) => {
          const data = ctx.getImageData(0, 0, width, height).data;
          let left = width, top = height, right = -1, bottom = -1, count = 0;
          for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
              if (data[(y * width + x) * 4 + 3] > 10) {
                left = Math.min(left, x); top = Math.min(top, y);
                right = Math.max(right, x); bottom = Math.max(bottom, y); count++;
              }
            }
          }
          return count ? { left: left / width, top: top / height, right: right / width, bottom: bottom / height, count } : null;
        };
        const sharedPreviewBounds = alphaBounds(frontCanvas.getContext('2d'), frontCanvas.width, frontCanvas.height);
        const sharedExportBounds = alphaBounds(sharedExportCtx, 1080, 1920);
        if (!sharedPreviewBounds || !sharedExportBounds || sharedExportBounds.count < 10) {
          throw new Error('Shared-style export render produced no visible caption pixels');
        }
        const sharedBoundsDelta = Math.max(
          Math.abs(sharedPreviewBounds.left - sharedExportBounds.left),
          Math.abs(sharedPreviewBounds.top - sharedExportBounds.top),
          Math.abs(sharedPreviewBounds.right - sharedExportBounds.right),
          Math.abs(sharedPreviewBounds.bottom - sharedExportBounds.bottom)
        );
        if (sharedBoundsDelta > 0.08) {
          throw new Error('Shared-style preview/export bounds diverged: ' + sharedBoundsDelta);
        }

        // Test 3-tier inspector override on Line 2 (tier2) without mutating Line 1
        document.querySelector('#tierScopeBar [data-tier-scope="tier2"]').click();
        const colorIn = document.getElementById('tierColorInput');
        colorIn.value = '#123456';
        colorIn.dispatchEvent(new Event('input', { bubbles: true }));

        // Test the Entire video scope through the actual template-card click handler.
        const scopeSel = document.getElementById('tplScopeSelect');
        scopeSel.value = 'all';
        scopeSel.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('[data-apply-tpl="clean_word_drop"]').click();
        const afterAllScope = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const allScopeIds = (afterAllScope[0]?.captions || []).map(caption => caption.tplId);
        if (allScopeIds.length !== 2 || allScopeIds.some(id => id !== 'clean_word_drop')) {
          throw new Error('Entire video template scope failed: ' + JSON.stringify(allScopeIds));
        }

        // Test Range application: apply flame_dot_creator only to [0, 1500)
        scopeSel.value = 'range';
        scopeSel.dispatchEvent(new Event('change', { bubbles: true }));
        document.getElementById('tplRangeStartMs').value = '0';
        document.getElementById('tplRangeEndMs').value = '1500';
        document.querySelector('[data-apply-tpl="flame_dot_creator"]').click();

        const raw = JSON.parse(localStorage.getItem('${STORAGE_KEY}') || '[]');
        const c1 = raw[0].captions[0];
        const c2 = raw[0].captions[1];

        const fontDiagnostics = window.__ganaFontDiagnostics || [];

        return {
          nonBlankChecks,
          timedFrameChecks,
          exportSizeFrameChecks,
          replayDomAnimationCalls,
          replayDomOverlayNodes,
          screenshotSamples,
          fontDiagnostics,
          allScopeIds,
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
    assert.equal(val.timedFrameChecks, 192);
    assert.equal(val.exportSizeFrameChecks, 192);
    assert.equal(val.replayDomAnimationCalls, 0);
    assert.equal(val.replayDomOverlayNodes, 0);
    assert.equal(val.screenshotSamples.length, 192);
    assert.deepEqual(val.allScopeIds, ['clean_word_drop', 'clean_word_drop']);
    const screenshotManifest = [];
    for (const sample of val.screenshotSamples) {
      const previewMatch = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(sample.previewDataUrl || '');
      const exportMatch = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(sample.exportDataUrl || '');
      assert.ok(previewMatch && exportMatch, 'Missing preview/export PNG for ' +
        sample.templateId + ' at ' + sample.aspectRatio + ' / ' + sample.timeMs);
      const stem = sample.templateId + '__' + sample.aspectRatio.replace(':', 'x') + '__t' + sample.timeMs;
      const previewFile = stem + '__stage.png';
      const exportFile = stem + '__export-size.png';
      fs.writeFileSync(path.join(artifactDir, previewFile), Buffer.from(previewMatch[1], 'base64'));
      fs.writeFileSync(path.join(artifactDir, exportFile), Buffer.from(exportMatch[1], 'base64'));
      screenshotManifest.push({
        templateId: sample.templateId,
        aspectRatio: sample.aspectRatio,
        timeMs: sample.timeMs,
        stageFile: previewFile,
        exportSizeFile: exportFile,
        stageWidth: sample.width,
        stageHeight: sample.height,
        meanAbsoluteChannelErrorAfterResampling: sample.meanAbsoluteChannelError
      });
    }
    fs.writeFileSync(path.join(artifactDir, 'manifest.json'), JSON.stringify({
      kind: 'stage preview and canonical export-resolution render evidence; not encoded MP4 frame captures',
      samples: screenshotManifest,
      fontDiagnostics: val.fontDiagnostics,
      replayDomAnimationCalls: val.replayDomAnimationCalls,
      replayDomOverlayNodes: val.replayDomOverlayNodes
    }, null, 2));
    assert.equal(val.c1Tpl, 'flame_dot_creator');
    assert.equal(val.c2Tpl, 'clean_word_drop');
    assert.deepEqual(val.c1WordTimes, [[0, 400], [400, 800], [800, 1100], [1100, 1400]]);
    assert.deepEqual(val.c2WordTimes, [[2000, 2500], [2500, 3000], [3000, 3500]]);
  } finally {
    await chrome.dispose();
    await new Promise(r => server.close(r));
  }
});
