/**
 * Gana Caption Studio - Production Caption Template Library
 * Features 15+ genuinely distinct, high-engagement creator styles.
 * Engineered for Instagram Reels, YouTube Shorts, and TikTok.
 */

const CAPTION_TEMPLATES = [
  {
    id: 'tpl_gana_cinematic_hero',
    name: 'Gana Cinematic Overshoot',
    category: 'Cinematic',
    desc: 'Signature lowercase kinetic typography: warm cream & pure white hero punch, overshoot rotate entrance, Gaussian blur dissolve exit',
    style: {
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#f4ead5', // Warm Cream
      highlightColor: '#ffffff', // Crisp White Hero Word
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 14,
      shadowColor: 'rgba(0, 0, 0, 0.65)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'ovpsr',
      exitAnimation: 'blurfade',
      textTransform: 'lowercase',
      letterSpacing: '-0.04em'
    }
  },
  {
    id: 'tpl_gana_cinematic_cyan',
    name: 'Gana Cinematic Cyan Punch',
    category: 'Cinematic',
    desc: 'High-retention documentary aesthetic: lowercase Poppins with electric cyan keyword hit and eased Gaussian blur exit',
    style: {
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#f4ead5',
      highlightColor: '#5fe3ee', // Electric Cyan
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 16,
      shadowColor: 'rgba(0, 0, 0, 0.7)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'ovps',
      exitAnimation: 'blurfade',
      textTransform: 'lowercase',
      letterSpacing: '-0.03em'
    }
  },
  {
    id: 'tpl_smett_kinetic_pop',
    name: 'Smett Dynamic Pop (AE Pro)',
    category: 'Viral & Pop',
    desc: 'Samad Smett After Effects kinetic pop: heavy 3px stroke, electric yellow word punch & obsidian pill',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#ffe600', // Saturated Electric AE Yellow
      strokeColor: '#000000',
      strokeWidth: 3,
      shadowBlur: 16,
      shadowColor: 'rgba(0, 0, 0, 0.9)',
      hasBubble: true,
      bubbleColor: 'rgba(11, 15, 25, 0.88)',
      bubbleRadius: 14,
      animation: 'pop',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_karaoke_pop',
    name: 'Karaoke Pop',
    category: 'Viral & Pop',
    desc: 'Dynamic word highlight with vivid yellow focus and dark pill badge',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 28,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#facc15', // Bright Yellow
      strokeColor: '#000000',
      strokeWidth: 2,
      shadowBlur: 12,
      shadowColor: 'rgba(0,0,0,0.85)',
      hasBubble: true,
      bubbleColor: 'rgba(15, 23, 42, 0.85)',
      bubbleRadius: 12,
      animation: 'karaoke',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_hormozi_bold',
    name: 'Hormozi Punch',
    category: 'Viral & Pop',
    desc: 'Heavy yellow & lime punchy words with aggressive drop shadow',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '900',
      color: '#fde047',
      highlightColor: '#22c55e',
      strokeColor: '#000000',
      strokeWidth: 4,
      shadowBlur: 4,
      shadowColor: '#000000',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'bounce',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_cyberpunk_neon',
    name: 'Neon Cyberpunk',
    category: 'Trending',
    desc: 'Electric Cyan & Magenta glow with energetic cyber aesthetic',
    style: {
      fontFamily: "'Space Grotesk', 'Noto Sans Telugu', sans-serif",
      fontSize: 30,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#38bdf8', // Neon Cyan
      strokeColor: '#8b5cf6', // Purple stroke
      strokeWidth: 2,
      shadowBlur: 22,
      shadowColor: 'rgba(56, 189, 248, 0.8)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'pop',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_telugu_gold',
    name: 'Telugu Heritage Gold',
    category: 'Regional Special',
    desc: 'Specifically optimized for crisp, elegant Telugu script & Tenglish',
    style: {
      fontFamily: "'Mandali', 'Noto Sans Telugu', 'Plus Jakarta Sans', serif",
      fontSize: 30,
      fontWeight: '700',
      color: '#fef08a', // Gold
      highlightColor: '#f59e0b', // Amber
      strokeColor: '#451a03', // Deep Bronze
      strokeWidth: 2,
      shadowBlur: 14,
      shadowColor: 'rgba(0, 0, 0, 0.9)',
      hasBubble: true,
      bubbleColor: 'rgba(24, 18, 12, 0.88)',
      bubbleRadius: 10,
      animation: 'fade',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_bold_creator',
    name: 'MrBeast Viral',
    category: 'Viral & Pop',
    desc: 'Thick black stroke with saturated white and yellow word hits',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#facc15',
      strokeColor: '#000000',
      strokeWidth: 5,
      shadowBlur: 0,
      shadowColor: '#000000',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'pop',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_cinematic_sub',
    name: 'Cinematic Subtitle',
    category: 'Cinematic',
    desc: 'Classic widescreen documentary aesthetic with soft dark backdrop',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 22,
      fontWeight: '600',
      color: '#f8fafc',
      highlightColor: '#e2e8f0',
      strokeColor: '#000000',
      strokeWidth: 1,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.7)',
      hasBubble: true,
      bubbleColor: 'rgba(0, 0, 0, 0.65)',
      bubbleRadius: 6,
      animation: 'fade',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_minimal_pill',
    name: 'Minimal Frosted Pill',
    category: 'Minimal',
    desc: 'Sleek frosted pill badge with clean modern sans-serif',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 23,
      fontWeight: '600',
      color: '#ffffff',
      highlightColor: '#38bdf8',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.4)',
      hasBubble: true,
      bubbleColor: 'rgba(30, 41, 59, 0.85)',
      bubbleRadius: 20,
      animation: 'none',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_podcast_pro',
    name: 'Studio Interview',
    category: 'Podcast',
    desc: 'High contrast clarity ideal for two-person conversations & podcasts',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 25,
      fontWeight: '700',
      color: '#ffffff',
      highlightColor: '#f43f5e', // Rose
      strokeColor: '#0f172a',
      strokeWidth: 2,
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.85)',
      hasBubble: true,
      bubbleColor: 'rgba(15, 23, 42, 0.92)',
      bubbleRadius: 10,
      animation: 'pop',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_red_alert',
    name: 'Red Alert Punch',
    category: 'Trending',
    desc: 'Attention-grabbing Crimson & White for critical takeaway points',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 29,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#ef4444',
      strokeColor: '#000000',
      strokeWidth: 3,
      shadowBlur: 16,
      shadowColor: 'rgba(239, 68, 68, 0.6)',
      hasBubble: true,
      bubbleColor: 'rgba(15, 10, 10, 0.88)',
      bubbleRadius: 8,
      animation: 'pop',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_emerald_glow',
    name: 'Emerald Wealth Glow',
    category: 'Trending',
    desc: 'High-retention Mint Green glow for business & finance content',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 28,
      fontWeight: '800',
      color: '#ecfdf5',
      highlightColor: '#10b981',
      strokeColor: '#064e3b',
      strokeWidth: 2,
      shadowBlur: 20,
      shadowColor: 'rgba(16, 185, 129, 0.75)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'fade',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_comic_pop',
    name: 'Comic Book Bubble',
    category: 'Creative',
    desc: 'Playful cartoon badge with offset solid drop shadow',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 27,
      fontWeight: '800',
      color: '#1e293b',
      highlightColor: '#e11d48',
      strokeColor: '#000000',
      strokeWidth: 2,
      shadowBlur: 0,
      shadowColor: '#000000',
      hasBubble: true,
      bubbleColor: '#fef08a', // Yellow speech box
      bubbleRadius: 14,
      animation: 'bounce',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_retro_synth',
    name: 'Retro 80s Synthwave',
    category: 'Creative',
    desc: 'Warm sunset gradients with purple outlines',
    style: {
      fontFamily: "'Space Grotesk', 'Noto Sans Telugu', sans-serif",
      fontSize: 29,
      fontWeight: '800',
      color: '#fb7185',
      highlightColor: '#fde047',
      strokeColor: '#4c1d95',
      strokeWidth: 3,
      shadowBlur: 18,
      shadowColor: 'rgba(168, 85, 247, 0.8)',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'pop',
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_clean_white_sub',
    name: 'Pure BBC Clean',
    category: 'Minimal',
    desc: 'Solid pure white letters with sharp crisp outline (zero blur)',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 24,
      fontWeight: '700',
      color: '#ffffff',
      highlightColor: '#38bdf8',
      strokeColor: '#000000',
      strokeWidth: 3,
      shadowBlur: 0,
      shadowColor: '#000000',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      animation: 'none',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_purple_haze',
    name: 'Violet Velvet',
    category: 'Creative',
    desc: 'Deep violet pill with bright lavender highlights',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 26,
      fontWeight: '700',
      color: '#ffffff',
      highlightColor: '#c084fc',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 14,
      shadowColor: 'rgba(192, 132, 252, 0.5)',
      hasBubble: true,
      bubbleColor: 'rgba(46, 16, 101, 0.85)',
      bubbleRadius: 14,
      animation: 'fade',
      textTransform: 'none'
    }
  },
  {
    id: 'tpl_ali_abdaal',
    name: 'Deep Focus Minimal',
    category: 'Minimal',
    desc: 'Understated dark pill with crisp sky blue keyword emphasis',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 24,
      fontWeight: '600',
      color: '#f8fafc',
      highlightColor: '#38bdf8',
      strokeColor: 'transparent',
      strokeWidth: 0,
      shadowBlur: 8,
      shadowColor: 'rgba(0,0,0,0.4)',
      hasBubble: true,
      bubbleColor: 'rgba(15, 23, 42, 0.8)',
      bubbleRadius: 12,
      animation: 'fade',
      textTransform: 'none'
    }
  }
];

