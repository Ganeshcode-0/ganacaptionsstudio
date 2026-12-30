'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const picker = require('../../js/advanced-color-picker');

test('HEX normalization accepts short and full CSS hex colours and rejects malformed input', () => {
  assert.equal(picker.normalizeHex('#fff'), '#FFFFFF');
  assert.equal(picker.normalizeHex('3366CC'), '#3366CC');
  assert.equal(picker.normalizeHex('#aBc123'), '#ABC123');
  assert.equal(picker.normalizeHex('#12'), null);
  assert.equal(picker.normalizeHex('not-a-colour'), null);
});

test('HEX, RGB and HSV conversions preserve primary and secondary colours', () => {
  assert.deepEqual(picker.hexToRgb('#FF0000'), { r: 255, g: 0, b: 0 });
  assert.deepEqual(picker.hexToRgb('#00FF00'), { r: 0, g: 255, b: 0 });
  assert.deepEqual(picker.hexToRgb('#0000FF'), { r: 0, g: 0, b: 255 });
  assert.deepEqual(picker.hexToHsv('#FF0000'), { h: 0, s: 1, v: 1 });
  assert.equal(picker.hsvToHex(120, 1, 1), '#00FF00');
  assert.equal(picker.hsvToHex(240, 1, 1), '#0000FF');
  assert.equal(picker.hsvToHex(60, 1, 1), '#FFFF00');
  assert.equal(picker.hsvToHex(0, 0, 1), '#FFFFFF');
  assert.equal(picker.hsvToHex(0, 0, 0), '#000000');
});

test('HSV conversion clamps saturation and brightness and wraps hue around 360 degrees', () => {
  assert.equal(picker.hsvToHex(360, 1, 1), '#FF0000');
  assert.equal(picker.hsvToHex(-360, 1, 1), '#FF0000');
  assert.equal(picker.hsvToHex(0, 2, 2), '#FF0000');
  assert.equal(picker.hsvToHex(0, -1, -1), '#000000');
  const hsv = picker.hexToHsv('#7A4BC2');
  assert.ok(hsv && hsv.h >= 0 && hsv.h < 360);
  assert.ok(hsv.s >= 0 && hsv.s <= 1);
  assert.ok(hsv.v >= 0 && hsv.v <= 1);
});

test('Advanced colour picker is loaded by Studio and exposes wheel, saturation, hue, HEX, RGB and opacity controls', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const html = fs.readFileSync(path.join(__dirname, '../../studio-v2.html'), 'utf8');
  assert.match(html, /src="js\/advanced-color-picker\.js"/);
  assert.match(html, /id="ganaHueWheel"/);
  assert.match(html, /id="ganaSaturationSquare"/);
  assert.match(html, /id="ganaHueSlider"/);
  assert.match(html, /id="ganaColorHex"/);
  assert.match(html, /id="ganaColorRgb"/);
  assert.match(html, /id="ganaColorAlpha"/);
  assert.match(html, /onStart: \(\) => pushUndo\(\),\s*onCommit: \(\) => saveStorage\(\)/);
  assert.doesNotMatch(html, /id="customColorPicker" type="color"[^>]*class="(?!hidden)/);
});
