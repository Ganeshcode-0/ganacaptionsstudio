/* Gana Captions Studio: dependency-free, reusable colour picker. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GanaAdvancedColorPicker = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var DEFAULT_COLOR = '#F97316';
  var clamp = function (n, min, max) { return Math.min(max, Math.max(min, n)); };

  function normalizeHex(value) {
    if (typeof value !== 'string') return null;
    var hex = value.trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(hex)) hex = hex.split('').map(function (c) { return c + c; }).join('');
    return /^[0-9a-f]{6}$/i.test(hex) ? '#' + hex.toUpperCase() : null;
  }
  function hexToRgb(value) {
    var hex = normalizeHex(value);
    if (!hex) return null;
    var n = parseInt(hex.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(function (v) {
      return clamp(Math.round(Number(v) || 0), 0, 255).toString(16).padStart(2, '0');
    }).join('').toUpperCase();
  }
  function rgbToHsv(r, g, b) {
    var R = clamp(Number(r) || 0, 0, 255) / 255;
    var G = clamp(Number(g) || 0, 0, 255) / 255;
    var B = clamp(Number(b) || 0, 0, 255) / 255;
    var max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min, h = 0;
    if (d) {
      if (max === R) h = 60 * (((G - B) / d) % 6);
      else if (max === G) h = 60 * ((B - R) / d + 2);
      else h = 60 * ((R - G) / d + 4);
    }
    if (h < 0) h += 360;
    return { h: h, s: max ? d / max : 0, v: max };
  }
  function hsvToRgb(h, s, v) {
    h = ((Number(h) || 0) % 360 + 360) % 360;
    s = clamp(Number(s) || 0, 0, 1); v = clamp(Number(v) || 0, 0, 1);
    var c = v * s, x = c * (1 - Math.abs((h / 60 % 2) - 1)), m = v - c, a;
    if (h < 60) a = [c, x, 0]; else if (h < 120) a = [x, c, 0];
    else if (h < 180) a = [0, c, x]; else if (h < 240) a = [0, x, c];
    else if (h < 300) a = [x, 0, c]; else a = [c, 0, x];
    return { r: Math.round((a[0] + m) * 255), g: Math.round((a[1] + m) * 255), b: Math.round((a[2] + m) * 255) };
  }
  function hsvToHex(hsv) { var c = hsvToRgb(hsv.h, hsv.s, hsv.v); return rgbToHex(c.r, c.g, c.b); }

  var CSS = [
    '.gana-color-picker{--accent:#F97316;--ink:#18181B;--muted:#71717A;--line:#E4E4E7;box-sizing:border-box;width:100%;max-width:440px;padding:16px;border:1px solid var(--line);border-radius:16px;background:#fff;color:var(--ink);font:13px/1.45 Inter,system-ui,sans-serif;box-shadow:0 12px 32px rgba(24,24,27,.1)}',
    '.gana-color-picker *{box-sizing:border-box}.gcp-head,.gcp-top,.gcp-actions{display:flex;align-items:center;justify-content:space-between;gap:10px}.gcp-head{margin-bottom:14px}.gcp-title{font-weight:700;font-size:14px}.gcp-swatch{width:24px;height:24px;border:1px solid #0002;border-radius:7px;background:#F97316}',
    '.gcp-main{display:grid;grid-template-columns:136px minmax(0,1fr);gap:16px;align-items:center}.gcp-wheel{position:relative;width:136px;height:136px;touch-action:none}.gcp-ring{position:absolute;inset:0;border-radius:50%;background:conic-gradient(red,yellow,lime,cyan,blue,magenta,red);mask:radial-gradient(farthest-side,transparent calc(100% - 14px),#000 calc(100% - 13px))}.gcp-wheel-hit{position:absolute;inset:0;border-radius:50%;cursor:crosshair;outline:none}.gcp-wheel-hit:focus-visible,.gcp-sv:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.gcp-wheel-knob{position:absolute;width:13px;height:13px;border:2px solid white;border-radius:50%;background:transparent;box-shadow:0 1px 5px #000a;pointer-events:none;transform:translate(-50%,-50%)}',
    '.gcp-sv{height:136px;position:relative;overflow:hidden;border-radius:10px;background:#F97316;background-image:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent);cursor:crosshair;touch-action:none}.gcp-sv-knob{position:absolute;width:14px;height:14px;border:2px solid white;border-radius:50%;box-shadow:0 1px 5px #000a;transform:translate(-50%,-50%);pointer-events:none}',
    '.gcp-hue-row{display:grid;grid-template-columns:38px minmax(0,1fr) 36px;gap:10px;align-items:center;margin-top:14px}.gcp-label,.gcp-field label{font-size:10px;font-weight:650;color:var(--muted)}.gcp-hue{width:100%;height:12px;margin:0;appearance:none;border-radius:20px;background:linear-gradient(90deg,red,#ff0,#0f0,#0ff,#00f,#f0f,red)}.gcp-hue::-webkit-slider-thumb{appearance:none;width:16px;height:16px;border:2px solid var(--ink);border-radius:50%;background:#fff}.gcp-hue::-moz-range-thumb{width:13px;height:13px;border:2px solid var(--ink);border-radius:50%;background:#fff}',
    '.gcp-fields{display:grid;grid-template-columns:1.2fr repeat(3,.7fr);gap:8px;margin-top:15px}.gcp-field{display:flex;min-width:0;flex-direction:column;gap:5px}.gcp-field input{width:100%;min-width:0;height:36px;padding:0 8px;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--ink);font:600 12px ui-monospace,monospace}.gcp-field input:focus,.gcp-family:focus{outline:2px solid #F9731633;border-color:var(--accent)}.gcp-field input[aria-invalid=true]{border-color:#DC2626;background:#FEF2F2}.gcp-error{min-height:16px;margin-top:5px;color:#B91C1C;font-size:10px}',
    '.gcp-top{margin:16px 0 8px}.gcp-top label{font-size:11px;font-weight:700}.gcp-family{max-width:58%;height:30px;padding:0 8px;border:1px solid var(--line);border-radius:7px;background:white;color:var(--ink);font-size:11px}.gcp-palette-grid{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:7px}.gcp-chip{height:25px;min-width:0;border:1px solid #0002;border-radius:7px;background:var(--chip);cursor:pointer}.gcp-chip[aria-pressed=true],.gcp-chip:focus-visible{outline:2px solid var(--accent);outline-offset:2px}.gcp-actions{justify-content:flex-end;margin-top:12px}.gcp-btn{height:34px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--ink);font-size:11px;font-weight:700;cursor:pointer}.gcp-primary{border-color:var(--accent);background:var(--accent);color:white}',
    '@media(max-width:360px){.gana-color-picker{padding:12px}.gcp-main{grid-template-columns:108px minmax(0,1fr);gap:10px}.gcp-wheel{width:108px;height:108px}.gcp-sv{height:108px}.gcp-fields{gap:5px}.gcp-field input{padding:0 4px;font-size:11px}.gcp-palette-grid{grid-template-columns:repeat(6,minmax(0,1fr))}}'
  ].join('\n');

  function injectStyles(doc) {
    if (doc.getElementById('gana-advanced-color-picker-css')) return;
    var style = doc.createElement('style'); style.id = 'gana-advanced-color-picker-css'; style.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(style);
  }
  function ColorPicker(container, options) {
    options = options || {};
    if (!container || typeof container.appendChild !== 'function') throw new TypeError('A colour picker container is required.');
    this.container = container; this.options = options;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : function () {};
    this.onCommit = typeof options.onCommit === 'function' ? options.onCommit : function () {};
    this.onCancel = typeof options.onCancel === 'function' ? options.onCancel : function () {};
    this.palettes = options.paletteSource || (typeof globalThis !== 'undefined' ? globalThis.GanaColorPalettes : null);
    var initial = normalizeHex(options.value || DEFAULT_COLOR) || DEFAULT_COLOR;
    var rgb = hexToRgb(initial); this.hex = initial; this.initialHex = initial; this.hsv = rgbToHsv(rgb.r, rgb.g, rgb.b);
    this.listeners = []; this.mount();
  }
  ColorPicker.prototype.on = function (node, type, fn) {
    node.addEventListener(type, fn); this.listeners.push(function () { node.removeEventListener(type, fn); });
  };
  ColorPicker.prototype.mount = function () {
    var doc = this.container.ownerDocument || document; injectStyles(doc);
    this.container.innerHTML = [
      '<section class="gana-color-picker" aria-label="Advanced colour picker">',
      '<div class="gcp-head"><strong class="gcp-title">', String(this.options.title || 'Custom colour').replace(/[&<>"']/g, ''), '</strong><div class="gcp-current"><span class="gcp-label">Selected</span> <span class="gcp-swatch" data-role="swatch"></span></div></div>',
      '<div class="gcp-main"><div class="gcp-wheel"><div class="gcp-ring"></div><div class="gcp-wheel-hit" data-role="wheel" role="slider" tabindex="0" aria-label="Hue" aria-valuemin="0" aria-valuemax="360"></div><span class="gcp-wheel-knob" data-role="wheel-knob"></span></div>',
      '<div class="gcp-sv" data-role="sv" role="slider" tabindex="0" aria-label="Saturation and brightness"><span class="gcp-sv-knob" data-role="sv-knob"></span></div></div>',
      '<div class="gcp-hue-row"><span class="gcp-label">HUE</span><input class="gcp-hue" data-role="hue" type="range" min="0" max="360" step="1" aria-label="Hue"><output class="gcp-label" data-role="hue-value"></output></div>',
      '<div class="gcp-fields">',
      '<div class="gcp-field"><label>HEX</label><input data-role="hex" type="text" maxlength="7" spellcheck="false" aria-label="Hex colour"></div>',
      '<div class="gcp-field"><label>R</label><input data-role="red" type="number" min="0" max="255" step="1" aria-label="Red channel"></div>',
      '<div class="gcp-field"><label>G</label><input data-role="green" type="number" min="0" max="255" step="1" aria-label="Green channel"></div>',
      '<div class="gcp-field"><label>B</label><input data-role="blue" type="number" min="0" max="255" step="1" aria-label="Blue channel"></div></div>',
      '<div class="gcp-error" data-role="error" aria-live="polite"></div>',
      '<div class="gcp-top"><label>Gana palettes</label><select class="gcp-family" data-role="family"><option value="All">All families</option></select></div>',
      '<div class="gcp-palette-grid" data-role="palettes" aria-label="Preset colour palettes"></div>',
      '<div class="gcp-actions"><button type="button" class="gcp-btn" data-role="cancel">Cancel</button><button type="button" class="gcp-btn gcp-primary" data-role="apply">Apply colour</button></div></section>'
    ].join('');
    this.root = this.container.querySelector('.gana-color-picker');
    this.populateFamilies(); this.bind(); this.renderPalettes(); this.sync();
    return this;
  };
  ColorPicker.prototype.find = function (role) { return this.root.querySelector('[data-role="' + role + '"]'); };
  ColorPicker.prototype.populateFamilies = function () {
    var select = this.find('family'), families = this.palettes && Array.isArray(this.palettes.families) ? this.palettes.families : [];
    families.forEach(function (family) { var o = select.ownerDocument.createElement('option'); o.value = family; o.textContent = family; select.appendChild(o); });
    if (!families.length) select.parentNode.hidden = true;
  };
  ColorPicker.prototype.bind = function () {
    var self = this, wheel = this.find('wheel'), sv = this.find('sv');
    this.on(wheel, 'pointerdown', function (e) { self.pickHue(e); });
    this.on(wheel, 'pointermove', function (e) { if (e.buttons || e.pointerType === 'touch') self.pickHue(e); });
    this.on(wheel, 'keydown', function (e) { var d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (!d) return; e.preventDefault(); self.hsv.h = (self.hsv.h + d + 360) % 360; self.update(true); });
    this.on(sv, 'pointerdown', function (e) { self.pickSV(e); });
    this.on(sv, 'pointermove', function (e) { if (e.buttons || e.pointerType === 'touch') self.pickSV(e); });
    this.on(sv, 'keydown', function (e) { var n = e.shiftKey ? .05 : .01; if (e.key === 'ArrowLeft') self.hsv.s -= n; else if (e.key === 'ArrowRight') self.hsv.s += n; else if (e.key === 'ArrowUp') self.hsv.v += n; else if (e.key === 'ArrowDown') self.hsv.v -= n; else return; e.preventDefault(); self.hsv.s = clamp(self.hsv.s, 0, 1); self.hsv.v = clamp(self.hsv.v, 0, 1); self.update(true); });
    this.on(this.find('hue'), 'input', function (e) { self.hsv.h = Number(e.target.value); self.update(true); });
    this.on(this.find('hex'), 'change', function (e) { self.setHexInput(e.target); });
    ['red', 'green', 'blue'].forEach(function (role) { self.on(self.find(role), 'change', function () { self.setRgbInputs(); }); });
    this.on(this.find('family'), 'change', function () { self.renderPalettes(); });
    this.on(this.find('palettes'), 'click', function (e) { var button = e.target.closest('[data-palette-id]'); if (!button) return; var p = self.palettes.getById(button.dataset.paletteId); if (p && normalizeHex(p.mainStart)) self.setValue(p.mainStart, { emit: true }); });
    this.on(this.find('apply'), 'click', function () { self.commit(); });
    this.on(this.find('cancel'), 'click', function () { self.setValue(self.initialHex, { emit: true }); self.onCancel(self.initialHex); });
  };
  ColorPicker.prototype.pickHue = function (e) {
    var r = e.currentTarget.getBoundingClientRect(); if (!r.width || !r.height) return;
    var x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
    this.hsv.h = (Math.atan2(y, x) * 180 / Math.PI + 90 + 360) % 360; this.update(true);
  };
  ColorPicker.prototype.pickSV = function (e) {
    var r = e.currentTarget.getBoundingClientRect(); if (!r.width || !r.height) return;
    this.hsv.s = clamp((e.clientX - r.left) / r.width, 0, 1);
    this.hsv.v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1); this.update(true);
  };
  ColorPicker.prototype.setHexInput = function (input) {
    var hex = normalizeHex(input.value); if (!hex) { input.setAttribute('aria-invalid', 'true'); this.find('error').textContent = 'Enter a valid HEX colour, e.g. #F97316.'; return false; }
    input.removeAttribute('aria-invalid'); this.setValue(hex, { emit: true, commit: true }); return true;
  };
  ColorPicker.prototype.setRgbInputs = function () {
    var fields = ['red', 'green', 'blue'].map(this.find.bind(this));
    var values = fields.map(function (f) { return Number(f.value); });
    if (values.some(function (v, i) { return fields[i].value.trim() === '' || !Number.isInteger(v) || v < 0 || v > 255; })) {
      fields.forEach(function (f) { f.setAttribute('aria-invalid', 'true'); }); this.find('error').textContent = 'RGB values must be whole numbers from 0 to 255.'; return false;
    }
    fields.forEach(function (f) { f.removeAttribute('aria-invalid'); }); this.setValue(rgbToHex.apply(null, values), { emit: true, commit: true }); return true;
  };
  ColorPicker.prototype.renderPalettes = function () {
    var grid = this.find('palettes'); grid.replaceChildren();
    if (!this.palettes || typeof this.palettes.getByFamily !== 'function') return;
    var family = this.find('family').value || 'All';
    var list = this.palettes.getByFamily(family).slice(0, Number(this.options.maxPaletteSwatches) || 32);
    list.forEach(function (p) {
      var color = normalizeHex(p.mainStart); if (!color) return;
      var b = grid.ownerDocument.createElement('button'); b.type = 'button'; b.className = 'gcp-chip'; b.dataset.paletteId = p.id; b.dataset.paletteColor = color; b.style.setProperty('--chip', color);
      b.title = p.name + ' (' + color + ')'; b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', 'false'); grid.appendChild(b);
    });
    this.syncPaletteSelection();
  };
  ColorPicker.prototype.syncPaletteSelection = function () {
    var hex = this.hex;
    this.root.querySelectorAll('[data-palette-id]').forEach(function (chip) { chip.setAttribute('aria-pressed', String(chip.dataset.paletteColor === hex)); });
  };
  ColorPicker.prototype.sync = function () {
    if (!this.root) return;
    var rgb = hexToRgb(this.hex), set = this.find.bind(this);
    set('swatch').style.backgroundColor = this.hex;
    set('hex').value = this.hex; set('red').value = rgb.r; set('green').value = rgb.g; set('blue').value = rgb.b;
    set('hue').value = Math.round(this.hsv.h); set('hue-value').textContent = Math.round(this.hsv.h) + '°';
    set('sv').style.backgroundColor = 'hsl(' + this.hsv.h + ' 100% 50%)';
    set('sv-knob').style.left = (this.hsv.s * 100) + '%'; set('sv-knob').style.top = ((1 - this.hsv.v) * 100) + '%';
    var angle = (this.hsv.h - 90) * Math.PI / 180, radius = 43.5;
    set('wheel-knob').style.left = 'calc(50% + ' + Math.cos(angle) * radius + 'px)'; set('wheel-knob').style.top = 'calc(50% + ' + Math.sin(angle) * radius + 'px)';
    set('wheel').setAttribute('aria-valuenow', String(Math.round(this.hsv.h)));
    set('sv').setAttribute('aria-valuetext', 'Saturation ' + Math.round(this.hsv.s * 100) + ' percent, brightness ' + Math.round(this.hsv.v * 100) + ' percent');
    set('error').textContent = ''; this.syncPaletteSelection();
  };
  ColorPicker.prototype.emit = function (callback) {
    var detail = { hex: this.hex, rgb: hexToRgb(this.hex), hsv: Object.assign({}, this.hsv) };
    try { callback(detail); } catch (error) { console.error('[GanaAdvancedColorPicker] callback failed:', error); }
  };
  ColorPicker.prototype.update = function (emit) { this.hex = hsvToHex(this.hsv); this.sync(); if (emit) this.emit(this.onChange); };
  ColorPicker.prototype.setValue = function (value, config) {
    config = config || {}; var hex = normalizeHex(value); if (!hex) return false;
    var rgb = hexToRgb(hex); this.hex = hex; this.hsv = rgbToHsv(rgb.r, rgb.g, rgb.b); this.sync();
    if (config.emit) this.emit(this.onChange); if (config.commit) this.commit(); return true;
  };
  ColorPicker.prototype.getValue = function () { return this.hex; };
  ColorPicker.prototype.commit = function () { this.initialHex = this.hex; this.emit(this.onCommit); };
  ColorPicker.prototype.destroy = function () {
    this.listeners.splice(0).forEach(function (remove) { remove(); });
    if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
    this.root = null;
  };

  return { DEFAULT_COLOR: DEFAULT_COLOR, normalizeHex: normalizeHex, hexToRgb: hexToRgb, rgbToHex: rgbToHex, rgbToHsv: rgbToHsv, hsvToRgb: hsvToRgb, hsvToHex: hsvToHex, GanaAdvancedColorPicker: ColorPicker, create: function (container, options) { return new ColorPicker(container, options); } };
});
