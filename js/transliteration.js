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

// Common creator colloquialisms for high-fidelity Tenglish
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
  "వీడియోలు": "videolu",
  "వీడియోలను": "videolanu",
  "వైరల్": "viral",
  "చేయండి": "cheyandi",
  "నమస్కారం": "namaskaram",
  "బాగున్నారా": "baagunnara",
  "సబ్‌స్క్రైబ్": "subscribe",
  "లైక్": "like",
  "షేర్": "share",
  "కామెంట్": "comment"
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
}

window.transliterationEngine = new TransliterationEngine();
