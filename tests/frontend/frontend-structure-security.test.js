const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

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
  assert.equal(/\d+\+[^<\n]*Templates/i.test(landingHtml), false, 'Landing page must not publish unverified template totals');
  assert.ok(landingHtml.includes('js/auth.js'), 'New landing page missing auth.js');
  assert.equal(/(?:55|66)\+\s*(?:Creator\s+)?Templates/i.test(landingHtml), false,
    'Landing page must not publish unverified template-count claims');
  assert.equal(landingHtml.includes('id="studioHeader"'), false, 'Legacy editor header must not appear on landing page');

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

test('current Studio V2 is Google-auth gated and Admin Drive status is never hard-coded as active', () => {
  const studio = fs.readFileSync(path.join(rootDir, 'studio-v2.html'), 'utf8');
  assert.ok(studio.includes('id="studioAuthGate"'), 'Studio V2 must show an auth gate before the editor');
  assert.ok(studio.includes('id="btnStudioGoogleSignIn"'), 'Studio V2 auth gate must expose Google sign-in');
  assert.ok(studio.includes('Save active project to Gana\'s central Google Drive storage'),
    'Studio save button must describe central owner-managed Drive storage accurately');
  assert.equal(/personal Google Drive|personal Drive/i.test(studio), false,
    'Studio V2 must not imply each customer is using their personal Drive when the active backend is central owner Drive');

  assert.ok(studio.includes("if (!auth?.getState?.()?.isAuthenticated)"), 'Studio V2 must stop bootstrap when the user is signed out');
  assert.ok(studio.includes("auth.signInWithGoogle({ redirectTo:"), 'Studio V2 auth gate must use the shared Google OAuth flow');
  assert.ok(studio.includes('Authorization: `Bearer ${token}`'),
    'Direct transcription requests must include the signed-in Supabase access token');
  assert.ok(studio.includes('sendTranscriptionRequest(auth.getAccessToken())'),
    'Direct transcription must send the current access token');
  assert.ok(studio.includes('await auth.refreshSession()'),
    'Direct transcription must refresh an expired Supabase session before replaying the upload');
  assert.ok(studio.includes('async function fetchWithStudioAuth(url, init = {})'),
    'Studio V2 must use one shared authenticated fetch helper for direct Drive reads');
  assert.ok(studio.includes('response.status === 401'),
    'The shared Drive fetch helper must detect expired sessions');
  assert.ok(studio.includes('auth.refreshSession'),
    'The shared Drive fetch helper must refresh an expired session');
  assert.ok((studio.match(/fetchWithStudioAuth\(/g) || []).length >= 4,
    'Source streaming, project listing, and project hydration must use the shared helper');

  assert.ok(studio.includes('uploadResult?.localOnly || !syncResult?.flushed'),
    'Studio V2 must not report cloud success for a local-only or unflushed upload');
  assert.ok(studio.includes('Saved on this device; cloud sync will retry when available.'),
    'Studio V2 must tell users when a save is local-only');
  assert.ok(studio.includes('Local project save failed'),
    'Studio V2 must surface IndexedDB save failures');
  assert.ok(studio.includes('Browser cannot guarantee local storage retention'),
    'Studio V2 must warn when browser persistent storage is unavailable');
  assert.ok(studio.includes('browser storage is not persistent'),
    'Studio V2 must disclose when browser persistence permission was not granted');

  const admin = fs.readFileSync(path.join(rootDir, 'admin.html'), 'utf8');
  assert.ok(admin.includes('name="gana-api-base-url" content="https://ganacaptionsstudio.onrender.com"'),
    'Admin must call the Render API rather than the static Cloudflare Pages origin');
  assert.ok(admin.includes('name="gana-supabase-url" content="https://dkehutmpxhriswpfxnvv.supabase.co"'),
    'Admin must use the active Supabase project');
  assert.ok(admin.includes('id="overviewDriveStorageBadge"'), 'Admin overview must expose the live Drive status badge');
  assert.equal(admin.includes('<span class="badge bg-emerald-500/15 text-emerald-300">Active</span></div>'), false,
    'Admin overview must not claim Drive is active without checking the server');
  assert.ok(admin.includes("adminFetch('/api/admin/google-drive/status')"),
    'Admin overview must fetch the server-side Drive connection and durability status');
  assert.ok(admin.includes('Connected · Not durable'), 'Admin must distinguish connected but non-durable Drive storage');
  assert.ok(admin.includes("typeof auth?.refreshSession === 'function'"),
    'Admin API requests must refresh an expired Supabase session before retrying');
});

test('public landing page uses accurate central Drive wording and no unverified numeric counts', () => {
  const landing = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  assert.equal(/\b105\b/.test(landing), false, 'Unverified 105-font marketing count must stay removed');
  assert.equal(/personal Google Drive|Private User Storage/i.test(landing), false,
    'Landing page must not misrepresent central owner-managed Drive as per-user personal Drive storage');
  assert.ok(landing.includes('Central Drive Storage'));
});

test('current public HTML pages reference existing local assets and contain parseable inline JavaScript', () => {
  for (const page of ['index.html', 'studio-v2.html', 'admin.html']) {
    const html = fs.readFileSync(path.join(rootDir, page), 'utf8');
    const assetRefs = [...html.matchAll(/\b(?:src|href)=["']([^"'#?]+)/gi)].map(match => match[1]);
    for (const ref of assetRefs) {
      if (/^(https?:|data:|mailto:|tel:|javascript:)/i.test(ref)) continue;
      const clean = ref.replace(/^\/+/, '');
      if (!/\.(?:css|js|svg|png|jpe?g|webp|gif|woff2?|ttf|ico|mp4|webm)$/i.test(clean)) continue;
      assert.equal(fs.existsSync(path.join(rootDir, clean)), true,
        `Missing local asset referenced by ${page}: ${ref}`);
    }

    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    for (let index = 0; index < scripts.length; index++) {
      const attrs = scripts[index][1] || '';
      const source = scripts[index][2] || '';
      if (/\bsrc\s*=/i.test(attrs) || !source.trim()) continue;
      const type = attrs.match(/\btype=["']([^"']+)["']/i)?.[1]?.toLowerCase();
      if (type && !['text/javascript', 'application/javascript', 'module'].includes(type)) continue;
      assert.doesNotThrow(() => new vm.Script(source, { filename: `${page} inline script ${index + 1}` }),
        `Invalid inline JavaScript in ${page}, script ${index + 1}`);
    }
  }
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