const DEFAULT_CREATOR_TEMPLATES = [
  {
    id: 'tpl_creator_smett',
    name: '🔥 Smett Kinetic Pop (AE Pro)',
    category: 'Custom',
    desc: 'Samad Smett After Effects viral pop: 3px heavy black stroke, electric yellow word hit, dark obsidian pill',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#ffe600',
      highlightStyle: 'color',
      strokeWidth: 3,
      strokeColor: '#000000',
      shadowBlur: 16,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowX: 0,
      shadowY: 3,
      animation: 'pop',
      exitAnimation: 'scaledown',
      hasBubble: true,
      bubbleColor: 'rgba(11, 15, 25, 0.88)',
      bubbleRadius: 14,
      bubblePadX: 16,
      bubblePadY: 8,
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_creator_gana',
    name: '✨ Gana Cinematic Hero',
    category: 'Custom',
    desc: 'Signature lowercase kinetic typography: warm cream & crisp white hero punch, overshoot dynamic tilt, Gaussian blur dissolve exit',
    style: {
      fontFamily: "'Poppins', 'Noto Sans Telugu', sans-serif",
      fontSize: 34,
      fontWeight: '900',
      color: '#f4ead5',
      highlightColor: '#ffffff',
      highlightStyle: 'color',
      strokeWidth: 0,
      strokeColor: 'transparent',
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.65)',
      shadowX: 0,
      shadowY: 3,
      animation: 'ovpsr',
      exitAnimation: 'blurfade',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      textTransform: 'lowercase',
      letterSpacing: '-0.04em'
    }
  },
  {
    id: 'tpl_creator_hormozi',
    name: '🔲 Hormozi Highlighter Box',
    category: 'Custom',
    desc: 'Alex Hormozi / Submagic active word box highlighter: bright yellow pill behind active spoken word with dark text',
    style: {
      fontFamily: "'Plus Jakarta Sans', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#facc15',
      highlightStyle: 'box',
      strokeWidth: 2.5,
      strokeColor: '#000000',
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.85)',
      shadowX: 0,
      shadowY: 3,
      animation: 'karaoke',
      exitAnimation: 'smooth',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_creator_mrbeast',
    name: '💥 MrBeast 3D Comic Depth',
    category: 'Custom',
    desc: 'Multi-layer stepped 3D black extrusion depth with Anton tall font and electric yellow keyword punch',
    style: {
      fontFamily: "'Anton', sans-serif",
      fontSize: 36,
      fontWeight: '900',
      color: '#ffffff',
      highlightColor: '#ffe600',
      highlightStyle: 'glow',
      threeDExtrusion: true,
      threeDDepth: 5,
      strokeWidth: 3,
      strokeColor: '#000000',
      shadowBlur: 10,
      shadowColor: 'rgba(0,0,0,0.9)',
      shadowX: 4,
      shadowY: 4,
      animation: 'bounce',
      exitAnimation: 'scaledown',
      hasBubble: false,
      bubbleColor: 'transparent',
      bubbleRadius: 0,
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_creator_cyber',
    name: '🚀 Cyber Cyan Neon Aura',
    category: 'Custom',
    desc: 'Electric cyan glow aura (20px) with crisp 2px outline and kinetic overshoot pop',
    style: {
      fontFamily: "'Space Grotesk', 'Noto Sans Telugu', sans-serif",
      fontSize: 32,
      fontWeight: '800',
      color: '#ffffff',
      highlightColor: '#5fe3ee',
      highlightStyle: 'glow',
      strokeWidth: 2,
      strokeColor: '#5fe3ee',
      shadowBlur: 20,
      shadowColor: '#5fe3ee',
      shadowX: 0,
      shadowY: 0,
      animation: 'ovps',
      exitAnimation: 'blurfade',
      hasBubble: true,
      bubbleColor: 'rgba(9, 14, 26, 0.88)',
      bubbleRadius: 10,
      bubblePadX: 14,
      bubblePadY: 6,
      textTransform: 'uppercase'
    }
  },
  {
    id: 'tpl_creator_luxury',
    name: '💎 Luxury Gold Editorial',
    category: 'Custom',
    desc: 'Playfair Display serif italic with champagne base and radiant gold punch, perfect for high-ticket podcasts & storytelling',
    style: {
      fontFamily: "'Playfair Display', serif",
      fontSize: 32,
      fontWeight: '700',
      color: '#fef08a',
      highlightColor: '#f59e0b',
      highlightStyle: 'color',
      strokeWidth: 0,
      strokeColor: 'transparent',
      shadowBlur: 14,
      shadowColor: 'rgba(0,0,0,0.85)',
      shadowX: 0,
      shadowY: 3,
      animation: 'posscale',
      exitAnimation: 'smooth',
      hasBubble: true,
      bubbleColor: 'rgba(18, 14, 10, 0.85)',
      bubbleRadius: 8,
      bubblePadX: 16,
      bubblePadY: 8,
      textTransform: 'none'
    }
  }
];

