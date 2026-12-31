'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..', '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const legacy = read('legacy-studio.html');
const studio = read('studio-v2.html');
const landing = read('index.html');
const app = read('js/app.js');
const backend = read('backend/src/app.js');
const cloudUi = read('js/cloud-ui.js');
const workflows = read('js/workflows-ui.js');
const roughCutEngine = read('js/roughcut-studio-engine.js');

test('Studio V2 exposes one home AI Rough Cut tool plus the editor shortcut', () => {
  const route = 'href="/legacy-studio?workspace=rough-cut#editor"';
  assert.equal(studio.split(route).length - 1, 2);
  assert.ok(landing.includes(route));
});

test('Legacy Rough Cut workspace is behind a Google-only, noindex auth gate', () => {
  assert.ok(legacy.includes('name="robots" content="noindex,nofollow,noarchive"'));
  assert.ok(legacy.includes('id="legacyAuthGate"'));
  assert.ok(legacy.includes('id="btnLegacyGoogleSignIn"'));
  assert.ok(legacy.includes('legacy-auth-locked body > :not(#legacyAuthGate)'));
  assert.ok(legacy.includes('window.ganaAuth?.subscribe?.(updateGate)'));
  assert.ok(legacy.includes('id="workspaceRoughCut"'));
  assert.ok(legacy.includes('id="workspaceBtnRoughCut"'));
  assert.ok(legacy.includes("if (!['rough-cut', 'nle-bridge'].includes(requestedLegacyWorkspace))"));
  assert.ok(legacy.includes("const requestedLegacyWorkspace = new URLSearchParams(window.location.search)?.get('workspace')") === false || legacy.includes("get('workspace')?.toLowerCase()"));
  assert.ok(legacy.includes('js/roughcut-studio-engine.js'));
  assert.ok(legacy.includes('js/workflows-ui.js'));

  assert.equal(legacy.includes('id="authForm"'), false);
  assert.equal(legacy.includes('id="authEmailInput"'), false);
  assert.equal(legacy.includes('id="authContinueOfflineBtn"'), false);
  assert.equal(legacy.includes('id="googleDriveSyncConsentChk"'), false);
});

test('Google OAuth returns to the exact requested Rough Cut URL', () => {
  assert.ok(legacy.includes('window.ganaAuth.signInWithGoogle({ redirectTo: window.location.href })'));
  assert.ok(legacy.includes('new URLSearchParams(window.location.search)') || app.includes("params.get('workspace')"));
});

test('Legacy #editor hash and Rough Cut query route both require an authenticated session', () => {
  assert.ok(app.includes("requestedWorkspace === 'rough-cut'"));
  assert.ok(app.includes("if (!window.ganaAuth?.getState?.()?.isAuthenticated) return false;"));
  assert.ok(app.includes("(hash === '#studio' || hash === '#editor') && isSignedIn"));
  assert.ok(app.includes('roughCutButton.click()'));
  assert.ok(app.includes("window.switchView('landing', { updateHash: false })"));
});

test('Rough Cut write/analyze endpoints are behind the shared authenticated-route boundary', () => {
  const publicCapabilities = backend.indexOf("pathname === '/api/rough-cut/capabilities'");
  const protectedBoundary = backend.indexOf('const user = await authMiddleware.authenticateRequest(req)');
  const createProject = backend.indexOf("pathname === '/api/rough-cut/projects'");
  const analyze = backend.indexOf("pathname === '/api/rough-cut/analyze'");
  const analyzeIntelligence = backend.indexOf("pathname === '/api/rough-cut/analyze-intelligence'");
  assert.ok(publicCapabilities >= 0 && publicCapabilities < protectedBoundary);
  assert.ok(protectedBoundary >= 0 && createProject > protectedBoundary);
  assert.ok(analyze > protectedBoundary);
  assert.ok(analyzeIntelligence > protectedBoundary);
  assert.ok(backend.includes('roughCutService.createRoughCutProject(user.id, body)'));
  assert.ok(backend.includes('roughCutService.analyzeTranscriptIntelligence(user.id'));
});

test('The Rough Cut route activates the existing workspace controller instead of duplicating its engine', () => {
  assert.ok(workflows.includes('function renderRoughCutWorkspace()'));
  assert.ok(workflows.includes("target === 'rough-cut'"));
  assert.ok(workflows.includes('refreshBackendCapabilitiesNotice()'));
  assert.ok(roughCutEngine.includes('class RoughCutAssetBlobStore'));
  assert.ok(roughCutEngine.includes('buildCompositingPlan'));
});

test('Public frontend copy does not reveal the underlying storage provider', () => {
  for (const source of [legacy, studio, landing, cloudUi]) {
    assert.doesNotMatch(source, /Google Drive|Gana Cloud|Drive sync|drive\.file|BYOS|Bring Your Own Storage/i);
  }
});

test('The legacy authentication gate inline script parses', () => {
  const scripts = legacy.split('<script>').slice(1).map(part => part.split('</script>')[0]).filter(Boolean);
  const gateScript = scripts[scripts.length - 1];
  assert.ok(gateScript.includes('btnLegacyGoogleSignIn'));
  assert.doesNotThrow(() => new vm.Script(gateScript));
  const legacyWorkspaceRedirect = legacy.split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(() => new vm.Script(legacyWorkspaceRedirect));
});
