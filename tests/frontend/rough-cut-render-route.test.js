const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const backendApp = fs.readFileSync(path.join(root, 'backend', 'src', 'app.js'), 'utf8');

test('Render static router maps the legacy Rough Cut entry to its HTML page', () => {
  assert.match(backendApp, /'\\/legacy-studio':\\s*'legacy-studio\\.html'/);
  assert.ok(fs.existsSync(path.join(root, 'legacy-studio.html')));
});
