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


/**
 * 🎬 PREMIERE PRO MOGRT & TXTFX CAPTION TEMPLATES
 * 28 Total Templates extracted directly from Premiere Pro's 33 Kinetic Text MOGRTs & TXTFX Extension
 */
const PREMIERE_PRO_MOGRT_TEMPLATES = [
  {
    "id": "tpl_prem_jitter_shine",
    "name": "✨ Premiere Jitter Shine",
    "category": "Premiere Pro",
    "desc": "Dynamic light sweep across text with high-energy specular gleam (MOGRT 11)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "jitter_shine",
      "exitAnimation": "blurfade",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(255, 230, 0, 0.7)",
      "hasBubble": false,
      "hasShine": true,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_static_shine",
    "name": "🌟 Premiere Static Shine",
    "category": "Premiere Pro",
    "desc": "Sleek specular glint and diagonal highlight on bold typography (MOGRT 28)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#5fe3ee",
      "animation": "static_shine",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(255, 255, 255, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_zoom_in",
    "name": "🔍 Premiere Zoom In Punch",
    "category": "Premiere Pro",
    "desc": "Punchy scale-in from 0.35x to 1.0x with motion blur pop (MOGRT 33)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#facc15",
      "animation": "zoom_in",
      "exitAnimation": "scaledown",
      "strokeWidth": 3,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(0, 0, 0, 0.9)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_butter_up",
    "name": "🧈 Premiere Butter Up",
    "category": "Premiere Pro",
    "desc": "Silky smooth upward glide with butter ease and soft settle (MOGRT 01)",
    "style": {
      "fontFamily": "'Poppins', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#fef08a",
      "highlightColor": "#ffffff",
      "animation": "butter_up",
      "exitAnimation": "blurfade",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 14,
      "shadowColor": "rgba(0, 0, 0, 0.7)",
      "hasBubble": false,
      "textTransform": "lowercase",
      "letterSpacing": "-0.02em"
    }
  },
  {
    "id": "tpl_prem_coovetica_wave",
    "name": "🌊 Premiere Coovetica Wave",
    "category": "Premiere Pro",
    "desc": "Fluid vertical harmonic motion with wave wobble distortion (MOGRT 02)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#38bdf8",
      "highlightColor": "#ffffff",
      "animation": "ocean_waves",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#0369a1",
      "shadowBlur": 16,
      "shadowColor": "rgba(56, 189, 248, 0.7)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_cracked",
    "name": "⚡ Premiere Cracked Impact",
    "category": "Premiere Pro",
    "desc": "Chromatic split distortion with high-velocity shockwave impact (MOGRT 03)",
    "style": {
      "fontFamily": "'Space Grotesk', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ef4444",
      "animation": "cracked",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 18,
      "shadowColor": "rgba(239, 68, 68, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_down_blur_slide",
    "name": "⬇️ Premiere Down Blur Slide",
    "category": "Premiere Pro",
    "desc": "High-velocity downward blur entrance into razor sharp lock (MOGRT 04)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#facc15",
      "animation": "down_blur",
      "exitAnimation": "blurfade",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(0, 0, 0, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_down_bounce_shrink",
    "name": "📉 Premiere Down Bounce Shrink",
    "category": "Premiere Pro",
    "desc": "Downward drop with squish rebound and settle shrink (MOGRT 05)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#f8fafc",
      "highlightColor": "#f97316",
      "animation": "bounce_shrink",
      "exitAnimation": "scaledown",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(249, 115, 22, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_down_bounce",
    "name": "🏀 Premiere Down Bounce Slide",
    "category": "Premiere Pro",
    "desc": "Elastic downward drop with rubber bounce settling (MOGRT 06)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#facc15",
      "animation": "down_bounce",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 12,
      "shadowColor": "rgba(0, 0, 0, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_down_slide",
    "name": "👇 Premiere Down Slide",
    "category": "Premiere Pro",
    "desc": "Clean linear downward slide with cubic ease-out (MOGRT 07)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "700",
      "color": "#ffffff",
      "highlightColor": "#38bdf8",
      "animation": "down_slide",
      "exitAnimation": "smooth",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 10,
      "shadowColor": "rgba(0, 0, 0, 0.7)",
      "hasBubble": true,
      "bubbleColor": "rgba(15, 23, 42, 0.85)",
      "bubbleRadius": 8,
      "textTransform": "none"
    }
  },
  {
    "id": "tpl_prem_left_blur_slide",
    "name": "⬅️ Premiere Left Blur Slide",
    "category": "Premiere Pro",
    "desc": "Horizontal sweep from left with directional motion blur (MOGRT 12)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#38bdf8",
      "animation": "left_blur",
      "exitAnimation": "pos",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(0, 0, 0, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_left_bounce_expand",
    "name": "⬅️ Premiere Left Bounce Expand",
    "category": "Premiere Pro",
    "desc": "Left entrance that expands outward with snappy rebound (MOGRT 13)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "bounce_expand",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(0, 0, 0, 0.85)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_left_bounce",
    "name": "🏓 Premiere Left Bounce Slide",
    "category": "Premiere Pro",
    "desc": "Horizontal entrance from left with playful spring bounce (MOGRT 14)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 31,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#f43f5e",
      "animation": "left_bounce",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(244, 63, 94, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_left_slide",
    "name": "👈 Premiere Left Slide",
    "category": "Premiere Pro",
    "desc": "Clean left horizontal slide with silky ease (MOGRT 15)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "700",
      "color": "#f8fafc",
      "highlightColor": "#ffe600",
      "animation": "left_slide",
      "exitAnimation": "smooth",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 10,
      "shadowColor": "rgba(0, 0, 0, 0.7)",
      "hasBubble": true,
      "bubbleColor": "rgba(11, 15, 25, 0.85)",
      "bubbleRadius": 8,
      "textTransform": "none"
    }
  },
  {
    "id": "tpl_prem_right_blur_slide",
    "name": "➡️ Premiere Right Blur Slide",
    "category": "Premiere Pro",
    "desc": "Horizontal sweep from right with directional blur (MOGRT 20)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#a855f7",
      "animation": "right_blur",
      "exitAnimation": "pos",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(168, 85, 247, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_right_bounce_expand",
    "name": "➡️ Premiere Right Bounce Expand",
    "category": "Premiere Pro",
    "desc": "Right entrance with elastic scale expansion and punchy snap (MOGRT 21)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#10b981",
      "animation": "bounce_expand",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(16, 185, 129, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_right_bounce",
    "name": "🥏 Premiere Right Bounce Slide",
    "category": "Premiere Pro",
    "desc": "Spring-loaded entrance from right settling into center (MOGRT 22)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 31,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#5fe3ee",
      "animation": "right_bounce",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 12,
      "shadowColor": "rgba(95, 227, 238, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_right_slide",
    "name": "👉 Premiere Right Slide",
    "category": "Premiere Pro",
    "desc": "Smooth horizontal glide from right to left (MOGRT 23)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "700",
      "color": "#f8fafc",
      "highlightColor": "#facc15",
      "animation": "right_slide",
      "exitAnimation": "smooth",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 10,
      "shadowColor": "rgba(0, 0, 0, 0.7)",
      "hasBubble": true,
      "bubbleColor": "rgba(11, 15, 25, 0.85)",
      "bubbleRadius": 8,
      "textTransform": "none"
    }
  },
  {
    "id": "tpl_prem_up_blur_slide",
    "name": "⬆️ Premiere Up Blur Slide",
    "category": "Premiere Pro",
    "desc": "Upward vertical launch with directional blur and snappy lock (MOGRT 29)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "up_blur",
      "exitAnimation": "blurfade",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(0, 0, 0, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_up_bounce_shrink",
    "name": "📈 Premiere Up Bounce Shrink",
    "category": "Premiere Pro",
    "desc": "Upward jump with squash rebound and settle shrink (MOGRT 30)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#f8fafc",
      "highlightColor": "#ec4899",
      "animation": "bounce_shrink",
      "exitAnimation": "scaledown",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(236, 72, 153, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_up_bounce",
    "name": "🎯 Premiere Up Bounce Slide",
    "category": "Premiere Pro",
    "desc": "Spring-loaded upward rebound settling into position (MOGRT 31)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 31,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#10b981",
      "animation": "up_bounce",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 12,
      "shadowColor": "rgba(16, 185, 129, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_up_slide",
    "name": "☝️ Premiere Up Slide",
    "category": "Premiere Pro",
    "desc": "Classic upward editorial rise with cubic deceleration (MOGRT 32)",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 30,
      "fontWeight": "700",
      "color": "#ffffff",
      "highlightColor": "#5fe3ee",
      "animation": "up_slide",
      "exitAnimation": "smooth",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 10,
      "shadowColor": "rgba(0, 0, 0, 0.7)",
      "hasBubble": true,
      "bubbleColor": "rgba(15, 23, 42, 0.85)",
      "bubbleRadius": 8,
      "textTransform": "none"
    }
  },
  {
    "id": "tpl_prem_gradient_blue",
    "name": "🔷 Premiere Gradient Master Blue",
    "category": "Premiere Pro",
    "desc": "MOGRT 08: Premium metallic blue vertical gradient with cyan rim glow",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#5fe3ee",
      "animation": "posscale",
      "exitAnimation": "blurfade",
      "strokeWidth": 2.5,
      "strokeColor": "#0f172a",
      "shadowBlur": 18,
      "shadowColor": "rgba(56, 189, 248, 0.8)",
      "textGradient": "linear-gradient(180deg, #ffffff 0%, #38bdf8 55%, #1e40af 100%)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_gradient_red",
    "name": "🔥 Premiere Gradient Master Red",
    "category": "Premiere Pro",
    "desc": "MOGRT 10: Molten magma crimson to gold gradient with high heat energy",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "pop",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#450a0a",
      "shadowBlur": 20,
      "shadowColor": "rgba(239, 68, 68, 0.85)",
      "textGradient": "linear-gradient(180deg, #ffffff 0%, #f97316 45%, #dc2626 100%)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_gradient_red2",
    "name": "⚡ Premiere Gradient Master Red 2.0",
    "category": "Premiere Pro",
    "desc": "MOGRT 09: Refined second-generation fiery ember gradient with deep contrast outline",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 36,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#fbbf24",
      "animation": "butter_up",
      "exitAnimation": "blurfade",
      "strokeWidth": 3,
      "strokeColor": "#1c1917",
      "shadowBlur": 22,
      "shadowColor": "rgba(220, 38, 38, 0.9)",
      "textGradient": "linear-gradient(180deg, #fff7ed 0%, #fb923c 40%, #b91c1c 100%)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_ocean_waves",
    "name": "🌊 Premiere Ocean Waves",
    "category": "Premiere Pro",
    "desc": "MOGRT 16: Deep oceanic rolling wave typography with rhythmic wobble",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#0284c7",
      "highlightColor": "#38bdf8",
      "animation": "ocean_waves",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#082f49",
      "shadowBlur": 16,
      "shadowColor": "rgba(2, 132, 199, 0.7)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_flex_bounce",
    "name": "⚡ Premiere Only Flex Bounce",
    "category": "Premiere Pro",
    "desc": "MOGRT 17: Hyper-springy elastic bounce designed for rapid TikTok hook delivery",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "bounce",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(0, 0, 0, 0.9)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_premium_static",
    "name": "💎 Premiere Premium Text (Static)",
    "category": "Premiere Pro",
    "desc": "MOGRT 18: Editorial luxury subtitle style without animation, razor sharp letter spacing",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 28,
      "fontWeight": "700",
      "color": "#f8fafc",
      "highlightColor": "#fbbf24",
      "animation": "none",
      "exitAnimation": "smooth",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 8,
      "shadowColor": "rgba(0, 0, 0, 0.6)",
      "hasBubble": true,
      "bubbleColor": "rgba(15, 23, 42, 0.8)",
      "bubbleRadius": 6,
      "letterSpacing": "0.04em",
      "textTransform": "none"
    }
  },
  {
    "id": "tpl_prem_premium_kinetic",
    "name": "✨ Premiere Premium Text (Kinetic)",
    "category": "Premiere Pro",
    "desc": "MOGRT 19: High-end kinetic typography with subtle camera drift and soft glow",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#38bdf8",
      "animation": "posscale",
      "exitAnimation": "blurfade",
      "strokeWidth": 1.5,
      "strokeColor": "#0f172a",
      "shadowBlur": 14,
      "shadowColor": "rgba(56, 189, 248, 0.5)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_rock_solidance",
    "name": "🪨 Premiere Rock Solidance",
    "category": "Premiere Pro",
    "desc": "MOGRT 24: Heavy ground-pound impact slam with heavy black drop shadow",
    "style": {
      "fontFamily": "'Space Grotesk', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#f59e0b",
      "animation": "rock_solidance",
      "exitAnimation": "cubic",
      "strokeWidth": 3,
      "strokeColor": "#000000",
      "shadowBlur": 20,
      "shadowColor": "rgba(0, 0, 0, 0.95)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_santhosham",
    "name": "🎉 Premiere Santhosham Pop",
    "category": "Premiere Pro",
    "desc": "MOGRT 25: Joyful celebration Telugu cinema style with vibrant festive colors",
    "style": {
      "fontFamily": "'Poppins', sans-serif",
      "fontSize": 34,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "santhosham",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#9333ea",
      "shadowBlur": 18,
      "shadowColor": "rgba(147, 51, 234, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_slide_collide",
    "name": "💥 Premiere Slide Collide",
    "category": "Premiere Pro",
    "desc": "MOGRT 26: High-speed lateral convergence where letters slam together",
    "style": {
      "fontFamily": "'Space Grotesk', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#f43f5e",
      "animation": "slide_collide",
      "exitAnimation": "cubic",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(244, 63, 94, 0.7)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_prem_spinning_butter",
    "name": "🌀 Premiere Spinning Butter",
    "category": "Premiere Pro",
    "desc": "MOGRT 27: 3D rotational Y-axis flip with smooth butter settle physics",
    "style": {
      "fontFamily": "'Poppins', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#fef08a",
      "highlightColor": "#ffffff",
      "animation": "spinning_butter",
      "exitAnimation": "blurfade",
      "strokeWidth": 1.5,
      "strokeColor": "#78350f",
      "shadowBlur": 16,
      "shadowColor": "rgba(0, 0, 0, 0.85)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_dynamic_stagger",
    "name": "⚡ TXTFX Dynamic Lyric Stagger",
    "category": "TXTFX",
    "desc": "Premiere TXTFX plugin preset #1: Cascade stagger with word-level micro timing and neon accent",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#5fe3ee",
      "animation": "txtfx_stagger",
      "exitAnimation": "blurfade",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(95, 227, 238, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_elastic_pop",
    "name": "💥 TXTFX Elastic Rebound Pop",
    "category": "TXTFX",
    "desc": "Premiere TXTFX plugin preset #2: Overshoot pop with rubbery rebound and glowing highlights",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 33,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "pop",
      "exitAnimation": "scaledown",
      "strokeWidth": 2.5,
      "strokeColor": "#000000",
      "shadowBlur": 18,
      "shadowColor": "rgba(255, 230, 0, 0.7)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_3d_track_lock",
    "name": "🎯 TXTFX 3D Camera Lock",
    "category": "TXTFX",
    "desc": "Premiere TXTFX 3D camera tracker lock style with planar depth perspective",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#f8fafc",
      "highlightColor": "#5fe3ee",
      "animation": "spinning_butter",
      "exitAnimation": "blurfade",
      "strokeWidth": 1.5,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(95, 227, 238, 0.7)",
      "hasBubble": true,
      "bubbleColor": "rgba(15, 23, 42, 0.88)",
      "bubbleRadius": 10,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_velocity_snap",
    "name": "🚀 TXTFX Velocity Blur Snap",
    "category": "TXTFX",
    "desc": "Premiere TXTFX fast directional snap with horizontal blur dissolve",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 32,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#f43f5e",
      "animation": "left_blur",
      "exitAnimation": "pos",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 14,
      "shadowColor": "rgba(244, 63, 94, 0.6)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_karaoke_active",
    "name": "🎤 TXTFX Karaoke Active Jump",
    "category": "TXTFX",
    "desc": "Premiere TXTFX word-by-word karaoke synchronized jump with bright yellow focus",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 30,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#facc15",
      "highlightStyle": "box",
      "animation": "karaoke",
      "exitAnimation": "smooth",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 12,
      "shadowColor": "rgba(0, 0, 0, 0.85)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_neon_pulse",
    "name": "✨ TXTFX Neon Glint Pulse",
    "category": "TXTFX",
    "desc": "Premiere TXTFX electric neon cyan glint with rhythmic brightness pulse",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 31,
      "fontWeight": "800",
      "color": "#ffffff",
      "highlightColor": "#5fe3ee",
      "animation": "jitter_shine",
      "exitAnimation": "blurfade",
      "strokeWidth": 2,
      "strokeColor": "#5fe3ee",
      "shadowBlur": 20,
      "shadowColor": "#5fe3ee",
      "hasBubble": false,
      "hasShine": true,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_chroma_split",
    "name": "⚡ TXTFX Chroma Split Glitch",
    "category": "TXTFX",
    "desc": "Premiere TXTFX RGB chromatic aberration split with shockwave vibration",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 32,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ef4444",
      "animation": "cracked",
      "exitAnimation": "scaledown",
      "strokeWidth": 2,
      "strokeColor": "#000000",
      "shadowBlur": 16,
      "shadowColor": "rgba(239, 68, 68, 0.8)",
      "hasBubble": false,
      "textTransform": "uppercase"
    }
  },
  {
    "id": "tpl_txtfx_line_wipe",
    "name": "📏 TXTFX Kinetic Line Wipe",
    "category": "TXTFX",
    "desc": "Premiere TXTFX sleek horizontal underline wipe revealing each sentence",
    "style": {
      "fontFamily": "'Inter Tight', sans-serif",
      "fontSize": 28,
      "fontWeight": "700",
      "color": "#f8fafc",
      "highlightColor": "#ffe600",
      "animation": "posscale",
      "exitAnimation": "smooth",
      "strokeWidth": 0,
      "strokeColor": "transparent",
      "shadowBlur": 10,
      "shadowColor": "rgba(0, 0, 0, 0.7)",
      "hasBubble": true,
      "bubbleColor": "rgba(10, 12, 18, 0.85)",
      "bubbleRadius": 8,
      "textTransform": "none"
    }
  },
  {
    "id": "tpl_prem_master_cutter",
    "name": "👑 Premiere Pro Master Cutter",
    "category": "Premiere Pro",
    "desc": "Tollywood cinematic hero title preset: Bold gold-trimmed white text with heavy 3D outline and drop shadow",
    "style": {
      "fontFamily": "'Plus Jakarta Sans', sans-serif",
      "fontSize": 34,
      "fontWeight": "900",
      "color": "#ffffff",
      "highlightColor": "#ffe600",
      "animation": "rock_solidance",
      "exitAnimation": "blurfade",
      "strokeWidth": 3.5,
      "strokeColor": "#000000",
      "shadowBlur": 20,
      "shadowColor": "rgba(0, 0, 0, 0.95)",
      "hasBubble": false,
      "textTransform": "uppercase"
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
    return [...this.customTemplates, ...(typeof PREMIERE_PRO_MOGRT_TEMPLATES !== 'undefined' ? PREMIERE_PRO_MOGRT_TEMPLATES : []), ...CAPTION_TEMPLATES];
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
    return ['All', 'Premiere Pro', 'TXTFX', 'Custom', 'Cinematic', 'Viral & Pop', 'Minimal', 'Creative', 'Trending', 'Regional Special', 'Podcast'];
  }
}

window.templateManager = new TemplateManager();
