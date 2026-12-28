'use strict';

/**
 * Authoritative 16-template library for Gana Captions Studio, backed by
 * GanaCanonicalTemplateEngine.STARTING_TEMPLATES_16 (v3.0.0).
 *
 * Templates are presentation policies only. They may change typography,
 * placement and effects; they must never modify caption text, word timing,
 * transcript source, or caption boundaries.
 */
(function attachGanaTemplates(root) {
  const engine = root.GanaCanonicalTemplateEngine || (typeof require === 'function' ? require('./canonical-template-engine.js') : null);
  if (!engine || !Array.isArray(engine.STARTING_TEMPLATES_16)) {
    throw new Error('GanaCanonicalTemplateEngine is required before five-templates.js');
  }

  const STYLE_FIELDS = Object.freeze([
    'fontFamily', 'fontSize', 'fontWeight', 'italic', 'uppercase', 'color',
    'gradient', 'gradTo', 'highlightColor', 'highlightStyle', 'strokeWidth',
    'strokeColor', 'shadowOpacity', 'shadowBlur', 'shadowDist', 'shadowColor',
    'glowIntensity', 'glowRange', 'glowColor', 'bgOpacity', 'bgColor',
    'bgRadius', 'animIn', 'animOut', 'animLoop', 'animDur', 'x', 'y',
    'behindPerson', 'activeWordBackground', 'activeWordTextColor',
    'letterSpacing', 'lineHeight', 'textAlign'
  ]);

  function toTemplateEntry(src, index) {
    const t1 = src.tier1 || {};
    const t2 = src.tier2 || t1;
    const fx = src.effects || {};
    const pos = src.position || {};
    const mot = src.motion || {};
    const budget = src.cueBudget || {};
    const isPill = src.layoutMode === 'pill' || Boolean(fx.pillEnabled);
    const fontFamily = `'${t1.font || 'Inter'}', 'Noto Sans Telugu', sans-serif`;
    const highlightColor = t2.color || t1.color || '#FF9F1C';

    return Object.freeze({
      id: src.id,
      name: src.name,
      category: src.category || 'Creator',
      order: index + 1,
      description: src.description || '',
      preview: (src.sampleText || src.name).replace(/\n+/g, ' '),
      canonical: src,
      style: Object.freeze({
        templateId: src.id,
        fontFamily,
        fontSize: Math.max(20, Math.round((t1.size || 24) * 1.35)),
        fontWeight: t1.weight || 700,
        italic: Boolean(t1.italic),
        uppercase: Boolean(t1.uppercase),
        color: t1.color || '#FFFFFF',
        gradient: Boolean(t2.gradientEnabled),
        gradTo: t2.grad2 || t2.grad3 || highlightColor,
        highlightColor,
        highlightStyle: isPill ? 'background' : 'text',
        activeWordBackground: isPill ? (fx.pillColor || highlightColor) : highlightColor,
        activeWordTextColor: isPill ? '#090A0E' : (t2.color || '#FFFFFF'),
        strokeWidth: 1.5,
        strokeColor: '#07090F',
        shadowOpacity: fx.shadowEnabled === false ? 0 : 86,
        shadowBlur: fx.shadowBlur || 12,
        shadowDist: fx.shadowOffsetY || 4,
        shadowColor: fx.shadowColor || '#000000',
        glowIntensity: (t2.glowEnabled || t1.glowEnabled) ? (t2.glowBlur || t1.glowBlur || 16) : 0,
        glowRange: t2.glowBlur || t1.glowBlur || 14,
        glowColor: (t2.glowEnabled ? t2.glowColor : t1.glowColor) || highlightColor,
        bgOpacity: fx.pillEnabled ? Math.round((fx.pillOpacity ?? 0.65) * 100) : 0,
        bgColor: fx.pillColor || '#07090F',
        bgRadius: fx.pillRadius || 10,
        letterSpacing: Number(t1.letterSpacing) || 0,
        lineHeight: Math.max(0.95, 1.15 + (Number(pos.lineGapEm) || 0)),
        textAlign: 'center',
        animIn: 'none',
        animOut: 'none',
        animDur: Math.max(0.1, Number(mot.stagger) || 0.14),
        x: Number.isFinite(Number(pos.x)) ? Number(pos.x) : 50,
        y: Number.isFinite(Number(pos.y)) ? Number(pos.y) : 68,
        behindPerson: src.id === 'ac_blockbuster'
      }),
      spec: Object.freeze({
        animation: {
          type: (mot.preset === 'pop' || mot.preset === 'slam') ? 'spring_pop_highlight' : 'word_fade',
          entryMs: 120,
          exitMs: 90
        },
        safeZone: { left: 6, right: 6, top: 12, bottom: 16 },
        layout: {
          maxLines: budget.maxLines || 2,
          maxWidthPct: pos.maxWidthPct || 86,
          stableBlock: true
        },
        words: {
          highlight: isPill ? 'background' : 'single',
          scale: (mot.preset === 'pop' || mot.preset === 'slam') ? 1.1 : 1,
          preserveOrder: true
        }
      })
    });
  }

  const TEMPLATES = Object.freeze(engine.STARTING_TEMPLATES_16.map(toTemplateEntry));
  const BY_ID = new Map(TEMPLATES.map(item => [item.id, item]));
  const DEFAULT_ID = TEMPLATES[0].id;
  // Apply only values that differ from the selected template's Shared-style defaults.
  // This keeps the 16 canonical designs intact until the user actually edits a control.
  function applySharedStyleOverrides(config, cue, templateId) {
    if (!config || typeof config !== 'object' || !cue || typeof cue !== 'object') return config;
    const entry = getById(templateId || config.id);
    const defaults = entry.style || {};
    const cfg = JSON.parse(JSON.stringify(config));
    const tiers = ['tier1', 'tier2', 'tier3'].map(key => cfg[key]).filter(Boolean);
    const changed = key => {
      if (cue[key] === undefined || defaults[key] === undefined) return false;
      const a = cue[key], b = defaults[key];
      if (typeof a === 'number' || typeof b === 'number') {
        return Number.isFinite(Number(a)) && Number.isFinite(Number(b))
          ? Math.abs(Number(a) - Number(b)) > 0.001
          : String(a) !== String(b);
      }
      return String(a) !== String(b);
    };
    const number = (key, fallback) => Number.isFinite(Number(cue[key])) ? Number(cue[key]) : fallback;
    const color = value => /^#[0-9a-f]{6}$/i.test(String(value || '')) ? String(value) : null;

    if (changed('fontFamily')) {
      const family = String(cue.fontFamily).split(',')[0].trim().replace(/^['"]|['"]$/g, '');
      if (family) tiers.forEach(tier => { tier.font = family; });
    }
    if (changed('fontSize')) {
      const baseline = Math.max(1, Number(defaults.fontSize) || 1);
      const scale = Math.max(0.25, Math.min(3, number('fontSize', baseline) / baseline));
      tiers.forEach(tier => { tier.size = Math.max(10, Math.min(96, Number(tier.size || 24) * scale)); });
    }
    if (changed('fontWeight')) {
      const weight = Math.max(300, Math.min(900, number('fontWeight', 700)));
      tiers.forEach(tier => { tier.weight = weight; });
    }
    if (changed('italic')) tiers.forEach(tier => { tier.italic = Boolean(cue.italic); });
    if (changed('uppercase')) tiers.forEach(tier => { tier.uppercase = Boolean(cue.uppercase); });
    if (changed('color')) {
      const next = color(cue.color);
      if (next) tiers.forEach(tier => { tier.color = next; });
    }
    if (changed('strokeWidth')) {
      const width = Math.max(0, Math.min(12, number('strokeWidth', 0)));
      tiers.forEach(tier => { tier.strokeWidth = width; });
    }
    if (changed('strokeColor')) {
      const next = color(cue.strokeColor);
      if (next) tiers.forEach(tier => {
        tier.strokeColor = next;
        // Picking a stroke colour in the UI should activate its displayed default width.
        if (!changed('strokeWidth') && Number(cue.strokeWidth) > 0) {
          tier.strokeWidth = Math.max(0, Math.min(12, Number(cue.strokeWidth)));
        }
      });
    }
    if (changed('letterSpacing')) {
      const spacing = Math.max(-0.08, Math.min(0.25, number('letterSpacing', 0)));
      tiers.forEach(tier => { tier.letterSpacing = spacing; });
    }
    if (changed('lineHeight')) {
      cfg.position.lineGapEm = Math.max(-0.65, Math.min(1.2, number('lineHeight', 1.15) - 1.15));
    }
    if (changed('gradient')) tiers.forEach(tier => { tier.gradientEnabled = Boolean(cue.gradient); });
    if (changed('gradTo')) {
      const next = color(cue.gradTo);
      if (next) tiers.forEach(tier => { tier.grad2 = next; });
    }

    const fx = cfg.effects || (cfg.effects = {});
    if (changed('bgOpacity')) {
      const opacity = Math.max(0, Math.min(100, number('bgOpacity', 0))) / 100;
      fx.pillEnabled = opacity > 0;
      fx.pillOpacity = opacity;
    }
    if (changed('bgColor')) {
      const next = color(cue.bgColor);
      if (next) fx.pillColor = next;
    }
    if (changed('bgRadius')) fx.pillRadius = Math.max(0, Math.min(40, number('bgRadius', 10)));

    if (changed('shadowOpacity')) {
      const opacity = Math.max(0, Math.min(100, number('shadowOpacity', 0))) / 100;
      fx.shadowEnabled = opacity > 0;
      fx.shadowOpacity = opacity;
    }
    if (changed('shadowBlur')) fx.shadowBlur = Math.max(0, Math.min(48, number('shadowBlur', 12)));
    if (changed('shadowDist')) fx.shadowOffsetY = Math.max(-24, Math.min(32, number('shadowDist', 4)));
    if (changed('shadowColor')) {
      const next = color(cue.shadowColor);
      if (next) fx.shadowColor = next;
    }

    if (changed('glowIntensity')) {
      const intensity = Math.max(0, Math.min(100, number('glowIntensity', 0))) / 100;
      tiers.forEach(tier => {
        tier.glowEnabled = intensity > 0;
        tier.glowOpacity = intensity;
      });
    }
    if (changed('glowRange')) {
      const blur = Math.max(0, Math.min(48, number('glowRange', 14)));
      tiers.forEach(tier => { tier.glowBlur = blur; });
    }
    if (changed('glowColor')) {
      const next = color(cue.glowColor);
      if (next) tiers.forEach(tier => { tier.glowColor = next; });
    }
    return cfg;
  }


  const LEGACY_ALIASES = Object.freeze({
    gana_clean: 'clean_word_drop',
    gana_kinetic: 'ac_yellow_glow_bg',
    gana_editorial: 'clip9_emerald_serif_editorial',
    gana_podcast: 'ac_auto_cap_2_red',
    gana_cinematic_depth: 'ac_blockbuster',
    gana_editorial_italic: 'clip9_emerald_serif_editorial',
    gana_cinematic_kinetic: 'ac_yellow_glow_bg',
    gana_mask_rise: 'ac_blockbuster',
    gana_command_bar: 'clean_word_drop',
    gana_metric_counter: 'ac_auto_cap_2_red',
    gana_hormozi_bold: 'ac_beast_vermilion_red',
    KINETIC_DUAL_LAYER_REFERENCE_V1: 'clip5a_orange_3d_editorial'
  });

  function resolveId(id) {
    const raw = String(id || '').trim();
    if (BY_ID.has(raw)) return raw;
    if (LEGACY_ALIASES[raw] && BY_ID.has(LEGACY_ALIASES[raw])) return LEGACY_ALIASES[raw];
    return DEFAULT_ID;
  }

  function getById(id) {
    return BY_ID.get(resolveId(id)) || TEMPLATES[0];
  }

  function cloneStyle(id) {
    return { ...getById(id).style };
  }

  function applyToCaption(caption, id, options = {}) {
    if (!caption || typeof caption !== 'object') return null;
    const template = getById(id);
    const preservePosition = options.preservePosition === true;
    const oldX = caption.x;
    const oldY = caption.y;
    Object.assign(caption, cloneStyle(template.id));
    // A previous custom editor animation forces Studio V2 onto its generic legacy
    // renderer. Applying a canonical template must clear that stale payload so the
    // selected template is actually rendered by the canonical preview/export path.
    delete caption.customAnimationData;
    caption.tplId = template.id;
    caption.templateId = template.id;
    caption.ganaTemplateVersion = 3;
    delete caption.exactTemplateId;
    if (preservePosition) {
      if (Number.isFinite(Number(oldX))) caption.x = Number(oldX);
      if (Number.isFinite(Number(oldY))) caption.y = Number(oldY);
    }
    return template;
  }

  function migrateCaption(caption) {
    if (!caption || typeof caption !== 'object') return false;
    const oldId = caption.tplId || caption.templateId || caption.exactTemplateId || '';
    const resolved = resolveId(oldId);
    if (oldId !== resolved || caption.ganaTemplateVersion !== 3) {
      Object.assign(caption, cloneStyle(resolved));
      caption.tplId = resolved;
      caption.templateId = resolved;
      delete caption.exactTemplateId;
      caption.ganaTemplateVersion = 3;
      return true;
    }
    return false;
  }

  function migrateProject(project) {
    if (!project || typeof project !== 'object') return { changed: false, migratedCaptions: 0 };
    if (!Array.isArray(project.captions)) project.captions = [];
    let migratedCaptions = 0;
    project.captions.forEach(caption => {
      if (migrateCaption(caption)) migratedCaptions += 1;
    });
    const versionChanged = project.ganaTemplateSystemVersion !== 3;
    project.ganaTemplateSystemVersion = 3;
    return { changed: versionChanged || migratedCaptions > 0, migratedCaptions };
  }

  function getAll() {
    return TEMPLATES.slice();
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderCardHtml(template) {
    const item = getById(template?.id);
    const c = item.canonical;
    const t1 = c.tier1 || {};
    const t2 = c.tier2 || t1;
    const t3 = c.tier3 || null;
    const fx = c.effects || {};
    const lines = String(c.sampleText || item.name).split(/\n+/).slice(0, 3);
    const pillBg = fx.pillEnabled
      ? 'background:' + (fx.pillColor || '#111827') + ';padding:6px 10px;border-radius:' + (fx.pillRadius || 10) + 'px;'
      : '';
    const makeLine = (text, tier, isAccent) => {
      const ff = "'" + (tier.font || 'Inter') + "', 'Noto Sans Telugu', sans-serif";
      const fw = tier.weight || 700;
      const fs = Math.max(9, Math.min(20, Math.round((tier.size || 20) * 0.45)));
      const it = tier.italic ? 'font-style:italic;' : '';
      const up = tier.uppercase ? 'text-transform:uppercase;' : '';
      const glow = tier.glowEnabled ? ('0 0 ' + Math.min(16, tier.glowBlur || 10) + 'px ' + (tier.glowColor || '#fff') + ',') : '';
      const colorCss = tier.gradientEnabled
        ? 'background:linear-gradient(90deg,' + (tier.grad1 || '#FEF08A') + ',' + (tier.grad2 || '#F59E0B') + ',' + (tier.grad3 || '#EA580C') + ');-webkit-background-clip:text;background-clip:text;color:transparent;'
        : 'color:' + (tier.color || '#FFFFFF') + ';';
      const dot = tier.accentDot ? '<span style="color:' + (tier.accentDotColor || '#FF6B1A') + '">.</span>' : '';
      return '<span style="font-family:' + ff + ';font-weight:' + fw + ';font-size:' + fs + 'px;line-height:1.05;' + it + up + colorCss + 'text-shadow:' + glow + '0 2px 6px rgba(0,0,0,.85);">' + escapeHtml(text) + dot + '</span>';
    };
    const l1 = lines[0] ? makeLine(lines[0], t1, false) : '';
    const l2 = lines[1] ? makeLine(lines[1], t2, true) : '';
    const l3 = lines[2] ? makeLine(lines[2], t3 || t1, false) : '';
    return '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;max-width:100%;text-align:center;' + pillBg + '">' +
      l1 + l2 + l3 +
      '</div>';
  }

  function renderPreviewToCanvas(canvas, template, width = 480, height = 300) {
    if (!canvas || typeof canvas.getContext !== 'function') return false;
    const item = getById(template?.id || template);
    const tpl = item?.canonical;
    if (!tpl || typeof engine.renderCaptionFrame !== 'function') return false;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#070910');
    grad.addColorStop(1, '#121626');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    const text = String(tpl.sampleText || item.name);
    const tokens = text.replace(/\n+/g, ' ').trim().split(/\s+/).filter(Boolean);
    const stepMs = Math.max(250, Math.round(2400 / Math.max(1, tokens.length)));
    const words = tokens.map((word, idx) => ({
      id: 'pv_w_' + idx,
      text: word,
      displayText: word,
      startMs: idx * stepMs,
      endMs: (idx + 1) * stepMs,
      start: (idx * stepMs) / 1000,
      end: ((idx + 1) * stepMs) / 1000
    }));
    const thumbCap = {
      id: 'preview_' + item.id,
      text,
      start: 0,
      end: 3.5,
      startMs: 0,
      endMs: 3500,
      words
    };
    engine.renderCaptionFrame(ctx, width, height, 1.4, thumbCap, tpl);
    return true;
  }

  const api = Object.freeze({
    version: 3,
    templates: TEMPLATES,
    styleFields: STYLE_FIELDS,
    legacyAliases: LEGACY_ALIASES,
    getAll,
    getById,
    resolveId,
    cloneStyle,
    applySharedStyleOverrides,
    applyToCaption,
    migrateCaption,
    migrateProject,
    renderCardHtml,
    renderPreviewToCanvas
  });

  root.GanaFiveTemplates = api;
  if (root.GanaRenderSpec?.setTemplateSpecs) root.GanaRenderSpec.setTemplateSpecs(TEMPLATES);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
