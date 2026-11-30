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

class TransliterationEngine {
  /**
   * Translates or transliterates Telugu text to conversational Tenglish
   */
  toTenglish(teluguText) {
    if (!teluguText) return '';

    // First check exact phrase or token matches
    const words = teluguText.split(/(\s+|[.,!?;:])/);
    const resultWords = words.map(w => {
      const cleanW = w.trim();
      if (POPULAR_TENGLISH_PHRASES[cleanW]) {
        return POPULAR_TENGLISH_PHRASES[cleanW];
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

if (typeof window !== 'undefined') {
  window.transliterationEngine = new TransliterationEngine();
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TransliterationEngine };
}
