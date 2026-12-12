/**
 * Gana Caption Studio - Telugu to Tenglish Transliteration Engine
 * Converts Telugu script (తెలుగు లిపి) into conversational Romanized Tenglish.
 * Example: "AI ఉచితం అంటున్నావా?" -> "AI free antunnava?" or "AI uchitam antunnavaa?"
 */

const TELUGU_VOWELS = {
  '\u0C05': 'a',   // అ
  '\u0C06': 'aa',  // ఆ
  '\u0C07': 'i',   // ఇ
  '\u0C08': 'ee',  // ఈ
  '\u0C09': 'u',   // ఉ
  '\u0C0A': 'oo',  // ఊ
  '\u0C0B': 'ru',  // ఋ
  '\u0C0E': 'e',   // ఎ
  '\u0C0F': 'e',   // ఏ
  '\u0C10': 'ai',  // ఐ
  '\u0C12': 'o',   // ఒ
  '\u0C13': 'o',   // ఓ
  '\u0C14': 'au',  // ఔ
};

const TELUGU_MATRAS = {
  '\u0C3E': 'aa',  // ా
  '\u0C3F': 'i',   // ి
  '\u0C40': 'ee',  // ీ
  '\u0C41': 'u',   // ు
  '\u0C42': 'oo',  // ూ
  '\u0C43': 'ru',  // ృ
  '\u0C46': 'e',   // ె
  '\u0C47': 'e',   // ే
  '\u0C48': 'ai',  // ై
  '\u0C4A': 'o',   // ొ
  '\u0C4B': 'o',   // ో
  '\u0C4C': 'au',  // ౌ
  '\u0C02': 'm',   // ం (Sunna / Anusvara)
  '\u0C03': 'ha',  // ః (Visarga)
};

const TELUGU_CONSONANTS = {
  '\u0C15': 'k',   // క
  '\u0C16': 'kh',  // ఖ
  '\u0C17': 'g',   // గ
  '\u0C18': 'gh',  // ఘ
  '\u0C19': 'ng',  // ఙ
  '\u0C1A': 'ch',  // చ
  '\u0C1B': 'chh', // ఛ
  '\u0C1C': 'j',   // జ
  '\u0C1D': 'jh',  // ఝ
  '\u0C1E': 'ny',  // ఞ
  '\u0C1F': 't',   // ట
  '\u0C20': 'th',  // ఠ
  '\u0C21': 'd',   // డ
  '\u0C22': 'dh',  // ఢ
  '\u0C23': 'n',   // ణ
  '\u0C24': 'th',  // త
  '\u0C25': 'th',  // థ
  '\u0C26': 'd',   // ద
  '\u0C27': 'dh',  // ధ
  '\u0C28': 'n',   // న
  '\u0C2A': 'p',   // ప
  '\u0C2B': 'ph',  // ఫ
  '\u0C2C': 'b',   // బ
  '\u0C2D': 'bh',  // భ
  '\u0C2E': 'm',   // మ
  '\u0C2F': 'y',   // య
  '\u0C30': 'r',   // ర
  '\u0C31': 'r',   // ఱ
  '\u0C32': 'l',   // ల
  '\u0C33': 'l',   // ళ
  '\u0C35': 'v',   // వ
  '\u0C36': 'sh',  // శ
  '\u0C37': 'sh',  // ష
  '\u0C38': 's',   // స
  '\u0C39': 'h',   // హ
};

const VIRAMA = '\u0C4D'; // ్ (Halant / Pollu)

