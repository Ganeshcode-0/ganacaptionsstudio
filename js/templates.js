/**
 * Gana Caption Studio - Official Premium Caption Template Library
 * Strictly implements the 5 verified design specifications:
 * 1. Editorial Italic (gana_editorial_italic)
 * 2. Cinematic Kinetic (gana_cinematic_kinetic)
 * 3. Mask Rise (gana_mask_rise)
 * 4. Command Bar (gana_command_bar)
 * 5. Metric Counter (gana_metric_counter)
 *
 * ALL DEMO TEMPLATES REMOVED PER USER SPECIFICATION.
 */

const GANA_PREMIUM_SPEC = {
  schemaVersion: "1.0.0",
  name: "Gana Caption Studio - Premium Caption Templates",
  meta: {
    status: "Production Verified Design Specification",
    units: "Sizes written 'cqw' are percent of video frame WIDTH (1cqw = 1% of frame width).",
    timing: "Word timing comes directly from transcription provider (Gemini 3.5 / Sarvam AI).",
    fontsRequired: [
      { family: "Inter", weights: [500, 600, 800] },
      { family: "Instrument Serif", styles: ["normal", "italic"], weights: [400] },
      { family: "Poppins", weights: [800, 900] },
      { family: "JetBrains Mono", weights: [500] },
      { family: "Noto Sans Telugu", weights: [600, 800], use: "Telugu fallback" }
    ],
    googleFontsUrl: "https://fonts.googleapis.com/css2?family=Inter:wght@500;600;800&family=Instrument+Serif:ital@0;1&family=Poppins:wght@800;900&family=JetBrains+Mono:wght@500&family=Noto+Sans+Telugu:wght@600;800&display=swap"
  },
  easing: {
    expoOut: "cubic-bezier(.16,1,.3,1)",
    overshoot: "cubic-bezier(.34,1.56,.64,1)",
    easeInOutCubic: "cubic-bezier(.645,.045,.355,1)",
    cubicOut: "cubic-bezier(.215,.61,.355,1)",
    cubicIn: "cubic-bezier(.55,.055,.675,.19)",
    linear: "linear",
    easeOut: "ease-out",
    easeInOut: "ease-in-out"
  },
  accentPalettes: {
    default: "indigo",
    palettes: {
      indigo: ["#6366f1", "#22d3ee"],
      emerald: ["#10b981", "#a3e635"],
      orange: ["#f97316", "#facc15"],
      pink: ["#ec4899", "#8b5cf6"]
    },
    usedBy: [
      "gana_mask_rise",
      "gana_command_bar",
      "gana_metric_counter"
    ]
  },
  animationPresets: {
    entrance: {
      fadeCubicIn: {
        label: "Fade cubic in",
        easing: "cubicOut",
        keyframes: [{ opacity: 0 }, { opacity: 1 }]
      },
      scalePop: {
        label: "Scale pop",
        easing: "overshoot",
        keyframes: [{ opacity: 0, transform: "scale(.6)" }, { opacity: 1, transform: "scale(1)" }]
      },
      overshootPositionScale: {
        label: "Overshoot position and scale",
        easing: "overshoot",
        keyframes: [
          { opacity: 0, transform: "translateY(5cqw) scale(.85)" },
          { opacity: 1, transform: "translateY(0) scale(1)" }
        ]
      }
    },
    exit: {
      gaussianBlurFadeEased: {
        label: "Gaussian blur and fade eased",
        easing: "easeInOutCubic",
        params: { blurPx: 3 },
        keyframes: [
          { opacity: 1, filter: "blur(0px)" },
          { opacity: 0, filter: "blur(3px)" }
        ]
      },
      cubicFade: {
        label: "Cubic fade",
        easing: "cubicIn",
        keyframes: [{ opacity: 1 }, { opacity: 0 }]
      },
      scaleDownExit: {
        label: "Scale-down exit",
        easing: "easeInOutCubic",
        keyframes: [
          { opacity: 1, transform: "scale(1)" },
          { opacity: 0, transform: "scale(.8)" }
        ]
      }
    }
  }
};

