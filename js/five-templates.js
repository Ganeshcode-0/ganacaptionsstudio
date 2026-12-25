'use strict';

/**
 * Canonical five-template library for Gana Captions Studio.
 *
 * Templates are presentation policies only. They may change typography,
 * placement and effects; they must never modify caption text, word timing,
 * transcript source, or caption boundaries.
 */
(function attachGanaFiveTemplates(root) {
  const STYLE_FIELDS = Object.freeze([
    'fontFamily', 'fontSize', 'fontWeight', 'italic', 'uppercase', 'color',
    'gradient', 'gradTo', 'highlightColor', 'highlightStyle', 'strokeWidth',
    'strokeColor', 'shadowOpacity', 'shadowBlur', 'shadowDist', 'shadowColor',
    'glowIntensity', 'glowRange', 'glowColor', 'bgOpacity', 'bgColor',
    'bgRadius', 'animIn', 'animOut', 'animLoop', 'animDur', 'x', 'y',
    'behindPerson', 'activeWordBackground', 'activeWordTextColor'
  ]);

  const TEMPLATES = Object.freeze([
    {
      id: 'gana_clean',
      name: 'Gana Clean',
      category: 'Essential',
      order: 1,
      description: 'High-contrast, stable captions for everyday speech and every supported script.',
      preview: 'Clear words',
      style: Object.freeze({
        templateId: 'gana_clean',
        fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
        fontSize: 34,
        fontWeight: 800,
        italic: false,
        uppercase: false,
        color: '#FFFFFF',
        gradient: false,
        highlightColor: '#FACC15',
        highlightStyle: 'background',
        activeWordBackground: '#FACC15',
        activeWordTextColor: '#111111',
        strokeWidth: 1.5,
        strokeColor: '#07090F',
        shadowOpacity: 82,
        shadowBlur: 10,
        shadowDist: 3,
        shadowColor: '#000000',
        glowIntensity: 0,
        bgOpacity: 0,
        bgColor: '#07090F',
        bgRadius: 8,
        animIn: 'none',
        animOut: 'none',
        animDur: 0.12,
        x: 50,
        y: 76,
        behindPerson: false
      }),
      spec: Object.freeze({
        animation: { type: 'none', entryMs: 120, exitMs: 90 },
        safeZone: { left: 6, right: 6, top: 12, bottom: 16 },
        layout: { maxLines: 2, maxWidthPct: 88, stableBlock: true },
        words: { highlight: 'single', scale: 1, preserveOrder: true }
      })
    },
    {
      id: 'gana_kinetic',
      name: 'Gana Kinetic',
      category: 'Dynamic',
      order: 2,
      description: 'A controlled word pop; the caption block never jumps around the screen.',
      preview: 'One word pops',
      style: Object.freeze({
        templateId: 'gana_kinetic',
        fontFamily: "'Montserrat', 'Noto Sans Telugu', sans-serif",
        fontSize: 38,
        fontWeight: 900,
        italic: false,
        uppercase: false,
        color: '#FFFFFF',
        gradient: false,
        highlightColor: '#FF9F1C',
        highlightStyle: 'background',
        activeWordBackground: '#FF9F1C',
        activeWordTextColor: '#090A0E',
        strokeWidth: 1.25,
        strokeColor: '#07090F',
        shadowOpacity: 88,
        shadowBlur: 12,
        shadowDist: 4,
        shadowColor: '#000000',
        glowIntensity: 0,
        bgOpacity: 0,
        bgRadius: 9,
        animIn: 'none',
        animOut: 'none',
        animDur: 0.12,
        x: 50,
        y: 70,
        behindPerson: false
      }),
      spec: Object.freeze({
        animation: { type: 'spring_pop_highlight', entryMs: 100, exitMs: 80 },
        safeZone: { left: 6, right: 6, top: 12, bottom: 18 },
        layout: { maxLines: 2, maxWidthPct: 88, stableBlock: true },
        words: { highlight: 'single', scale: 1.08, preserveOrder: true }
      })
    },
    {
      id: 'gana_editorial',
      name: 'Gana Editorial',
      category: 'Editorial',
      order: 3,
      description: 'A restrained editorial hierarchy with a single accent word and stable line breaks.',
      preview: 'Editorial focus',
      style: Object.freeze({
        templateId: 'gana_editorial',
        fontFamily: "'DM Sans', 'Noto Sans Telugu', sans-serif",
        fontSize: 34,
        fontWeight: 600,
        italic: false,
        uppercase: false,
        color: '#F7F3EA',
        gradient: false,
        highlightColor: '#EBCB83',
        highlightStyle: 'text',
        activeWordBackground: '#EBCB83',
        activeWordTextColor: '#15110A',
        strokeWidth: 0.5,
        strokeColor: '#07090F',
        shadowOpacity: 65,
        shadowBlur: 12,
        shadowDist: 2,
        shadowColor: '#000000',
        glowIntensity: 0,
        bgOpacity: 0,
        bgRadius: 8,
        animIn: 'none',
        animOut: 'none',
        animDur: 0.16,
        x: 50,
        y: 66,
        behindPerson: false
      }),
      spec: Object.freeze({
        animation: { type: 'word_fade', entryMs: 140, exitMs: 100 },
        safeZone: { left: 7, right: 7, top: 14, bottom: 18 },
        layout: { maxLines: 2, maxWidthPct: 86, stableBlock: true },
        words: { highlight: 'text', scale: 1, preserveOrder: true }
      })
    },
    {
      id: 'gana_podcast',
      name: 'Gana Podcast',
      category: 'Speaker',
      order: 4,
      description: 'A compact, high-contrast caption panel for interviews and talking-head videos.',
      preview: 'Podcast speech',
      style: Object.freeze({
        templateId: 'gana_podcast',
        fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
        fontSize: 32,
        fontWeight: 700,
        italic: false,
        uppercase: false,
        color: '#FFFFFF',
        gradient: false,
        highlightColor: '#5FE3EE',
        highlightStyle: 'background',
        activeWordBackground: '#5FE3EE',
        activeWordTextColor: '#081317',
        strokeWidth: 0,
        strokeColor: '#07090F',
        shadowOpacity: 72,
        shadowBlur: 10,
        shadowDist: 2,
        shadowColor: '#000000',
        glowIntensity: 0,
        bgOpacity: 78,
        bgColor: '#101820',
        bgRadius: 12,
        animIn: 'none',
        animOut: 'none',
        animDur: 0.14,
        x: 50,
        y: 80,
        behindPerson: false
      }),
      spec: Object.freeze({
        animation: { type: 'word_fade', entryMs: 120, exitMs: 100 },
        safeZone: { left: 6, right: 6, top: 14, bottom: 10 },
        layout: { maxLines: 2, maxWidthPct: 88, stableBlock: true },
        words: { highlight: 'background', scale: 1, preserveOrder: true }
      })
    },
    {
      id: 'gana_cinematic_depth',
      name: 'Gana Cinematic Depth',
      category: 'Depth',
      order: 5,
      description: 'A restrained depth style. Behind-person text falls back to front when masking is unavailable.',
      preview: 'Cinematic depth',
      style: Object.freeze({
        templateId: 'gana_cinematic_depth',
        fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
        fontSize: 42,
        fontWeight: 800,
        italic: false,
        uppercase: false,
        color: '#FFFFFF',
        gradient: false,
        highlightColor: '#5FE3D9',
        highlightStyle: 'text',
        activeWordBackground: '#5FE3D9',
        activeWordTextColor: '#081313',
        strokeWidth: 1.5,
        strokeColor: '#07090F',
        shadowOpacity: 90,
        shadowBlur: 16,
        shadowDist: 5,
        shadowColor: '#000000',
        glowIntensity: 0,
        bgOpacity: 0,
        bgRadius: 8,
        animIn: 'none',
        animOut: 'none',
        animDur: 0.16,
        x: 50,
        y: 58,
        behindPerson: true
      }),
      spec: Object.freeze({
        animation: { type: 'word_fade', entryMs: 140, exitMs: 100, defaultMaskLayer: 'behind' },
        defaultMaskLayer: 'behind',
        safeZone: { left: 6, right: 6, top: 16, bottom: 16 },
        layout: { maxLines: 2, maxWidthPct: 88, stableBlock: true },
        words: { highlight: 'text', scale: 1, preserveOrder: true },
        masking: { optional: true, fallback: 'front' }
      })
    }
  ]);

  const BY_ID = new Map(TEMPLATES.map(item => [item.id, item]));

  const LEGACY_ALIASES = Object.freeze({
    gana_editorial_italic: 'gana_editorial',
    gana_cinematic_kinetic: 'gana_kinetic',
    gana_mask_rise: 'gana_cinematic_depth',
    gana_command_bar: 'gana_clean',
    gana_metric_counter: 'gana_podcast',
    gana_hormozi_bold: 'gana_kinetic',
    KINETIC_DUAL_LAYER_REFERENCE_V1: 'gana_cinematic_depth',
    sapphire_script_glow: 'gana_editorial',
    molten_gold_sparkle: 'gana_editorial',
    flame_dot_creator: 'gana_kinetic',
    clean_word_drop: 'gana_clean',
    clip5a_orange_3d_editorial: 'gana_kinetic',
    clip6a_periwinkle_glow_stack: 'gana_editorial',
    clip6b_tri_layer_blue_sandwich: 'gana_cinematic_depth',
    clip7_condensed_slam_sequence: 'gana_kinetic',
    clip8_violet_type_script: 'gana_editorial',
    ac_beast_vermilion_red: 'gana_kinetic',
    ac_purple_glow: 'gana_kinetic',
    ac_yellow_glow_bg: 'gana_clean',
    ac_auto_cap_2_red: 'gana_kinetic',
    ac_blockbuster: 'gana_cinematic_depth',
    ac_rose_love: 'gana_editorial',
    clip9_emerald_serif_editorial: 'gana_editorial',
    real_estate: 'gana_cinematic_depth',
    tpl_flashy: 'gana_kinetic',
    tpl_gap_cut: 'gana_editorial',
    tpl_bouncy_trendy: 'gana_kinetic',
    tpl_attention: 'gana_kinetic',
    tpl_trading_bro: 'gana_podcast',
    tpl_portugal: 'gana_clean',
    pro_crazy: 'gana_kinetic',
    tpl_devin_jatho_2: 'gana_podcast',
    tpl_new_delhi: 'gana_clean',
    tpl_risk_taker: 'gana_kinetic',
    tpl_devin_jatho: 'gana_podcast',
    tpl_ishowspeed: 'gana_kinetic',
    tpl_tech_bro: 'gana_clean',
    tpl_shadow_text: 'gana_clean',
    tpl_aura_glow: 'gana_editorial',
    tpl_foodie_2: 'gana_podcast',
    tpl_word_by_word: 'gana_kinetic',
    tpl_ramish: 'gana_editorial',
    tpl_fire: 'gana_kinetic',
    pro_real_shamani: 'gana_podcast',
    pro_business: 'gana_clean',
    tpl_tokyo: 'gana_editorial',
    tpl_ink_card: 'gana_clean',
    tpl_elite: 'gana_editorial',
    tpl_focus: 'gana_clean',
    tpl_afterglow: 'gana_editorial',
    pro_transparent: 'gana_clean',
    tpl_trendy_2: 'gana_kinetic',
    tpl_viral: 'gana_kinetic',
    tpl_spotlight: 'gana_kinetic',
    tpl_green_pop: 'gana_kinetic',
    tpl_duo: 'gana_podcast',
    tpl_glass: 'gana_clean',
    tpl_simple: 'gana_clean',
    tpl_podcast: 'gana_podcast',
    pro_after_edit: 'gana_clean',
    tpl_foodie: 'gana_podcast',
    tpl_marker: 'gana_clean',
    tpl_creative: 'gana_editorial',
    tpl_frame_pop: 'gana_kinetic',
    pro_gamer: 'gana_kinetic',
    tpl_ripple: 'gana_kinetic',
    tpl_gaming: 'gana_kinetic',
    tpl_skyline: 'gana_editorial'
  });

  function resolveId(id) {
    const raw = String(id || '').trim();
    if (BY_ID.has(raw)) return raw;
    if (LEGACY_ALIASES[raw]) return LEGACY_ALIASES[raw];
    // Unknown/custom IDs are deliberately migrated to the reliable default.
    return 'gana_clean';
  }

  function getById(id) {
    return BY_ID.get(resolveId(id)) || BY_ID.get('gana_clean');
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
    caption.tplId = template.id;
    caption.templateId = template.id;
    caption.ganaTemplateVersion = 1;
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
    let changed = false;
    const template = getById(resolved);
    // Replace legacy visual fields, but do not touch text, words, start/end,
    // millisecond boundaries, speaker identity, or transcript provenance.
    if (oldId !== resolved || caption.ganaTemplateVersion !== 1) {
      Object.assign(caption, cloneStyle(resolved));
      caption.tplId = resolved;
      caption.templateId = resolved;
      delete caption.exactTemplateId;
      caption.ganaTemplateVersion = 1;
      changed = true;
    }
    return changed;
  }

  function migrateProject(project) {
    if (!project || typeof project !== 'object') return { changed: false, migratedCaptions: 0 };
    if (!Array.isArray(project.captions)) project.captions = [];
    let migratedCaptions = 0;
    project.captions.forEach(caption => {
      if (migrateCaption(caption)) migratedCaptions += 1;
    });
    const versionChanged = project.ganaTemplateSystemVersion !== 1;
    project.ganaTemplateSystemVersion = 1;
    return { changed: versionChanged || migratedCaptions > 0, migratedCaptions };
  }

  function getAll() {
    return TEMPLATES.slice();
  }

  function renderCardHtml(template) {
    const item = getById(template?.id);
    const style = item.style;
    const color = style.highlightColor || style.color;
    const textColor = style.color || '#FFFFFF';
    const bg = style.bgOpacity > 0
      ? 'background:' + style.bgColor + ';padding:8px 11px;border-radius:' + style.bgRadius + 'px;'
      : '';
    const words = {
      gana_clean: ['THIS IS', 'CLEAR'],
      gana_kinetic: ['MAKE IT', 'MOVE'],
      gana_editorial: ['A STORY', 'MATTERS'],
      gana_podcast: ['TALK', 'CLEARLY'],
      gana_cinematic_depth: ['BEHIND', 'THE WORD']
    }[item.id];
    return '<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;max-width:100%;text-align:center;' + bg + '">' +
      '<span style="font-family:' + style.fontFamily + ';font-weight:' + style.fontWeight + ';font-size:clamp(9px,3vw,15px);line-height:1.05;color:' + textColor + ';text-shadow:0 2px 6px rgba(0,0,0,.8)">' + words[0] + '</span>' +
      '<span style="font-family:' + style.fontFamily + ';font-weight:' + style.fontWeight + ';font-size:clamp(11px,3.5vw,19px);line-height:1.05;color:' + color + ';text-shadow:0 2px 8px rgba(0,0,0,.7)">' + words[1] + '</span>' +
      '</div>';
  }

  const api = Object.freeze({
    version: 1,
    templates: TEMPLATES,
    styleFields: STYLE_FIELDS,
    legacyAliases: LEGACY_ALIASES,
    getAll,
    getById,
    resolveId,
    cloneStyle,
    applyToCaption,
    migrateCaption,
    migrateProject,
    renderCardHtml
  });

  root.GanaFiveTemplates = api;
  if (root.GanaRenderSpec?.setTemplateSpecs) root.GanaRenderSpec.setTemplateSpecs(TEMPLATES);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
