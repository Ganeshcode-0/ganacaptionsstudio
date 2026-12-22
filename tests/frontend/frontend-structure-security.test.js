const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..', '..');

function walkFiles(dir, exts) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, exts));
    } else if (exts.some(ext => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

test('index.html loads valid local assets and contains all required view/modal landmarks without inflated template claims', () => {
  const landingHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.ok(landingHtml.includes('id="btnStartCreating"'), 'New landing page missing Start Creating button');
  assert.ok(landingHtml.includes('/studio-v2'), 'New landing page missing /studio-v2 redirect');
  assert.ok(landingHtml.includes('js/auth.js'), 'New landing page missing auth.js');
  assert.equal(landingHtml.includes('id="studioHeader"'), false, 'Legacy editor header must not appear on landing page');
  assert.ok(landingHtml.includes('id="btnStartCreating"') && landingHtml.includes('Continue with Google') === false,
    'Landing flow should expose the Google sign-in action without embedding an auth modal');
  assert.equal(landingHtml.includes('authEmailInput'), false, 'Email/password login must not be exposed on the current landing page');
  assert.equal(landingHtml.includes('authPasswordInput'), false, 'Email/password login must not be exposed on the current landing page');

  const currentStudio = fs.readFileSync(path.join(rootDir, 'studio-v2.html'), 'utf8');
  assert.ok(currentStudio.includes('id="studioAuthGate"'), 'Studio must show an authentication gate before workspace access');
  assert.ok(currentStudio.includes('id="btnStudioGoogleSignIn"'), 'Studio auth gate must provide Google sign-in');
  assert.ok(currentStudio.includes('body:not(.studio-authenticated) #homeView'),
    'Unauthenticated visitors must not see the local-drafts workspace');
  assert.ok(currentStudio.includes('if (!updateStudioAccessUI())'),
    'Studio bootstrap must stop before private project hydration when signed out');
  assert.ok(currentStudio.includes('loadStorage();') && currentStudio.indexOf('loadStorage();') > currentStudio.indexOf('if (!updateStudioAccessUI())'),
    'Local project data must only load after authentication');

  const html = fs.readFileSync(path.join(rootDir, 'legacy-studio.html'), 'utf8');

  const refs = [...html.matchAll(/(?:src|href)=["']([^"'#?]+)/g)].map(m => m[1]);
  for (const ref of refs) {
    if (/^(https?:|data:|mailto:)/.test(ref)) continue;
    assert.equal(fs.existsSync(path.join(rootDir, ref)), true, `Missing referenced asset: ${ref}`);
  }

  const requiredIds = [
    'viewLanding',
    'viewDashboard',
    'viewEditor',
    'studioHeader',
    'authModal',
    'settingsModal',
    'exportModal',
    'infoDialogModal',
    'mobileDrawerBackdrop',
    'backToProjectsBtn',
    'headerAccountBtn'
  ];
  for (const id of requiredIds) {
    assert.ok(html.includes(`id="${id}"`), `Missing DOM landmark #${id}`);
  }

  assert.equal(/66\+/.test(html), false, 'index.html must not contain misleading 66+ templates claim');
  assert.ok(html.includes('id="autoCaptionScriptSelect"'), 'Output script selector (Original / Romanized / English) missing from auto-caption panel');
  assert.ok(html.includes('id="uploadScriptSelect"'), 'Output script selector missing from upload modal');
  assert.ok(html.includes('id="authGoogleSignInBtn"'), 'Continue with Google button missing from Auth modal');

  // Internal AI vendors, API key inputs, and fake demo launchers must stay hidden from creators
  for (const forbiddenId of [
    'headerAiStatusBtn',
    'settingsTabProviders',
    'settingsGeminiKey',
    'settingsDeepgramKey',
    'autoCaptionProviderSelect',
    'uploadProviderSelect',
    'landingTrySampleBtn',
    'stickyDockSampleBtn',
    'dashboardTrySampleBtn'
  ]) {
    assert.equal(html.includes(`id="${forbiddenId}"`), false, `Internal/demo UI element #${forbiddenId} must not be exposed in index.html`);
  }

  const cloudUiSrc = fs.readFileSync(path.join(rootDir, 'js', 'cloud-ui.js'), 'utf8');
  assert.equal(cloudUiSrc.includes('launchSampleReelIntoStudio'), false, 'Demo launchSampleReelIntoStudio must stay removed from js/cloud-ui.js');
  assert.ok(cloudUiSrc.includes('Gana Captions Studio') && cloudUiSrc.includes('drive.file'), 'Terms & Conditions in js/cloud-ui.js must disclose Google Drive (drive.file) BYOS storage');
  assert.ok(/id="googleDriveSyncConsentChk"[^>]*checked/.test(html), 'Google Drive consent checkbox should be pre-selected by default on Google Sign-In');
  const appJsSrc = fs.readFileSync(path.join(rootDir, 'js', 'app.js'), 'utf8');
  assert.equal(appJsSrc.includes('Gana Creator Masterclass Reel'), false, 'Fake startup demo project must stay removed from js/app.js');
});

test('frontend static files never contain service_role, backend secret keys, or live private secrets', () => {
  const files = [
    path.join(rootDir, 'index.html'),
    ...walkFiles(path.join(rootDir, 'js'), ['.js']),
    ...walkFiles(path.join(rootDir, 'css'), ['.css'])
  ];

  const forbiddenPatterns = [
    /SUPABASE_SERVICE_ROLE_KEY/i,
    /sb_secret_/i,
    /R2_SECRET_ACCESS_KEY/i,
    /RAZORPAY_KEY_SECRET/i,
    /DATABASE_URL\s*=\s*['"]?postgres/i,
    /AIza[0-9A-Za-z_-]{20,}/,
    /gsk_[0-9A-Za-z]{20,}/,
    /\bsk-[0-9A-Za-z]{20,}/
  ];

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, 'utf8');
    for (const pat of forbiddenPatterns) {
      assert.equal(pat.test(content), false, `Potential secret pattern ${pat} found in ${path.relative(rootDir, filePath)}`);
    }
    if (!filePath.endsWith('config.js') && !filePath.endsWith('cloud-ui.js')) {
      assert.equal(/service_role/i.test(content), false, `service_role mention outside safe audit/guard check in ${filePath}`);
    }
  }
});

test('Cloudflare Pages deployment files and frontend docs exist with required headers', () => {
  const headers = fs.readFileSync(path.join(rootDir, '_headers'), 'utf8');
  assert.ok(headers.includes('X-Content-Type-Options: nosniff'));
  assert.ok(headers.includes('X-Frame-Options: DENY'));

  const redirects = fs.readFileSync(path.join(rootDir, '_redirects'), 'utf8');
  assert.ok(redirects.includes('/studio'));
  assert.equal(redirects.split(/\\r?\\n/).some(line => line.trimStart().startsWith('/admin ')), false,
    'Do not rewrite /admin back to admin.html; Pages already resolves the extensionless admin route and this creates a redirect loop');

  for (const doc of ['FRONTEND_AUDIT.md', 'FRONTEND_BACKEND_CONTRACT.md', 'FRONTEND_DEPLOYMENT.md']) {
    const docPath = path.join(rootDir, 'docs', doc);
    assert.equal(fs.existsSync(docPath), true, `Missing required doc: ${doc}`);
  }
});

test('stylesheets have balanced braces, responsive breakpoints, and non-clipping app-header', () => {
  const cssFiles = walkFiles(path.join(rootDir, 'css'), ['.css']);
  let hasMobileBreakpoint = false;

  for (const filePath of cssFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    if (/@media\s*\(max-width:\s*(960|768|640)px\)/.test(raw)) {
      hasMobileBreakpoint = true;
    }
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(["']).*?\1/g, '');
    let bal = 0;
    for (const ch of stripped) {
      if (ch === '{') bal += 1;
      else if (ch === '}') bal -= 1;
      assert.ok(bal >= 0, `Unmatched closing brace in ${path.basename(filePath)}`);
    }
    assert.equal(bal, 0, `Unclosed brace in ${path.basename(filePath)}`);
  }

  assert.equal(hasMobileBreakpoint, true, 'Missing mobile responsive media breakpoints');

  const editorCss = fs.readFileSync(path.join(rootDir, 'css', 'editor.css'), 'utf8');
  const headerBlock = editorCss.match(/\.app-header\s*\{[^}]*\}/);
  assert.ok(headerBlock, '.app-header rule missing from editor.css');
  assert.equal(/overflow\s*:\s*hidden/.test(headerBlock[0]), false, '.app-header should not clip controls with overflow: hidden');
});
