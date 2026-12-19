/**
 * Gana Captions Studio — 100-Font Premium Typography Library + Telugu Fallback Engine
 *
 * - 100 Google Fonts organized into 10 distinct creative categories (10 per category)
 * - 15 Priority Default Fonts
 * - 10 Curated Font Combinations (Main + Supporting)
 * - 5 Dedicated Telugu Fonts with automatic fallback stack builder
 * - On-demand Google Fonts stylesheet loader + localStorage Favorites
 */
(function (root) {
  'use strict';

  const FONT_CATEGORIES = [
    { id: 'top15', label: 'Top 15 Priority' },
    { id: 'display', label: '1. Bold / Display' },
    { id: 'modern', label: '2. Modern Sans' },
    { id: 'condensed', label: '3. Condensed' },
    { id: 'futuristic', label: '4. Geometric / Tech' },
    { id: 'luxury', label: '5. Luxury Serif' },
    { id: 'classical', label: '6. Classic Serif' },
    { id: 'handwritten', label: '7. Handwritten' },
    { id: 'mono', label: '8. Monospace' },
    { id: 'experimental', label: '9. Experimental' },
    { id: 'versatile', label: '10. Versatile' },
    { id: 'telugu', label: 'Telugu (తెలుగు)' }
  ];

  function f(num, name, category, bestUse, weights, priority, scripts) {
    return {
      num,
      id: name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      name,
      category,
      bestUse,
      weights: weights || [400, 600, 700, 800],
      defaultWeight: weights ? weights[weights.length - 1] : 700,
      priority: Boolean(priority),
      scripts: scripts || ['EN', 'Tenglish']
    };
  }

  const FONTS_100 = [
    // 1. Bold / Heavy Display (1-10)
    f(1, 'Bebas Neue', 'display', 'Tall, powerful headlines', [400], true),
    f(2, 'Anton', 'display', 'Heavy emphasis', [400], true),
    f(3, 'Oswald', 'display', 'Strong talking-head captions', [400, 500, 600, 700], true),
    f(4, 'Archivo Black', 'display', 'Bold keywords', [400], true),
    f(5, 'League Spartan', 'display', 'Modern premium titles', [500, 600, 700, 800, 900], true),
    f(6, 'Teko', 'display', 'Tall cinematic captions', [500, 600, 700]),
    f(7, 'Staatliches', 'display', 'Editorial headlines', [400]),
    f(8, 'Big Shoulders Display', 'display', 'Condensed impact words', [600, 700, 800, 900]),
    f(9, 'Fjalla One', 'display', 'Strong promotional captions', [400]),
    f(10, 'Barlow Condensed', 'display', 'Compact bold text', [500, 600, 700, 800]),

    // 2. Modern / Premium Sans-Serif (11-20)
    f(11, 'Poppins', 'modern', 'Modern captions', [400, 500, 600, 700, 800, 900], true),
    f(12, 'Montserrat', 'modern', 'Professional headlines', [400, 500, 600, 700, 800, 900], true),
    f(13, 'Inter', 'modern', 'Clean subtitles', [400, 500, 600, 700, 800, 900], true),
    f(14, 'Manrope', 'modern', 'Premium minimal text', [400, 500, 600, 700, 800], true),
    f(15, 'DM Sans', 'modern', 'Modern subtitles', [400, 500, 600, 700, 800]),
    f(16, 'Plus Jakarta Sans', 'modern', 'Stylish captions', [500, 600, 700, 800]),
    f(17, 'Urbanist', 'modern', 'Contemporary typography', [400, 500, 600, 700, 800]),
    f(18, 'Outfit', 'modern', 'Clean display text', [400, 500, 600, 700, 800], true),
    f(19, 'Sora', 'modern', 'Tech-inspired captions', [400, 500, 600, 700, 800], true),
    f(20, 'Work Sans', 'modern', 'Readable supporting text', [400, 500, 600, 700, 800]),

    // 3. Condensed Fonts (21-30)
    f(21, 'Roboto Condensed', 'condensed', 'Compact captions', [400, 500, 600, 700, 800]),
    f(22, 'Roboto Flex', 'condensed', 'Flexible text layouts', [400, 500, 600, 700, 800]),
    f(23, 'IBM Plex Sans Condensed', 'condensed', 'Professional text', [400, 500, 600, 700]),
    f(24, 'Fira Sans Condensed', 'condensed', 'Compact subtitles', [400, 500, 600, 700, 800]),
    f(25, 'Archivo Narrow', 'condensed', 'Narrow headlines', [400, 500, 600, 700]),
    f(26, 'Yanone Kaffeesatz', 'condensed', 'Tall cinematic words', [400, 500, 600, 700]),
    f(27, 'Asap Condensed', 'condensed', 'Short emphasis', [400, 500, 600, 700, 800]),
    f(28, 'BenchNine', 'condensed', 'Narrow headlines', [400, 700]),
    f(29, 'News Cycle', 'condensed', 'Editorial captions', [400, 700]),
    f(30, 'Pathway Gothic One', 'condensed', 'Tall uppercase text', [400]),

    // 4. Geometric / Futuristic (31-40)
    f(31, 'Raleway', 'futuristic', 'Elegant minimal captions', [400, 500, 600, 700, 800]),
    f(32, 'Nunito Sans', 'futuristic', 'Soft, readable text', [400, 600, 700, 800]),
    f(33, 'Rubik', 'futuristic', 'Modern social videos', [400, 500, 600, 700, 800]),
    f(34, 'Jost', 'futuristic', 'Minimal luxury', [400, 500, 600, 700, 800]),
    f(35, 'Josefin Sans', 'futuristic', 'Stylish headlines', [400, 500, 600, 700]),
    f(36, 'Exo 2', 'futuristic', 'Technology videos', [400, 500, 600, 700, 800]),
    f(37, 'Michroma', 'futuristic', 'Futuristic titles', [400]),
    f(38, 'Audiowide', 'futuristic', 'Digital effects', [400]),
    f(39, 'Rajdhani', 'futuristic', 'Tech captions', [400, 500, 600, 700]),
    f(40, 'Chakra Petch', 'futuristic', 'Futuristic emphasis', [400, 500, 600, 700]),

    // 5. Editorial / Luxury Serif (41-50)
    f(41, 'Playfair Display', 'luxury', 'Luxury headlines', [400, 500, 600, 700, 800], true),
    f(42, 'DM Serif Display', 'luxury', 'Elegant emphasis', [400]),
    f(43, 'Cormorant Garamond', 'luxury', 'Cinematic storytelling', [400, 500, 600, 700], true),
    f(44, 'Bodoni Moda', 'luxury', 'Luxury branding', [400, 500, 600, 700, 800]),
    f(45, 'Libre Baskerville', 'luxury', 'Editorial captions', [400, 700]),
    f(46, 'Lora', 'luxury', 'Emotional storytelling', [400, 500, 600, 700]),
    f(47, 'Merriweather', 'luxury', 'Readable serif text', [400, 700, 900]),
    f(48, 'Prata', 'luxury', 'High-end titles', [400]),
    f(49, 'Instrument Serif', 'luxury', 'Artistic typography', [400]),
    f(50, 'Newsreader', 'luxury', 'Editorial storytelling', [400, 500, 600, 700]),

    // 6. Classical / Expressive Serif (51-60)
    f(51, 'Cinzel', 'classical', 'Dramatic titles', [400, 500, 600, 700, 800]),
    f(52, 'Marcellus', 'classical', 'Elegant luxury', [400]),
    f(53, 'Forum', 'classical', 'Classic cinematic titles', [400]),
    f(54, 'Spectral', 'classical', 'Editorial emphasis', [400, 500, 600, 700]),
    f(55, 'EB Garamond', 'classical', 'Literary storytelling', [400, 500, 600, 700, 800]),
    f(56, 'Fraunces', 'classical', 'Expressive typography', [400, 500, 600, 700, 800], true),
    f(57, 'Italiana', 'classical', 'Fashion-style captions', [400]),
    f(58, 'Yeseva One', 'classical', 'Decorative headlines', [400]),
    f(59, 'Abril Fatface', 'classical', 'Bold editorial words', [400]),
    f(60, 'Source Serif 4', 'classical', 'Professional serif captions', [400, 500, 600, 700]),

    // 7. Handwritten / Signature (61-70)
    f(61, 'Caveat', 'handwritten', 'Personal thoughts', [400, 500, 600, 700]),
    f(62, 'Permanent Marker', 'handwritten', 'Raw expressive captions', [400]),
    f(63, 'Kalam', 'handwritten', 'Handwritten appearance', [400, 700]),
    f(64, 'Patrick Hand', 'handwritten', 'Casual storytelling', [400]),
    f(65, 'Shadows Into Light', 'handwritten', 'Diary-style captions', [400]),
    f(66, 'Dancing Script', 'handwritten', 'Romantic storytelling', [400, 500, 600, 700]),
    f(67, 'Great Vibes', 'handwritten', 'Elegant signatures', [400]),
    f(68, 'Allura', 'handwritten', 'Luxury signature text', [400]),
    f(69, 'Sacramento', 'handwritten', 'Minimal handwritten titles', [400]),
    f(70, 'Satisfy', 'handwritten', 'Creative storytelling', [400]),

    // 8. Monospaced / Technical (71-80)
    f(71, 'Space Mono', 'mono', 'Modern technical captions', [400, 700]),
    f(72, 'IBM Plex Mono', 'mono', 'Documentary style', [400, 500, 600, 700]),
    f(73, 'JetBrains Mono', 'mono', 'Digital typography', [400, 500, 600, 700, 800]),
    f(74, 'Roboto Mono', 'mono', 'Technical labels', [400, 500, 600, 700]),
    f(75, 'Source Code Pro', 'mono', 'Data-style graphics', [400, 500, 600, 700]),
    f(76, 'Fira Code', 'mono', 'Coding videos', [400, 500, 600, 700]),
    f(77, 'Inconsolata', 'mono', 'Minimal monospace text', [400, 500, 600, 700, 800]),
    f(78, 'Azeret Mono', 'mono', 'Modern technical design', [400, 500, 600, 700]),
    f(79, 'DM Mono', 'mono', 'Minimal labels', [400, 500]),
    f(80, 'Courier Prime', 'mono', 'Typewriter appearance', [400, 700]),

    // 9. Experimental / Unusual Display (81-90)
    f(81, 'Bricolage Grotesque', 'experimental', 'Artistic headlines', [400, 500, 600, 700, 800]),
    f(82, 'Syne', 'experimental', 'Modern experimental design', [500, 600, 700, 800], true),
    f(83, 'Unbounded', 'experimental', 'Large futuristic text', [400, 500, 600, 700, 800]),
    f(84, 'Anybody', 'experimental', 'Variable-width display', [400, 600, 700, 800]),
    f(85, 'Bungee', 'experimental', 'Heavy graphic titles', [400]),
    f(86, 'Righteous', 'experimental', 'Distinctive retro captions', [400]),
    f(87, 'Bowlby One SC', 'experimental', 'Extremely bold emphasis', [400]),
    f(88, 'Titan One', 'experimental', 'Playful display words', [400]),
    f(89, 'Black Ops One', 'experimental', 'Industrial graphic style', [400]),
    f(90, 'Russo One', 'experimental', 'Powerful promotional text', [400]),

    // 10. Versatile / Professional (91-100)
    f(91, 'Archivo', 'versatile', 'General premium captions', [400, 500, 600, 700, 800]),
    f(92, 'Albert Sans', 'versatile', 'Modern branding', [400, 500, 600, 700, 800]),
    f(93, 'Red Hat Display', 'versatile', 'Professional headlines', [400, 500, 600, 700, 800]),
    f(94, 'Lexend', 'versatile', 'Readable captions', [400, 500, 600, 700, 800]),
    f(95, 'Mulish', 'versatile', 'Clean subtitles', [400, 500, 600, 700, 800]),
    f(96, 'Cabin', 'versatile', 'Conversational videos', [400, 500, 600, 700]),
    f(97, 'Karla', 'versatile', 'Minimal editorial text', [400, 500, 600, 700, 800]),
    f(98, 'Public Sans', 'versatile', 'Professional subtitles', [400, 500, 600, 700, 800]),
    f(99, 'Assistant', 'versatile', 'Clean supporting text', [400, 500, 600, 700, 800]),
    f(100, 'Noto Sans', 'versatile', 'Multilingual text fallback', [400, 500, 600, 700, 800], false, ['EN', 'Tenglish', 'Global'])
  ];

  const TELUGU_FONTS = [
    f(101, 'Noto Sans Telugu', 'telugu', 'Clean modern Telugu subtitles & universal fallback', [400, 500, 600, 700, 800], true, ['TE', 'EN']),
    f(102, 'Noto Serif Telugu', 'telugu', 'Luxury editorial & storytelling Telugu titles', [400, 600, 700, 800], false, ['TE', 'EN']),
    f(103, 'Anek Telugu', 'telugu', 'Bold contemporary Telugu headlines & Reels hooks', [400, 500, 600, 700, 800], false, ['TE', 'EN']),
    f(104, 'Ramabhadra', 'telugu', 'High-impact bold Telugu emphasis words', [400], false, ['TE', 'EN']),
    f(105, 'Hind', 'telugu', 'Clean Indic / multilingual supporting captions', [400, 500, 600, 700], false, ['EN', 'Indic'])
  ];

  const FONT_COMBINATIONS = [
    { id: 'luxury_editorial', name: 'Luxury Editorial', main: 'Playfair Display', mainWeight: 700, supporting: 'Manrope', supportWeight: 500 },
    { id: 'modern_impact', name: 'Modern Impact', main: 'Bebas Neue', mainWeight: 400, supporting: 'Inter', supportWeight: 500 },
    { id: 'cinematic', name: 'Cinematic', main: 'Oswald', mainWeight: 700, supporting: 'Montserrat', supportWeight: 400 },
    { id: 'premium_minimal', name: 'Premium Minimal', main: 'Sora', mainWeight: 700, supporting: 'DM Sans', supportWeight: 500 },
    { id: 'bold_social', name: 'Bold Social', main: 'Anton', mainWeight: 400, supporting: 'Poppins', supportWeight: 500 },
    { id: 'fashion_editorial', name: 'Fashion Editorial', main: 'Bodoni Moda', mainWeight: 700, supporting: 'Inter', supportWeight: 400 },
    { id: 'emotional_story', name: 'Emotional Story', main: 'Cormorant Garamond', mainWeight: 700, supporting: 'Lora', supportWeight: 500 },
    { id: 'tech_premium', name: 'Tech Premium', main: 'Michroma', mainWeight: 400, supporting: 'Rajdhani', supportWeight: 600 },
    { id: 'experimental', name: 'Experimental', main: 'Syne', mainWeight: 800, supporting: 'Manrope', supportWeight: 500 },
    { id: 'clean_corporate', name: 'Clean Corporate', main: 'League Spartan', mainWeight: 700, supporting: 'DM Sans', supportWeight: 500 }
  ];

  const ALL_FONTS = [...FONTS_100, ...TELUGU_FONTS];
  const LOADED_SET = new Set(['Inter', 'Montserrat', 'Poppins', 'Playfair Display', 'Oswald', 'Bebas Neue', 'Great Vibes', 'Alex Brush', 'Dancing Script', 'JetBrains Mono', 'Noto Sans Telugu']);
  const FAV_KEY = 'gana_favorite_fonts_v1';

  function getFavorites() {
    try {
      const raw = typeof localStorage !== 'undefined' && localStorage.getItem(FAV_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) {}
    return ['Bebas Neue', 'Montserrat', 'Playfair Display', 'Poppins', 'Noto Sans Telugu'];
  }

  function toggleFavorite(fontName) {
    const favs = getFavorites();
    const idx = favs.indexOf(fontName);
    if (idx >= 0) favs.splice(idx, 1);
    else favs.unshift(fontName);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(FAV_KEY, JSON.stringify(favs));
    } catch (e) {}
    return favs;
  }

  function buildGoogleFontUrl(fontName, weights) {
    const familyParam = encodeURIComponent(fontName).replace(/%20/g, '+');
    const wList = (weights && weights.length) ? weights.join(';') : '400;700';
    return `https://fonts.googleapis.com/css2?family=${familyParam}:wght@${wList}&display=swap`;
  }

  function loadFont(fontName) {
    if (typeof document === 'undefined' || !fontName || LOADED_SET.has(fontName)) return;
    const entry = ALL_FONTS.find(x => x.name === fontName);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = buildGoogleFontUrl(fontName, entry ? entry.weights : [400, 700]);
    document.head.appendChild(link);
    LOADED_SET.add(fontName);
  }

  function getFontStack(fontName, teluguFallback = 'Noto Sans Telugu') {
    const clean = String(fontName || 'Inter').replace(/['"]/g, '');
    const isTelugu = TELUGU_FONTS.some(t => t.name === clean);
    if (isTelugu) return `'${clean}', 'Noto Sans Telugu', sans-serif`;
    const isSerif = ALL_FONTS.some(x => x.name === clean && (x.category === 'luxury' || x.category === 'classical'));
    const isMono = ALL_FONTS.some(x => x.name === clean && x.category === 'mono');
    const generic = isSerif ? 'serif' : (isMono ? 'monospace' : 'sans-serif');
    return `'${clean}', '${teluguFallback}', ${generic}`;
  }

  const GanaFontLibrary = {
    version: '1.0.0',
    categories: FONT_CATEGORIES,
    fonts: FONTS_100,
    teluguFonts: TELUGU_FONTS,
    allFonts: ALL_FONTS,
    combinations: FONT_COMBINATIONS,
    getTop15() { return FONTS_100.filter(x => x.priority); },
    getByCategory(catId) {
      if (!catId || catId === 'all') return ALL_FONTS;
      if (catId === 'top15') return FONTS_100.filter(x => x.priority);
      if (catId === 'telugu') return TELUGU_FONTS;
      return FONTS_100.filter(x => x.category === catId);
    },
    getByName(name) { return ALL_FONTS.find(x => x.name.toLowerCase() === String(name || '').toLowerCase()) || FONTS_100[0]; },
    getFavorites,
    toggleFavorite,
    buildGoogleFontUrl,
    loadFont,
    getFontStack
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = GanaFontLibrary;
  }
  if (root) {
    root.GanaFontLibrary = GanaFontLibrary;
  }
})(typeof window !== 'undefined' ? window : globalThis);