// Common creator colloquialisms & English loanwords for high-fidelity Tenglish
const POPULAR_TENGLISH_PHRASES = {
  "ఉచితం": "free",
  "అంటున్నావా": "antunnava",
  "అసలు": "asalu",
  "దాని": "daani",
  "వెనుక": "venuka",
  "ఎంత": "entha",
  "ఖర్చుందో": "kharchundo",
  "తెలుసా": "telusaa",
  "గణ": "Gana",
  "స్టూడియో": "Studio",
  "స్టూడియోతో": "Studio tho",
  "మీ": "mee",
  "మీరు": "meeru",
  "మన": "mana",
  "నేను": "nenu",
  "నువ్వు": "nuvvu",
  "వీడియో": "video",
  "వీడియోలు": "videolu",
  "వీడియోలను": "videolanu",
  "వైరల్": "viral",
  "చేయండి": "cheyandi",
  "చెయ్యండి": "cheyandi",
  "చేసుకోండి": "chesukondi",
  "చేస్తే": "chesthe",
  "చేయకండి": "cheyakandi",
  "చేయడం": "cheyadam",
  "మర్చిపోకండి": "marchipokandi",
  "సరిపోదు": "saripodu",
  "రావాలంటే": "raavaalante",
  "నమస్కారం": "namaskaram",
  "బాగున్నారా": "baagunnara",
  "ఎలా": "ela",
  "ఉన్నారు": "unnaru",
  "ఫ్రెండ్స్": "friends",
  "సబ్‌స్క్రైబ్": "subscribe",
  "లైక్": "like",
  "షేర్": "share",
  "కామెంట్": "comment",
  "ఫాలో": "follow",
  "పేజ్": "page",
  "పేజీ": "page",
  "పేజీని": "page ni",
  "టిప్స్": "tips",
  "ట్రిక్స్": "tricks",
  "వెడ్డింగ్": "wedding",
  "టీజర్": "teaser",
  "సినిమాటిక్": "cinematic",
  "లుక్": "look",
  "జస్ట్": "just",
  "కలర్": "color",
  "గ్రేడ్": "grade",
  "గ్రేడింగ్": "grading",
  "క్లిప్": "clip",
  "క్లిప్స్": "clips",
  "సెలెక్షన్": "selection",
  "సెలక్షన్": "selection",
  "సౌండ్": "sound",
  "డిజైన్": "design",
  "అవుట్పుట్": "output",
  "నెక్స్ట్": "next",
  "లెవెల్": "level",
  "ఇంపార్టెంట్": "important",
  "చాలా": "chaala",
  "ఇప్పుడు": "ippudu",
  "తర్వాత": "tarvaatha",
  "చూసిన": "choosina",
  "అవుతారు": "avuthaaru",
  "కనిపిస్తుంది": "kanipisthundi",
  "ఇలాంటి": "ilanti",
  "కోసం": "kosam",
  "కి": "ki",
  "లో": "lo",
  "ని": "ni",
  "ఈ": "ee",
  "ఆ": "aa",
  "ప్రతి": "prathi",
  "ఒక్క": "okka",
  "అండ్": "and",
  "నెంబర్": "number",
  "వన్": "one",
  "టూ": "two",
  "టు": "two",
  "త్రీ": "three"
};