class TemplateManager {
  constructor() {
    this.customTemplates = [];
    this.loadCustomTemplates();
  }

  loadCustomTemplates() {
    try {
      const data = localStorage.getItem('gana_custom_caption_templates');
      const parsed = data ? JSON.parse(data) : [];
      if (!parsed || parsed.length === 0) {
        this.customTemplates = [...DEFAULT_CREATOR_TEMPLATES];
        this.saveCustomTemplates();
      } else {
        // Ensure default creator templates exist
        DEFAULT_CREATOR_TEMPLATES.forEach(dt => {
          if (!parsed.some(p => p.id === dt.id)) {
            parsed.push(dt);
          }
        });
        this.customTemplates = parsed;
        this.saveCustomTemplates();
      }
    } catch (e) {
      this.customTemplates = [...DEFAULT_CREATOR_TEMPLATES];
    }
  }

  saveCustomTemplates() {
    try {
      localStorage.setItem('gana_custom_caption_templates', JSON.stringify(this.customTemplates));
    } catch (e) {
      console.warn('Could not save custom templates to localStorage', e);
    }
  }

  addCustomTemplate(template) {
    if (!template.id) template.id = 'tpl_custom_' + Date.now();
    if (!template.category) template.category = 'Custom';
    this.customTemplates.unshift(template);
    this.saveCustomTemplates();
    return template;
  }

  addCustomTemplates(templatesList) {
    if (!Array.isArray(templatesList)) return [];
    templatesList.forEach(t => {
      if (!t.id) t.id = 'tpl_custom_' + Date.now() + '_' + Math.random().toString(36).substr(2, 4);
      if (!t.category) t.category = 'Custom';
      this.customTemplates.unshift(t);
    });
    this.saveCustomTemplates();
    return this.customTemplates;
  }

  deleteCustomTemplate(id) {
    this.customTemplates = this.customTemplates.filter(t => t.id !== id);
    this.saveCustomTemplates();
  }

  getAllTemplates() {
    return [...this.customTemplates, ...CAPTION_TEMPLATES];
  }

  getTemplateById(id) {
    return this.getAllTemplates().find(t => t.id === id);
  }

  getTemplatesByCategory(category) {
    const all = this.getAllTemplates();
    if (!category || category === 'All') return all;
    return all.filter(t => t.category === category);
  }

  getCategories() {
    const all = this.getAllTemplates();
    const set = new Set(all.map(t => t.category));
    return ['All', ...Array.from(set)];
  }
}

window.templateManager = new TemplateManager();