const CLEAN_DEFAULT_TEMPLATE = {
  id: 'clean_default',
  name: 'Clean Default',
  category: 'Default',
  order: 0,
  desc: 'Crisp white bold text with dark outline, subtle shadow & Telugu fallback — clean starter preset.',
  style: {
    templateId: 'clean_default',
    fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
    fontSize: 30,
    fontWeight: '800',
    fontStyle: 'normal',
    textAlign: 'center',
    color: '#ffffff',
    highlightColor: '#ffe600',
    secondaryColor: '#e2e8f0',
    highlightStyle: 'color',
    hasOutline: true,
    strokeColor: '#000000',
    strokeWidth: 3,
    hasShadow: true,
    shadowBlur: 10,
    shadowColor: 'rgba(0, 0, 0, 0.85)',
    shadowX: 0,
    shadowY: 2,
    hasBubble: false,
    bubbleColor: 'rgba(0, 0, 0, 0.72)',
    bubbleOpacity: 0.85,
    bubbleRadius: 10,
    bubblePadX: 16,
    bubblePadY: 8,
    animation: 'none',
    exitAnimation: 'none',
    animationSpeed: 1.0,
    textTransform: 'none',
    letterSpacing: '0em',
    lineHeight: 1.2,
    maxWidthPct: 86,
    y: 80,
    x: 50,
    opacity: 1
  }
};

/**
 * The 5 Official Premium Caption Templates
 */