const INDIC_SCRIPT_TABLES = Object.freeze({
  devanagari: {
    range: /[\u0900-\u097F]/,
    virama: '\u094D',
    vowels: {
      '\u0905': 'a', '\u0906': 'aa', '\u0907': 'i', '\u0908': 'ee', '\u0909': 'u', '\u090A': 'oo',
      '\u090B': 'ri', '\u090F': 'e', '\u0910': 'ai', '\u0913': 'o', '\u0914': 'au', '\u090D': 'e', '\u0911': 'o'
    },
    matras: {
      '\u093E': 'aa', '\u093F': 'i', '\u0940': 'ee', '\u0941': 'u', '\u0942': 'oo', '\u0943': 'ri',
      '\u0947': 'e', '\u0948': 'ai', '\u094B': 'o', '\u094C': 'au', '\u0902': 'n', '\u0901': 'n', '\u0903': 'h'
    },
    consonants: {
      '\u0915': 'k', '\u0916': 'kh', '\u0917': 'g', '\u0918': 'gh', '\u0919': 'ng',
      '\u091A': 'ch', '\u091B': 'chh', '\u091C': 'j', '\u091D': 'jh', '\u091E': 'ny',
      '\u091F': 't', '\u0920': 'th', '\u0921': 'd', '\u0922': 'dh', '\u0923': 'n',
      '\u0924': 't', '\u0925': 'th', '\u0926': 'd', '\u0927': 'dh', '\u0928': 'n',
      '\u092A': 'p', '\u092B': 'ph', '\u092C': 'b', '\u092D': 'bh', '\u092E': 'm',
      '\u092F': 'y', '\u0930': 'r', '\u0932': 'l', '\u0935': 'v', '\u0936': 'sh',
      '\u0937': 'sh', '\u0938': 's', '\u0939': 'h', '\u0958': 'q', '\u0959': 'kh',
      '\u095A': 'gh', '\u095B': 'z', '\u095C': 'r', '\u095D': 'rh', '\u095E': 'f'
    },
    endSchwaDrop: true
  },
  tamil: {
    range: /[\u0B80-\u0BFF]/,
    virama: '\u0BCD',
    vowels: {
      '\u0B85': 'a', '\u0B86': 'aa', '\u0B87': 'i', '\u0B88': 'ee', '\u0B89': 'u', '\u0B8A': 'oo',
      '\u0B8E': 'e', '\u0B8F': 'e', '\u0B90': 'ai', '\u0B92': 'o', '\u0B93': 'o', '\u0B94': 'au'
    },
    matras: {
      '\u0BBE': 'aa', '\u0BBF': 'i', '\u0BC0': 'ee', '\u0BC1': 'u', '\u0BC2': 'oo',
      '\u0BC6': 'e', '\u0BC7': 'e', '\u0BC8': 'ai', '\u0BCA': 'o', '\u0BCB': 'o', '\u0BCC': 'au', '\u0B82': 'm'
    },
    consonants: {
      '\u0B95': 'k', '\u0B99': 'ng', '\u0B9A': 'ch', '\u0B9C': 'j', '\u0B9E': 'ny',
      '\u0B9F': 't', '\u0BA3': 'n', '\u0BA4': 'th', '\u0BA8': 'n', '\u0BA9': 'n',
      '\u0BAA': 'p', '\u0BAE': 'm', '\u0BAF': 'y', '\u0BB0': 'r', '\u0BB1': 'r',
      '\u0BB2': 'l', '\u0BB3': 'l', '\u0BB4': 'zh', '\u0BB5': 'v', '\u0BB6': 'sh', '\u0BB7': 'sh', '\u0BB8': 's', '\u0BB9': 'h'
    },
    endSchwaDrop: false
  },
  kannada: {
    range: /[\u0C80-\u0CFF]/,
    virama: '\u0CCD',
    vowels: {
      '\u0C85': 'a', '\u0C86': 'aa', '\u0C87': 'i', '\u0C88': 'ee', '\u0C89': 'u', '\u0C8A': 'oo',
      '\u0C8B': 'ru', '\u0C8E': 'e', '\u0C8F': 'e', '\u0C90': 'ai', '\u0C92': 'o', '\u0C93': 'o', '\u0C94': 'au'
    },
    matras: {
      '\u0CBE': 'aa', '\u0CBF': 'i', '\u0CC0': 'ee', '\u0CC1': 'u', '\u0CC2': 'oo', '\u0CC3': 'ru',
      '\u0CC6': 'e', '\u0CC7': 'e', '\u0CC8': 'ai', '\u0CCA': 'o', '\u0CCB': 'o', '\u0CCC': 'au', '\u0C82': 'm', '\u0C83': 'ha'
    },
    consonants: {
      '\u0C95': 'k', '\u0C96': 'kh', '\u0C97': 'g', '\u0C98': 'gh', '\u0C99': 'ng',
      '\u0C9A': 'ch', '\u0C9B': 'chh', '\u0C9C': 'j', '\u0C9D': 'jh', '\u0C9E': 'ny',
      '\u0C9F': 't', '\u0CA0': 'th', '\u0CA1': 'd', '\u0CA2': 'dh', '\u0CA3': 'n',
      '\u0CA4': 'th', '\u0CA5': 'th', '\u0CA6': 'd', '\u0CA7': 'dh', '\u0CA8': 'n',
      '\u0CAA': 'p', '\u0CAB': 'ph', '\u0CAC': 'b', '\u0CAD': 'bh', '\u0CAE': 'm',
      '\u0CAF': 'y', '\u0CB0': 'r', '\u0CB1': 'r', '\u0CB2': 'l', '\u0CB3': 'l',
      '\u0CB5': 'v', '\u0CB6': 'sh', '\u0CB7': 'sh', '\u0CB8': 's', '\u0CB9': 'h'
    },
    endSchwaDrop: false
  },
  malayalam: {
    range: /[\u0D00-\u0D7F]/,
    virama: '\u0D4D',
    vowels: {
      '\u0D05': 'a', '\u0D06': 'aa', '\u0D07': 'i', '\u0D08': 'ee', '\u0D09': 'u', '\u0D0A': 'oo',
      '\u0D0B': 'ru', '\u0D0E': 'e', '\u0D0F': 'e', '\u0D10': 'ai', '\u0D12': 'o', '\u0D13': 'o', '\u0D14': 'au'
    },
    matras: {
      '\u0D3E': 'aa', '\u0D3F': 'i', '\u0D40': 'ee', '\u0D41': 'u', '\u0D42': 'oo', '\u0D43': 'ru',
      '\u0D46': 'e', '\u0D47': 'e', '\u0D48': 'ai', '\u0D4A': 'o', '\u0D4B': 'o', '\u0D4C': 'au', '\u0D02': 'm', '\u0D03': 'ha'
    },
    consonants: {
      '\u0D15': 'k', '\u0D16': 'kh', '\u0D17': 'g', '\u0D18': 'gh', '\u0D19': 'ng',
      '\u0D1A': 'ch', '\u0D1B': 'chh', '\u0D1C': 'j', '\u0D1D': 'jh', '\u0D1E': 'ny',
      '\u0D1F': 't', '\u0D20': 'th', '\u0D21': 'd', '\u0D22': 'dh', '\u0D23': 'n',
      '\u0D24': 'th', '\u0D25': 'th', '\u0D26': 'd', '\u0D27': 'dh', '\u0D28': 'n',
      '\u0D2A': 'p', '\u0D2B': 'ph', '\u0D2C': 'b', '\u0D2D': 'bh', '\u0D2E': 'm',
      '\u0D2F': 'y', '\u0D30': 'r', '\u0D31': 'r', '\u0D32': 'l', '\u0D33': 'l', '\u0D34': 'zh',
      '\u0D35': 'v', '\u0D36': 'sh', '\u0D37': 'sh', '\u0D38': 's', '\u0D39': 'h'
    },
    endSchwaDrop: false
  }
});

