'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const picker = require('../../js/advanced-color-picker.js');

test('normalizeHex accepts six-digit and shorthand hex and normalizes casing', () => {
  assert.equal(picker.normalizeHex(' #f97316 '), '#F97316');
  assert.equal(picker.normalizeHex('#abc'), '#AABBCC');
  assert.equal(picker.normalizeHex('000000'), '#000000');
});

test('normalizeHex rejects invalid colour strings', () => {
  for (const value of ['', '#12', '#GGGGGG', 'red', null, 123]) {
    assert.equal(picker.normalizeHex(value), null);
  }
});

test('hexToRgb parses the channels correctly', () => {
  assert.deepEqual(picker.hexToRgb('#F97316'), { r: 249, g: 115, b: 22 });
  assert.deepEqual(picker.hexToRgb('#0F0'), { r: 0, g: 255, b: 0 });
  assert.equal(picker.hexToRgb('not-a-colour'), null);
});

test('rgbToHex clamps and rounds channel values', () => {
  assert.equal(picker.rgbToHex(249, 115, 22), '#F97316');
  assert.equal(picker.rgbToHex(-20, 128.6, 999), '#0081FF');
});

test('rgbToHsv maps primary and secondary colours correctly', () => {
  assert.deepEqual(picker.rgbToHsv(255, 0, 0), { h: 0, s: 1, v: 1 });
  assert.deepEqual(picker.rgbToHsv(0, 255, 0), { h: 120, s: 1, v: 1 });
  assert.deepEqual(picker.rgbToHsv(0, 0, 255), { h: 240, s: 1, v: 1 });
  assert.deepEqual(picker.rgbToHsv(128, 128, 128), { h: 0, s: 0, v: 128 / 255 });
});

test('hsvToRgb maps hue wheel primaries and clamps saturation/value', () => {
  assert.deepEqual(picker.hsvToRgb(0, 1, 1), { r: 255, g: 0, b: 0 });
  assert.deepEqual(picker.hsvToRgb(120, 1, 1), { r: 0, g: 255, b: 0 });
  assert.deepEqual(picker.hsvToRgb(240, 1, 1), { r: 0, g: 0, b: 255 });
  assert.deepEqual(picker.hsvToRgb(360, 2, 2), { r: 255, g: 0, b: 0 });
});

test('RGB and HSV conversions round-trip representative colours', () => {
  for (const hex of ['#F97316', '#18181B', '#00AEEF', '#BADA55', '#FFFFFF', '#000000']) {
    const rgb = picker.hexToRgb(hex);
    const hsv = picker.rgbToHsv(rgb.r, rgb.g, rgb.b);
    assert.equal(picker.hsvToHex(hsv), hex);
  }
});

test('picker module exposes a reusable browser constructor and validates its container', () => {
  assert.equal(typeof picker.create, 'function');
  assert.equal(typeof picker.GanaAdvancedColorPicker, 'function');
  assert.throws(() => new picker.GanaAdvancedColorPicker(null), /valid DOM container/i);
});
