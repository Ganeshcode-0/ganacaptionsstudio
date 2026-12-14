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
    maxWidthPct: 78,
    y: 69,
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
    supportsPersonDepth: true,
    desc: 'Behind-subject headline with glowing badge and rising gradient underline',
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

const STYLE_BROWSER_PRESETS = [
  // Flagship Reusable Dual-Layer Preset (Reference Match V1)
  {
    id: 'KINETIC_DUAL_LAYER_REFERENCE_V1',
    name: 'Kinetic Dual-Layer — Reference Match',
    category: 'Creators',
    presetVersion: '1.0.0',
    isKineticDualLayer: true,
    supportsPersonDepth: true,
    desc: 'Consistent creator depth style: bold accent word behind speaker + italic supporting phrase in front',
    previewHtml: '<div class="kinetic-portrait-depth-card"><img class="kpd-bg" src="assets/gana_creator_portrait.jpg" alt="Creator portrait"><span class="kpd-behind-word">$1M</span><img class="kpd-fg" src="assets/gana_creator_fg.png" alt="Foreground speaker cutout"><span class="kpd-front-sub">being a</span></div>',
    style: {
      templateId: 'KINETIC_DUAL_LAYER_REFERENCE_V1',
      presetVersion: '1.0.0',
      fontFamily: "'Plus Jakarta Sans', 'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 28,
      fontWeight: '300',
      fontStyle: 'italic',
      textAlign: 'center',
      color: '#F2F0F0',
      highlightColor: '#5DC3D9',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.68)',
      shadowY: 2,
      hasGlow: false,
      hasBubble: false,
      animation: 'soft_fade',
      exitAnimation: 'soft_fade'
    }
  },
  // Creators
  {
    id: 'preset_gana_unsaid',
    name: 'Gana Unsaid',
    category: 'Creators',
    desc: 'Signature Bebas Neue display typography with warm gold emphasis & punchy word spring',
    previewHtml: '<span style="font-family:\'Bebas Neue\',sans-serif;font-weight:700;font-size:17px;letter-spacing:0.04em;text-transform:uppercase;color:#ffffff;text-shadow:0 2px 10px rgba(0,0,0,0.85);">GANA <span style="color:#facc15;">UNSAID</span></span>',
    style: {
      templateId: 'preset_gana_unsaid',
      fontFamily: "'Bebas Neue', 'Noto Sans Telugu', sans-serif",
      fontSize: 38,
      fontWeight: '700',
      fontStyle: 'normal',
      textTransform: 'uppercase',
      letterSpacing: '0.04em',
      textAlign: 'center',
      color: '#ffffff',
      highlightColor: '#facc15',
      highlightStyle: 'color',
      hasOutline: true,
      strokeColor: '#090b10',
      strokeWidth: 2.5,
      hasShadow: true,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.88)',
      shadowX: 0,
      shadowY: 3,
      hasGlow: false,
      hasBubble: false,
      animation: 'word_spring',
      exitAnimation: 'soft_fade'
    }
  },
  {
    id: 'preset_aurora',
    name: 'Aurora',
    category: 'Creators',
    desc: 'Crisp mint-cyan creator gradient with clean drop shadow',
    previewHtml: '<span style="font-family:\'Plus Jakarta Sans\',sans-serif;font-weight:900;font-size:14px;background:linear-gradient(90deg,#ffffff,#06e2d8);-webkit-background-clip:text;-webkit-text-fill-color:transparent;">AURORA <span style="color:#06e2d8;-webkit-text-fill-color:#06e2d8;">GLOW</span></span>',
    style: {
      templateId: 'preset_aurora',
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      fontStyle: 'normal',
      textAlign: 'center',
      color: '#ffffff',
      highlightColor: '#06e2d8',
      textGradient: 'linear-gradient(90deg, #ffffff, #06e2d8)',
      highlightStyle: 'glow',
      hasOutline: true,
      strokeColor: '#041418',
      strokeWidth: 2,
      hasShadow: true,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.85)',
      shadowX: 0,
      shadowY: 3,
      hasGlow: true,
      glowColor: '#06e2d8',
      glowBlur: 16,
      hasBubble: false,
      animation: 'pop',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_heatwave',
    name: 'Heatwave',
    category: 'Creators',
    desc: 'Coral-amber punchy emphasis for high-retention reels',
    previewHtml: '<span style="font-family:\'Poppins\',sans-serif;font-weight:900;font-size:14px;color:#fff;text-transform:uppercase;">HEAT <span style="color:#ff5e7d;text-shadow:0 0 12px #ff3b6b;">WAVE</span></span>',
    style: {
      templateId: 'preset_heatwave',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 36,
      fontWeight: '900',
      fontStyle: 'normal',
      textAlign: 'center',
      color: '#ffffff',
      highlightColor: '#ff5e7d',
      textGradient: null,
      highlightStyle: 'glow',
      hasOutline: true,
      strokeColor: '#000000',
      strokeWidth: 3,
      hasShadow: true,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowX: 0,
      shadowY: 3,
      hasGlow: true,
      glowColor: '#ff3b6b',
      glowBlur: 18,
      hasBubble: false,
      textTransform: 'uppercase',
      animation: 'ovpsr',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_ultraviolet',
    name: 'Ultraviolet',
    category: 'Creators',
    desc: 'Bold electric yellow headline punch on tight dark outline',
    previewHtml: '<span style="font-family:\'Poppins\',sans-serif;font-weight:900;font-size:13px;color:#facc15;letter-spacing:-0.02em;-webkit-text-stroke:1.5px #000;">QUICK BROWN</span>',
    style: {
      templateId: 'preset_ultraviolet',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#facc15',
      highlightColor: '#ffffff',
      textGradient: null,
      highlightStyle: 'color',
      hasOutline: true,
      strokeColor: '#000000',
      strokeWidth: 3.5,
      hasShadow: true,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowX: 0,
      shadowY: 3,
      hasGlow: false,
      hasBubble: false,
      textTransform: 'uppercase',
      animation: 'ovps',
      exitAnimation: 'cubic'
    }
  },
  // Desi
  {
    id: 'preset_desi_bold',
    name: 'Desi Bold',
    category: 'Desi',
    desc: 'Crushed Telugu & Tenglish clarity with high-contrast amber punch',
    previewHtml: '<span style="font-family:\'Plus Jakarta Sans\',\'Noto Sans Telugu\',sans-serif;font-weight:900;font-size:13px;color:#fff;">మాట <span style="color:#ffe600;">POWER</span></span>',
    style: {
      templateId: 'preset_desi_bold',
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#ffe600',
      highlightStyle: 'color',
      hasOutline: true,
      strokeColor: '#000000',
      strokeWidth: 3.5,
      hasShadow: true,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowX: 0,
      shadowY: 3,
      hasGlow: false,
      hasBubble: false,
      animation: 'pop',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_property_pop',
    name: 'Property Pop',
    category: 'Desi',
    desc: 'Vibrant magenta pill emphasis built for finance & Telugu explainers',
    previewHtml: '<span style="font-family:\'Poppins\',sans-serif;font-weight:900;font-size:15px;color:#e879f9;text-shadow:0 0 12px #d946ef;">₹25,000</span>',
    style: {
      templateId: 'preset_property_pop',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 36,
      fontWeight: '900',
      color: '#f5d0fe',
      highlightColor: '#e879f9',
      highlightStyle: 'glow',
      hasOutline: true,
      strokeColor: '#1a0624',
      strokeWidth: 3,
      hasShadow: true,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.85)',
      hasGlow: true,
      glowColor: '#d946ef',
      glowBlur: 18,
      hasBubble: false,
      animation: 'bounce',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_vallah',
    name: 'Vallah',
    category: 'Desi',
    desc: 'Warm heritage cream + amber italic storytelling subtitles',
    previewHtml: '<span style="font-family:\'Instrument Serif\',serif;font-style:italic;font-size:16px;color:#fde68a;">Vallah let\'s go</span>',
    style: {
      templateId: 'preset_vallah',
      fontFamily: "'Instrument Serif', 'Noto Sans Telugu', serif",
      fontSize: 36,
      fontWeight: '700',
      fontStyle: 'italic',
      color: '#fef3c7',
      highlightColor: '#f59e0b',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowY: 3,
      hasGlow: false,
      hasBubble: false,
      animation: 'fade',
      exitAnimation: 'cubic'
    }
  },
  // Social
  {
    id: 'preset_color_block',
    name: 'Color Block',
    category: 'Social',
    desc: 'Crisp active word color pop on deep pill surface',
    previewHtml: '<span style="background:rgba(15,23,42,0.9);padding:4px 8px;border-radius:6px;font-weight:800;font-size:12px;color:#fff;">this is a <span style="color:#38bdf8;">choice</span></span>',
    style: {
      templateId: 'preset_color_block',
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 30,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#38bdf8',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.65)',
      hasGlow: false,
      hasBubble: true,
      bubbleColor: '#0b0f19',
      bubbleOpacity: 0.88,
      bubbleRadius: 10,
      bubblePadX: 16,
      bubblePadY: 8,
      animation: 'karaoke',
      exitAnimation: 'cubic'
    }
  },
  {
    id: 'preset_wide_burst',
    name: 'Wide Burst',
    category: 'Social',
    desc: 'Wide golden all-caps viral hook headline box',
    previewHtml: '<span style="font-family:\'Poppins\',sans-serif;font-weight:900;font-size:11px;color:#fde047;letter-spacing:0.04em;">CHANGE EVERYTHING</span>',
    style: {
      templateId: 'preset_wide_burst',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 36,
      fontWeight: '900',
      color: '#fde047',
      highlightColor: '#ffffff',
      highlightStyle: 'box',
      hasOutline: true,
      strokeColor: '#000000',
      strokeWidth: 3,
      hasShadow: true,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.9)',
      hasGlow: false,
      hasBubble: false,
      textTransform: 'uppercase',
      letterSpacing: '0.03em',
      animation: 'pop',
      exitAnimation: 'scaledown'
    }
  },
  // Speakers
  {
    id: 'preset_resolve',
    name: 'Resolve',
    category: 'Speakers',
    desc: 'Red signature emphasis with editorial podcast pacing',
    previewHtml: '<span style="font-weight:700;font-size:13px;color:#fff;">where you <span style="color:#ff3b6b;font-style:italic;">have</span></span>',
    style: {
      templateId: 'preset_resolve',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#ff3b6b',
      highlightStyle: 'glow',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.85)',
      hasGlow: true,
      glowColor: '#ff3b6b',
      glowBlur: 12,
      hasBubble: false,
      animation: 'posscale',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_ink_card',
    name: 'Ink Card',
    category: 'Speakers',
    desc: 'High-contrast clean paper card pill for crisp daylight readability',
    previewHtml: '<span style="background:#f1efe9;color:#111827;padding:4px 9px;border-radius:6px;font-weight:800;font-size:12px;">words matter</span>',
    style: {
      templateId: 'preset_ink_card',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 28,
      fontWeight: '800',
      color: '#111827',
      highlightColor: '#ff3b6b',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: false,
      shadowBlur: 0,
      hasGlow: false,
      hasBubble: true,
      bubbleColor: '#f5f2eb',
      bubbleOpacity: 0.96,
      bubbleRadius: 10,
      bubblePadX: 16,
      bubblePadY: 8,
      animation: 'posscale',
      exitAnimation: 'cubic'
    }
  },
  // Retro
  {
    id: 'preset_double_exposure',
    name: 'Double Exposure',
    category: 'Retro',
    desc: 'Two-tone vintage white + punch yellow pop subtitles',
    previewHtml: '<span style="font-weight:800;font-size:13px;color:#fff;">make it <span style="color:#facc15;">POP</span></span>',
    style: {
      templateId: 'preset_double_exposure',
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#facc15',
      highlightStyle: 'color',
      hasOutline: true,
      strokeColor: '#000000',
      strokeWidth: 2,
      hasShadow: true,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.85)',
      hasGlow: true,
      glowColor: '#facc15',
      glowBlur: 10,
      hasBubble: false,
      animation: 'fade',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_folio',
    name: 'Folio',
    category: 'Retro',
    desc: 'Classic italic amber story lettering with cinematic softness',
    previewHtml: '<span style="font-family:\'Inter\',sans-serif;font-weight:600;font-size:12px;color:#f8fafc;">tell your <span style="font-family:\'Instrument Serif\',serif;font-style:italic;color:#fbbf24;font-size:15px;">story</span></span>',
    style: {
      templateId: 'preset_folio',
      fontFamily: "'Instrument Serif', 'Noto Sans Telugu', serif",
      fontSize: 36,
      fontWeight: '700',
      fontStyle: 'italic',
      color: '#f8fafc',
      highlightColor: '#fbbf24',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 16,
      shadowColor: 'rgba(0,0,0,0.9)',
      hasGlow: false,
      hasBubble: false,
      animation: 'fade',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_sepia',
    name: 'Sepia',
    category: 'Retro',
    desc: 'Warm film archival cream & bronze monospace aesthetic',
    previewHtml: '<span style="font-family:\'JetBrains Mono\',monospace;font-size:12px;color:#e7e5e4;">old school <span style="color:#d97706;">type</span></span>',
    style: {
      templateId: 'preset_sepia',
      fontFamily: "'JetBrains Mono', 'Noto Sans Telugu', monospace",
      fontSize: 28,
      fontWeight: '700',
      color: '#f5f5f4',
      highlightColor: '#f59e0b',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.8)',
      hasGlow: false,
      hasBubble: false,
      animation: 'fade',
      exitAnimation: 'cubic'
    }
  },
  // Curated Moonshot Top-5 Behind-the-Text & Kinetic Presets
  {
    id: 'preset_liquid_glass',
    name: 'Liquid Glass',
    category: 'Social',
    desc: 'Frosted translucent glass pill with specular rim behind crisp modern subtitles',
    previewHtml: '<span style="display:inline-block;padding:4px 12px;border-radius:12px;background:rgba(255,255,255,0.16);border:1px solid rgba(255,255,255,0.36);backdrop-filter:blur(10px);font-family:\'Inter\',sans-serif;font-weight:600;font-size:12px;color:#ffffff;">A subtle <span style="color:#67e8f9;">glass</span></span>',
    style: {
      templateId: 'preset_liquid_glass',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 30,
      fontWeight: '600',
      fontStyle: 'normal',
      textAlign: 'center',
      color: '#ffffff',
      highlightColor: '#67e8f9',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.45)',
      shadowX: 0,
      shadowY: 2,
      hasGlow: false,
      hasBubble: true,
      bubbleColor: 'rgba(255, 255, 255, 0.16)',
      bubbleOpacity: 0.16,
      bubbleRadius: 16,
      bubblePadX: 18,
      bubblePadY: 8,
      glassBlur: 14,
      glassBorder: 'rgba(255, 255, 255, 0.36)',
      animation: 'fade',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_deep_glow',
    name: 'Deep Glow',
    category: 'Creators',
    desc: 'High-impact uppercase display with multi-stop neon magenta bloom behind letters',
    previewHtml: '<span style="font-family:\'Poppins\',sans-serif;font-weight:900;font-size:14px;color:#ffffff;text-transform:uppercase;text-shadow:0 0 8px #ff4ff0,0 0 18px rgba(255,79,240,0.65);">OBSESSED <span style="color:#ff4ff0;">HONESTLY</span></span>',
    style: {
      templateId: 'preset_deep_glow',
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 36,
      fontWeight: '900',
      fontStyle: 'normal',
      textAlign: 'center',
      textTransform: 'uppercase',
      color: '#ffffff',
      highlightColor: '#ff4ff0',
      highlightStyle: 'glow',
      hasOutline: true,
      strokeColor: '#240522',
      strokeWidth: 2,
      hasShadow: true,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.85)',
      shadowX: 0,
      shadowY: 3,
      hasGlow: true,
      glowColor: '#ff4ff0',
      glowBlur: 22,
      hasBubble: false,
      animation: 'pop',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_glitch_pop',
    name: 'Glitch Pop',
    category: 'Creators',
    desc: 'Crisp RGB cyan & magenta chromatic split behind bold uppercase captions',
    previewHtml: '<span style="font-family:\'Inter\',sans-serif;font-weight:900;font-size:14px;color:#ffffff;text-transform:uppercase;text-shadow:2px 0 0 #ff00c8,-2px 0 0 #00ffea;">REALITY <span style="color:#00ffea;">CHECK</span></span>',
    style: {
      templateId: 'preset_glitch_pop',
      fontFamily: "'Inter', 'Noto Sans Telugu', sans-serif",
      fontSize: 36,
      fontWeight: '900',
      fontStyle: 'normal',
      textAlign: 'center',
      textTransform: 'uppercase',
      color: '#ffffff',
      highlightColor: '#00ffea',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: false,
      shadowBlur: 0,
      hasGlow: false,
      hasBubble: false,
      chromaticSplit: true,
      chromaticLeftColor: '#00ffea',
      chromaticRightColor: '#ff00c8',
      chromaticOffset: 2.5,
      animation: 'pop',
      exitAnimation: 'cubic'
    }
  },
  {
    id: 'preset_parallax_3d',
    name: 'Parallax 3D',
    category: 'Social',
    desc: 'Cobalt italic typography with white outer stroke & stepped 3D navy extrusion behind',
    previewHtml: '<span style="font-family:\'Montserrat\',\'Poppins\',sans-serif;font-weight:800;font-style:italic;font-size:14px;color:#2b6fff;text-transform:uppercase;-webkit-text-stroke:2px #ffffff;paint-order:stroke;text-shadow:1px 1px 0 #0b2e7a,2px 2px 0 #0b2e7a,3px 3px 0 #0b2e7a;">PARALLAX 3D</span>',
    style: {
      templateId: 'preset_parallax_3d',
      fontFamily: "'Montserrat', 'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 35,
      fontWeight: '800',
      fontStyle: 'italic',
      textAlign: 'center',
      textTransform: 'uppercase',
      color: '#2b6fff',
      highlightColor: '#fde047',
      highlightStyle: 'color',
      hasOutline: true,
      strokeColor: '#ffffff',
      strokeWidth: 2.5,
      hasShadow: false,
      shadowBlur: 0,
      hasGlow: false,
      hasBubble: false,
      has3D: true,
      threeDDepth: 4,
      threeDColor: '#0b2e7a',
      animation: 'pop',
      exitAnimation: 'blurfade'
    }
  },
  {
    id: 'preset_filmstrip',
    name: 'Filmstrip',
    category: 'Retro',
    desc: 'Classic retro italic white & film-yellow words inside a crisp black strip',
    previewHtml: '<span style="display:inline-block;padding:3px 9px;border-radius:4px;background:#0a0a0a;font-family:\'Montserrat\',sans-serif;font-weight:800;font-style:italic;font-size:13px;color:#ffffff;">just like <span style="color:#ffe500;">THIS</span></span>',
    style: {
      templateId: 'preset_filmstrip',
      fontFamily: "'Montserrat', 'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '800',
      fontStyle: 'italic',
      textAlign: 'center',
      color: '#ffffff',
      highlightColor: '#ffe500',
      highlightStyle: 'color',
      hasOutline: false,
      strokeWidth: 0,
      hasShadow: true,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.65)',
      shadowX: 0,
      shadowY: 2,
      hasGlow: false,
      hasBubble: true,
      bubbleColor: '#0a0a0a',
      bubbleOpacity: 0.94,
      bubbleRadius: 4,
      bubblePadX: 12,
      bubblePadY: 5,
      animation: 'karaoke',
      exitAnimation: 'cubic'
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

  getKineticDualLayerPreset() {
    return this.getTemplateById('KINETIC_DUAL_LAYER_REFERENCE_V1');
  }

  getTemplateById(id) {
    if (!id || id === 'clean_default') return CLEAN_DEFAULT_TEMPLATE;
    const found = this.getAllTemplates().find(t => t.id === id)
      || STYLE_BROWSER_PRESETS.find(t => t.id === id);
    return found || CLEAN_DEFAULT_TEMPLATE;
  }

  resolveTemplateId(caption) {
    if (!caption) return 'clean_default';
    if (caption.templateId === 'clean_default') return 'clean_default';
    if (caption.templateId && String(caption.templateId).startsWith('tpl_custom_')) {
      return caption.templateId;
    }
    if (caption.templateId && (
      CAPTION_TEMPLATES.some(t => t.id === caption.templateId) ||
      STYLE_BROWSER_PRESETS.some(t => t.id === caption.templateId)
    )) {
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

  getStyleBrowserCategoryForBuiltIn(tpl) {
    const map = {
      gana_editorial_italic: 'Speakers',
      gana_cinematic_kinetic: 'Creators',
      gana_mask_rise: 'Speakers',
      gana_command_bar: 'Social',
      gana_metric_counter: 'Social',
      gana_hormozi_bold: 'Creators'
    };
    return map[tpl?.id] || 'Creators';
  }

  getStyleBrowserCategories() {
    return ['All', 'Creators', 'Desi', 'Social', 'Speakers', 'Retro', 'Custom'];
  }

  getStyleBrowserTemplates(category = 'All') {
    const builtInMapped = CAPTION_TEMPLATES.map(t => ({
      ...t,
      browserCategory: this.getStyleBrowserCategoryForBuiltIn(t)
    }));
    const presetsMapped = STYLE_BROWSER_PRESETS.map(p => ({
      ...p,
      browserCategory: p.category
    }));
    const customMapped = this.customTemplates.map(c => ({
      ...c,
      browserCategory: 'Custom'
    }));
    const all = [...customMapped, ...presetsMapped, ...builtInMapped];
    if (!category || category === 'All') return all;
    return all.filter(item => item.browserCategory === category || item.category === category);
  }

  getTemplatesByCategory(category) {
    if (this.getStyleBrowserCategories().includes(category)) {
      return this.getStyleBrowserTemplates(category);
    }
    const all = this.getAllTemplates();
    if (!category || category === 'All') return all;
    return all.filter(t => t.category === category);
  }

  getCategories() {
    return this.getStyleBrowserCategories();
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

  /**
   * Deterministically converts a natural-language text description into a real,
   * editable custom caption template preset saved in TemplateManager.
   */
  createCustomTemplateFromTextPrompt(promptText, nameOverride = '') {
    const raw = String(promptText || '').trim();
    const p = raw.toLowerCase();

    const style = {
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '800',
      fontStyle: 'normal',
      textTransform: 'none',
      color: '#FFFFFF',
      highlightColor: '#F6B837',
      highlightStyle: 'color',
      hasOutline: false,
      strokeColor: '#000000',
      strokeWidth: 0,
      hasBubble: false,
      bubbleColor: 'rgba(15, 23, 42, 0.85)',
      bubbleRadius: 12,
      hasShadow: true,
      shadowColor: 'rgba(0,0,0,0.68)',
      shadowBlur: 14,
      shadowX: 0,
      shadowY: 3,
      hasGlow: false,
      glowColor: '#5DC3D9',
      glowBlur: 18,
      animation: 'pop',
      behindPerson: false
    };

    if (/\b(serif|editorial|luxury|magazine)\b/.test(p)) {
      style.fontFamily = "'Playfair Display', 'Noto Sans Telugu', serif";
    } else if (/\b(oswald|condensed|tall|poster)\b/.test(p)) {
      style.fontFamily = "'Oswald', 'Noto Sans Telugu', sans-serif";
    } else if (/\b(mono|code|tech|terminal)\b/.test(p)) {
      style.fontFamily = "'JetBrains Mono', 'Noto Sans Telugu', monospace";
    } else if (/\b(script|hand|caveat|brush|marker)\b/.test(p)) {
      style.fontFamily = "'Permanent Marker', 'Noto Sans Telugu', cursive";
    } else if (/\b(telugu|indic|desi)\b/.test(p)) {
      style.fontFamily = "'Noto Sans Telugu', 'Poppins', sans-serif";
    } else if (/\bmontserrat\b/.test(p)) {
      style.fontFamily = "'Montserrat', 'Noto Sans Telugu', sans-serif";
    }

    if (/\b(thin|light|minimal|clean|subtle)\b/.test(p)) {
      style.fontWeight = '400';
      style.fontSize = 26;
    } else if (/\b(heavy|black|extra\s*bold|giant|big)\b/.test(p)) {
      style.fontWeight = '900';
      style.fontSize = 38;
    } else if (/\b(bold)\b/.test(p)) {
      style.fontWeight = '800';
    }
    if (/\bitalic\b/.test(p)) style.fontStyle = 'italic';
    if (/\b(upper|uppercase|caps|all\s*caps)\b/.test(p)) style.textTransform = 'uppercase';
    else if (/\b(lower|lowercase)\b/.test(p)) style.textTransform = 'lowercase';

    const colorTable = [
      ['gold', '#F6B837'],
      ['yellow', '#ffe600'],
      ['cyan', '#5DC3D9'],
      ['aqua', '#06e2d8'],
      ['teal', '#39CFAF'],
      ['mint', '#39CFAF'],
      ['emerald', '#10b981'],
      ['green', '#22c55e'],
      ['purple', '#873ED7'],
      ['violet', '#8b5cf6'],
      ['pink', '#DD64A1'],
      ['coral', '#F06543'],
      ['orange', '#f97316'],
      ['red', '#ef4444'],
      ['blue', '#3b82f6'],
      ['off-white', '#F2F0F0'],
      ['white', '#FFFFFF'],
      ['black', '#111827']
    ];
    const matchedEntries = [];
    colorTable.forEach(([token, hex]) => {
      const m = new RegExp(`\\b${token}\\b`).exec(p);
      if (m) matchedEntries.push({ idx: m.index, hex });
    });
    matchedEntries.sort((a, b) => a.idx - b.idx);
    const matchedColors = matchedEntries.map(e => e.hex);
    if (matchedColors.length === 1) {
      if (matchedColors[0] === '#FFFFFF' || matchedColors[0] === '#F2F0F0') {
        style.color = matchedColors[0];
      } else {
        style.highlightColor = matchedColors[0];
        style.glowColor = matchedColors[0];
      }
    } else if (matchedColors.length >= 2) {
      style.color = matchedColors[0];
      style.highlightColor = matchedColors[1];
      style.glowColor = matchedColors[1];
    }

    if (/\b(no\s*stroke|borderless|no\s*outline)\b/.test(p)) {
      style.hasOutline = false;
      style.strokeWidth = 0;
    } else if (/\b(thick\s*stroke|heavy\s*stroke|heavy\s*outline)\b/.test(p)) {
      style.hasOutline = true;
      style.strokeWidth = 5;
    } else if (/\b(stroke|outline)\b/.test(p)) {
      style.hasOutline = true;
      style.strokeWidth = 3;
    }

    if (/\b(glow|neon)\b/.test(p)) {
      style.hasGlow = true;
      style.glowBlur = 18;
    }
    if (/\b(no\s*shadow)\b/.test(p)) {
      style.hasShadow = false;
      style.shadowBlur = 0;
    }
    if (/\b(bubble|pill|box|card|glass)\b/.test(p)) {
      style.hasBubble = true;
      style.bubbleRadius = /\bpill\b/.test(p) ? 24 : 10;
    }
    if (/\b(behind|depth|mask)\b/.test(p)) {
      style.behindPerson = true;
    }

    if (/\bbounce\b/.test(p)) style.animation = 'bounce';
    else if (/\bkaraoke\b/.test(p)) style.animation = 'karaoke';
    else if (/\b(fade|soft)\b/.test(p)) style.animation = 'soft_fade';
    else if (/\b(slide|horizontal|streak)\b/.test(p)) style.animation = 'horizontal_reveal';
    else if (/\bcallout\b/.test(p)) style.animation = 'display_callout';

    const cleanName = (nameOverride || '').trim()
      || (raw ? `Prompt: ${raw.slice(0, 26)}${raw.length > 26 ? '…' : ''}` : 'Prompt Custom Style');
    const desc = raw ? `Generated from "${raw}" — fully editable in Properties` : 'Custom generated style';
    return this.addCustomTemplate({
      name: cleanName,
      category: 'Custom',
      desc,
      style
    });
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