class TransliterationEngine {
  /**
   * Translates or transliterates Telugu / Hindi / Tamil / Kannada / Malayalam script
   * into readable Romanized speech (Tenglish / Hinglish / Tanglish / Kanglish / Manglish).
   */
  toRomanized(inputText) {
    if (!inputText) return '';
    return this.toTenglish(inputText);
  }

  _transliterateWithTable(token, table) {
    let output = '';
    const len = token.length;
    for (let i = 0; i < len; i++) {
      const char = token[i];
      const nextChar = i + 1 < len ? token[i + 1] : null;
      if (table.vowels[char]) {
        output += table.vowels[char];
        continue;
      }
      if (table.consonants[char]) {
        const cRoman = table.consonants[char];
        if (nextChar === table.virama) {
          output += cRoman;
          i++;
        } else if (nextChar && table.matras[nextChar]) {
          output += cRoman + table.matras[nextChar];
          i++;
        } else {
          output += cRoman + (table.endSchwaDrop && i === len - 1 ? '' : 'a');
        }
        continue;
      }
      if (table.matras[char]) {
        output += table.matras[char];
        continue;
      }
      output += char;
    }
    return output;
  }

  /**
   * Translates or transliterates Telugu & Indic script to conversational Romanized (Tenglish/Hinglish)
   */
  toTenglish(teluguText) {
    if (!teluguText) return '';

    const activeTable = Object.values(INDIC_SCRIPT_TABLES).find(t => t.range.test(teluguText)) || null;
    const words = teluguText.split(/(\s+|[.,!?;:])/);
    const resultWords = words.map(w => {
      const cleanW = w.trim();
      if (POPULAR_TENGLISH_PHRASES[cleanW]) {
        return POPULAR_TENGLISH_PHRASES[cleanW];
      }
      if (activeTable && activeTable.range.test(w)) {
        return this._transliterateWithTable(w, activeTable);
      }
      return this.transliterateTeluguToken(w);
    });

    return resultWords.join('');
  }

