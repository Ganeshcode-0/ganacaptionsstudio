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

test('Real Chrome QA: caption editing, canonical template application, persistence, and media export', async (t) => {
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
      urls: ['*cdn.tailwindcss.com*', '*cdn.jsdelivr.net*', '*unpkg.com*', '*accounts.google.com*', '*esm.sh*']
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
        expression: `Boolean(window.GanaRenderSpec && window.GanaCanonicalTemplateEngine && document.getElementById('homeVideoInput'))`,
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
        expression: `({ href: location.href, readyState: document.readyState, rs: !!window.GanaRenderSpec, templateEngine: !!window.GanaCanonicalTemplateEngine, hvi: !!document.getElementById('homeVideoInput') })`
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

    // 4. Apply a JSON-backed design in real Chrome and verify its actual canvas output.
    const templateQa = await cdp.send('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const storageKey = 'gana_studio_real_projects_v1';
        const engine = window.GanaCanonicalTemplateEngine;
        if (!engine || !Array.isArray(engine.STARTING_TEMPLATES)) throw new Error('Canonical engine did not load');
        document.querySelector('.sheet-tab[data-tab="style"]').click();
        document.querySelector('.stab-btn[data-stab="templates"]').click();
        const grid = document.getElementById('templateGalleryGrid');
        if (!grid) throw new Error('Template gallery container is missing');
        if (window.__ganaTemplateFontsReady) await window.__ganaTemplateFontsReady;
        document.querySelector('.stab-btn[data-stab="templates"]').click();
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const cards = [...grid.querySelectorAll('button[data-template-id]')];
        if (cards.length !== engine.STARTING_TEMPLATES.length) throw new Error('Template gallery is incomplete');
        const galleryVisualSmoke = cards.map(card => {
          const canvas = card.querySelector('canvas');
          if (!canvas?.width || !canvas?.height) throw new Error('Missing gallery thumbnail for ' + card.dataset.templateId);
          const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
          let inkPixels = 0;
          for (let p = 0; p < data.length; p += 16) {
            if (data[p] > 35 || data[p + 1] > 35 || data[p + 2] > 35) inkPixels++;
          }
          if (inkPixels < 10) throw new Error('Blank template gallery thumbnail: ' + card.dataset.templateId);
          return { id: card.dataset.templateId, inkPixels };
        });
        const rendererVisualSmoke = engine.STARTING_TEMPLATES.map(template => {
          const config = engine.normalizeTemplateConfig(template).config;
          const canvas = document.createElement('canvas');
          canvas.width = 360;
          canvas.height = 640;
          const ctx = canvas.getContext('2d');
          const frame = engine.renderCaptionFrame(ctx, 360, 640, 1.2, {
            text: template.sampleText || template.name,
            start: 0,
            end: 8,
            words: []
          }, config, true);
          if (!frame.rendered || !frame.box) throw new Error('Renderer returned no frame for ' + template.id);
          const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
          let alphaPixels = 0;
          for (let p = 3; p < data.length; p += 4) if (data[p] > 0) alphaPixels++;
          if (alphaPixels < 10) throw new Error('Renderer produced a blank frame for ' + template.id);
          return { id: template.id, alphaPixels, box: frame.box };
        });
        if (galleryVisualSmoke.length !== engine.STARTING_TEMPLATES.length ||
            rendererVisualSmoke.length !== engine.STARTING_TEMPLATES.length) {
          throw new Error('Not every supplied design passed the browser render smoke test');
        }
        const selectedCard = cards.find(card => card.dataset.templateId === 'clean_word_drop');
        if (!selectedCard) throw new Error('Canonical regression design is absent from the gallery');
        const thumbnail = selectedCard.querySelector('canvas');
        if (!thumbnail || !thumbnail.width || !thumbnail.height) throw new Error('Rendered thumbnail canvas is missing');
        const thumbData = thumbnail.getContext('2d').getImageData(0, 0, thumbnail.width, thumbnail.height).data;
        let thumbnailPixels = 0;
        for (let p = 0; p < thumbData.length; p += 16) {
          if (thumbData[p] > 35 || thumbData[p + 1] > 35 || thumbData[p + 2] > 35) thumbnailPixels++;
        }
        selectedCard.click();
        document.getElementById('templateApplyScope').value = 'selected';
        const beforeRaw = JSON.parse(localStorage.getItem(storageKey) || '[]');
        const beforeProject = beforeRaw[0];
        if (!beforeProject || !beforeProject.captions?.length) throw new Error('Current project captions are missing');
        const beforeCaptions = beforeProject.captions.map(cue => ({
          id: cue.id,
          text: cue.text,
          start: cue.start,
          end: cue.end,
          startMs: cue.startMs,
          endMs: cue.endMs,
          words: (cue.words || []).map(word => [word.id, word.text, word.startMs, word.endMs])
        }));
        document.getElementById('btnApplyGalleryTemplate').click();
        const afterRaw = JSON.parse(localStorage.getItem(storageKey) || '[]');
        const afterProject = afterRaw.find(project => project.id === beforeProject.id);
        if (!afterProject) throw new Error('Project disappeared after applying the template');
        const appliedCue = afterProject.captions.find(cue => cue.templateId === 'clean_word_drop');
        if (!appliedCue || appliedCue.templateConfig?.id !== 'clean_word_drop') throw new Error('Template selection/config was not persisted on the caption');
        const changedCaptions = beforeCaptions.filter(old => {
          const next = afterProject.captions.find(cue => cue.id === old.id);
          if (!next) return true;
          const nextWords = (next.words || []).map(word => [word.id, word.text, word.startMs, word.endMs]);
          return old.text !== next.text || old.start !== next.start || old.end !== next.end ||
            old.startMs !== next.startMs || old.endMs !== next.endMs ||
            JSON.stringify(old.words) !== JSON.stringify(nextWords);
        });
        if (changedCaptions.length) throw new Error('Applying the template changed transcript text or measured timings');

        // Edit the actual selected tier using the visible inspector and verify the saved project.
        const tierSelect = document.getElementById('templateTierSelect');
        if (!tierSelect || !document.getElementById('templateEditForm')) throw new Error('Template tier editor is missing');
        tierSelect.value = 'tier2';
        tierSelect.dispatchEvent(new Event('change', { bubbles: true }));
        const tierColor = document.querySelector('#templateEditForm [data-template-tier-key="color"]');
        if (!tierColor || tierColor.disabled) throw new Error('Template tier color editor is not enabled');
        tierColor.value = '#50A3FF';
        tierColor.dispatchEvent(new Event('input', { bubbles: true }));
        tierColor.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(resolve => setTimeout(resolve, 100));
        const styledRaw = JSON.parse(localStorage.getItem(storageKey) || '[]');
        const styledProject = styledRaw.find(project => project.id === beforeProject.id);
        const styledCue = styledProject?.captions?.find(cue => cue.templateId === 'clean_word_drop');
        if (styledCue?.templateConfig?.tier2?.color !== '#50a3ff') {
          throw new Error('Template tier edit was not saved to the project');
        }
        if (styledCue.templateId !== 'clean_word_drop') {
          throw new Error('Template ID was lost while saving a tier edit: ' + JSON.stringify(styledCue));
        }
        const styledTimingChanged = beforeCaptions.some(old => {
          const next = styledProject.captions.find(cue => cue.id === old.id);
          if (!next) return true;
          const nextWords = (next.words || []).map(word => [word.id, word.text, word.startMs, word.endMs]);
          return old.text !== next.text || old.start !== next.start || old.end !== next.end ||
            old.startMs !== next.startMs || old.endMs !== next.endMs ||
            JSON.stringify(old.words) !== JSON.stringify(nextWords);
        });
        if (styledTimingChanged) throw new Error('Changing a template style modified transcript text or word timings');

        const outputCanvas = document.createElement('canvas');
        outputCanvas.width = 540;
        outputCanvas.height = 960;
        const outputCtx = outputCanvas.getContext('2d');
        outputCtx.fillStyle = '#080B12';
        outputCtx.fillRect(0, 0, outputCanvas.width, outputCanvas.height);
        const frame = engine.renderCaptionFrame(outputCtx, 540, 960, appliedCue.start + 0.18, appliedCue, appliedCue.templateConfig);
        if (!frame.rendered || !frame.box) throw new Error('Canonical renderer returned no active caption frame');
        const pixels = outputCtx.getImageData(0, 0, 540, 960).data;
        let renderedPixels = 0;
        for (let p = 0; p < pixels.length; p += 16) {
          if (pixels[p] > 24 || pixels[p + 1] > 27 || pixels[p + 2] > 30) renderedPixels++;
        }
        const stageVideo = document.getElementById('stageVideo');
        if (stageVideo && Number.isFinite(Number(appliedCue.start))) {
          const targetTime = Math.max(0, Math.min((stageVideo.duration || 3) - 0.05, Number(appliedCue.start) + 0.18));
          try { stageVideo.currentTime = targetTime; } catch (_) {}
          await new Promise(resolve => setTimeout(resolve, 260));
        }
        const stageCanvas = document.getElementById('captionStageFrontCanvas');
        let stageAlphaPixels = 0;
        if (stageCanvas?.width && stageCanvas?.height) {
          const stageData = stageCanvas.getContext('2d').getImageData(0, 0, stageCanvas.width, stageCanvas.height).data;
          for (let p = 3; p < stageData.length; p += 4) if (stageData[p] > 10) stageAlphaPixels++;
        }
        if (renderedPixels < 20 || thumbnailPixels < 10 || stageAlphaPixels < 20) {
          throw new Error('Template thumbnail, renderer frame, or actual stage preview was blank');
        }
        return JSON.stringify({
          cards: cards.length,
          templateIdVerified: styledCue.templateId === 'clean_word_drop',
          timingPreserved: changedCaptions.length === 0 && !styledTimingChanged,
          measuredWordCount: (appliedCue.words || []).length,
          visualSmokePassed: rendererVisualSmoke.length,
          galleryThumbnailSmokePassed: galleryVisualSmoke.length,
          editedTier2Color: styledCue.templateConfig.tier2.color,
          thumbnailPixels,
          renderedPixels,
          stageAlphaPixels,
          stageCanvasWidth: stageCanvas?.width || 0,
          stageCanvasHeight: stageCanvas?.height || 0,
          outputBox: frame.box
        });
      })()`
    });
    const templateQaPayload = templateQa.result?.value;
    assert.equal(typeof templateQaPayload, 'string', `Template browser integration did not return JSON: ${JSON.stringify(templateQa)}`);
    const templateQaValue = JSON.parse(templateQaPayload);
    assert.equal(templateQaValue.templateIdVerified, true, 'Saved caption template ID verification failed: ' + templateQaPayload);
    assert.equal(templateQaValue.timingPreserved, true);
    assert.equal(templateQaValue.visualSmokePassed, templateQaValue.cards, 'Every supplied design must pass the renderer smoke test');
    assert.equal(templateQaValue.galleryThumbnailSmokePassed, templateQaValue.cards, 'Every supplied design must have a visible gallery thumbnail');
    assert.equal(templateQaValue.editedTier2Color, '#50a3ff', 'Tier edits must be persisted');
    assert.ok(templateQaValue.renderedPixels > 20, 'Canonical renderer produced no visible frame pixels');
    assert.ok(templateQaValue.thumbnailPixels > 10, 'Template gallery thumbnail produced no visible pixels');
    assert.ok(templateQaValue.stageAlphaPixels > 20, 'Actual Studio V2 stage preview has no template ink');
    assert.ok(templateQaValue.stageCanvasWidth > 0 && templateQaValue.stageCanvasHeight > 0);
    assert.ok(templateQaValue.outputBox.width > 0 && templateQaValue.outputBox.height > 0);

    // Capture real-browser evidence with the template applied.
    const evidenceScreenshot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const evidenceDir = path.join(root, 'test-results', 'template-browser');
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.writeFileSync(path.join(evidenceDir, 'studio-template-applied.png'), Buffer.from(evidenceScreenshot.data, 'base64'));
    fs.writeFileSync(path.join(evidenceDir, 'studio-template-applied.json'), JSON.stringify(templateQa.result.value, null, 2));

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
        expression: `Boolean(window.GanaRenderSpec && window.GanaCanonicalTemplateEngine && document.querySelector('[data-open-proj]'))`,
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
          extraTracks: raw[0]?.timelineTracks?.length || 0,
          templateId: raw[0]?.captions?.find(c => c.templateId)?.templateId || null,
          templateConfigId: raw[0]?.captions?.find(c => c.templateConfig)?.templateConfig?.id || null,
          templateTier2Color: raw[0]?.captions?.find(c => c.templateConfig)?.templateConfig?.tier2?.color || null
        };
      })()`
    });
    assert.equal(reopenQa.result.value.viewOpen, true);
    assert.equal(reopenQa.result.value.wordStartMs, 50);
    assert.equal(reopenQa.result.value.extraTracks, 5);
    assert.equal(reopenQa.result.value.templateId, 'clean_word_drop', 'Applied template did not survive project reload');
    assert.equal(reopenQa.result.value.templateConfigId, 'clean_word_drop', 'Template config did not survive project reload');
    assert.equal(reopenQa.result.value.templateTier2Color, '#50a3ff', 'Edited template style did not survive project reload');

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
