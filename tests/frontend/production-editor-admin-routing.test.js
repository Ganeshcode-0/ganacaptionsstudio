const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const studioHtml = fs.readFileSync(path.join(root, 'studio-v2.html'), 'utf8');
const redirects = fs.readFileSync(path.join(root, '_redirects'), 'utf8');

test('Studio hidden utility always wins over flex display utility', () => {
  assert.match(studioHtml, /\.hidden\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(studioHtml, /id="editorView"[^>]*class="hidden[^"]*flex-col/);
  assert.match(studioHtml, /id="modalExport"[^>]*class="hidden[^"]*flex/);
  assert.match(studioHtml, /id="modalSaveTemplate"[^>]*class="hidden[^"]*flex/);
});

test('Home and editor views use a single visibility helper for show/hide transitions', () => {
  assert.match(studioHtml, /function setFlexVisibility\(id, visible\)/);
  assert.match(studioHtml, /setFlexVisibility\('homeView', false\)/);
  assert.match(studioHtml, /setFlexVisibility\('homeView', true\)/);
  assert.match(studioHtml, /setFlexVisibility\('editorView', false\)/);
  assert.match(studioHtml, /setFlexVisibility\('editorView', true\)/);
});

test('Export and Save Template dialogs start hidden, open, and close by button, backdrop, and Escape', () => {
  assert.match(studioHtml, /setFlexVisibility\('modalExport', true\)/);
  assert.match(studioHtml, /setFlexVisibility\('modalExport', false\)/);
  assert.match(studioHtml, /setFlexVisibility\('modalSaveTemplate', true\)/);
  assert.match(studioHtml, /setFlexVisibility\('modalSaveTemplate', false\)/);
  assert.match(studioHtml, /if \(e\.key === 'Escape'\)/);
  assert.match(studioHtml, /e\.target === e\.currentTarget/);
});

test('Cloudflare Pages Admin route uses built-in pretty URLs without a conflicting rewrite', () => {
  assert.ok(fs.existsSync(path.join(root, 'admin.html')), 'admin.html must exist in the Pages output');
  assert.doesNotMatch(redirects, /^\s*\/admin\s+\/admin\.html\s+200\s*$/m);
  assert.match(redirects, /Cloudflare Pages automatically maps \/admin to admin\.html/);
});