  transliterateTeluguToken(token) {
    let output = '';
    const len = token.length;

    for (let i = 0; i < len; i++) {
      const char = token[i];
      const nextChar = i + 1 < len ? token[i + 1] : null;

      // Independent Vowel
      if (TELUGU_VOWELS[char]) {
        output += TELUGU_VOWELS[char];
        continue;
      }

      // Consonant
      if (TELUGU_CONSONANTS[char]) {
        const cRoman = TELUGU_CONSONANTS[char];

        if (nextChar === VIRAMA) {
          // Virama kills the inherent 'a' sound
          output += cRoman;
          i++; // Skip the virama
        } else if (nextChar && TELUGU_MATRAS[nextChar]) {
          // Has vowel sign (matra)
          output += cRoman + TELUGU_MATRAS[nextChar];
          i++; // Skip the matra
        } else {
          // Inherent 'a' sound (unless it's the very last letter in conversational style)
          output += cRoman + (i === len - 1 ? 'u' : 'a');
        }
        continue;
      }

      // Matra by itself
      if (TELUGU_MATRAS[char]) {
        output += TELUGU_MATRAS[char];
        continue;
      }

      // English letters, numbers, punctuation
      output += char;
    }

    return output;
  }

  /**
   * Returns text matching the current script mode: 'original', 'telugu', 'english', or 'tenglish'
   */
  getCaptionText(caption, scriptMode = 'original') {
    if (!caption) return '';
    if (scriptMode === 'original') {
      // 100% original verbatim text as transcribed
      return caption.text || caption.textTenglish || '';
    } else if (scriptMode === 'telugu') {
      return caption.textTelugu || caption.text || caption.textTenglish || '';
    } else if (scriptMode === 'english') {
      return caption.textEnglish || caption.textTenglish || caption.text || '';
    } else if (scriptMode === 'tenglish') {
      // Romanized Tenglish
      return caption.textTenglish || this.toTenglish(caption.textTelugu || caption.text) || caption.text;
    }
    return caption.text || caption.textTenglish || '';
  }