const CAPTION_TEMPLATES = [
  // =========================================================================
  // TEMPLATE 1: Editorial Italic
  // =========================================================================
  {
    id: 'gana_editorial_italic',
    name: 'Editorial Italic',
    category: 'Editorial',
    order: 1,
    desc: 'Editorial elegance: Instrument Serif italic hero punch with clean Inter before/after phrasing',
    style: {
      templateId: 'gana_editorial_italic',
      fontFamily: "'Instrument Serif', 'Noto Sans Telugu', serif",
      fontSize: 34,
      fontWeight: '400',
      fontStyle: 'italic',
      color: '#ffffff',
      highlightColor: '#ffffff',
      secondaryColor: '#f3ede2',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 20,
      shadowColor: 'rgba(0, 0, 0, 0.45)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'editorial_italic',
      entrancePreset: 'fadeCubicIn',
      exitAnimation: 'blurfade',
      exitPreset: 'gaussianBlurFadeEased',
      textTransform: 'none',
      letterSpacing: '-0.02em',
      y: 50,
      x: 50
    },
    spec: {
      layout: {
        anchor: { top: "50%", left: 0, right: 0 },
        direction: "column",
        align: "center",
        gap: "1cqw",
        paddingX: "6cqw",
        structure: ["beforeLine", "keyword", "afterLine"],
        reserveHeight: { beforeLine: "1.3em", keyword: ".95em", afterLine: "1.3em" }
      },
      layers: {
        beforeLine: {
          font: "Inter",
          weight: 500,
          size: "4.8cqw",
          letterSpacing: ".04em",
          color: "#f3ede2",
          textShadow: "0 1px 14px rgba(0,0,0,.35)"
        },
        afterLine: {
          font: "Inter",
          weight: 500,
          size: "4.8cqw",
          letterSpacing: ".04em",
          color: "#f3ede2",
          textShadow: "0 1px 14px rgba(0,0,0,.35)"
        },
        keyword: {
          font: "Instrument Serif",
          style: "italic",
          weight: 400,
          size: "25cqw",
          lineHeight: 0.95,
          letterSpacing: "-.02em",
          color: "#ffffff",
          textShadow: "0 4px 30px rgba(0,0,0,.35)"
        }
      },
      telugu: {
        layers: {
          keyword: {
            font: "Noto Sans Telugu",
            style: "normal",
            weight: 800,
            size: "16cqw",
            letterSpacing: "0"
          }
        }
      }
    }
  },

  // =========================================================================
  // TEMPLATE 2: Cinematic Kinetic
  // =========================================================================
  {
    id: 'gana_cinematic_kinetic',
    name: 'Cinematic Kinetic',
    category: 'Cinematic',
    order: 2,
    desc: '4-Position cycling kinetic typography: bold Poppins 900 keyword with staggered entrance and blur fade',
    style: {
      templateId: 'gana_cinematic_kinetic',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#f3ede2',
      highlightColor: '#ffffff',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 14,
      shadowColor: 'rgba(0, 0, 0, 0.4)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'cinematic_kinetic',
      entrancePreset: 'fadeCubicIn',
      exitAnimation: 'blurfade',
      exitPreset: 'gaussianBlurFadeEased',
      textTransform: 'lowercase',
      letterSpacing: '-0.05em',
      y: 46,
      x: 50
    },
    spec: {
      layout: {
        direction: "column",
        structure: ["beforeLine", "keyword", "afterLine"],
        positionsByPhraseIndex: {
          cycle: true,
          positions: [
            { top: "36%", left: 0, right: 0, align: "center", textAlign: "center" },
            { bottom: "20%", left: "7cqw", right: "7cqw", align: "flex-start", textAlign: "left" },
            { top: "18%", left: "7cqw", right: "7cqw", align: "flex-end", textAlign: "right" },
            { top: "46%", left: 0, right: 0, align: "center", textAlign: "center" }
          ]
        }
      },
      layers: {
        beforeLine: {
          font: "Poppins",
          weight: 800,
          size: "5.2cqw",
          letterSpacing: "-.01em",
          color: "#f3ede2",
          textShadow: "0 2px 12px rgba(0,0,0,.35)"
        },
        keyword: {
          font: "Poppins",
          weight: 900,
          size: "15cqw",
          lineHeight: 1.02,
          letterSpacing: "-.05em",
          color: "#ffffff",
          whiteSpace: "nowrap",
          textShadow: "0 2px 14px rgba(0,0,0,.35)"
        },
        afterLine: {
          font: "Poppins",
          weight: 800,
          size: "5.2cqw",
          letterSpacing: "-.01em",
          color: "#f3ede2",
          textShadow: "0 2px 12px rgba(0,0,0,.35)"
        }
      },
      telugu: {
        layers: {
          keyword: {
            font: "Noto Sans Telugu",
            weight: 800,
            letterSpacing: "0"
          }
        }
      }
    }
  },

  // =========================================================================
  // TEMPLATE 3: Mask Rise
  // =========================================================================
  {
    id: 'gana_mask_rise',
    name: 'Mask Rise',
    category: 'Mask FX',
    order: 3,
    desc: 'Editorial headline with glowing dot eyebrow badge, overflow-mask rising words, and gradient underline',
    style: {
      templateId: 'gana_mask_rise',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#6366f1',
      accent: 'indigo',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 16,
      shadowColor: 'rgba(0, 0, 0, 0.4)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'mask_rise',
      exitAnimation: 'blurfade',
      textTransform: 'none',
      letterSpacing: '-0.05em',
      y: 48,
      x: 50
    },
    spec: {
      accent: "indigo",
      layout: {
        anchor: { top: "48%", left: "8cqw", right: "8cqw" },
        direction: "column",
        align: "flex-start",
        textAlign: "left",
        gap: "3.4cqw",
        structure: ["eyebrow", "headline"]
      },
      layers: {
        eyebrow: {
          font: "JetBrains Mono",
          weight: 500,
          size: "2.5cqw",
          letterSpacing: ".12em",
          color: "rgba(255,255,255,.85)",
          background: "rgba(255,255,255,.08)",
          border: "1px solid rgba(255,255,255,.22)",
          radius: "9999px",
          padding: "1.1cqw 2.8cqw",
          dot: { size: "1.5cqw", color: "#6366f1", glow: "0 0 1.6cqw #6366f1" }
        },
        headline: {
          font: "Inter",
          weight: 800,
          size: "10.5cqw",
          letterSpacing: "-.05em",
          lineHeight: 1.08,
          color: "#ffffff"
        },
        keywordFill: {
          gradient: "linear-gradient(90deg, #6366f1, #22d3ee)",
          shine: "linear-gradient(100deg,transparent 35%,rgba(255,255,255,.9) 50%,transparent 65%)"
        },
        underline: {
          height: ".07em",
          gradient: "linear-gradient(90deg, #6366f1, #22d3ee)"
        }
      }
    }
  },

  // =========================================================================
  // TEMPLATE 4: Command Bar
  // =========================================================================
  {
    id: 'gana_command_bar',
    name: 'Command Bar',
    category: 'Command UI',
    order: 4,
    desc: 'Frosted floating spotlight terminal with ⌘K badge, typing cursor, and glowing keyword chip',
    style: {
      templateId: 'gana_command_bar',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 24,
      fontWeight: '600',
      color: '#ffffff',
      highlightColor: '#22d3ee',
      accent: 'indigo',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 24,
      shadowColor: 'rgba(0, 0, 0, 0.55)',
      hasBubble: true,
      bubbleColor: 'rgba(16,18,26,0.78)',
      bubbleRadius: 18,
      animation: 'command_bar',
      exitAnimation: 'scaledown',
      textTransform: 'none',
      letterSpacing: '-0.02em',
      y: 50,
      x: 50
    },
    spec: {
      accent: "indigo",
      layout: {
        anchor: { top: "50%", left: "6cqw", right: "6cqw" },
        structure: ["header", "text", "footer"]
      },
      layers: {
        bar: {
          padding: "3.6cqw 4cqw 3cqw",
          radius: "4.4cqw",
          background: "rgba(16,18,26,.74)",
          backdropFilter: "blur(18px) saturate(1.5)",
          border: "1px solid rgba(255,255,255,.14)",
          boxShadow: "0 3cqw 9cqw rgba(0,0,0,.4), inset 0 1px 0 rgba(255,255,255,.12)"
        },
        header: {
          font: "JetBrains Mono",
          weight: 500,
          size: "2.4cqw",
          color: "rgba(255,255,255,.55)",
          marginBottom: "2.8cqw",
          left: { kbd: "⌘ K" },
          right: { text: "captions" }
        },
        text: {
          font: "Inter",
          weight: 600,
          size: "6.4cqw",
          letterSpacing: "-.02em",
          lineHeight: 1.45,
          color: "#ffffff"
        },
        keywordChip: {
          padding: ".02em .4em",
          radius: ".36em",
          color: "#ffffff",
          background: "rgba(99,102,241,.22)",
          border: "1px solid rgba(99,102,241,.65)",
          glow: "0 0 3cqw rgba(99,102,241,.3)"
        },
        caret: {
          width: ".1em",
          height: "1em",
          color: "#6366f1"
        },
        footer: {
          font: "JetBrains Mono",
          weight: 500,
          size: "2.4cqw",
          color: "rgba(255,255,255,.55)",
          left: { text: "press enter to run" },
          right: { kbd: "↵" }
        }
      }
    }
  },

  // =========================================================================
  // TEMPLATE 5: Metric Counter
  // =========================================================================
  {
    id: 'gana_metric_counter',
    name: 'Metric Counter',
    category: 'Metric Data',
    order: 5,
    desc: 'Financial sparkline chart + high-impact metric counter with emerald gradient shine',
    style: {
      templateId: 'gana_metric_counter',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#10b981',
      accent: 'emerald',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 20,
      shadowColor: 'rgba(0, 0, 0, 0.45)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'metric_counter',
      exitAnimation: 'blurfade',
      textTransform: 'none',
      letterSpacing: '-0.02em',
      y: 48,
      x: 50
    },
    spec: {
      accent: "emerald",
      layout: {
        anchor: { top: "48%", left: "8cqw", right: "8cqw" },
        direction: "column",
        align: "center",
        textAlign: "center",
        gap: "2cqw",
        structure: ["eyebrow", "metric", "sparkline"]
      },
      layers: {
        eyebrow: {
          font: "JetBrains Mono",
          weight: 500,
          size: "2.8cqw",
          color: "rgba(255,255,255,.7)",
          letterSpacing: ".08em",
          textTransform: "uppercase"
        },
        metric: {
          number: { size: "22cqw", color: "#ffffff", margin: "0 .02em" },
          suffix: { size: "14cqw", marginTop: "5cqw", fill: "linear-gradient(90deg, #10b981, #a3e635)" }
        },
        fallbackWord: {
          font: "Inter",
          weight: 800,
          size: "17cqw",
          paddingX: "3cqw",
          fill: "linear-gradient(90deg, #10b981, #a3e635)",
          shine: "linear-gradient(100deg,transparent 35%,rgba(255,255,255,.9) 50%,transparent 65%)"
        },
        sparkline: {
          width: "58cqw",
          height: "11cqw",
          viewBox: "0 0 100 30",
          path: "M0 26 C12 24 18 20 28 21 S44 12 56 13 S76 6 100 3",
          strokeWidthPx: 3,
          strokeGradient: [
            { offset: 0, color: "#10b981", opacity: 0.25 },
            { offset: 1, color: "#a3e635", opacity: 1 }
          ],
          endDot: { size: "2.2cqw", color: "#a3e635" }
        }
      }
    }
  },

  // =========================================================================
  // TEMPLATE 6: Hormozi Viral Box
  // =========================================================================
  {
    id: 'gana_hormozi_bold',
    name: 'Hormozi Viral Box',
    category: 'Viral Pop',
    order: 6,
    desc: 'High-retention viral reel caption: bold uppercase Poppins with electric yellow/lime active word highlight box',
    style: {
      templateId: 'gana_hormozi_bold',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#ffe600',
      strokeColor: '#000000',
      strokeWidth: 2,
      shadowBlur: 14,
      shadowColor: 'rgba(0, 0, 0, 0.6)',
      hasBubble: true,
      bubbleColor: 'rgba(0, 0, 0, 0.75)',
      bubbleRadius: 8,
      bubblePadX: 14,
      bubblePadY: 6,
      animation: 'pop',
      exitAnimation: 'smooth',
      textTransform: 'uppercase',
      letterSpacing: '0.02em',
      y: 75,
      x: 50
    },
    spec: {
      layout: {
        anchor: { top: "75%", left: "6cqw", right: "6cqw" },
        direction: "row",
        align: "center",
        textAlign: "center"
      },
      layers: {
        text: {
          font: "Poppins",
          weight: 900,
          size: "9cqw",
          color: "#ffffff",
          textTransform: "uppercase"
        },
        highlightBox: {
          background: "#ffe600",
          color: "#000000",
          radius: "6px",
          padding: "2px 8px"
        }
      }
    }
  }
];

