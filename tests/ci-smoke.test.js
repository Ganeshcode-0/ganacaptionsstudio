'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');

test('static application entrypoint references existing local assets', () => {
  const htmlPath = path.join(rootDir, 'index.html');
  assert.ok(fs.existsSync(htmlPath), 'index.html must exist');
  const html = fs.readFileSync(htmlPath, 'utf8');

  const refs = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/gi)]
    .map((match) => match[1])
    .filter((ref) => ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref))
    .map((ref) => ref.split(/[?#]/, 1)[0])
    .filter(Boolean);

  assert.ok(refs.length > 0, 'index.html should reference local assets');
  for (const ref of refs) {
    const assetPath = path.resolve(rootDir, ref.replace(/^\/+/, ''));
    assert.ok(
      assetPath.startsWith(rootDir + path.sep),
      `Asset reference must remain inside repository: ${ref}`
    );
    assert.ok(fs.existsSync(assetPath), `Missing local asset referenced by index.html: ${ref}`);
  }
});

test('required frontend source directories are present', () => {
  for (const relativePath of ['css', 'js', 'assets']) {
    const absolutePath = path.join(rootDir, relativePath);
    assert.ok(fs.existsSync(absolutePath), `Missing required frontend directory: ${relativePath}`);
    assert.ok(fs.statSync(absolutePath).isDirectory(), `${relativePath} must be a directory`);
  }
});