  /**
   * Re-chunks existing captions into punchy N-word segments (1 = viral, 3 = reels) while preserving style & timings
   */
  rechunkCaptions(captions, wordsPerChunk = 3) {
    if (!Array.isArray(captions) || captions.length === 0) return [];

    // First, if grouping (> 1 word), merge consecutive tiny/1-word segments within 0.8s gap
    let sourceCaps = captions;
    if (wordsPerChunk > 1) {
      const merged = [];
      for (const cap of captions) {
        const capWords = (cap.text || '').trim().split(/\s+/).filter(Boolean);
        const prev = merged[merged.length - 1];
        const prevWords = prev ? (prev.text || '').trim().split(/\s+/).filter(Boolean) : [];
        const gap = prev ? (cap.start || 0) - (prev.end || 0) : 99;
        const prevEndsSentence = prev && /[.!?]$/.test((prev.text || '').trim());

        if (prev && !prevEndsSentence && gap <= 0.8 && (prevWords.length + capWords.length) <= wordsPerChunk) {
          prev.end = Math.max(prev.end || 0, cap.end || 0);
          prev.text = [prev.text, cap.text].filter(Boolean).join(' ').trim();
          prev.textTenglish = [prev.textTenglish, cap.textTenglish].filter(Boolean).join(' ').trim();
          prev.textEnglish = [prev.textEnglish, cap.textEnglish].filter(Boolean).join(' ').trim();
          prev.textTelugu = [prev.textTelugu, cap.textTelugu].filter(Boolean).join(' ').trim();
          prev.words = [...(prev.words || []), ...(cap.words || [])];
        } else {
          merged.push({ ...cap, words: Array.isArray(cap.words) ? [...cap.words] : [] });
        }
      }
      sourceCaps = merged;
    }

    const result = [];
    let counter = 0;

    for (const cap of sourceCaps) {
      const origWords = Array.isArray(cap.words) && cap.words.length > 0
        ? cap.words
        : (cap.text || '').trim().split(/\s+/).filter(Boolean).map((w, i, arr) => {
            const dur = Math.max(0.2, (cap.end || 0) - (cap.start || 0));
            const step = dur / arr.length;
            return {
              text: w,
              textTenglish: this.toTenglish(w),
              start: Number(((cap.start || 0) + i * step).toFixed(2)),
              end: Number(((cap.start || 0) + (i + 1) * step).toFixed(2))
            };
          });

      if (origWords.length <= wordsPerChunk || wordsPerChunk >= 12) {
        result.push(cap);
        continue;
      }

      const tengList = (cap.textTenglish || '').trim().split(/\s+/).filter(Boolean);
      const engList = (cap.textEnglish || '').trim().split(/\s+/).filter(Boolean);
      const numChunks = Math.ceil(origWords.length / wordsPerChunk);

      for (let c = 0; c < numChunks; c++) {
        const startIdx = c * wordsPerChunk;
        const endIdx = Math.min(origWords.length, (c + 1) * wordsPerChunk);
        const subWords = origWords.slice(startIdx, endIdx);
        const subStart = subWords[0].start !== undefined ? subWords[0].start : cap.start;
        const subEnd = subWords[subWords.length - 1].end !== undefined ? subWords[subWords.length - 1].end : cap.end;
        const subText = subWords.map(w => w.text || w.word || '').join(' ').trim();
        const subTeng = tengList.length === origWords.length
          ? tengList.slice(startIdx, endIdx).join(' ')
          : subWords.map(w => w.textTenglish || this.toTenglish(w.text || '')).join(' ').trim();

        const engStart = Math.floor((c / numChunks) * engList.length);
        const engEnd = c === numChunks - 1 ? engList.length : Math.floor(((c + 1) / numChunks) * engList.length);
        const subEng = engList.slice(engStart, engEnd).join(' ');

        const telList = (cap.textTelugu || '').trim().split(/\s+/).filter(Boolean);
        const telStart = Math.floor((c / numChunks) * telList.length);
        const telEnd = c === numChunks - 1 ? telList.length : Math.floor(((c + 1) / numChunks) * telList.length);
        const subTelugu = telList.length > 0
          ? telList.slice(telStart, telEnd).join(' ')
          : (/[\u0C00-\u0C7F]/.test(subText) ? subText : '');

        result.push({
          ...cap,
          id: `cap_rechunk_${Date.now()}_${counter++}`,
          start: Number(Number(subStart).toFixed(2)),
          end: Number(Math.max(Number(subStart) + 0.25, Number(subEnd)).toFixed(2)),
          text: subText,
          textTenglish: subTeng,
          textEnglish: subEng,
          textTelugu: subTelugu,
          words: subWords
        });
      }
    }
    return result;
  }
}

const sharedTransliterationEngine = new TransliterationEngine();
if (typeof window !== 'undefined') {
  window.transliterationEngine = sharedTransliterationEngine;
} else if (typeof globalThis !== 'undefined' && !globalThis.transliterationEngine) {
  globalThis.transliterationEngine = sharedTransliterationEngine;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TransliterationEngine, transliterationEngine: sharedTransliterationEngine };
}
