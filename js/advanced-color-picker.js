(function initGanaAdvancedColorPicker(root) {
  'use strict';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function normalizeHex(value) {
    let raw = String(value || '').trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(raw)) raw = raw.split('').map(ch => ch + ch).join('');
    if (!/^[0-9a-f]{6}$/i.test(raw)) return null;
    return '#' + raw.toUpperCase();
  }

  function hexToRgb(value) {
    const hex = normalizeHex(value);
    if (!hex) return null;
    return {
      r: parseInt(hex.slice(1, 3), 16),
      g: parseInt(hex.slice(3, 5), 16),
      b: parseInt(hex.slice(5, 7), 16)
    };
  }

  function rgbToHsv(r, g, b) {
    const red = clamp(Number(r) / 255, 0, 1);
    const green = clamp(Number(g) / 255, 0, 1);
    const blue = clamp(Number(b) / 255, 0, 1);
    const max = Math.max(red, green, blue);
    const min = Math.min(red, green, blue);
    const delta = max - min;
    let hue = 0;
    if (delta !== 0) {
      if (max === red) hue = 60 * (((green - blue) / delta) % 6);
      else if (max === green) hue = 60 * ((blue - red) / delta + 2);
      else hue = 60 * ((red - green) / delta + 4);
    }
    if (hue < 0) hue += 360;
    return {
      h: hue,
      s: max === 0 ? 0 : delta / max,
      v: max
    };
  }

  function hsvToRgb(h, s, v) {
    const hue = ((Number(h) % 360) + 360) % 360;
    const sat = clamp(Number(s), 0, 1);
    const value = clamp(Number(v), 0, 1);
    const chroma = value * sat;
    const section = hue / 60;
    const x = chroma * (1 - Math.abs((section % 2) - 1));
    let r = 0, g = 0, b = 0;
    if (section < 1) [r, g] = [chroma, x];
    else if (section < 2) [r, g] = [x, chroma];
    else if (section < 3) [g, b] = [chroma, x];
    else if (section < 4) [g, b] = [x, chroma];
    else if (section < 5) [r, b] = [x, chroma];
    else [r, b] = [chroma, x];
    const m = value - chroma;
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  }

  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(v => clamp(Math.round(Number(v)), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function hsvToHex(h, s, v) {
    const rgb = hsvToRgb(h, s, v);
    return rgbToHex(rgb.r, rgb.g, rgb.b);
  }

  function hexToHsv(value) {
    const rgb = hexToRgb(value);
    return rgb ? rgbToHsv(rgb.r, rgb.g, rgb.b) : null;
  }

  function mount(container, options = {}) {
    if (!container) return null;
    const byId = id => container.querySelector('#' + id);
    const wheel = byId('ganaHueWheel');
    const wheelMarker = byId('ganaHueMarker');
    const square = byId('ganaSaturationSquare');
    const squareMarker = byId('ganaSaturationMarker');
    const hueSlider = byId('ganaHueSlider');
    const hexInput = byId('ganaColorHex');
    const rgbReadout = byId('ganaColorRgb');
    const preview = byId('ganaColorPreview');
    const alphaSlider = byId('ganaColorAlpha');
    const alphaValue = byId('ganaColorAlphaValue');
    const wheelValue = byId('ganaHueValue');

    if (!wheel || !square || !hueSlider || !hexInput || !alphaSlider) {
      throw new Error('Advanced colour picker markup is incomplete.');
    }

    let hsv = { h: 0, s: 0, v: 1 };
    let alpha = 1;
    let destroyed = false;
    let lastCommit = '';
    let editActive = false;
    let activePointerCleanup = null;

    function beginEdit() {
      if (editActive) return;
      editActive = true;
      if (typeof options.onStart === 'function') options.onStart();
    }

    function color() {
      return hsvToHex(hsv.h, hsv.s, hsv.v);
    }

    function emit(commit = false) {
      if (destroyed) return;
      const hex = color();
      const signature = hex + ':' + alpha.toFixed(3);
      if (typeof options.onInput === 'function') options.onInput(hex, alpha);
      if (commit) {
        if (signature !== lastCommit && typeof options.onCommit === 'function') options.onCommit(hex, alpha);
        lastCommit = signature;
        editActive = false;
      }
    }

    function render(shouldEmit = false, commit = false) {
      const hex = color();
      const rgb = hsvToRgb(hsv.h, hsv.s, hsv.v);
      wheelMarker.style.left = (50 + Math.cos((hsv.h - 90) * Math.PI / 180) * 41) + '%';
      wheelMarker.style.top = (50 + Math.sin((hsv.h - 90) * Math.PI / 180) * 41) + '%';
      square.style.backgroundColor = 'hsl(' + hsv.h + ', 100%, 50%)';
      squareMarker.style.left = (hsv.s * 100) + '%';
      squareMarker.style.top = ((1 - hsv.v) * 100) + '%';
      hueSlider.value = String(Math.round(hsv.h));
      hueSlider.style.setProperty('--gana-hue', 'hsl(' + hsv.h + ', 100%, 50%)');
      hexInput.value = hex;
      if (rgbReadout) rgbReadout.textContent = 'RGB ' + rgb.r + ', ' + rgb.g + ', ' + rgb.b;
      if (preview) preview.style.backgroundColor = 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + alpha + ')';
      if (alphaValue) alphaValue.textContent = Math.round(alpha * 100) + '%';
      if (alphaSlider) alphaSlider.value = String(Math.round(alpha * 100));
      if (wheelValue) wheelValue.textContent = Math.round(hsv.h) + '°';
      wheel.setAttribute('aria-valuenow', String(Math.round(hsv.h)));
      square.setAttribute('aria-valuetext', 'Saturation ' + Math.round(hsv.s * 100) + ' percent, brightness ' + Math.round(hsv.v * 100) + ' percent');
      alphaSlider.style.background = 'linear-gradient(to right, transparent, ' + hex + ')';
      if (shouldEmit) emit(commit);
    }

    function setHue(value, shouldEmit = true, commit = false) {
      hsv.h = ((Number(value) % 360) + 360) % 360;
      render(shouldEmit, commit);
    }

    function setSquareValues(saturation, brightness, shouldEmit = true, commit = false) {
      hsv.s = clamp(saturation, 0, 1);
      hsv.v = clamp(brightness, 0, 1);
      render(shouldEmit, commit);
    }

    function setSquareFromPoint(event, shouldEmit = true, commit = false) {
      const rect = square.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      hsv.s = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      hsv.v = 1 - clamp((event.clientY - rect.top) / rect.height, 0, 1);
      render(shouldEmit, commit);
    }

    function setHueFromPoint(event, shouldEmit = true, commit = false) {
      const rect = wheel.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      if (Math.hypot(dx, dy) < rect.width * 0.17) return;
      const degrees = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
      setHue(degrees, shouldEmit, commit);
    }

    function bindPointer(target, update) {
      if (!target) return;
      target.addEventListener('pointerdown', event => {
        if (event.button !== undefined && event.button !== 0) return;
        event.preventDefault();
        beginEdit();
        try { target.setPointerCapture(event.pointerId); } catch (_) {}
        update(event, true, false);
        const move = moveEvent => update(moveEvent, true, false);
        const end = () => {
          target.removeEventListener('pointermove', move);
          target.removeEventListener('pointerup', end);
          target.removeEventListener('pointercancel', end);
          if (activePointerCleanup === end) activePointerCleanup = null;
          emit(true);
        };
        if (activePointerCleanup) activePointerCleanup();
        activePointerCleanup = end;
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', end, { once: true });
        target.addEventListener('pointercancel', end, { once: true });
      });
      target.addEventListener('keydown', event => {
        const step = event.shiftKey ? 10 : 1;
        const sign = (event.key === 'ArrowRight' || event.key === 'ArrowUp') ? 1
          : (event.key === 'ArrowLeft' || event.key === 'ArrowDown') ? -1 : 0;
        if (!sign) return;
        event.preventDefault();
        beginEdit();
        if (target === wheel) {
          setHue(hsv.h + sign * step, true, true);
        } else if (target === square) {
          if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            setSquareValues(hsv.s + sign * step / 100, hsv.v, true, true);
          } else {
            setSquareValues(hsv.s, hsv.v + sign * step / 100, true, true);
          }
        }
      });
    }

    bindPointer(wheel, setHueFromPoint);
    bindPointer(square, setSquareFromPoint);
    hueSlider.addEventListener('pointerdown', beginEdit);
    hueSlider.addEventListener('keydown', beginEdit);
    hueSlider.addEventListener('input', () => setHue(hueSlider.value, true, false));
    hueSlider.addEventListener('change', () => emit(true));
    alphaSlider.addEventListener('pointerdown', beginEdit);
    alphaSlider.addEventListener('keydown', beginEdit);
    alphaSlider.addEventListener('input', () => {
      alpha = clamp(Number(alphaSlider.value) / 100, 0, 1);
      render(true, false);
    });
    alphaSlider.addEventListener('change', () => emit(true));
    hexInput.addEventListener('focus', beginEdit);
    hexInput.addEventListener('change', () => {
      const normalized = normalizeHex(hexInput.value);
      if (!normalized) {
        hexInput.value = color();
        hexInput.setAttribute('aria-invalid', 'true');
        return;
      }
      hexInput.removeAttribute('aria-invalid');
      hsv = hexToHsv(normalized);
      render(true, true);
    });
    hexInput.addEventListener('input', () => hexInput.removeAttribute('aria-invalid'));
    hexInput.addEventListener('blur', () => { if (editActive) emit(true); });

    function setValue(value, alphaValueInput = 1) {
      hsv = hexToHsv(value) || { h: 0, s: 0, v: 1 };
      alpha = clamp(Number(alphaValueInput), 0, 1);
      editActive = false;
      lastCommit = color() + ':' + alpha.toFixed(3);
      render(false, false);
    }

    setValue(options.initialColor || '#FFFFFF', options.initialAlpha ?? 1);
    return {
      setValue,
      getValue: () => ({ hex: color(), alpha, rgb: hsvToRgb(hsv.h, hsv.s, hsv.v), hsv: { ...hsv } }),
      destroy() {
        destroyed = true;
        if (activePointerCleanup) activePointerCleanup();
      }
    };
  }

  const api = { normalizeHex, hexToRgb, rgbToHsv, hsvToRgb, rgbToHex, hsvToHex, hexToHsv, mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GanaAdvancedColorPicker = api;
})(typeof window !== 'undefined' ? window : globalThis);
