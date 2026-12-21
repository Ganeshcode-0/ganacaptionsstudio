/**
 * Gana Captions Studio — Complete 45-Template Creator & Pro Library
 * Every template includes live animated preview HTML and exact style parameters
 * compatible with Studio V2 preview & MP4/WebM export canvas rendering.
 */

(function initGanaProTemplates(globalScope) {
  function s(overrides = {}) {
    return {
      color: '#FFFFFF',
      gradient: false,
      gradTo: '#E84FE0',
      fontFamily: "'Montserrat', sans-serif",
      fontWeight: 800,
      italic: false,
      uppercase: false,
      fontSize: 38,
      y: 62,
      behindPerson: false,
      strokeWidth: 0,
      strokeColor: '#07090F',
      shadowOpacity: 80,
      shadowBlur: 12,
      shadowDist: 4,
      shadowColor: '#000000',
      glowIntensity: 0,
      glowRange: 14,
      glowColor: '#FFFFFF',
      bgOpacity: 0,
      bgColor: '#07090F',
      bgRadius: 10,
      animIn: 'pop_scale',
      animDur: 0.18,
      ...overrides
    };
  }

  const GANA_PRO_TEMPLATES = [
    {
      id: 'real_estate',
      name: 'Real Estate',
      category: 'depth',
      badges: ['BETA', 'Premium'],
      tier: 'pro',
      badge: 'PRO',
      position: { anchor: 'top-center', x: 50, y: 30 },
      animation: { mode: 'smooth', preset: 'rise', scope: 'word', closeGap: true, speed: 60 },
      effectsMode: 'light',
      behindPerson: true,
      layers: [
        {
          textSample: 'your dream',
          fontFamily: 'Plus Jakarta Sans',
          fontWeight: 500,
          fontSize: 28,
          italic: false,
          uppercase: false,
          underline: false,
          color: '#FFFFFF',
          gradient: null,
          glow: { color: '#FFFFFF', blur: 18, intensity: 44 },
          shadow: { color: 'rgba(0,0,0,0.65)', blur: 10, offsetX: 0, offsetY: 4 },
          outline: null,
          letterSpacing: 0,
          lineHeight: 1.05,
          opacity: 100,
          animation: { preset: 'blur_in', mode: 'smooth', scope: 'word', speed: 60, delay: 0 }
        },
        {
          textSample: 'newhome',
          fontFamily: 'Montserrat',
          fontWeight: 900,
          fontSize: 52,
          italic: false,
          uppercase: false,
          underline: false,
          color: '#FF7A1A',
          gradient: { from: '#FF9F1C', to: '#FF4D1A', angle: 90 },
          glow: null,
          shadow: { color: 'rgba(0,0,0,0.65)', blur: 10, offsetX: 0, offsetY: 4 },
          outline: null,
          letterSpacing: 0,
          lineHeight: 1.05,
          opacity: 100,
          animation: { preset: 'flicker_in', mode: 'impact', scope: 'word', speed: 60, delay: 200 }
        }
      ],
      previewHtml: `<div class="tp-3d flex flex-col items-center leading-[1.05]"><span style="font-family:'Plus Jakarta Sans',sans-serif;font-weight:500;font-size:10px;color:#FFFFFF;text-shadow:0 0 10px rgba(255,255,255,0.44),0 2px 6px rgba(0,0,0,0.65);">your dream</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:16px;background:linear-gradient(90deg,#FF9F1C,#FF4D1A);-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 2px 6px rgba(0,0,0,0.65));">newhome</span></div>`,
      style: s({
        color: '#FF9F1C',
        gradient: true,
        gradTo: '#FF4D1A',
        fontFamily: "'Montserrat', sans-serif",
        fontWeight: 900,
        fontSize: 52,
        y: 30,
        behindPerson: true,
        shadowOpacity: 65,
        shadowBlur: 10,
        shadowDist: 4,
        animIn: 'slide_up',
        animDur: 0.2
      })
    },
    {
      id: 'tpl_flashy',
      name: 'Flashy',
      category: 'creators',
      tier: 'free',
      badge: 'BETA',
      previewHtml: `<div class="tp-slam flex flex-col items-center leading-[0.88]"><span style="font-family:'Inter',sans-serif;font-weight:500;font-size:8px;letter-spacing:0.18em;color:#FFFFFF;">we are the</span><span style="font-family:'Anton',sans-serif;font-size:14px;color:#FACC15;">CHAMPIONS</span></div>`,
      style: s({ color: '#FACC15', fontFamily: "'Anton', sans-serif", fontWeight: 400, uppercase: true, fontSize: 46, animIn: 'oversized_pop', animDur: 0.14 })
    },
    {
      id: 'tpl_gap_cut',
      name: 'Gap Cut',
      category: 'editorial',
      tier: 'free',
      badge: 'BETA',
      previewHtml: `<div class="tp-kinetic flex flex-col items-center leading-[0.82]"><span style="font-family:'Playfair Display',serif;font-style:italic;font-size:9px;color:#FFFFFF;">this is how you</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:15px;color:#FFFFFF;">overlap</span><span style="font-family:'Playfair Display',serif;font-style:italic;font-size:9px;color:#94A3B8;margin-top:-2px;">your text</span></div>`,
      style: s({ color: '#FFFFFF', fontFamily: "'Montserrat', sans-serif", fontWeight: 900, fontSize: 42, animIn: 'blur_snap', animDur: 0.16 })
    },
    {
      id: 'tpl_bouncy_trendy',
      name: 'Bouncy Trendy',
      category: 'creators',
      tier: 'free',
      badge: 'HOT',
      previewHtml: `<div class="tp-drop flex flex-col items-center leading-[0.88]"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-style:italic;font-size:11px;color:#FFFFFF;">ONE IDEA</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-style:italic;font-size:12px;color:#D9F99D;">TEN HOOKS</span></div>`,
      style: s({ color: '#D9F99D', fontWeight: 900, italic: true, uppercase: true, fontSize: 40, animIn: 'bounce_in', animDur: 0.20 })
    },
    {
      id: 'tpl_attention',
      name: 'Attention',
      category: 'glow',
      tier: 'free',
      badge: 'HOT',
      previewHtml: `<div class="tp-flame flex flex-col items-center leading-[0.9]"><span style="font-family:'Inter',sans-serif;font-weight:600;font-size:9px;color:#FFFFFF;">Now pay</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-style:italic;font-size:13px;color:#FF6B1A;text-shadow:0 0 12px #FF6B1A;">ATTENTION.</span></div>`,
      style: s({ color: '#FF6B1A', fontWeight: 900, italic: true, uppercase: true, fontSize: 42, glowIntensity: 90, glowRange: 22, glowColor: '#FF6B1A', animIn: 'pop_scale' })
    },
    {
      id: 'tpl_trading_bro',
      name: 'Trading Bro',
      category: 'creators',
      tier: 'free',
      badge: 'HOT',
      previewHtml: `<div class="tp-slam relative flex flex-col items-center justify-center"><span style="font-family:'Anton',sans-serif;font-size:16px;letter-spacing:0.14em;color:#EF4444;opacity:0.85;">Trading</span><span style="font-family:'Inter',sans-serif;font-weight:700;font-size:9px;color:#FFFFFF;margin-top:-7px;">is not for everyone</span></div>`,
      style: s({ color: '#EF4444', fontFamily: "'Anton', sans-serif", fontSize: 46, y: 54, behindPerson: true, animIn: 'slide_up' })
    },
    {
      id: 'tpl_portugal',
      name: 'Portugal',
      category: 'editorial',
      tier: 'free',
      previewHtml: `<div class="tp-kinetic flex flex-col items-center leading-[0.86]"><span style="font-family:'Inter',sans-serif;font-weight:800;font-style:italic;font-size:9px;color:#FFFFFF;">stop making</span><span style="font-family:'Playfair Display',serif;font-style:italic;font-weight:700;font-size:13px;color:#EF4444;">assumptions</span><span style="font-family:'Inter',sans-serif;font-weight:700;font-size:9px;color:#FFFFFF;border-bottom:1.5px solid #FFFFFF;">every day</span></div>`,
      style: s({ color: '#EF4444', fontFamily: "'Playfair Display', serif", fontWeight: 700, italic: true, fontSize: 38, animIn: 'wipe', animDur: 0.22 })
    },
    {
      id: 'pro_crazy',
      name: 'Crazy',
      category: 'pro',
      tier: 'pro',
      badge: 'PRO',
      previewHtml: `<div class="tp-drop flex flex-col items-center leading-none"><span style="font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:12px;color:#FFFFFF;transform:rotate(-4deg);">There</span><span style="font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:14px;color:#00E5B8;transform:rotate(3deg);">are!</span></div>`,
      style: s({ color: '#FFFFFF', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700, fontSize: 42, y: 46, animIn: 'bounce_in', animDur: 0.16 })
    },
    {
      id: 'tpl_devin_jatho_2',
      name: 'Devin Jatho 2.0',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="tp-3d flex flex-col items-center leading-[0.88]"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:10px;color:#FFFFFF;">GROW ON</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:13px;background:linear-gradient(90deg,#FACC15,#F97316,#EC4899);-webkit-background-clip:text;color:transparent;">INSTAGRAM</span></div>`,
      style: s({ color: '#F97316', gradient: true, gradTo: '#EC4899', fontWeight: 900, uppercase: true, fontSize: 42, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_new_delhi',
      name: 'New Delhi',
      category: 'creators',
      tier: 'free',
      badge: 'NEW',
      previewHtml: `<div class="tp-kinetic flex flex-col items-center leading-[0.88]"><span style="font-family:'Oswald',sans-serif;font-weight:700;font-size:12px;color:#FACC15;">SUCCESS LOVES</span><span style="font-family:'Dancing Script',cursive;font-weight:700;font-size:14px;color:#FFFFFF;margin-top:-2px;">the daily hustle</span></div>`,
      style: s({ color: '#FACC15', fontFamily: "'Oswald', sans-serif", fontWeight: 700, uppercase: true, fontSize: 42, animIn: 'slide_up' })
    },
    {
      id: 'tpl_risk_taker',
      name: 'Risk Taker',
      category: 'creators',
      tier: 'free',
      badge: 'NEW',
      previewHtml: `<div class="tp-slam flex flex-col items-center leading-[0.88]"><span style="font-family:'Anton',sans-serif;font-size:11px;color:#EF4444;">NOBODY TALKS ABOUT</span><span style="font-family:'Inter',sans-serif;font-weight:700;font-size:10px;color:#FFFFFF;">this money rule</span></div>`,
      style: s({ color: '#EF4444', fontFamily: "'Anton', sans-serif", uppercase: true, fontSize: 40, animIn: 'blur_snap' })
    },
    {
      id: 'tpl_devin_jatho',
      name: 'Devin Jatho',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="tp-drop flex flex-col items-center leading-[0.88]"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-style:italic;font-size:11px;color:#FFFFFF;">STOP DOING</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-style:italic;font-size:13px;color:#EF4444;">THIS NOW</span></div>`,
      style: s({ color: '#EF4444', fontWeight: 900, italic: true, uppercase: true, fontSize: 42, shadowOpacity: 95, shadowDist: 6, animIn: 'oversized_pop', animDur: 0.14 })
    },
    {
      id: 'tpl_ishowspeed',
      name: 'IShowSpeed',
      category: 'creators',
      tier: 'free',
      badge: 'NEW',
      previewHtml: `<div class="tp-slam flex flex-col items-center leading-[0.88]"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:9px;color:#FFFFFF;">YOU DON'T KNOW HOW</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:14px;color:transparent;-webkit-text-stroke:1.2px #FACC15;">ORDER</span></div>`,
      style: s({ color: '#FACC15', fontWeight: 900, uppercase: true, fontSize: 44, strokeWidth: 3, strokeColor: '#FACC15', animIn: 'oversized_pop', animDur: 0.14 })
    },
    {
      id: 'tpl_tech_bro',
      name: 'Tech Bro',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="tp-blue flex flex-col items-center leading-[0.88]"><span style="font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:9px;letter-spacing:0.08em;color:#FFFFFF;">THIS IS HOW YOU</span><span style="font-family:'Oswald',sans-serif;font-weight:700;font-size:13px;color:#FACC15;">CAN EARN MONEY</span></div>`,
      style: s({ color: '#FACC15', fontFamily: "'Oswald', sans-serif", fontWeight: 700, uppercase: true, fontSize: 42, animIn: 'slide_up' })
    },
    {
      id: 'tpl_shadow_text',
      name: 'Shadow Text',
      category: 'editorial',
      tier: 'free',
      previewHtml: `<div class="tp-kinetic flex items-baseline gap-1"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:12px;color:#FACC15;text-shadow:2px 3px 6px #000;">Shadow</span><span style="font-family:'Allura',cursive;font-size:15px;color:#FFFFFF;text-shadow:2px 3px 6px #000;">text effect</span></div>`,
      style: s({ color: '#FACC15', fontWeight: 900, fontSize: 38, shadowOpacity: 95, shadowBlur: 18, shadowDist: 8, animIn: 'fade' })
    },
    {
      id: 'tpl_aura_glow',
      name: 'Aura Glow',
      category: 'glow',
      tier: 'free',
      previewHtml: `<div class="tp-sapphire flex items-baseline gap-1"><span style="font-family:'Inter',sans-serif;font-size:9px;color:#FFFFFF;">your</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:13px;color:#4ADE80;text-shadow:0 0 14px #22C55E;">MOMENT</span><span style="font-family:'Inter',sans-serif;font-size:9px;color:#FFFFFF;">to shine</span></div>`,
      style: s({ color: '#4ADE80', fontWeight: 900, uppercase: true, fontSize: 42, glowIntensity: 95, glowRange: 26, glowColor: '#22C55E', animIn: 'blur_snap' })
    },
    {
      id: 'tpl_foodie_2',
      name: 'Foodie 2.0',
      category: 'creators',
      tier: 'free',
      badge: 'NEW',
      previewHtml: `<div class="tp-drop flex flex-col items-center leading-[0.84]"><span style="font-family:'Caveat',cursive;font-size:11px;color:#FACC15;align-self:flex-start;">TRY THE</span><span style="font-family:'Oswald',sans-serif;font-weight:700;font-size:13px;color:#FFFFFF;">BEST BIRYANI</span><span style="font-family:'Caveat',cursive;font-size:11px;color:#FACC15;align-self:flex-end;">IN TOWN</span></div>`,
      style: s({ color: '#FFFFFF', fontFamily: "'Oswald', sans-serif", fontWeight: 700, uppercase: true, fontSize: 42, animIn: 'bounce_in' })
    },
    {
      id: 'tpl_word_by_word',
      name: 'Word by Word',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<span style="font-family:'Montserrat',sans-serif;font-weight:800;font-size:11px;color:#FFFFFF;letter-spacing:0.04em;">SAY IT WITH CLARITY.</span>`,
      style: s({ color: '#FFFFFF', fontWeight: 800, uppercase: true, fontSize: 36, animIn: 'pop_scale', animDur: 0.14 })
    },
    {
      id: 'tpl_ramish',
      name: 'Ramish',
      category: 'creators',
      tier: 'free',
      badge: 'NEW',
      previewHtml: `<div class="tp-kinetic flex flex-col items-center leading-[0.86]"><span style="font-family:'Dancing Script',cursive;font-size:11px;color:#22D3EE;">At just 19</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:13px;color:#84CC16;">SUCCESS</span><span style="font-family:'Dancing Script',cursive;font-size:11px;color:#22D3EE;">came early</span></div>`,
      style: s({ color: '#84CC16', fontWeight: 900, uppercase: true, fontSize: 40, glowIntensity: 40, glowColor: '#22D3EE', animIn: 'pop_scale' })
    },
    {
      id: 'tpl_fire',
      name: 'Fire',
      category: 'glow',
      tier: 'free',
      previewHtml: `<div class="tp-flame flex flex-col items-center leading-[0.88]"><span style="font-family:'Inter',sans-serif;font-style:italic;font-weight:700;font-size:8px;color:#FBBF24;">BUT THEN SOMEBODY</span><span style="font-family:'Oswald',sans-serif;font-weight:700;font-size:13px;color:#F59E0B;text-shadow:0 0 12px #F59E0B;">AT YOUR POSITION</span></div>`,
      style: s({ color: '#F59E0B', fontFamily: "'Oswald', sans-serif", fontWeight: 700, uppercase: true, fontSize: 42, glowIntensity: 80, glowRange: 20, glowColor: '#F59E0B', animIn: 'slide_up' })
    },
    {
      id: 'pro_real_shamani',
      name: 'Real Shamani',
      category: 'pro',
      tier: 'pro',
      badge: 'PRO',
      previewHtml: `<span style="font-family:'Montserrat',sans-serif;font-weight:800;font-size:11px;color:#6EE7B7;text-shadow:0 0 12px #10B981;">LIVE WITHOUT REGRET</span>`,
      style: s({ color: '#6EE7B7', fontWeight: 800, uppercase: true, fontSize: 38, glowIntensity: 85, glowRange: 22, glowColor: '#10B981', animIn: 'blur_snap' })
    },
    {
      id: 'pro_business',
      name: 'Business',
      category: 'pro',
      tier: 'pro',
      badge: 'PRO',
      previewHtml: `<div class="tp-gold flex flex-col items-center leading-[0.9]"><span style="font-family:'Poppins',sans-serif;font-weight:800;font-size:14px;color:#FEF3C7;">business</span><span style="font-family:'Inter',sans-serif;font-weight:500;font-size:8px;color:#CBD5E1;">from anywhere</span></div>`,
      style: s({ color: '#FEF3C7', fontFamily: "'Poppins', sans-serif", fontWeight: 800, fontSize: 40, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_tokyo',
      name: 'Tokyo',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<div class="tp-blue flex flex-col items-center leading-[0.95] font-bold text-[11px]" style="font-family:'Inter',sans-serif;"><span class="text-white">the right</span><span class="text-[#3B82F6]">words</span><span class="text-slate-400">win hearts</span></div>`,
      style: s({ color: '#3B82F6', fontFamily: "'Inter', sans-serif", fontWeight: 800, fontSize: 38, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_ink_card',
      name: 'Ink Card',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<div class="px-2.5 py-1 rounded-full bg-white text-[#07090F] text-[10px] font-bold" style="font-family:'Inter',sans-serif;">Learn it <span class="text-slate-400">once.</span></div>`,
      style: s({ color: '#07090F', fontFamily: "'Inter', sans-serif", fontWeight: 700, fontSize: 32, bgOpacity: 95, bgColor: '#FFFFFF', bgRadius: 18, shadowOpacity: 35, animIn: 'slide_up' })
    },
    {
      id: 'tpl_elite',
      name: 'Elite',
      category: 'editorial',
      tier: 'free',
      badge: 'NEW',
      previewHtml: `<div class="tp-gold flex flex-col items-center leading-[0.9] text-center" style="font-family:'DM Serif Display',serif;color:#FCD34D;"><span class="text-[9px]">WHAT NOBODY TELLS</span><span class="text-[11px]">YOU ABOUT MONEY</span></div>`,
      style: s({ color: '#FCD34D', fontFamily: "'DM Serif Display', serif", fontWeight: 400, uppercase: true, fontSize: 38, animIn: 'fade' })
    },
    {
      id: 'tpl_focus',
      name: 'Focus',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<span class="px-3 py-1 rounded-lg bg-[#2563EB] text-white font-black text-xs tracking-wider" style="font-family:'Montserrat',sans-serif;">FOCUS</span>`,
      style: s({ color: '#FFFFFF', fontWeight: 900, uppercase: true, fontSize: 38, bgOpacity: 95, bgColor: '#2563EB', bgRadius: 10, animIn: 'oversized_pop', animDur: 0.14 })
    },
    {
      id: 'tpl_afterglow',
      name: 'Afterglow',
      category: 'editorial',
      tier: 'free',
      previewHtml: `<div class="tp-gold flex flex-col items-center leading-[0.88]"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:11px;color:#FACC15;">BIG DREAMS WIN</span><span style="font-family:'Great Vibes',cursive;font-size:14px;color:#FFFFFF;">make it happen</span></div>`,
      style: s({ color: '#FACC15', fontWeight: 900, uppercase: true, fontSize: 38, glowIntensity: 45, glowColor: '#FACC15', animIn: 'wipe' })
    },
    {
      id: 'pro_transparent',
      name: 'Transparent',
      category: 'pro',
      tier: 'pro',
      badge: 'PRO',
      previewHtml: `<span style="font-family:'Space Grotesk',sans-serif;font-weight:700;font-size:12px;letter-spacing:0.22em;background:linear-gradient(90deg,#BEF264,#FEF9C3);-webkit-background-clip:text;color:transparent;opacity:0.9;">b u s i n e s s</span>`,
      style: s({ color: '#BEF264', gradient: true, gradTo: '#FEF9C3', fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700, fontSize: 38, y: 48, behindPerson: true, animIn: 'fade' })
    },
    {
      id: 'tpl_trendy_2',
      name: 'Trendy 2',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="tp-3d flex flex-col items-center leading-[0.86]"><span style="font-family:'Inter',sans-serif;font-size:9px;color:#FFFFFF;">how we</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:15px;background:linear-gradient(90deg,#FDE047,#F59E0B);-webkit-background-clip:text;color:transparent;">BUILD</span><span style="font-family:'Inter',sans-serif;font-size:9px;color:#FFFFFF;">a dream brand</span></div>`,
      style: s({ color: '#FDE047', gradient: true, gradTo: '#F59E0B', fontWeight: 900, uppercase: true, fontSize: 44, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_viral',
      name: 'Viral',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="tp-flame flex flex-col items-center leading-[0.86] italic"><span style="font-size:9px;color:#FFFFFF;">your</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:15px;background:linear-gradient(90deg,#FBBF24,#FB923C);-webkit-background-clip:text;color:transparent;">BRAIN</span><span style="font-size:9px;color:#FFFFFF;">loves stories</span></div>`,
      style: s({ color: '#FBBF24', gradient: true, gradTo: '#FB923C', fontWeight: 900, italic: true, uppercase: true, fontSize: 44, animIn: 'oversized_pop' })
    },
    {
      id: 'tpl_spotlight',
      name: 'Spotlight',
      category: 'glow',
      tier: 'free',
      previewHtml: `<div class="tp-blue flex flex-col items-center leading-[0.86]"><span style="font-size:9px;color:#FFFFFF;">Welcome to the</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:14px;color:#38BDF8;text-shadow:0 0 12px #38BDF8;">FUTURE</span><span style="font-size:9px;color:#FFFFFF;">of video</span></div>`,
      style: s({ color: '#38BDF8', fontWeight: 900, uppercase: true, fontSize: 42, glowIntensity: 80, glowRange: 20, glowColor: '#38BDF8', animIn: 'blur_snap' })
    },
    {
      id: 'tpl_green_pop',
      name: 'Green Pop',
      category: 'glow',
      tier: 'free',
      previewHtml: `<div class="tp-sapphire flex flex-col items-center leading-[0.9] font-black text-[12px]" style="font-family:'Montserrat',sans-serif;"><span class="text-white">OWN THE</span><span class="text-[#22C55E]">MOMENT.</span></div>`,
      style: s({ color: '#22C55E', fontWeight: 900, uppercase: true, fontSize: 40, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_duo',
      name: 'Duo',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<div class="flex flex-col items-center leading-[0.9]"><span style="font-family:'Inter',sans-serif;font-weight:400;font-size:10px;color:#E2E8F0;">this is your</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:14px;color:#FFFFFF;">BIG DAY</span></div>`,
      style: s({ color: '#FFFFFF', fontWeight: 900, uppercase: true, fontSize: 40, animIn: 'slide_up' })
    },
    {
      id: 'tpl_glass',
      name: 'Glass',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<span class="px-3 py-1 rounded-full bg-white/15 border border-white/30 text-white text-[11px] font-medium backdrop-blur">clear as glass</span>`,
      style: s({ color: '#FFFFFF', fontFamily: "'Inter', sans-serif", fontWeight: 600, fontSize: 34, bgOpacity: 25, bgColor: '#FFFFFF', bgRadius: 18, animIn: 'fade' })
    },
    {
      id: 'tpl_simple',
      name: 'Simple',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<div class="flex flex-col items-center leading-[0.9] font-extrabold text-[11px]" style="font-family:'Poppins',sans-serif;"><span class="text-white">TURN UP THE</span><span class="text-[#A3E635]">ENERGY.</span></div>`,
      style: s({ color: '#A3E635', fontFamily: "'Poppins', sans-serif", fontWeight: 800, uppercase: true, fontSize: 38, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_podcast',
      name: 'Podcast',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<div class="flex flex-col items-center leading-[0.9] font-black text-[10px]" style="font-family:'Inter',sans-serif;"><span class="text-white">THE TRUTH IS</span><span class="text-slate-400">NOBODY TALKS</span></div>`,
      style: s({ color: '#FFFFFF', fontFamily: "'Inter', sans-serif", fontWeight: 900, uppercase: true, fontSize: 38, animIn: 'blur_snap' })
    },
    {
      id: 'pro_after_edit',
      name: 'After Edit',
      category: 'pro',
      tier: 'pro',
      badge: 'PRO',
      previewHtml: `<div class="tp-kinetic flex flex-col items-center leading-[0.86]"><span style="font-family:'Allura',cursive;font-size:12px;color:#FFFFFF;">this one small</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:15px;background:linear-gradient(90deg,#A855F7,#EC4899);-webkit-background-clip:text;color:transparent;">keyframe</span></div>`,
      style: s({ color: '#A855F7', gradient: true, gradTo: '#EC4899', fontWeight: 900, fontSize: 44, glowIntensity: 55, glowColor: '#A855F7', animIn: 'blur_snap', animDur: 0.20 })
    },
    {
      id: 'tpl_foodie',
      name: 'Foodie',
      category: 'creators',
      tier: 'free',
      previewHtml: `<span style="font-family:'Permanent Marker',cursive;font-size:16px;color:#FACC15;">TASTY</span>`,
      style: s({ color: '#FACC15', fontFamily: "'Caveat', cursive", fontWeight: 700, uppercase: true, fontSize: 46, animIn: 'bounce_in' })
    },
    {
      id: 'tpl_marker',
      name: 'Marker',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="flex flex-col items-center gap-0.5"><span class="px-2 py-0.5 rounded bg-[#2563EB] text-white font-bold text-[10px]">Underline what</span><span class="px-2 py-0.5 rounded bg-[#2563EB] text-white font-bold text-[10px]">matters most.</span></div>`,
      style: s({ color: '#FFFFFF', fontWeight: 800, fontSize: 36, bgOpacity: 92, bgColor: '#2563EB', bgRadius: 6, animIn: 'wipe' })
    },
    {
      id: 'tpl_creative',
      name: 'Creative',
      category: 'minimal',
      tier: 'free',
      previewHtml: `<span class="px-2.5 py-1 rounded-full bg-[#14532D] border border-white/60 text-white text-[10px] font-semibold">Design your story</span>`,
      style: s({ color: '#FFFFFF', fontWeight: 700, fontSize: 32, bgOpacity: 92, bgColor: '#14532D', bgRadius: 18, strokeWidth: 1, strokeColor: '#FFFFFF', animIn: 'pop_scale' })
    },
    {
      id: 'tpl_frame_pop',
      name: 'Frame Pop',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="px-2 py-1 border border-[#84CC16] flex flex-col items-center leading-[0.9]"><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:10px;color:#84CC16;">1000 FOLLOWERS</span><span style="font-size:8px;color:#FFFFFF;">in one week</span></div>`,
      style: s({ color: '#84CC16', fontWeight: 900, uppercase: true, fontSize: 38, strokeWidth: 2, strokeColor: '#07090F', animIn: 'oversized_pop' })
    },
    {
      id: 'pro_gamer',
      name: 'Gamer',
      category: 'pro',
      tier: 'pro',
      badge: 'PRO',
      previewHtml: `<span style="font-family:'Anton',sans-serif;font-style:italic;font-size:17px;background:linear-gradient(180deg,#22D3EE,#0D9488);-webkit-background-clip:text;color:transparent;-webkit-text-stroke:0.8px #042F2E;filter:drop-shadow(2px 2px 0 #042F2E);">VICTORY</span>`,
      style: s({ color: '#22D3EE', gradient: true, gradTo: '#0D9488', fontFamily: "'Anton', sans-serif", italic: true, uppercase: true, fontSize: 48, strokeWidth: 4, strokeColor: '#042F2E', shadowOpacity: 95, shadowDist: 6, animIn: 'oversized_pop', animDur: 0.14 })
    },
    {
      id: 'tpl_ripple',
      name: 'Ripple',
      category: 'creators',
      tier: 'free',
      previewHtml: `<div class="flex flex-col items-center leading-tight font-black text-[10px] text-white"><span>FOLLOW <span class="px-1.5 py-0.5 rounded bg-[#EF4444]">ALONG</span></span><span>EVERY WORD</span></div>`,
      style: s({ color: '#FFFFFF', fontWeight: 900, uppercase: true, fontSize: 38, bgOpacity: 92, bgColor: '#EF4444', bgRadius: 8, animIn: 'pop_scale' })
    },
    {
      id: 'tpl_gaming',
      name: 'Gaming',
      category: 'glow',
      tier: 'free',
      previewHtml: `<div class="tp-3d flex flex-col items-center leading-[0.84]"><span style="font-size:8px;color:#FFFFFF;">The biggest</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-style:italic;font-size:16px;background:linear-gradient(90deg,#FDA4AF,#C084FC,#60A5FA);-webkit-background-clip:text;color:transparent;">DROP</span><span style="font-size:8px;color:#FFFFFF;">of the year</span></div>`,
      style: s({ color: '#FDA4AF', gradient: true, gradTo: '#60A5FA', fontWeight: 900, italic: true, uppercase: true, fontSize: 46, animIn: 'bounce_in' })
    },
    {
      id: 'tpl_skyline',
      name: 'Skyline',
      category: 'editorial',
      tier: 'free',
      previewHtml: `<div class="tp-kinetic flex flex-col items-center leading-[0.85] text-white"><span style="font-size:8px;">how many</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:13px;">Digital</span><span style="font-family:'Montserrat',sans-serif;font-weight:900;font-size:12px;">Industries</span></div>`,
      style: s({ color: '#FFFFFF', fontWeight: 900, fontSize: 40, animIn: 'slide_up', animDur: 0.22 })
    }
  ];

  globalScope.GANA_PRO_TEMPLATES = GANA_PRO_TEMPLATES;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GANA_PRO_TEMPLATES };
  }
})(typeof window !== 'undefined' ? window : globalThis);
