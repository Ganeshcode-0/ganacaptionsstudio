/**
 * Gana Captions Studio — Canonical v3.0.0 Template Engine
 * Single source of truth for preview, export, thumbnails, Indic/Telugu-safe typography,
 * deterministic multi-FPS timing, 4-ratio safe-zone rendering, and multi-layer compositing.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.GanaCanonicalTemplateEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  const SCHEMA_VERSION = '3.0.0';
  const INDIC_RE = /[\u0900-\u0D7F]/;
  const TELUGU_RE = /[\u0C00-\u0C7F]/;
  const HEX_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

  const INDIC_FALLBACK_STACK = "'Noto Sans Telugu', 'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Kannada', 'Noto Sans Malayalam', system-ui, sans-serif";

  const SUPPORTED_ASPECT_RATIOS = {
    '9:16': { width: 1080, height: 1920, safeZone: { top: 0.14, bottom: 0.22, left: 0.10, right: 0.14 } },
    '16:9': { width: 1920, height: 1080, safeZone: { top: 0.08, bottom: 0.10, left: 0.08, right: 0.08 } },
    '1:1':  { width: 1080, height: 1080, safeZone: { top: 0.10, bottom: 0.12, left: 0.09, right: 0.09 } },
    '4:5':  { width: 1080, height: 1350, safeZone: { top: 0.11, bottom: 0.15, left: 0.09, right: 0.10 } }
  };

  const SUPPORTED_FPS = [24, 25, 30, 50, 60];
  const MOTION_PRESETS = ['focus', 'pullback', 'pop', 'drop', 'typewriter', 'slide', 'slam', 'fade', 'none'];
  const LAYOUT_MODES = ['stack', 'inline', 'diagonal', 'editorial3d', 'pill', 'slam2beat'];

  const LIMITS = {
    x: [5, 95],
    y: [10, 90],
    scale: [0.4, 2.2],
    maxWidthPct: [40, 96],
    lineGapEm: [-0.65, 1.2],
    fontSize: [10, 96],
    letterSpacing: [-0.08, 0.25],
    offsetXEm: [-4.5, 4.5],
    offsetYEm: [-2.0, 2.0],
    glowBlur: [0, 48],
    shadowBlur: [0, 48],
    shadowOffsetY: [-24, 32],
    pillOpacity: [0, 1],
    pillRadius: [0, 40],
    pillPadX: [0, 40],
    pillPadY: [0, 30],
    duration: [0.5, 8.0],
    stagger: [0, 1.0],
    blurAmount: [0, 28],
    cameraZ: [0, 380]
  };

  const segmenter = (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function')
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

  function splitGraphemes(text) {
    if (!text) return [];
    const s = String(text);
    if (segmenter) {
      const out = [];
      for (const part of segmenter.segment(s)) out.push(part.segment);
      return out;
    }
    return Array.from(s);
  }

  function containsIndic(text) { return INDIC_RE.test(String(text || '')); }
  function containsTelugu(text) { return TELUGU_RE.test(String(text || '')); }
  function clamp(val, lo, hi) {
    const n = Number(val);
    if (!Number.isFinite(n)) return lo;
    return Math.min(hi, Math.max(lo, n));
  }
  function deepClone(obj) { return JSON.parse(JSON.stringify(obj)); }

  function validateColor(val, fallback, warnings, fieldName) {
    if (typeof val === 'string' && HEX_RE.test(val.trim())) return val.trim();
    if (val !== undefined && warnings) warnings.push(`${fieldName}: invalid color "${val}", fallback to ${fallback}`);
    return fallback;
  }

  function hexToRgba(hex, alpha) {
    const h = String(hex || '#000000').replace('#', '');
    let r = 0, g = 0, b = 0;
    if (h.length === 3) {
      r = parseInt(h[0] + h[0], 16);
      g = parseInt(h[1] + h[1], 16);
      b = parseInt(h[2] + h[2], 16);
    } else if (h.length >= 6) {
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
    }
    return `rgba(${r},${g},${b},${clamp(alpha, 0, 1)})`;
  }

  function makeTier(overrides) {
    return Object.assign({
      font: 'Poppins',
      weight: 700,
      italic: false,
      uppercase: false,
      lowercase: false,
      size: 24,
      color: '#FFFFFF',
      letterSpacing: 0,
      offsetXEm: 0,
      offsetYEm: 0,
      glowEnabled: false,
      glowColor: '#FFFFFF',
      glowBlur: 14,
      gradientEnabled: false,
      grad1: '#FEF08A',
      grad2: '#F59E0B',
      grad3: '#EA580C',
      accentDot: false,
      accentDotColor: '#FF6B1A',
      sparkles: false,
      enterDir: 'none'
    }, overrides || {});
  }

  // BEGIN GENERATED CATALOG FROM assets/templates/gana-v3-canonical-templates.json
  const STARTING_TEMPLATES = [
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "sapphire_script_glow",
      "name": "Sapphire Script Glow",
      "category": "Calligraphy & Glow",
      "description": "Montserrat Bold white lead-in, overlapped Great Vibes indigo glow script, right-tucked white script + sparkles.",
      "tags": [
        "script",
        "sapphire",
        "glow",
        "sparkles",
        "clip1"
      ],
      "sampleText": "inside of\nPremiere\nPro",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.24
      },
      "tier1": {
        "font": "Montserrat",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 23,
        "color": "#F5F7FA",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#FFFFFF",
        "glowBlur": 8,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Great Vibes",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 46,
        "color": "#4B6BFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": -0.18,
        "glowEnabled": true,
        "glowColor": "#3B5BFF",
        "glowBlur": 24,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": true,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Great Vibes",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 27,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 1.75,
        "offsetYEm": -0.26,
        "glowEnabled": true,
        "glowColor": "#8FB0FF",
        "glowBlur": 12,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 2.8,
        "stagger": 0.16,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "molten_gold_sparkle",
      "name": "Molten Gold Sparkle",
      "category": "Calligraphy & Glow",
      "description": "Inter Bold white top/bottom with Great Vibes 3-stop molten gold gradient script + amber bloom & sparkles.",
      "tags": [
        "gold",
        "script",
        "sparkles",
        "gradient",
        "clip2"
      ],
      "sampleText": "The Audio\nMuffle\neffect",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.18
      },
      "tier1": {
        "font": "Inter",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 25,
        "color": "#FFFFFF",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Great Vibes",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 48,
        "color": "#F59E0B",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": -0.1,
        "glowEnabled": true,
        "glowColor": "#F59E0B",
        "glowBlur": 22,
        "gradientEnabled": true,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": true,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Inter",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 17,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 1.35,
        "offsetYEm": -0.24,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 3,
        "stagger": 0.16,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "flame_dot_creator",
      "name": "Flame Dot Creator",
      "category": "Creator",
      "description": "Poppins ExtraBold tight stack with signature flame-orange period and Dancing Script cursive sweep.",
      "tags": [
        "creator",
        "flame",
        "orange",
        "script",
        "clip3"
      ],
      "sampleText": "here's how\nyou can\nCreate",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.14
      },
      "tier1": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 19,
        "color": "#FFFFFF",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 27,
        "color": "#FFFFFF",
        "letterSpacing": -0.03,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": true,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Dancing Script",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 34,
        "color": "#FF6B1A",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": -0.16,
        "glowEnabled": true,
        "glowColor": "#FF6B1A",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 14,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "pop",
        "duration": 2.7,
        "stagger": 0.14,
        "blurAmount": 6,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clean_word_drop",
      "name": "Clean Word Drop",
      "category": "Impact",
      "description": "Pure minimal Poppins ExtraBold tight white stack with crisp drop shadow and 2-beat rapid word drop.",
      "tags": [
        "minimal",
        "impact",
        "clean",
        "drop",
        "clip4"
      ],
      "sampleText": "I wouldn't\neven",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 62,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.08
      },
      "tier1": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 28,
        "color": "#FFFFFF",
        "letterSpacing": -0.03,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 28,
        "color": "#FFFFFF",
        "letterSpacing": -0.03,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 26,
        "color": "#FFFFFF",
        "letterSpacing": -0.03,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 16,
        "shadowOffsetY": 5,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "drop",
        "duration": 2.4,
        "stagger": 0.18,
        "blurAmount": 4,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 2,
        "maxLines": 2,
        "maxChars": 22,
        "pauseBreakMs": 280
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clip5a_orange_3d_editorial",
      "name": "Orange 3D Editorial",
      "category": "Editorial",
      "description": "Playfair Display Regular Italic + Montserrat ExtraBold orange/white right-tuck with 3D Z-depth camera pullback.",
      "tags": [
        "editorial",
        "3d",
        "orange",
        "serif",
        "clip5a"
      ],
      "sampleText": "this\n3D text\neffect",
      "layoutMode": "editorial3d",
      "position": {
        "x": 50,
        "y": 56,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.1
      },
      "tier1": {
        "font": "Playfair Display",
        "weight": 400,
        "italic": true,
        "uppercase": false,
        "lowercase": false,
        "size": 33,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": -0.65,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Montserrat",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 28,
        "color": "#FF981A",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#FF981A",
        "glowBlur": 12,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Montserrat",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 26,
        "color": "#FFFFFF",
        "letterSpacing": -0.02,
        "offsetXEm": 0.85,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 14,
        "shadowOffsetY": 5,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "pullback",
        "duration": 3,
        "stagger": 0.14,
        "blurAmount": 8,
        "cameraZ": 240
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clip6a_periwinkle_glow_stack",
      "name": "Periwinkle Glow Stack",
      "category": "Neon Glow",
      "description": "Poppins Bold white lead-in over ExtraBold periwinkle-cobalt neon glow hero.",
      "tags": [
        "neon",
        "blue",
        "periwinkle",
        "glow",
        "clip6a"
      ],
      "sampleText": "all done\nautomatically",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 61,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": -0.06
      },
      "tier1": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 18,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 27,
        "color": "#85A5FF",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#4F6EFF",
        "glowBlur": 22,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 18,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 2.5,
        "stagger": 0.16,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 2,
        "maxLines": 2,
        "maxChars": 22,
        "pauseBreakMs": 280
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clip6b_tri_layer_blue_sandwich",
      "name": "Tri-Layer Blue Sandwich",
      "category": "Neon Glow",
      "description": "3-line Poppins stack sandwiching a large glowing electric blue center hero between crisp white bookends.",
      "tags": [
        "neon",
        "blue",
        "sandwich",
        "stack",
        "clip6b"
      ],
      "sampleText": "zooms\nCaptions\nbackground",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": -0.1
      },
      "tier1": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 18,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Poppins",
        "weight": 800,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 32,
        "color": "#85A5FF",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#4F6EFF",
        "glowBlur": 24,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 16,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "pop",
        "duration": 2.6,
        "stagger": 0.15,
        "blurAmount": 6,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 26,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clip7_condensed_slam_sequence",
      "name": "Condensed Slam Sequence",
      "category": "Impact",
      "description": "2-beat Anton ultra-condensed uppercase slam paired with left/side-tucked Poppins Bold sub-lines.",
      "tags": [
        "impact",
        "anton",
        "slam",
        "condensed",
        "clip7"
      ],
      "sampleText": "STOP / using\nfor / LOGO\ndesign / inspiration",
      "layoutMode": "slam2beat",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": -0.12
      },
      "tier1": {
        "font": "Anton",
        "weight": 400,
        "italic": false,
        "uppercase": true,
        "lowercase": false,
        "size": 44,
        "color": "#FFFFFF",
        "letterSpacing": 0.01,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 20,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": -0.8,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 18,
        "color": "#E2E8F0",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 16,
        "shadowOffsetY": 5,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "slam",
        "duration": 4,
        "stagger": 0.14,
        "blurAmount": 4,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 2,
        "maxLines": 2,
        "maxChars": 22,
        "pauseBreakMs": 260
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clip8_violet_type_script",
      "name": "Violet Type & Script",
      "category": "Calligraphy & Glow",
      "description": "Grapheme-safe electric violet Poppins typewriter overlapped bottom-right by airy white Allura script.",
      "tags": [
        "violet",
        "typewriter",
        "script",
        "allura",
        "clip8"
      ],
      "sampleText": "Premium\nCaptions",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 61,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.26
      },
      "tier1": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 33,
        "color": "#A77BFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#8B5CF6",
        "glowBlur": 22,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Allura",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 34,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 1.15,
        "offsetYEm": -0.18,
        "glowEnabled": true,
        "glowColor": "#FFFFFF",
        "glowBlur": 8,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Poppins",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 18,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "typewriter",
        "duration": 2.6,
        "stagger": 0.25,
        "blurAmount": 6,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 2,
        "maxLines": 2,
        "maxChars": 22,
        "pauseBreakMs": 280
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "ac_beast_vermilion_red",
      "name": "Beast Vermilion Red",
      "category": "Calligraphy & Glow",
      "description": "3-tier diagonal build: Inter Tight top-left & bottom-right framing a 2x Dancing Script vermilion red glow hero.",
      "tags": [
        "vermilion",
        "red",
        "diagonal",
        "script",
        "autocap"
      ],
      "sampleText": "stop scrolling\nBeast\nright now",
      "layoutMode": "diagonal",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": -0.18
      },
      "tier1": {
        "font": "Inter Tight",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 16,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": -2.1,
        "offsetYEm": 0.12,
        "glowEnabled": true,
        "glowColor": "#FFFFFF",
        "glowBlur": 8,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Dancing Script",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 44,
        "color": "#EA4E33",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#EA4E33",
        "glowBlur": 22,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Inter Tight",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 16,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 1.8,
        "offsetYEm": -0.14,
        "glowEnabled": true,
        "glowColor": "#FFFFFF",
        "glowBlur": 8,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 2.6,
        "stagger": 0.15,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "ac_purple_glow",
      "name": "Purple Glow",
      "category": "Neon Glow",
      "description": "Clean small Inter white bookends around an uppercase Bowlby One SC heavy electric purple neon hero.",
      "tags": [
        "purple",
        "neon",
        "glow",
        "bowlby",
        "autocap"
      ],
      "sampleText": "make every\nPURPLE GLOW\nstand out",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": -0.06
      },
      "tier1": {
        "font": "Inter",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 14,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Bowlby One SC",
        "weight": 400,
        "italic": false,
        "uppercase": true,
        "lowercase": false,
        "size": 25,
        "color": "#BB00FF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#BB00FF",
        "glowBlur": 26,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Inter",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 14,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "pop",
        "duration": 2.5,
        "stagger": 0.14,
        "blurAmount": 6,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "ac_yellow_glow_bg",
      "name": "Yellow Glow BG",
      "category": "Neon Glow",
      "description": "Cookie cursive white + neon yellow active word glow inside a soft dark translucent pill (exact GanaYellowGlow).",
      "tags": [
        "yellow",
        "cookie",
        "pill",
        "glow",
        "telugu",
        "autocap"
      ],
      "sampleText": "every word Matters",
      "layoutMode": "pill",
      "position": {
        "x": 50,
        "y": 58,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": 0.12
      },
      "tier1": {
        "font": "Cookie",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 32,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Cookie",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 34,
        "color": "#FBFF00",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#FBFF00",
        "glowBlur": 18,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Cookie",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 32,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 10,
        "shadowOffsetY": 3,
        "pillEnabled": true,
        "pillColor": "#000000",
        "pillOpacity": 0.58,
        "pillRadius": 12,
        "pillPadX": 16,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 2.5,
        "stagger": 0.18,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 2,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "ac_auto_cap_2_red",
      "name": "Auto Cap 2 Red",
      "category": "Editorial",
      "description": "Inline lowercase Inter Tight Bold white paired with crimson red Playfair Display Bold Italic emphasis.",
      "tags": [
        "red",
        "editorial",
        "inline",
        "serif",
        "autocap"
      ],
      "sampleText": "this is\ntrending\ntoday",
      "layoutMode": "inline",
      "position": {
        "x": 50,
        "y": 61,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": 0.08
      },
      "tier1": {
        "font": "Inter Tight",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": true,
        "size": 25,
        "color": "#FFFFFF",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Playfair Display",
        "weight": 700,
        "italic": true,
        "uppercase": false,
        "lowercase": true,
        "size": 28,
        "color": "#FA232D",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#FA232D",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Inter Tight",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": true,
        "size": 25,
        "color": "#FFFFFF",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 2.4,
        "stagger": 0.16,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 2,
        "maxChars": 28,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "ac_blockbuster",
      "name": "Blockbuster",
      "category": "Impact",
      "description": "Montserrat Black uppercase crimson red slide-up hero overlapped by slide-left white Alex Brush script.",
      "tags": [
        "blockbuster",
        "red",
        "cinema",
        "impact",
        "autocap"
      ],
      "sampleText": "BLOCKBUSTER\ncinema",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 88,
        "lineGapEm": -0.28
      },
      "tier1": {
        "font": "Montserrat",
        "weight": 900,
        "italic": false,
        "uppercase": true,
        "lowercase": false,
        "size": 27,
        "color": "#D72828",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#9D0C0C",
        "glowBlur": 22,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "up"
      },
      "tier2": {
        "font": "Alex Brush",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 30,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0.35,
        "offsetYEm": -0.1,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "left"
      },
      "tier3": {
        "font": "Montserrat",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 18,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "up"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 14,
        "shadowOffsetY": 5,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "slide",
        "duration": 2.5,
        "stagger": 0.18,
        "blurAmount": 4,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 2,
        "maxLines": 2,
        "maxChars": 22,
        "pauseBreakMs": 280
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "ac_rose_love",
      "name": "Rose Love",
      "category": "Calligraphy & Glow",
      "description": "Great Vibes hot rose pink glow → Caveat white slide-left → DM Serif Display gold slide-right 3-tier build.",
      "tags": [
        "rose",
        "pink",
        "gold",
        "script",
        "autocap"
      ],
      "sampleText": "Rose\nfalls in\nLOVE",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.18
      },
      "tier1": {
        "font": "Great Vibes",
        "weight": 400,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 38,
        "color": "#FF0095",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#FF0095",
        "glowBlur": 22,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "focus"
      },
      "tier2": {
        "font": "Caveat",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": true,
        "size": 24,
        "color": "#FFFFFF",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": -0.06,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "left"
      },
      "tier3": {
        "font": "DM Serif Display",
        "weight": 400,
        "italic": false,
        "uppercase": true,
        "lowercase": false,
        "size": 28,
        "color": "#FFCD61",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#FFCD61",
        "glowBlur": 12,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "right"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "slide",
        "duration": 2.6,
        "stagger": 0.16,
        "blurAmount": 8,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 26,
        "pauseBreakMs": 300
      }
    },
    {
      "schemaVersion": "3.0.0",
      "version": "3.0.0",
      "id": "clip9_emerald_serif_editorial",
      "name": "Emerald Serif Editorial",
      "category": "Editorial",
      "description": "Inter Bold crisp white + Playfair Display Bold Italic emerald accent + Inter Italic Tenglish flow (no background).",
      "tags": [
        "emerald",
        "editorial",
        "tenglish",
        "serif",
        "clip9"
      ],
      "sampleText": "ai\nmodels\nemunnayo",
      "layoutMode": "stack",
      "position": {
        "x": 50,
        "y": 60,
        "scale": 1,
        "maxWidthPct": 86,
        "lineGapEm": -0.02
      },
      "tier1": {
        "font": "Inter",
        "weight": 700,
        "italic": false,
        "uppercase": false,
        "lowercase": false,
        "size": 27,
        "color": "#F5F7FA",
        "letterSpacing": -0.02,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier2": {
        "font": "Playfair Display",
        "weight": 700,
        "italic": true,
        "uppercase": false,
        "lowercase": false,
        "size": 30,
        "color": "#10B981",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": true,
        "glowColor": "#10B981",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "tier3": {
        "font": "Inter",
        "weight": 400,
        "italic": true,
        "uppercase": false,
        "lowercase": false,
        "size": 23,
        "color": "#F5F7FA",
        "letterSpacing": 0,
        "offsetXEm": 0,
        "offsetYEm": 0,
        "glowEnabled": false,
        "glowColor": "#FFFFFF",
        "glowBlur": 14,
        "gradientEnabled": false,
        "grad1": "#FEF08A",
        "grad2": "#F59E0B",
        "grad3": "#EA580C",
        "accentDot": false,
        "accentDotColor": "#FF6B1A",
        "sparkles": false,
        "enterDir": "none"
      },
      "effects": {
        "shadowEnabled": true,
        "shadowColor": "#000000",
        "shadowBlur": 12,
        "shadowOffsetY": 4,
        "pillEnabled": false,
        "pillColor": "#000000",
        "pillOpacity": 0.55,
        "pillRadius": 10,
        "pillPadX": 14,
        "pillPadY": 8
      },
      "motion": {
        "preset": "focus",
        "duration": 2.7,
        "stagger": 0.16,
        "blurAmount": 10,
        "cameraZ": 0
      },
      "timing": {
        "mode": "auto",
        "fabricateWordTimings": false
      },
      "cueBudget": {
        "maxWords": 3,
        "maxLines": 3,
        "maxChars": 26,
        "pauseBreakMs": 300
      }
    }
  ];
  // END GENERATED CATALOG

  const TEMPLATE_MAP = {};
  STARTING_TEMPLATES.forEach(t => { TEMPLATE_MAP[t.id] = t; });

  function normalizeTier(raw, def, label, warnings) {
    const r = (raw && typeof raw === 'object') ? raw : {};
    return {
      font: typeof r.font === 'string' && r.font.trim() ? r.font.trim() : def.font,
      weight: [300, 400, 500, 600, 700, 800, 900].includes(Number(r.weight)) ? Number(r.weight) : def.weight,
      italic: typeof r.italic === 'boolean' ? r.italic : def.italic,
      uppercase: typeof r.uppercase === 'boolean' ? r.uppercase : def.uppercase,
      lowercase: typeof r.lowercase === 'boolean' ? r.lowercase : def.lowercase,
      size: clamp(r.size !== undefined ? r.size : def.size, LIMITS.fontSize[0], LIMITS.fontSize[1]),
      color: validateColor(r.color, def.color, warnings, `${label}.color`),
      letterSpacing: clamp(r.letterSpacing !== undefined ? r.letterSpacing : def.letterSpacing, LIMITS.letterSpacing[0], LIMITS.letterSpacing[1]),
      offsetXEm: clamp(r.offsetXEm !== undefined ? r.offsetXEm : def.offsetXEm, LIMITS.offsetXEm[0], LIMITS.offsetXEm[1]),
      offsetYEm: clamp(r.offsetYEm !== undefined ? r.offsetYEm : def.offsetYEm, LIMITS.offsetYEm[0], LIMITS.offsetYEm[1]),
      glowEnabled: typeof r.glowEnabled === 'boolean' ? r.glowEnabled : def.glowEnabled,
      glowColor: validateColor(r.glowColor, def.glowColor, warnings, `${label}.glowColor`),
      glowBlur: clamp(r.glowBlur !== undefined ? r.glowBlur : def.glowBlur, LIMITS.glowBlur[0], LIMITS.glowBlur[1]),
      gradientEnabled: typeof r.gradientEnabled === 'boolean' ? r.gradientEnabled : def.gradientEnabled,
      grad1: validateColor(r.grad1, def.grad1, warnings, `${label}.grad1`),
      grad2: validateColor(r.grad2, def.grad2, warnings, `${label}.grad2`),
      grad3: validateColor(r.grad3, def.grad3, warnings, `${label}.grad3`),
      accentDot: typeof r.accentDot === 'boolean' ? r.accentDot : def.accentDot,
      accentDotColor: validateColor(r.accentDotColor, def.accentDotColor, warnings, `${label}.accentDotColor`),
      sparkles: typeof r.sparkles === 'boolean' ? r.sparkles : def.sparkles,
      enterDir: ['none', 'up', 'left', 'right', 'focus'].includes(r.enterDir) ? r.enterDir : def.enterDir
    };
  }

  function normalizeTemplateConfig(input, fallbackId) {
    const warnings = [];
    const raw = (input && typeof input === 'object') ? input : {};
    const baseId = TEMPLATE_MAP[raw.baseTemplateId]
      ? raw.baseTemplateId
      : (TEMPLATE_MAP[raw.id] ? raw.id : (TEMPLATE_MAP[fallbackId] ? fallbackId : STARTING_TEMPLATES[0].id));
    const def = TEMPLATE_MAP[baseId];

    if (raw.schemaVersion && raw.schemaVersion !== SCHEMA_VERSION) {
      warnings.push(`schemaVersion "${raw.schemaVersion}" migrated to ${SCHEMA_VERSION}`);
    }

    const pos = (raw.position && typeof raw.position === 'object') ? raw.position : {};
    const fx = (raw.effects && typeof raw.effects === 'object') ? raw.effects : {};
    const mot = (raw.motion && typeof raw.motion === 'object') ? raw.motion : {};
    const tim = (raw.timing && typeof raw.timing === 'object') ? raw.timing : {};

    const cfg = {
      schemaVersion: SCHEMA_VERSION,
      version: typeof raw.version === 'string' ? raw.version : def.version,
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : def.id,
      baseTemplateId: baseId,
      name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : def.name,
      category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim() : def.category,
      description: typeof raw.description === 'string' ? raw.description : def.description,
      tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 10) : def.tags.slice(),
      sampleText: typeof raw.sampleText === 'string' ? raw.sampleText : def.sampleText,
      layoutMode: LAYOUT_MODES.includes(raw.layoutMode) ? raw.layoutMode : def.layoutMode,
      position: {
        x: clamp(pos.x !== undefined ? pos.x : def.position.x, LIMITS.x[0], LIMITS.x[1]),
        y: clamp(pos.y !== undefined ? pos.y : def.position.y, LIMITS.y[0], LIMITS.y[1]),
        scale: clamp(pos.scale !== undefined ? pos.scale : def.position.scale, LIMITS.scale[0], LIMITS.scale[1]),
        maxWidthPct: clamp(pos.maxWidthPct !== undefined ? pos.maxWidthPct : def.position.maxWidthPct, LIMITS.maxWidthPct[0], LIMITS.maxWidthPct[1]),
        lineGapEm: clamp(pos.lineGapEm !== undefined ? pos.lineGapEm : def.position.lineGapEm, LIMITS.lineGapEm[0], LIMITS.lineGapEm[1])
      },
      tier1: normalizeTier(raw.tier1, def.tier1, 'tier1', warnings),
      tier2: normalizeTier(raw.tier2, def.tier2, 'tier2', warnings),
      tier3: normalizeTier(raw.tier3, def.tier3, 'tier3', warnings),
      effects: {
        shadowEnabled: typeof fx.shadowEnabled === 'boolean' ? fx.shadowEnabled : def.effects.shadowEnabled,
        shadowColor: validateColor(fx.shadowColor, def.effects.shadowColor, warnings, 'effects.shadowColor'),
        shadowBlur: clamp(fx.shadowBlur !== undefined ? fx.shadowBlur : def.effects.shadowBlur, LIMITS.shadowBlur[0], LIMITS.shadowBlur[1]),
        shadowOffsetY: clamp(fx.shadowOffsetY !== undefined ? fx.shadowOffsetY : def.effects.shadowOffsetY, LIMITS.shadowOffsetY[0], LIMITS.shadowOffsetY[1]),
        pillEnabled: typeof fx.pillEnabled === 'boolean' ? fx.pillEnabled : def.effects.pillEnabled,
        pillColor: validateColor(fx.pillColor, def.effects.pillColor, warnings, 'effects.pillColor'),
        pillOpacity: clamp(fx.pillOpacity !== undefined ? fx.pillOpacity : def.effects.pillOpacity, LIMITS.pillOpacity[0], LIMITS.pillOpacity[1]),
        pillRadius: clamp(fx.pillRadius !== undefined ? fx.pillRadius : def.effects.pillRadius, LIMITS.pillRadius[0], LIMITS.pillRadius[1]),
        pillPadX: clamp(fx.pillPadX !== undefined ? fx.pillPadX : def.effects.pillPadX, LIMITS.pillPadX[0], LIMITS.pillPadX[1]),
        pillPadY: clamp(fx.pillPadY !== undefined ? fx.pillPadY : def.effects.pillPadY, LIMITS.pillPadY[0], LIMITS.pillPadY[1])
      },
      motion: {
        preset: MOTION_PRESETS.includes(mot.preset) ? mot.preset : def.motion.preset,
        duration: clamp(mot.duration !== undefined ? mot.duration : def.motion.duration, LIMITS.duration[0], LIMITS.duration[1]),
        stagger: clamp(mot.stagger !== undefined ? mot.stagger : def.motion.stagger, LIMITS.stagger[0], LIMITS.stagger[1]),
        blurAmount: clamp(mot.blurAmount !== undefined ? mot.blurAmount : def.motion.blurAmount, LIMITS.blurAmount[0], LIMITS.blurAmount[1]),
        cameraZ: clamp(mot.cameraZ !== undefined ? mot.cameraZ : def.motion.cameraZ, LIMITS.cameraZ[0], LIMITS.cameraZ[1])
      },
      timing: {
        mode: ['auto', 'word', 'sentence_fallback'].includes(tim.mode) ? tim.mode : 'auto',
        fabricateWordTimings: false
      },
      cueBudget: getTemplateCueBudget({ id: baseId, cueBudget: raw.cueBudget || def.cueBudget })
    };
    return { config: cfg, warnings };
  }

  // ==================== DETERMINISTIC TIMING & SAFE-ZONE ENGINE ====================
  function easeOutCubic(x) { const t = clamp(x, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function easeOutBack(x) {
    const t = clamp(x, 0, 1);
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function hasFiniteTimingValue(value) {
    return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
  }

  function readCaptionEdgeSeconds(caption, edge) {
    const msKey = edge + 'Ms';
    if (hasFiniteTimingValue(caption && caption[msKey])) return Number(caption[msKey]) / 1000;
    return hasFiniteTimingValue(caption && caption[edge]) ? Number(caption[edge]) : NaN;
  }

  function readWordEdgeSeconds(word, edge) {
    const msKey = edge + 'Ms';
    if (hasFiniteTimingValue(word && word[msKey])) return Number(word[msKey]) / 1000;
    return hasFiniteTimingValue(word && word[edge]) ? Number(word[edge]) : NaN;
  }

  function sanitizeCaptionTimestamps(caption) {
    if (!caption || typeof caption !== 'object') return { valid: false, start: 0, end: 0, reason: 'missing_caption' };
    const start = readCaptionEdgeSeconds(caption, 'start');
    const end = readCaptionEdgeSeconds(caption, 'end');
    if (!Number.isFinite(start) || !Number.isFinite(end)) return { valid: false, start: 0, end: 0, reason: 'non_finite_timestamps' };
    if (start < 0 || end <= start) return { valid: false, start: Math.max(0, start), end: Math.max(0, end), reason: 'invalid_range' };
    return { valid: true, start, end, duration: end - start };
  }

  function resolveCaptionTimingState(caption, timeSec, config) {
    const t = Number(timeSec);
    if (!Number.isFinite(t) || t < 0) {
      return { active: false, phase: 'inactive', mode: 'sentence_fallback', activeWordIndex: -1, words: null, elapsed: 0, remaining: 0, entryProgress: 0, exitProgress: 0 };
    }
    const ts = sanitizeCaptionTimestamps(caption);
    if (!ts.valid || t < ts.start || t >= ts.end) {
      return { active: false, phase: 'inactive', mode: 'sentence_fallback', activeWordIndex: -1, words: null, elapsed: 0, remaining: 0, entryProgress: 0, exitProgress: 0 };
    }

    const elapsed = t - ts.start;
    const remaining = ts.end - t;
    const entryDur = Math.min(0.42, ts.duration * 0.4);
    const exitDur = Math.min(0.22, ts.duration * 0.3);
    const entryProgress = entryDur > 0 ? clamp(elapsed / entryDur, 0, 1) : 1;
    const exitProgress = exitDur > 0 ? clamp((exitDur - remaining) / exitDur, 0, 1) : 0;
    const phase = entryProgress < 1 ? 'entry' : (exitProgress > 0 ? 'exit' : 'hold');

    const rawWords = Array.isArray(caption.words) ? caption.words : [];
    const validWords = rawWords.map(w => {
      if (!w || typeof w.text !== 'string' || !w.text.trim()) return null;
      const start = readWordEdgeSeconds(w, 'start');
      const end = readWordEdgeSeconds(w, 'end');
      return Number.isFinite(start) && Number.isFinite(end) && end > start ? { ...w, start, end } : null;
    }).filter(Boolean);
    const forceSentence = config && config.timing && config.timing.mode === 'sentence_fallback';

    if (validWords.length > 0 && !forceSentence) {
      let activeWordIndex = -1;
      for (let i = 0; i < validWords.length; i++) {
        if (t >= Number(validWords[i].start) && t < Number(validWords[i].end)) {
          activeWordIndex = i;
          break;
        }
      }
      return { active: true, phase, mode: 'word', activeWordIndex, words: validWords, elapsed, remaining, entryProgress, exitProgress };
    }

    return { active: true, phase, mode: 'sentence_fallback', activeWordIndex: -1, words: null, elapsed, remaining, entryProgress, exitProgress };
  }

  function resolveActiveCaptionAtTime(captions, timeSec) {
    if (!Array.isArray(captions) || captions.length === 0) return null;
    const t = Number(timeSec);
    if (!Number.isFinite(t) || t < 0) return null;
    let best = null;
    for (let i = 0; i < captions.length; i++) {
      const c = captions[i];
      if (!c) continue;
      const s = readCaptionEdgeSeconds(c, 'start'), e = readCaptionEdgeSeconds(c, 'end');
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s || s < 0) continue;
      if (t >= s && t < e && (!best || s >= Number(best.start))) best = c;
    }
    return best;
  }

  function detectAspectRatioKey(W, H) {
    if (!(W > 0) || !(H > 0)) return '9:16';
    const ratio = W / H;
    let best = null;
    let error = Infinity;
    Object.keys(SUPPORTED_ASPECT_RATIOS).forEach(key => {
      const spec = SUPPORTED_ASPECT_RATIOS[key];
      const delta = Math.abs(ratio - spec.width / spec.height);
      if (delta < error) { error = delta; best = key; }
    });
    return error <= 0.015 ? best : 'custom';
  }

  function computeProportionalUnit(W, H) { return Math.min(H / 390, W / 219.375); }

  function computeSafeZoneRect(W, H) {
    const key = detectAspectRatioKey(W, H);
    const sz = key === 'custom'
      ? (W / H < 1 ? { top: 0.10, bottom: 0.14, left: 0.08, right: 0.08 } : { top: 0.08, bottom: 0.08, left: 0.08, right: 0.08 })
      : SUPPORTED_ASPECT_RATIOS[key].safeZone;
    return {
      ratioKey: key,
      left: W * sz.left,
      top: H * sz.top,
      right: W * (1 - sz.right),
      bottom: H * (1 - sz.bottom),
      width: Math.max(1, W * (1 - sz.left - sz.right)),
      height: Math.max(1, H * (1 - sz.top - sz.bottom))
    };
  }

  function applyCase(str, tier) {
    if (!str) return '';
    if (containsIndic(str)) return str;
    if (tier.uppercase) return str.toUpperCase();
    if (tier.lowercase) return str.toLowerCase();
    return str;
  }

  function fontSpec(tier, px) {
    return `${tier.italic ? 'italic' : 'normal'} ${tier.weight} ${px.toFixed(2)}px '${tier.font}', ${INDIC_FALLBACK_STACK}`;
  }

  function measureTextSafe(ctx, text, px, tier) {
    const s = String(text || '');
    if (!s) return 0;
    const hasIndic = containsIndic(s);
    const tracking = hasIndic ? 0 : (tier.letterSpacing || 0) * px;
    if (!ctx || typeof ctx.measureText !== 'function') {
      return splitGraphemes(s).length * px * (hasIndic ? 0.62 : 0.56);
    }
    if (Math.abs(tracking) < 0.05 || hasIndic) return ctx.measureText(s).width;
    const chars = splitGraphemes(s);
    let w = 0;
    for (let i = 0; i < chars.length; i++) {
      w += ctx.measureText(chars[i]).width + (i < chars.length - 1 ? tracking : 0);
    }
    return w;
  }

  function wrapLineGraphemeSafe(ctx, text, maxW, px, tier) {
    const words = String(text || '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const test = cur ? cur + ' ' + w : w;
      if (cur && measureTextSafe(ctx, test, px, tier) > maxW) {
        lines.push(cur);
        cur = '';
      }
      if (measureTextSafe(ctx, w, px, tier) > maxW) {
        const gs = splitGraphemes(w);
        let chunk = '';
        for (let g = 0; g < gs.length; g++) {
          if (chunk && measureTextSafe(ctx, chunk + gs[g], px, tier) > maxW) {
            lines.push(chunk);
            chunk = gs[g];
          } else {
            chunk += gs[g];
          }
        }
        cur = chunk;
      } else {
        cur = cur ? cur + ' ' + w : w;
      }
    }
    if (cur) lines.push(cur);
    return lines;
  }

  function drawStringWithTracking(ctx, text, x, y, px, tier) {
    const hasIndic = containsIndic(text);
    const tracking = hasIndic ? 0 : (tier.letterSpacing || 0) * px;
    if (Math.abs(tracking) < 0.05 || hasIndic) {
      ctx.fillText(text, x, y);
      return;
    }
    const chars = splitGraphemes(text);
    const totalW = measureTextSafe(ctx, text, px, tier);
    let curX = x - totalW / 2;
    const prevAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], curX, y);
      curX += ctx.measureText(chars[i]).width + tracking;
    }
    ctx.textAlign = prevAlign;
  }

  function drawBlurredText(ctx, text, x, y, px, tier, blurPx, color, alpha) {
    if (blurPx <= 0.3 || !ctx.getTransform) return;
    ctx.save();
    ctx.globalAlpha *= clamp(alpha, 0, 1);
    const far = 12000;
    const m = ctx.getTransform();
    ctx.setTransform(m.a, m.b, m.c, m.d, m.e - far, m.f);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = blurPx;
    ctx.shadowOffsetX = far;
    ctx.shadowOffsetY = 0;
    drawStringWithTracking(ctx, text, x, y, px, tier);
    ctx.restore();
  }

  function drawSparkleStar(ctx, cx, cy, r, color, alpha, rot) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot || 0);
    ctx.globalAlpha *= clamp(alpha, 0, 1);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = r * 1.4;
    ctx.beginPath();
    const inner = r * 0.22;
    for (let i = 0; i < 8; i++) {
      const rad = i % 2 === 0 ? r : inner;
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function parseLinesForTemplate(rawText, cfg, localT) {
    const clean = String(rawText || '').replace(/\r/g, '').trim();
    if (!clean) return [];

    if (cfg.layoutMode === 'slam2beat') {
      const rawRows = clean.split('\n').map(s => s.trim()).filter(Boolean);
      const halfDur = Math.max(0.5, cfg.motion.duration * 0.5);
      const beat2 = (localT % Math.max(0.5, cfg.motion.duration)) >= halfDur;
      if (!beat2) {
        const parts = (rawRows[0] || 'STOP / using').split('/').map(s => s.trim()).filter(Boolean);
        return [
          { text: parts[0] || 'STOP', tier: cfg.tier1, tierIdx: 0, beatStart: 0 },
          parts[1] ? { text: parts[1], tier: cfg.tier2, tierIdx: 1, beatStart: 0 } : null
        ].filter(Boolean);
      }
      const b2 = (rawRows[1] || 'for / LOGO').split('/').map(s => s.trim()).filter(Boolean);
      const subs = (rawRows[2] || 'design / inspiration').split('/').map(s => s.trim()).filter(Boolean);
      const rows = [];
      if (b2.length >= 2) {
        rows.push({ text: b2[0], tier: cfg.tier2, tierIdx: 0, beatStart: halfDur });
        rows.push({ text: b2[1], tier: cfg.tier1, tierIdx: 1, beatStart: halfDur });
      } else {
        rows.push({ text: b2[0] || 'LOGO', tier: cfg.tier1, tierIdx: 0, beatStart: halfDur });
      }
      subs.forEach((s, idx) => rows.push({ text: s, tier: cfg.tier3, tierIdx: 2 + idx, beatStart: halfDur }));
      return rows;
    }

    const explicitLines = clean.split('\n').map(s => s.trim()).filter(Boolean);
    if (cfg.layoutMode === 'pill') {
      return [{ text: explicitLines.join(' '), tier: cfg.tier1, tierIdx: 0, isPill: true }];
    }
    if (explicitLines.length >= 2) {
      const tiers = [cfg.tier1, cfg.tier2, cfg.tier3];
      return explicitLines.slice(0, 3).map((txt, idx) => ({ text: txt, tier: tiers[Math.min(idx, 2)], tierIdx: idx }));
    }

    const words = explicitLines[0].split(/\s+/).filter(Boolean);
    if (words.length === 1) return [{ text: words[0], tier: cfg.tier2, tierIdx: 1 }];
    if (words.length === 2) return [{ text: words[0], tier: cfg.tier1, tierIdx: 0 }, { text: words[1], tier: cfg.tier2, tierIdx: 1 }];
    const mid = Math.floor(words.length / 2);
    const l1 = words.slice(0, Math.max(1, mid - 1)).join(' ');
    const l2 = words.slice(Math.max(1, mid - 1), mid + 1).join(' ');
    const l3 = words.slice(mid + 1).join(' ');
    return [
      l1 ? { text: l1, tier: cfg.tier1, tierIdx: 0 } : null,
      l2 ? { text: l2, tier: cfg.tier2, tierIdx: 1 } : null,
      l3 ? { text: l3, tier: cfg.tier3, tierIdx: 2 } : null
    ].filter(Boolean);
  }

  function drawStyledRow(ctx, text, x, y, px, width, tier, fx, unit, alpha, sc, blurExtra, localT) {
    if (!ctx || alpha <= 0.005 || !text) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(sc, sc);
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.font = fontSpec(tier, px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (blurExtra > 0.4) {
      drawBlurredText(ctx, text, 0, 0, px, tier, blurExtra, tier.color, 0.85);
    }
    if (tier.glowEnabled && tier.glowBlur > 0) {
      const gb = tier.glowBlur * unit * 0.48;
      drawBlurredText(ctx, text, 0, 0, px, tier, gb, tier.glowColor, 0.92);
      drawBlurredText(ctx, text, 0, 0, px, tier, gb * 0.45, tier.glowColor, 0.75);
    }

    ctx.save();
    if (fx.shadowEnabled && fx.shadowBlur > 0) {
      ctx.shadowColor = hexToRgba(fx.shadowColor, 0.85);
      ctx.shadowBlur = fx.shadowBlur * unit * 0.45;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = fx.shadowOffsetY * unit * 0.4;
    }
    if (tier.gradientEnabled && typeof ctx.createLinearGradient === 'function') {
      const grad = ctx.createLinearGradient(0, -px * 0.55, 0, px * 0.55);
      grad.addColorStop(0, tier.grad1);
      grad.addColorStop(0.5, tier.grad2);
      grad.addColorStop(1, tier.grad3);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = tier.color;
    }
    drawStringWithTracking(ctx, text, 0, 0, px, tier);

    if (tier.accentDot) {
      ctx.fillStyle = tier.accentDotColor;
      ctx.shadowColor = tier.accentDotColor;
      ctx.shadowBlur = 8 * unit * 0.45;
      const dotR = Math.max(2.2, px * 0.11);
      ctx.beginPath();
      ctx.arc(width / 2 + dotR * 1.45, px * 0.24, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    if (tier.sparkles) {
      const pulse = 0.65 + 0.35 * Math.sin(localT * 5.2);
      const pulse2 = 0.65 + 0.35 * Math.cos(localT * 4.4);
      const starCol = tier.gradientEnabled ? '#FEF08A' : '#FFFFFF';
      drawSparkleStar(ctx, -width * 0.48, -px * 0.32, px * 0.16 * pulse, starCol, 0.92 * alpha, localT * 0.8);
      drawSparkleStar(ctx, width * 0.48, -px * 0.22, px * 0.13 * pulse2, starCol, 0.85 * alpha, -localT * 0.7);
      drawSparkleStar(ctx, width * 0.24, px * 0.28, px * 0.10 * pulse, starCol, 0.78 * alpha, localT * 1.1);
    }
    ctx.restore();
  }

  /**
   * Single canonical Canvas 2D renderer used identically by Preview, Export, Thumbnails, and Golden Tests.
   */

  // Two-stage big-word fitter:
  // 1) Keep normal words inside safe zone at full size.
  // 2) For a wide single word / slot exceeding maxSafeW:
  //    Stage 1: shrink down to readableFloor (0.68x) to fit inside safe zone.
  //    Stage 2: if still wider than maxSafeW, allow expanding into outer margin up to maxFrameW (W * 0.94, never outside video frame),
  //    scaling further only if it would exceed maxFrameW. Never breaks a single word onto a second line.
  function fitRowToSafeOrFrame(ctx, text, basePx, tier, maxSafeW, maxFrameW) {
    const READABLE_FLOOR = 0.68;
    if (ctx) ctx.font = fontSpec(tier, basePx);
    const natW = measureTextSafe(ctx, text, basePx, tier);
    if (natW <= maxSafeW) {
      return { px: basePx, w: natW, usedOuterMargin: false };
    }
    const safeScale = maxSafeW / Math.max(1, natW);
    if (safeScale >= READABLE_FLOOR) {
      const px = Math.max(11, basePx * safeScale);
      if (ctx) ctx.font = fontSpec(tier, px);
      return { px, w: measureTextSafe(ctx, text, px, tier), usedOuterMargin: false };
    }
    // Stage 2: keep at readable floor and use outer margin up to maxFrameW (never outside video frame)
    let px = Math.max(11, basePx * READABLE_FLOOR);
    if (ctx) ctx.font = fontSpec(tier, px);
    let w = measureTextSafe(ctx, text, px, tier);
    if (w > maxFrameW) {
      px = Math.max(10, px * (maxFrameW / Math.max(1, w)));
      if (ctx) ctx.font = fontSpec(tier, px);
      w = measureTextSafe(ctx, text, px, tier);
    }
    return { px, w, usedOuterMargin: w > maxSafeW };
  }

  function renderCaptionFrame(ctx, W, H, timeSec, caption, templateConfig, alreadyNormalized = false) {
    const config = alreadyNormalized ? templateConfig : normalizeTemplateConfig(templateConfig).config;
    const timing = resolveCaptionTimingState(caption, timeSec, config);
    const safeRect = computeSafeZoneRect(W, H);

    if (!timing.active) {
      return { rendered: false, timing, ratioKey: safeRect.ratioKey, safeRect, box: null, lines: [] };
    }
    const rawText = String(caption.text || '').trim();
    if (!rawText) {
      return { rendered: false, empty: true, timing, ratioKey: safeRect.ratioKey, safeRect, box: null, lines: [] };
    }

    const unit = computeProportionalUnit(W, H);
    const hasIndic = containsIndic(rawText);
    const dur = Math.max(0.5, config.motion.duration);
    const localT = timing.elapsed % dur;
    const maxBoxW = Math.min(safeRect.width, W * (config.position.maxWidthPct / 100));
    const maxBoxH = safeRect.height;

    const cueDur = Math.max(0.25, (timing.elapsed + timing.remaining) || dur);
    let camScale = 1.0;
    if (config.motion.preset === 'pullback' && config.motion.cameraZ > 0) {
      const camDur = Math.min(0.42, Math.max(0.16, cueDur * 0.42));
      const pCam = easeOutCubic(clamp(timing.elapsed / camDur, 0, 1));
      const z = Math.min(130, config.motion.cameraZ) * (1 - pCam);
      camScale = 520 / Math.max(200, 520 - z);
    }

    const items = parseLinesForTemplate(rawText, config, localT);

    // Layout mode: Yellow Glow BG word-pill flow
    if (config.layoutMode === 'pill') {
      const words = items[0].text.split(/\s+/).filter(Boolean);
      const activeIdx = timing.mode === 'word' && timing.activeWordIndex >= 0
        ? Math.min(words.length - 1, timing.activeWordIndex)
        : words.length - 1;

      let shrink = config.position.scale;
      let lines = [], totalH = 0, maxLineW = 0;
      const effLH = hasIndic ? 1.38 : 1.22;

      for (let pass = 0; pass < 14; pass++) {
        lines = []; totalH = 0; maxLineW = 0;
        const px1 = config.tier1.size * unit * shrink;
        const px2 = config.tier2.size * unit * shrink;
        const lh = effLH * Math.max(px1, px2);
        let curLine = [], curW = 0;
        const spaceW = Math.max(px1, px2) * 0.28;

        const maxFrameW = W * 0.94;
        const maxPillSafeW = Math.max(40, maxBoxW - config.effects.pillPadX * unit * 1.2);
        const maxPillFrameW = maxFrameW - config.effects.pillPadX * unit * 0.8;
        words.forEach((w, idx) => {
          const isEm = idx === activeIdx;
          const tier = isEm ? config.tier2 : config.tier1;
          const wt1 = applyCase(w, config.tier1);
          const wt2 = applyCase(w, config.tier2);
          const wt = isEm ? wt2 : wt1;
          // Stable block positioning: compute deterministic slot width using max(tier1, tier2) so changing activeIdx NEVER shifts the block
          const fit1 = fitRowToSafeOrFrame(ctx, wt1, px1, config.tier1, maxPillSafeW, maxPillFrameW);
          const fit2 = fitRowToSafeOrFrame(ctx, wt2, px2, config.tier2, maxPillSafeW, maxPillFrameW);
          const slotW = Math.max(fit1.w, fit2.w);
          const px = isEm ? fit2.px : fit1.px;
          const nextW = curLine.length ? curW + spaceW + slotW : slotW;
          if (curLine.length && nextW > maxPillSafeW) {
            lines.push({ words: curLine, w: curW, h: lh });
            maxLineW = Math.max(maxLineW, curW);
            totalH += lh;
            curLine = [{ text: wt, w: slotW, tier, px, idx, isEm }];
            curW = slotW;
          } else {
            curLine.push({ text: wt, w: slotW, tier, px, idx, isEm });
            curW = nextW;
          }
        });
        if (curLine.length) {
          lines.push({ words: curLine, w: curW, h: lh });
          maxLineW = Math.max(maxLineW, curW);
          totalH += lh;
        }
        if (maxLineW <= maxBoxW && totalH <= maxBoxH) break;
        shrink *= 0.92;
      }

      const padX = config.effects.pillPadX * unit * 0.65;
      const padY = config.effects.pillPadY * unit * 0.65;
      const maxFrameW = W * 0.94;
      const boxW = Math.min(maxFrameW, maxLineW + padX * 2);
      const boxH = Math.min(safeRect.height, totalH + padY * 2);
      const minLeftBound = boxW > safeRect.width ? (W - maxFrameW) / 2 : safeRect.left;
      const maxRightBound = boxW > safeRect.width ? W - (W - maxFrameW) / 2 : safeRect.right;
      const anchorX = clamp(W * (config.position.x / 100), minLeftBound + boxW / 2, maxRightBound - boxW / 2);
      const anchorY = clamp(H * (config.position.y / 100), safeRect.top + boxH / 2, safeRect.bottom - boxH / 2);

      if (ctx && config.effects.pillEnabled && config.effects.pillOpacity > 0.01) {
        ctx.save();
        ctx.fillStyle = hexToRgba(config.effects.pillColor, config.effects.pillOpacity);
        drawRoundedRect(ctx, anchorX - boxW / 2, anchorY - boxH / 2, boxW, boxH, config.effects.pillRadius * unit * 0.55);
        ctx.fill();
        ctx.restore();
      }

      let curY = anchorY - totalH / 2;
      lines.forEach(ln => {
        const spaceW = ln.words[0].px * 0.28;
        let curX = anchorX - ln.w / 2;
        const midY = curY + ln.h / 2;
        ln.words.forEach(wObj => {
          const prog = config.motion.preset === 'none' ? 1 : clamp((localT - wObj.idx * config.motion.stagger * 0.6) / 0.35, 0, 1);
          const e = easeOutCubic(prog);
          const blurExtra = config.motion.preset === 'focus' ? (1 - e) * config.motion.blurAmount * unit * 0.5 : 0;
          drawStyledRow(ctx, wObj.text, curX + wObj.w / 2, midY, wObj.px, wObj.w, wObj.tier, config.effects, unit, e, 0.94 + 0.06 * e, blurExtra, localT);
          curX += wObj.w + spaceW;
        });
        curY += ln.h;
      });

      return {
        rendered: true, templateId: config.id, schemaVersion: SCHEMA_VERSION, ratioKey: safeRect.ratioKey,
        unit, scaleX: 1, scaleY: 1, letterSpacingApplied: hasIndic ? 0 : config.tier1.letterSpacing,
        lineHeightApplied: effLH, hasIndic, timing, safeRect,
        box: { x: anchorX - boxW / 2, y: anchorY - boxH / 2, width: boxW, height: boxH },
        lines: lines.map(l => l.words.map(w => w.text).join(' '))
      };
    }

    // Layout mode: Auto Cap 2 Red inline editorial
    if (config.layoutMode === 'inline') {
      let shrink = config.position.scale;      let tokens = [], totalW = 0, maxH = 0;
      const effLH = hasIndic ? 1.36 : 1.16;

      for (let pass = 0; pass < 14; pass++) {
        tokens = []; totalW = 0; maxH = 0;
        items.forEach((item, idx) => {
          const px = item.tier.size * unit * shrink;
          if (ctx) ctx.font = fontSpec(item.tier, px);
          const txt = applyCase(item.text, item.tier);
          const w = measureTextSafe(ctx, txt, px, item.tier);
          const gap = idx > 0 ? px * 0.32 : 0;
          tokens.push({ text: txt, w, px, gap, tier: item.tier, idx });
          totalW += gap + w;
          maxH = Math.max(maxH, px * effLH);
        });
        if (totalW <= maxBoxW && maxH <= maxBoxH) break;
        shrink *= 0.92;
      }

      const boxW = Math.min(safeRect.width, totalW);
      const boxH = Math.min(safeRect.height, maxH);
      const anchorX = clamp(W * (config.position.x / 100), safeRect.left + boxW / 2, safeRect.right - boxW / 2);
      const anchorY = clamp(H * (config.position.y / 100), safeRect.top + boxH / 2, safeRect.bottom - boxH / 2);

      let curX = anchorX - totalW / 2;
      tokens.forEach(tk => {
        curX += tk.gap;
        const prog = config.motion.preset === 'none' ? 1 : clamp((localT - tk.idx * config.motion.stagger) / 0.38, 0, 1);
        const e = easeOutCubic(prog);
        const blurExtra = config.motion.preset === 'focus' ? (1 - e) * config.motion.blurAmount * unit * 0.5 : 0;
        drawStyledRow(ctx, tk.text, curX + tk.w / 2, anchorY, tk.px, tk.w, tk.tier, config.effects, unit, e, 0.94 + 0.06 * e, blurExtra, localT);
        curX += tk.w;
      });

      return {
        rendered: true, templateId: config.id, schemaVersion: SCHEMA_VERSION, ratioKey: safeRect.ratioKey,
        unit, scaleX: 1, scaleY: 1, letterSpacingApplied: hasIndic ? 0 : config.tier1.letterSpacing,
        lineHeightApplied: effLH, hasIndic, timing, safeRect,
        box: { x: anchorX - boxW / 2, y: anchorY - boxH / 2, width: boxW, height: boxH },
        lines: [tokens.map(t => t.text).join(' ')]
      };
    }

    // Standard multi-tier stacked / editorial3d / diagonal / slam2beat layout
    // Uses two-stage big-word fitting: shrink first inside safe zone, then use outer margin up to W * 0.94 (never split a single big word onto a second line)
    let shrink = config.position.scale;
    let layout = null;
    let effLHUsed = 1.05;
    const maxFrameW = W * 0.94;

    for (let pass = 0; pass < 14; pass++) {
      const rows = [];
      let totalH = 0, minLeft = Infinity, maxRight = -Infinity, usedOuterAny = false;

      items.forEach((item) => {
        const tier = item.tier;
        const basePx = tier.size * unit * shrink;
        const txt = applyCase(item.text, tier);
        const lineIndic = containsIndic(txt);
        const baseLH = lineIndic ? Math.max(1.34, 1.18 + config.position.lineGapEm) : Math.max(0.76, 1.05 + config.position.lineGapEm);
        effLHUsed = Math.max(effLHUsed, baseLH);

        const isSingleWord = !/\s/.test(txt);
        let subLines;
        if (isSingleWord) {
          // NEVER split a single big word onto a second line: shrink first, then use outer margin up to video frame
          const fitted = fitRowToSafeOrFrame(ctx, txt, basePx, tier, maxBoxW, maxFrameW);
          if (fitted.usedOuterMargin) usedOuterAny = true;
          subLines = [{ text: txt, px: fitted.px, w: fitted.w }];
        } else {
          // Multi-word slot: first try fitting whole slot on 1 line inside safe zone or readable shrink; only wrap at spaces if genuinely too wide
          if (ctx) ctx.font = fontSpec(tier, basePx);
          const fullW = measureTextSafe(ctx, txt, basePx, tier);
          if (fullW <= maxBoxW) {
            subLines = [{ text: txt, px: basePx, w: fullW }];
          } else {
            const wrapped = wrapLineGraphemeSafe(ctx, txt, maxBoxW, basePx, tier);
            subLines = wrapped.map(wLine => {
              const fitted = fitRowToSafeOrFrame(ctx, wLine, basePx, tier, maxBoxW, maxFrameW);
              if (fitted.usedOuterMargin) usedOuterAny = true;
              return { text: wLine, px: fitted.px, w: fitted.w };
            });
          }
        }

        subLines.forEach((sl, wIdx) => {
          const px = sl.px;
          const lineW = sl.w;
          // Dampen horizontal stagger offset when row is already wide so staggered templates (like Orange 3D Editorial) stay balanced inside frame
          const availOff = Math.max(0, (maxFrameW - lineW) * 0.45);
          const rawOffX = tier.offsetXEm * px;
          const offX = clamp(rawOffX, -availOff, availOff);
          const offY = (wIdx === 0 ? tier.offsetYEm * px : 0);
          const h = px * baseLH;
          rows.push({ text: sl.text, tier, tierIdx: item.tierIdx, beatStart: item.beatStart || 0, px, w: lineW, h, offX, offY, y: totalH + h / 2 + offY, rowIndex: rows.length });
          minLeft = Math.min(minLeft, offX - lineW / 2);
          maxRight = Math.max(maxRight, offX + lineW / 2);
          totalH += h;
        });
      });

      const boxW = Math.max(1, maxRight - minLeft);
      const boxH = Math.max(1, totalH);
      const limitW = usedOuterAny ? maxFrameW : maxBoxW;
      layout = { rows, totalH, minLeft, maxRight, boxW, boxH, usedOuterAny };
      if (boxW <= limitW && boxH <= maxBoxH) break;
      shrink *= 0.92;
    }

    const frameMargin = (W - maxFrameW) / 2;
    const allowedLeft = layout.usedOuterAny ? frameMargin : safeRect.left;
    const allowedRight = layout.usedOuterAny ? W - frameMargin : safeRect.right;
    const allowedW = allowedRight - allowedLeft;
    const halfW = Math.min(allowedW / 2, layout.boxW / 2);
    const halfH = Math.min(safeRect.height / 2, layout.boxH / 2);
    const centerOffset = (layout.minLeft + layout.maxRight) / 2;
    const clampedCenterX = clamp(W * (config.position.x / 100), allowedLeft + halfW, allowedRight - halfW);
    const anchorX = clampedCenterX - centerOffset;
    const anchorY = clamp(H * (config.position.y / 100), safeRect.top + halfH, safeRect.bottom - halfH);

    if (ctx) {
      ctx.save();
      ctx.translate(anchorX, anchorY);
      ctx.scale(camScale, camScale);

      const effStagger = Math.min(config.motion.stagger, Math.max(0.03, (cueDur * 0.28) / Math.max(1, layout.rows.length)));
      const revealDur = Math.min(0.32, Math.max(0.12, cueDur * 0.34));

      layout.rows.forEach(row => {
        const relT = Math.max(0, timing.elapsed - row.beatStart - row.rowIndex * effStagger);
        const prog = config.motion.preset === 'none' ? 1 : clamp(relT / revealDur, 0, 1);
        if (prog <= 0.001 && config.motion.preset !== 'none') return;

        let alpha = 1, dx = 0, dy = 0, sc = 1, blurExtra = 0;
        let displayText = row.text;

        switch (config.motion.preset) {
          case 'focus': { const e = easeOutCubic(prog); alpha = e; sc = 0.92 + 0.08 * e; dy = (1 - e) * 8 * unit; blurExtra = (1 - e) * config.motion.blurAmount * unit * 0.55; break; }
          case 'pullback': { const e = easeOutCubic(prog); alpha = clamp(prog * 2.2, 0, 1); sc = 1.0 + 0.12 * (1 - e); blurExtra = (1 - e) * config.motion.blurAmount * unit * 0.32; break; }
          case 'pop': { const e = easeOutBack(prog); alpha = clamp(prog * 2.5, 0, 1); sc = 0.72 + 0.28 * e; dy = (1 - easeOutCubic(prog)) * 12 * unit; break; }
          case 'drop': { const e = easeOutCubic(prog); alpha = clamp(prog * 3, 0, 1); dy = -(1 - e) * 20 * unit; break; }
          case 'typewriter': {
            if (row.tierIdx === 0) {
              const gs = splitGraphemes(row.text);
              const count = Math.max(1, Math.ceil(easeOutCubic(clamp(relT / 0.55, 0, 1)) * gs.length));
              displayText = gs.slice(0, count).join('');
            } else {
              const e = easeOutCubic(prog); alpha = e; dx = (1 - e) * 18 * unit;
            }
            break;
          }
          case 'slide': {
            const e = easeOutCubic(prog); alpha = e;
            const dir = row.tier.enterDir;
            if (dir === 'left') dx = (1 - e) * 28 * unit;
            else if (dir === 'right') dx = -(1 - e) * 28 * unit;
            else if (dir === 'focus') blurExtra = (1 - e) * config.motion.blurAmount * unit * 0.55;
            else dy = (1 - e) * 22 * unit;
            break;
          }
          case 'slam': { const e = easeOutCubic(clamp(relT / 0.24, 0, 1)); alpha = clamp(relT / 0.12, 0, 1); sc = 1.24 - 0.24 * e; break; }
          case 'fade': { alpha = easeOutCubic(prog); break; }
        }

        // Smooth exit fade at end of caption window
        if (timing.exitProgress > 0) alpha *= (1 - easeOutCubic(timing.exitProgress));

        drawStyledRow(ctx, displayText, row.offX + dx, row.y - layout.totalH / 2 + dy, row.px, row.w, row.tier, config.effects, unit, alpha, sc, blurExtra, localT);
      });
      ctx.restore();
    }

    return {
      rendered: true, templateId: config.id, schemaVersion: SCHEMA_VERSION, ratioKey: safeRect.ratioKey,
      unit, scaleX: camScale, scaleY: camScale,
      letterSpacingApplied: hasIndic ? 0 : config.tier1.letterSpacing,
      lineHeightApplied: effLHUsed, hasIndic, timing, safeRect,
      box: { x: clampedCenterX - halfW, y: anchorY - halfH, width: halfW * 2, height: halfH * 2 },
      lines: layout.rows.map(r => r.text)
    };
  }

  function checkMissingFonts(config, loadedFontSet) {
    const families = Array.from(new Set([config.tier1.font, config.tier2.font, config.tier3.font].filter(Boolean)));
    let available = loadedFontSet;
    if (!available && typeof document !== 'undefined' && document.fonts) {
      available = new Set();
      document.fonts.forEach(ff => { if (ff.status === 'loaded') available.add(String(ff.family).replace(/['"]/g, '').trim()); });
    }
    if (!available) return { ok: true, missing: [], warnings: [] };
    const missing = families.filter(f => !available.has(f));
    return { ok: missing.length === 0, missing, warnings: missing.map(f => `Missing font "${f}" — using fallback stack`) };
  }

  // ==================== MULTI-LAYER SCENE COMPOSITOR & WORKSPACE CONTROLLER ====================
  class MultiLayerSceneManager {
    constructor(initialLayers) { this.layers = Array.isArray(initialLayers) ? deepClone(initialLayers) : []; }
    addLayer(layer) {
      const id = layer.id || ('layer_' + (this.layers.length + 1) + '_' + Math.random().toString(36).slice(2, 6));
      const item = Object.assign({ id, type: 'text', name: 'Layer', visible: true, zIndex: this.layers.length + 1, start: 0, end: 5, text: '', style: {}, templateId: null }, deepClone(layer), { id });
      this.layers.push(item);
      return item;
    }
    deleteLayer(id) { const n = this.layers.length; this.layers = this.layers.filter(l => l.id !== id); return this.layers.length < n; }
    reorderLayer(id, newIndex) {
      const idx = this.layers.findIndex(l => l.id === id);
      if (idx < 0) return false;
      const [m] = this.layers.splice(idx, 1);
      this.layers.splice(clamp(newIndex, 0, this.layers.length), 0, m);
      this.layers.forEach((l, i) => { l.zIndex = i + 1; });
      return true;
    }
    duplicateLayer(id) {
      const src = this.layers.find(l => l.id === id);
      if (!src) return null;
      const copy = deepClone(src);
      copy.id = `${src.id}_copy_${this.layers.length + 1}`;
      copy.name = `${src.name} (Copy)`;
      copy.zIndex = this.layers.length + 1;
      this.layers.push(copy);
      return copy;
    }
    setVisibility(id, visible) { const l = this.layers.find(x => x.id === id); if (!l) return false; l.visible = Boolean(visible); return true; }
    applyCaptionTemplateIsolated(templateConfig, targetLayerId) {
      const { config } = normalizeTemplateConfig(templateConfig);
      let count = 0;
      this.layers.forEach(l => {
        if (l.type !== 'caption') return;
        if (targetLayerId && l.id !== targetLayerId) return;
        l.templateId = config.id;
        l.templateConfig = deepClone(config);
        count++;
      });
      return count;
    }
    getSortedVisibleLayersAt(t) {
      return this.layers.filter(l => l.visible && t >= Number(l.start) && t < Number(l.end)).slice().sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
    }
    serialize() { return JSON.stringify({ schemaVersion: SCHEMA_VERSION, layers: this.layers }); }
    static deserialize(s) { const p = JSON.parse(s); return new MultiLayerSceneManager(Array.isArray(p.layers) ? p.layers : []); }
  }

  function renderSceneLayers(ctx, W, H, timeSec, sceneManager, fallbackTemplate) {
    return sceneManager.getSortedVisibleLayersAt(timeSec).map(layer => {
      if (layer.type === 'broll' || layer.type === 'graphic') {
        if (ctx) {
          ctx.save();
          ctx.fillStyle = layer.style?.fill || 'rgba(30,41,59,0.4)';
          ctx.fillRect(W * 0.1, H * 0.1, W * 0.3, H * 0.15);
          ctx.restore();
        }
        return { layerId: layer.id, type: layer.type, zIndex: layer.zIndex, rendered: true };
      }
      const tpl = layer.templateConfig || (layer.templateId && TEMPLATE_MAP[layer.templateId]) || fallbackTemplate || STARTING_TEMPLATES[0];
      return { layerId: layer.id, type: layer.type, zIndex: layer.zIndex, ...renderCaptionFrame(ctx, W, H, timeSec, layer, tpl) };
    });
  }

  class TemplateWorkspaceController {
    constructor(storageAdapter) {
      this.storage = storageAdapter || (typeof localStorage !== 'undefined' ? localStorage : null);
      this.keys = { custom: 'gana_v3_16_custom_templates', prefs: 'gana_v3_16_ux_prefs', project: 'gana_v3_16_autosave' };
      this.customTemplates = [];
      this.favorites = new Set();
      this.recentlyUsed = [];
      this.undoStack = [];
      this.redoStack = [];
      this.switchGeneration = 0;
      this.currentProject = { schemaVersion: SCHEMA_VERSION, templateId: STARTING_TEMPLATES[0].id, captions: [], layers: [] };
      this._hydrate();
    }
    _hydrate() {
      if (!this.storage) return;
      try {
        const c = this.storage.getItem(this.keys.custom); if (c) this.customTemplates = JSON.parse(c) || [];
        const p = this.storage.getItem(this.keys.prefs);
        if (p) { const d = JSON.parse(p); if (Array.isArray(d.favorites)) this.favorites = new Set(d.favorites); if (Array.isArray(d.recentlyUsed)) this.recentlyUsed = d.recentlyUsed; }
        const pr = this.storage.getItem(this.keys.project); if (pr) Object.assign(this.currentProject, JSON.parse(pr));
      } catch (_) {}
    }
    _persist() {
      if (!this.storage) return;
      try {
        this.storage.setItem(this.keys.prefs, JSON.stringify({ favorites: Array.from(this.favorites), recentlyUsed: this.recentlyUsed.slice(0, 12) }));
        this.storage.setItem(this.keys.custom, JSON.stringify(this.customTemplates));
      } catch (_) {}
    }
    autosave() { if (!this.storage) return false; try { this.currentProject.savedAt = Date.now(); this.storage.setItem(this.keys.project, JSON.stringify(this.currentProject)); return true; } catch (_) { return false; } }
    _pushUndo() { this.undoStack.push(deepClone(this.currentProject)); if (this.undoStack.length > 50) this.undoStack.shift(); this.redoStack = []; }
    undo() { if (!this.undoStack.length) return false; this.redoStack.push(deepClone(this.currentProject)); this.currentProject = this.undoStack.pop(); this.autosave(); return true; }
    redo() { if (!this.redoStack.length) return false; this.undoStack.push(deepClone(this.currentProject)); this.currentProject = this.redoStack.pop(); this.autosave(); return true; }
    getAllTemplates() { return [...STARTING_TEMPLATES.map(deepClone), ...this.customTemplates.map(deepClone)]; }
    getTemplateById(id) { return this.getAllTemplates().find(t => t.id === id) || deepClone(STARTING_TEMPLATES[0]); }
    searchAndFilter({ query = '', category = 'All', onlyFavorites = false, onlyRecent = false } = {}) {
      const q = String(query || '').trim().toLowerCase();
      let list = this.getAllTemplates();
      if (onlyFavorites) list = list.filter(t => this.favorites.has(t.id));
      if (onlyRecent) {
        const order = new Map(this.recentlyUsed.map((id, i) => [id, i]));
        list = list.filter(t => order.has(t.id)).sort((a, b) => order.get(a.id) - order.get(b.id));
      }
      if (category && category !== 'All') list = list.filter(t => t.category === category);
      if (q) list = list.filter(t => t.name.toLowerCase().includes(q) || t.category.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q) || (t.tags || []).some(tag => tag.toLowerCase().includes(q)));
      return list;
    }
    toggleFavorite(id) { if (this.favorites.has(id)) this.favorites.delete(id); else this.favorites.add(id); this._persist(); return this.favorites.has(id); }
    markRecentlyUsed(id) { this.recentlyUsed = [id, ...this.recentlyUsed.filter(x => x !== id)].slice(0, 12); this._persist(); }
    duplicateTemplate(id, newName) {
      const src = this.getTemplateById(id);
      const copy = deepClone(src);
      copy.baseTemplateId = src.baseTemplateId || src.id;
      copy.id = `custom_${copy.baseTemplateId}_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      copy.name = newName || `${src.name} Copy`;
      copy.isCustom = true;
      this.customTemplates.unshift(copy);
      this._persist();
      return copy;
    }
    saveCustomTemplate(configInput, customName) {
      const { config, warnings } = normalizeTemplateConfig(configInput);
      const entry = deepClone(config);
      entry.id = configInput.isCustom && configInput.id ? configInput.id : `custom_${config.baseTemplateId}_${Date.now()}`;
      entry.name = customName || entry.name;
      entry.isCustom = true;
      const idx = this.customTemplates.findIndex(t => t.id === entry.id);
      if (idx >= 0) this.customTemplates[idx] = entry; else this.customTemplates.unshift(entry);
      this._persist();
      return { template: entry, warnings };
    }
    resetTemplate(id) {
      const target = this.getTemplateById(id);
      const baseId = target.baseTemplateId || (TEMPLATE_MAP[id] ? id : STARTING_TEMPLATES[0].id);
      return deepClone(TEMPLATE_MAP[baseId]);
    }
    applyTemplate(id, { scope = 'track', captionId = null } = {}) {
      const token = ++this.switchGeneration;
      const tpl = normalizeTemplateConfig(this.getTemplateById(id)).config;
      this._pushUndo();
      this.currentProject.templateId = tpl.id;
      this.markRecentlyUsed(tpl.id);
      (this.currentProject.captions || []).forEach(c => {
        if (scope === 'selected' && captionId && c.id !== captionId) return;
        c.templateId = tpl.id;
        c.templateConfig = deepClone(tpl);
      });
      this.autosave();
      return { token, isLatest: token === this.switchGeneration, template: tpl };
    }
  }


  const DEFAULT_CUE_BUDGETS = {
    sapphire_script_glow: { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 },
    molten_gold_sparkle: { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 },
    flame_dot_creator: { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 },
    clean_word_drop: { maxWords: 2, maxLines: 2, maxChars: 22, pauseBreakMs: 280 },
    clip5a_orange_3d_editorial: { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 },
    clip6a_periwinkle_glow_stack: { maxWords: 2, maxLines: 2, maxChars: 22, pauseBreakMs: 280 },
    clip6b_tri_layer_blue_sandwich: { maxWords: 3, maxLines: 3, maxChars: 26, pauseBreakMs: 300 },
    clip7_condensed_slam_sequence: { maxWords: 2, maxLines: 2, maxChars: 22, pauseBreakMs: 260 },
    clip8_violet_type_script: { maxWords: 2, maxLines: 2, maxChars: 22, pauseBreakMs: 280 },
    ac_beast_vermilion_red: { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 },
    ac_purple_glow: { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 },
    ac_yellow_glow_bg: { maxWords: 3, maxLines: 2, maxChars: 28, pauseBreakMs: 300 },
    ac_auto_cap_2_red: { maxWords: 3, maxLines: 2, maxChars: 28, pauseBreakMs: 300 },
    ac_blockbuster: { maxWords: 2, maxLines: 2, maxChars: 22, pauseBreakMs: 280 },
    ac_rose_love: { maxWords: 3, maxLines: 3, maxChars: 26, pauseBreakMs: 300 },
    clip9_emerald_serif_editorial: { maxWords: 3, maxLines: 3, maxChars: 26, pauseBreakMs: 300 }
  };

  function getTemplateCueBudget(templateConfig) {
    const id = templateConfig && templateConfig.id;
    const preset = (id && DEFAULT_CUE_BUDGETS[id]) || { maxWords: 3, maxLines: 3, maxChars: 28, pauseBreakMs: 300 };
    const custom = (templateConfig && templateConfig.cueBudget) || {};
    return {
      maxWords: clamp(Number(custom.maxWords || preset.maxWords), 1, 6),
      maxLines: clamp(Number(custom.maxLines || preset.maxLines), 1, 3),
      maxChars: clamp(Number(custom.maxChars || preset.maxChars), 10, 60),
      pauseBreakMs: clamp(Number(custom.pauseBreakMs || preset.pauseBreakMs), 120, 1000)
    };
  }

  function formatCueTextForTemplate(wordTexts, templateConfig) {
    const cfg = templateConfig || {};
    const layout = cfg.layoutMode || 'stack';
    const budget = getTemplateCueBudget(cfg);
    if (!wordTexts.length) return '';
    if (layout === 'pill' || layout === 'inline') {
      return wordTexts.join(' ');
    }
    if (layout === 'slam2beat') {
      if (wordTexts.length === 1) return wordTexts[0];
      return wordTexts[0] + ' / ' + wordTexts.slice(1).join(' ');
    }
    if (wordTexts.length <= budget.maxLines) {
      return wordTexts.join('\n');
    }
    // Distribute words evenly across maxLines (2 or 3)
    const lines = [];
    const n = wordTexts.length;
    const k = budget.maxLines;
    let idx = 0;
    for (let li = 0; li < k; li++) {
      const remWords = n - idx;
      const remLines = k - li;
      const take = Math.ceil(remWords / remLines);
      if (take > 0) {
        lines.push(wordTexts.slice(idx, idx + take).join(' '));
        idx += take;
      }
    }
    return lines.join('\n');
  }

  function chunkWordsForTemplate(words, templateConfig, options) {
    const opts = options || {};
    const scriptField = opts.scriptField || 'displayText';
    const budget = getTemplateCueBudget(templateConfig);
    const list = Array.isArray(words) ? words : [];
    const cues = [];
    let cur = [];
    let curChars = 0;

    function getEdgeMs(word, edge) {
      if (!word || typeof word !== 'object') return NaN;
      const msValue = word[edge + 'Ms'];
      if (hasFiniteTimingValue(msValue)) return Number(msValue);
      const secondsValue = word[edge];
      return hasFiniteTimingValue(secondsValue) ? Math.round(Number(secondsValue) * 1000) : NaN;
    }
    function getText(word) {
      return String(word && (word[scriptField] || word.displayText || word.text) || '').trim();
    }
    function isUsableWord(word) {
      const start = getEdgeMs(word, 'start');
      const end = getEdgeMs(word, 'end');
      return Boolean(getText(word)) && Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start;
    }

    function flush() {
      if (!cur.length) return;
      const first = cur[0];
      const last = cur[cur.length - 1];
      const startMs = getEdgeMs(first.word, 'start');
      const endMs = getEdgeMs(last.word, 'end');
      const texts = cur.map(entry => getText(entry.word));
      const groupId = 'tpl_g' + String(cues.length + 1).padStart(2, '0');
      cues.push({
        groupId,
        id: groupId,
        wordIds: cur.map(entry => entry.word.id || ('word_' + entry.index)),
        wordCount: cur.length,
        startMs,
        endMs,
        start: startMs / 1000,
        end: endMs / 1000,
        displayText: texts.join(' '),
        text: formatCueTextForTemplate(texts, templateConfig),
        templateId: templateConfig && templateConfig.id || null,
        words: cur.map(entry => {
          const word = entry.word;
          const wordStartMs = getEdgeMs(word, 'start');
          const wordEndMs = getEdgeMs(word, 'end');
          return {
            id: word.id || ('word_' + entry.index),
            text: getText(word),
            start: wordStartMs / 1000,
            end: wordEndMs / 1000,
            startMs: wordStartMs,
            endMs: wordEndMs,
            timing_source: word.timing_source || 'unknown'
          };
        })
      });
      cur = [];
      curChars = 0;
    }

    for (let i = 0; i < list.length; i++) {
      const word = list[i];
      const text = getText(word);
      if (!text) continue;
      if (!isUsableWord(word)) {
        if (typeof opts.onSkip === 'function') opts.onSkip(word, i, 'missing_or_invalid_measured_timing');
        continue;
      }
      const entry = { word, index: i };
      const startMs = getEdgeMs(word, 'start');
      if (cur.length > 0) {
        const previous = cur[cur.length - 1];
        const previousEndMs = getEdgeMs(previous.word, 'end');
        const gap = startMs - previousEndMs;
        const previousText = getText(previous.word);
        const endsSentence = /[.?!।]$/.test(previousText);
        const exceedsWords = cur.length >= budget.maxWords;
        const textGraphemes = splitGraphemes(text).length;
        const exceedsChars = (curChars + 1 + textGraphemes) > budget.maxChars;
        if (exceedsWords || exceedsChars || gap >= budget.pauseBreakMs || endsSentence) flush();
      }
      cur.push(entry);
      curChars += (cur.length > 1 ? 1 : 0) + splitGraphemes(text).length;
    }
    flush();
    return cues;
  }

  STARTING_TEMPLATES.forEach(t => { t.cueBudget = getTemplateCueBudget(t); });

  return {
    SCHEMA_VERSION,
    DEFAULT_CUE_BUDGETS,
    getTemplateCueBudget,
    chunkWordsForTemplate,
    INDIC_FALLBACK_STACK,
    SUPPORTED_ASPECT_RATIOS,
    SUPPORTED_FPS,
    LIMITS,
    STARTING_TEMPLATES,
    TEMPLATE_MAP,
    splitGraphemes,
    containsIndic,
    containsTelugu,
    normalizeTemplateConfig,
    sanitizeCaptionTimestamps,
    resolveCaptionTimingState,
    resolveActiveCaptionAtTime,
    detectAspectRatioKey,
    computeProportionalUnit,
    computeSafeZoneRect,
    checkMissingFonts,
    renderCaptionFrame,
    MultiLayerSceneManager,
    renderSceneLayers,
    TemplateWorkspaceController
  };
});