class TemplateManager {
  constructor() {
    this.storageKey = 'gana_custom_caption_templates_v2';
    this.customTemplates = [];
    try {
      const saved = localStorage.getItem(this.storageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) this.customTemplates = parsed;
      }
    } catch (e) {}
  }

  persistCustomTemplates() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.customTemplates));
    } catch (e) {}
  }

  getAllTemplates() {
    return [...CAPTION_TEMPLATES, ...this.customTemplates];
  }

  getCleanDefaultTemplate() {
    return CLEAN_DEFAULT_TEMPLATE;
  }

  getTemplateById(id) {
    if (!id || id === 'clean_default') return CLEAN_DEFAULT_TEMPLATE;
    const found = this.getAllTemplates().find(t => t.id === id);
    return found || CLEAN_DEFAULT_TEMPLATE;
  }

  resolveTemplateId(caption) {
    if (!caption) return 'clean_default';
    if (caption.templateId === 'clean_default') return 'clean_default';
    if (caption.templateId && String(caption.templateId).startsWith('tpl_custom_')) {
      return caption.templateId;
    }
    if (caption.templateId && CAPTION_TEMPLATES.some(t => t.id === caption.templateId)) {
      return caption.templateId;
    }
    if (caption.animation === 'editorial_italic') return 'gana_editorial_italic';
    if (caption.animation === 'cinematic_kinetic') return 'gana_cinematic_kinetic';
    if (caption.animation === 'mask_rise') return 'gana_mask_rise';
    if (caption.animation === 'command_bar') return 'gana_command_bar';
    if (caption.animation === 'metric_counter') return 'gana_metric_counter';
    if (caption.templateId === 'gana_hormozi_bold') return 'gana_hormozi_bold';
    if (!caption.templateId && caption.animation === 'pop') return 'gana_hormozi_bold';
    return 'clean_default';
  }

  getTemplatesByCategory(category) {
    const all = this.getAllTemplates();
    if (!category || category === 'All') return all;
    return all.filter(t => t.category === category);
  }

  getCategories() {
    return ['All', 'Custom', 'Editorial', 'Cinematic', 'Mask FX', 'Command UI', 'Metric Data', 'Viral Pop'];
  }

  addCustomTemplate(template) {
    if (!template.id) template.id = 'tpl_custom_' + Date.now();
    if (!template.category) template.category = 'Custom';
    this.customTemplates.unshift(template);
    this.persistCustomTemplates();
    return template;
  }

  updateCustomTemplate(id, updates) {
    const idx = this.customTemplates.findIndex(t => t.id === id);
    if (idx < 0) return null;
    const prev = this.customTemplates[idx];
    const merged = {
      ...prev,
      ...updates,
      id: prev.id,
      category: 'Custom',
      style: { ...(prev.style || {}), ...(updates.style || {}), templateId: prev.id }
    };
    this.customTemplates[idx] = merged;
    this.persistCustomTemplates();
    return merged;
  }

  duplicateCustomTemplate(id) {
    const src = this.getAllTemplates().find(t => t.id === id) || (id === 'clean_default' ? CLEAN_DEFAULT_TEMPLATE : null);
    if (!src) return null;
    const newId = 'tpl_custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5);
    const copy = {
      ...JSON.parse(JSON.stringify(src)),
      id: newId,
      name: `${src.name} (Copy)`,
      category: 'Custom'
    };
    if (copy.style) copy.style.templateId = newId;
    this.customTemplates.unshift(copy);
    this.persistCustomTemplates();
    return copy;
  }

  renameCustomTemplate(id, newName) {
    const clean = String(newName || '').trim();
    if (!clean) return null;
    return this.updateCustomTemplate(id, { name: clean });
  }

  addCustomTemplates(list) {
    if (!Array.isArray(list)) return;
    list.forEach((tpl, i) => {
      if (!tpl.id) tpl.id = 'tpl_custom_' + Date.now() + '_' + i;
      if (!tpl.category) tpl.category = 'Custom';
      this.customTemplates.unshift(tpl);
    });
    this.persistCustomTemplates();
  }

  deleteCustomTemplate(id) {
    this.customTemplates = this.customTemplates.filter(t => t.id !== id);
    this.persistCustomTemplates();
  }

  getPaletteColors(accentName = 'indigo') {
    const p = GANA_PREMIUM_SPEC.accentPalettes.palettes;
    const pair = p[accentName] || p.indigo;
    return {
      accent0: pair[0],
      accent1: pair[1],
      gradient: `linear-gradient(90deg, ${pair[0]}, ${pair[1]})`
    };
  }

  hexToRgb(hex) {
    if (!hex || !hex.startsWith('#')) return { r: 99, g: 102, b: 241 };
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return { r, g, b };
  }

  splitCaptionIntoPhrase(caption, scriptMode = 'original') {
    if (!caption) return { beforeWords: [], keyword: null, afterWords: [], words: [], isTelugu: false, beforeText: '', keywordText: '', afterText: '' };

    const splitTextEvenly = (textStr) => {
      const parts = (textStr || '').trim().split(/\s+/).filter(Boolean);
      const durPerWord = parts.length > 0 ? ((caption.end || 0) - (caption.start || 0)) / parts.length : 0;
      return parts.map((pt, i) => ({
        text: pt,
        start: (caption.start || 0) + (i * durPerWord),
        end: (caption.start || 0) + ((i + 1) * durPerWord)
      }));
    };

    let rawWords = [];
    const hasOriginalWords = Array.isArray(caption.words) && caption.words.length > 0;

    if (scriptMode === 'english' && caption.textEnglish) {
      // Use full translated English sentence so word order & grammar are natural
      rawWords = splitTextEvenly(caption.textEnglish);
    } else if (scriptMode === 'telugu' && caption.textTelugu) {
      // Use full translated Telugu sentence when original audio wasn't Telugu
      rawWords = splitTextEvenly(caption.textTelugu);
    } else if (scriptMode === 'tenglish' && caption.textTenglish && (!hasOriginalWords || !caption.words.every(w => w.textTenglish))) {
      rawWords = splitTextEvenly(caption.textTenglish);
    } else if (hasOriginalWords) {
      rawWords = caption.words.map(w => {
        let t = w.text || w.word || '';
        if (scriptMode === 'original') {
          t = w.text || w.word || '';
        } else if (scriptMode === 'telugu') {
          t = w.textTelugu || w.text || w.word || '';
        } else if (scriptMode === 'english') {
          t = w.textEnglish || w.textTenglish || w.text || w.word || '';
        } else if (scriptMode === 'tenglish') {
          t = w.textTenglish || (w.text && !/[a-zA-Z]/.test(w.text) && window.transliterationEngine ? window.transliterationEngine.toTenglish(w.text) : (w.text || w.word || ''));
        }
        return {
          ...w,
          text: t,
          start: w.start !== undefined ? w.start : caption.start,
          end: w.end !== undefined ? w.end : caption.end
        };
      });
    } else {
      const fullText = window.transliterationEngine
        ? window.transliterationEngine.getCaptionText(caption, scriptMode)
        : (caption.text || '');
      rawWords = splitTextEvenly(fullText);
    }

    const activeStr = rawWords.map(w => w.text).join(' ');
    const isTelugu = /[\u0C00-\u0C7F]/.test(activeStr);

    if (rawWords.length === 0) {
      return { beforeWords: [], keyword: { text: '', start: caption.start || 0, end: caption.end || 0 }, afterWords: [], words: [], isTelugu, beforeText: '', keywordText: '', afterText: '' };
    }

    // Determine keyword index
    let kwIdx = -1;
    // 1. Explicit keyword flag
    kwIdx = rawWords.findIndex(w => w.isKeyword === true || w.keyword === true);
    // 2. Caption keywordIndex
    if (kwIdx === -1 && typeof caption.keywordIndex === 'number' && caption.keywordIndex >= 0 && caption.keywordIndex < rawWords.length) {
      kwIdx = caption.keywordIndex;
    }
    // 3. Metric Counter auto-detection: numbers, %, $, +, K, M, etc.
    if (kwIdx === -1 && (caption.templateId === 'gana_metric_counter' || caption.animation === 'metric_counter')) {
      const numIdx = rawWords.findIndex(w => /\d/.test(w.text) || /^[+$€₹#]/.test(w.text) || /[%]$/.test(w.text));
      if (numIdx !== -1) kwIdx = numIdx;
    }
    // 4. Default: pick longest word (prefer length >= 4) or middle word
    if (kwIdx === -1) {
      if (rawWords.length === 1) {
        kwIdx = 0;
      } else {
        let maxLen = -1;
        let maxIdx = -1;
        rawWords.forEach((w, idx) => {
          const clean = (w.text || '').replace(/[^a-zA-Z0-9\u0C00-\u0C7F]/g, '');
          if (clean.length > maxLen) {
            maxLen = clean.length;
            maxIdx = idx;
          }
        });
        kwIdx = maxIdx >= 0 ? maxIdx : Math.floor(rawWords.length / 2);
      }
    }

    const beforeWords = rawWords.slice(0, kwIdx);
    const keyword = rawWords[kwIdx];
    const afterWords = rawWords.slice(kwIdx + 1);

    return {
      beforeWords,
      keyword,
      afterWords,
      words: rawWords,
      isTelugu,
      beforeText: beforeWords.map(w => w.text).join(' '),
      keywordText: keyword ? keyword.text : '',
      afterText: afterWords.map(w => w.text).join(' ')
    };
  }
}

// Single Global Manager
if (typeof window !== 'undefined') {
  window.templateManager = new TemplateManager();
  window.GANA_PREMIUM_SPEC = GANA_PREMIUM_SPEC;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TemplateManager, GANA_PREMIUM_SPEC };
}
