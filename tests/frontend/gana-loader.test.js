'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const GanaLoader = require('../../js/gana-loader.js');

test('GanaLoader exposes canonical asset paths, modes, and sizes', () => {
  assert.equal(GanaLoader.GIF_SRC, 'assets/gana-loading.gif');
  assert.equal(GanaLoader.STATIC_SRC, 'assets/gana-logo.png?v=20261231b');
  assert.deepEqual([...GanaLoader.MODES], ['fullscreen', 'overlay', 'panel']);
  assert.equal(GanaLoader.resolveSize('sm'), 28);
  assert.equal(GanaLoader.resolveSize('md'), 40);
  assert.equal(GanaLoader.resolveSize('lg'), 64);
  assert.equal(GanaLoader.resolveSize(96), 96);
});

test('GanaLoader respects prefers-reduced-motion when window.matchMedia reports reduce', () => {
  const originalWindow = global.window;
  try {
    global.window = {
      matchMedia: (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' })
    };
    assert.equal(GanaLoader.prefersReducedMotion(), true);
    assert.equal(GanaLoader.resolveAssetSrc(), GanaLoader.STATIC_SRC);

    global.window = {
      matchMedia: () => ({ matches: false })
    };
    assert.equal(GanaLoader.prefersReducedMotion(), false);
    assert.equal(GanaLoader.resolveAssetSrc(), GanaLoader.GIF_SRC);
  } finally {
    global.window = originalWindow;
  }
});

test('All primary pages use updated gana-logo.png?v=20261231b and Studio/Landing/Admin load GanaLoader', () => {
  for (const file of ['index.html', 'studio-v2.html', 'admin.html', 'privacy.html', 'template-library.html']) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.ok(html.includes('assets/gana-logo.png?v=20261231b'), `${file} missing updated logo query`);
  }
  for (const file of ['index.html', 'studio-v2.html', 'admin.html']) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.ok(html.includes('js/gana-loader.js'), `${file} missing shared GanaLoader script`);
  }
});
