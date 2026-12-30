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


test('Mounted colour picker handles pointer, keyboard, HEX and opacity input and reports undo/commit lifecycle', () => {
  class FakeElement {
    constructor(id) {
      this.id = id;
      this.listeners = new Map();
      this.attributes = new Map();
      this.style = { setProperty(name, value) { this[name] = value; } };
      this.value = '';
      this.textContent = '';
      this.classList = { add() {}, remove() {} };
    }
    addEventListener(type, handler) {
      const handlers = this.listeners.get(type) || [];
      handlers.push(handler);
      this.listeners.set(type, handlers);
    }
    removeEventListener(type, handler) {
      this.listeners.set(type, (this.listeners.get(type) || []).filter(item => item !== handler));
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.get(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    setPointerCapture() {}
    getBoundingClientRect() {
      if (this.id === 'ganaSaturationSquare') return { left: 120, top: 0, width: 100, height: 100 };
      return { left: 0, top: 0, width: 100, height: 100 };
    }
    dispatch(type, detail = {}) {
      const event = {
        button: 0,
        pointerId: 1,
        clientX: 50,
        clientY: 50,
        key: '',
        shiftKey: false,
        preventDefault() {},
        ...detail
      };
      for (const handler of [...(this.listeners.get(type) || [])]) handler(event);
    }
  }

  const ids = [
    'ganaHueWheel', 'ganaHueMarker', 'ganaSaturationSquare', 'ganaSaturationMarker',
    'ganaHueSlider', 'ganaColorHex', 'ganaColorRgb', 'ganaColorPreview',
    'ganaColorAlpha', 'ganaColorAlphaValue'
  ];
  const elements = Object.fromEntries(ids.map(id => [id, new FakeElement(id)]));
  const container = { querySelector(selector) { return elements[selector.slice(1)] || null; } };
  const calls = { start: 0, input: [], commit: [] };
  const instance = picker.mount(container, {
    initialColor: '#FF0000',
    initialAlpha: 1,
    onStart: () => { calls.start += 1; },
    onInput: (hex, alpha) => calls.input.push({ hex, alpha }),
    onCommit: (hex, alpha) => calls.commit.push({ hex, alpha })
  });

  assert.equal(instance.getValue().hex, '#FF0000');
  elements.ganaHueWheel.dispatch('pointerdown', { clientX: 100, clientY: 50 });
  elements.ganaHueWheel.dispatch('pointermove', { clientX: 50, clientY: 100 });
  elements.ganaHueWheel.dispatch('pointerup');
  assert.notEqual(instance.getValue().hex, '#FF0000');
  assert.equal(calls.start, 1);
  assert.equal(calls.commit.length, 1);
  elements.ganaHueWheel.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(calls.start, 2);

  elements.ganaSaturationSquare.dispatch('pointerdown', { clientX: 170, clientY: 25 });
  elements.ganaSaturationSquare.dispatch('pointerup');
  assert.ok(Math.abs(instance.getValue().hsv.s - 0.5) < 0.001);
  assert.ok(Math.abs(instance.getValue().hsv.v - 0.75) < 0.001);

  elements.ganaColorAlpha.value = '35';
  elements.ganaColorAlpha.dispatch('pointerdown');
  elements.ganaColorAlpha.dispatch('input');
  elements.ganaColorAlpha.dispatch('change');
  assert.ok(Math.abs(instance.getValue().alpha - 0.35) < 0.001);
  assert.match(elements.ganaColorPreview.style.backgroundColor, /rgba\(/);
  assert.equal(elements.ganaColorAlphaValue.textContent, '35%');

  elements.ganaColorHex.dispatch('focus');
  elements.ganaColorHex.value = '#00ff00';
  elements.ganaColorHex.dispatch('change');
  assert.equal(instance.getValue().hex, '#00FF00');
  assert.deepEqual(instance.getValue().rgb, { r: 0, g: 255, b: 0 });
  assert.ok(calls.input.length >= 4);
  assert.ok(calls.commit.length >= 3);

  elements.ganaColorHex.dispatch('focus');
  elements.ganaColorHex.value = '#GGGGGG';
  elements.ganaColorHex.dispatch('change');
  assert.equal(elements.ganaColorHex.getAttribute('aria-invalid'), 'true');
  assert.equal(elements.ganaColorHex.value, '#00FF00');

  instance.destroy();
});
