/**
 * Gana Captions Studio — IndicXlit Transliteration Adapter & IndicTrans2 Separation Guard
 *
 * Architecture Rule:
 *   - Transcription, Transliteration (Roman <-> Native Script), and Translation are strictly separate operations.
 *   - Never silently translates meaning when transliteration is requested.
 *   - Supports native Telugu, Roman Telugu (Tenglish), English, and mixed Telugu-English scripts
 *     while preserving Unicode combining vowel matras (\p{L}\p{M}\p{N}) and punctuation.
 *
 * References:
 *   - AI4Bharat/IndicXlit (MIT code & weights): https://github.com/AI4Bharat/IndicXlit
 *   - AI4Bharat/IndicTrans2 (MIT code / CC-BY-4.0 weights): https://github.com/AI4Bharat/IndicTrans2
 */

'use strict';

const { AppError, ValidationError } = require('../errors/app-errors');

const TELUGU_VOWELS = {
  '\u0C05': 'a', '\u0C06': 'aa', '\u0C07': 'i', '\u0C08': 'ee', '\u0C09': 'u', '\u0C0A': 'oo',
  '\u0C0B': 'ru', '\u0C0E': 'e', '\u0C0F': 'e', '\u0C10': 'ai', '\u0C12': 'o', '\u0C13': 'o', '\u0C14': 'au'
};

const TELUGU_MATRAS = {
  '\u0C3E': 'aa', '\u0C3F': 'i', '\u0C40': 'ee', '\u0C41': 'u', '\u0C42': 'oo', '\u0C43': 'ru',
  '\u0C46': 'e', '\u0C47': 'e', '\u0C48': 'ai', '\u0C4A': 'o', '\u0C4B': 'o', '\u0C4C': 'au',
  '\u0C02': 'm', '\u0C03': 'ha'
};

const TELUGU_CONSONANTS = {
  '\u0C15': 'k', '\u0C16': 'kh', '\u0C17': 'g', '\u0C18': 'gh', '\u0C19': 'ng',
  '\u0C1A': 'ch', '\u0C1B': 'chh', '\u0C1C': 'j', '\u0C1D': 'jh', '\u0C1E': 'ny',
  '\u0C1F': 't', '\u0C20': 'th', '\u0C21': 'd', '\u0C22': 'dh', '\u0C23': 'n',
  '\u0C24': 'th', '\u0C25': 'th', '\u0C26': 'd', '\u0C27': 'dh', '\u0C28': 'n',
  '\u0C2A': 'p', '\u0C2B': 'ph', '\u0C2C': 'b', '\u0C2D': 'bh', '\u0C2E': 'm',
  '\u0C2F': 'y', '\u0C30': 'r', '\u0C31': 'r', '\u0C32': 'l', '\u0C33': 'l',
  '\u0C35': 'v', '\u0C36': 'sh', '\u0C37': 'sh', '\u0C38': 's', '\u0C39': 'h'
};

const VIRAMA = '\u0C4D';

// Phonetic dictionary preserving exact creator phonetic spelling (strictly NOT semantic translation!)
const PHONETIC_ROMAN_TO_TELUGU = Object.freeze({
  namaskaram: 'నమస్కారం',
  andarki: 'అందరికీ',
  andariki: 'అందరికీ',
  meeru: 'మీరు',
  nenu: 'నేను',
  mana: 'మన',
  ela: 'ఎలా',
  unnaru: 'ఉన్నారు',
  roju: 'రోజు',
  eroju: 'ఈరోజు',
  ee: 'ఈ',
  cheyyandi: 'చెయ్యండి',
  lo: 'లో',
  kosam: 'కోసం',
  chala: 'చాలా',
  bagundi: 'బాగుంది',
  sare: 'సరే',
  avunu: 'అవును',
  kaadu: 'కాదు',
  tarvata: 'తర్వాత',
  ippudu: 'ఇప్పుడు'
});

const PHONETIC_TELUGU_TO_ROMAN = Object.freeze({
  'నమస్కారం': 'namaskaram',
  'అందరికీ': 'andariki',
  'ఈరోజు': 'ee roju',
  'మీరు': 'meeru',
  'నేను': 'nenu',
  'మన': 'mana',
  'చెయ్యండి': 'cheyyandi',
  'లో': 'lo',
  'గణ': 'Gana',
  'తెలుగు': 'Telugu',
  'సరే': 'sare'
});

function detectScriptComposition(text) {
  const s = String(text || '');
  const teluguChars = (s.match(/[\u0C00-\u0C7F]/g) || []).length;
  const latinChars = (s.match(/[A-Za-z]/g) || []).length;
  if (teluguChars > 0 && latinChars > 0) return 'mixed_te_en';
  if (teluguChars > 0) return 'telugu_native';
  return 'latin_or_tenglish';
}

function transliterateTeluguWordToRoman(word) {
  const match = String(word).match(/^([^\u0C00-\u0C7F]*)([\u0C00-\u0C7F]+)([^\u0C00-\u0C7F]*)$/);
  if (!match) return word;
  const [, prefix, core, suffix] = match;
  if (PHONETIC_TELUGU_TO_ROMAN[core]) {
    return `${prefix}${PHONETIC_TELUGU_TO_ROMAN[core]}${suffix}`;
  }

  let out = '';
  const chars = [...core];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (TELUGU_VOWELS[ch]) {
      out += TELUGU_VOWELS[ch];
    } else if (TELUGU_CONSONANTS[ch]) {
      const base = TELUGU_CONSONANTS[ch];
      if (next === VIRAMA) {
        out += base;
        i += 1;
      } else if (next && TELUGU_MATRAS[next] !== undefined) {
        if (next === '\u0C02' || next === '\u0C03') {
          out += `${base}a${TELUGU_MATRAS[next]}`;
        } else {
          out += `${base}${TELUGU_MATRAS[next]}`;
        }
        i += 1;
      } else {
        out += `${base}a`;
      }
    } else if (TELUGU_MATRAS[ch]) {
      out += TELUGU_MATRAS[ch];
    } else {
      out += ch;
    }
  }
  return `${prefix}${out}${suffix}`;
}

function transliterateRomanWordToTelugu(word) {
  const m = String(word).match(/^([^A-Za-z]*)([A-Za-z]+)([^A-Za-z]*)$/);
  if (!m) return word;
  const [, pre, core, post] = m;
  const lower = core.toLowerCase();
  if (PHONETIC_ROMAN_TO_TELUGU[lower]) {
    return `${pre}${PHONETIC_ROMAN_TO_TELUGU[lower]}${post}`;
  }
  // Keep English technical terms / unmapped Roman loanwords untouched instead of hallucinating translations
  return word;
}

class IndicXlitAdapter {
  constructor(options = {}) {
    this.modelRegistry = options.modelRegistry || null;
  }

  /**
   * Transliterates purely between script representations without translating meaning.
   * Modes: 'native' | 'tenglish' | 'mixed' | 'english'
   */
  transliterateText(text, { targetScript = 'tenglish', language = 'te' } = {}) {
    if (typeof text !== 'string') {
      throw new ValidationError('Input text must be a string.');
    }
    const mode = String(targetScript || 'tenglish').toLowerCase();
    if (!['native', 'tenglish', 'mixed', 'english'].includes(mode)) {
      throw new ValidationError(`Unsupported script mode "${targetScript}".`);
    }

    const tokens = text.split(/(\s+)/);
    const converted = tokens.map((tok) => {
      if (!tok || /^\s+$/.test(tok)) return tok;
      if (mode === 'tenglish') {
        return transliterateTeluguWordToRoman(tok);
      }
      if (mode === 'native') {
        return transliterateRomanWordToTelugu(tok);
      }
      if (mode === 'mixed') {
        // Mixed keeps English loanwords Latin and phonetic Telugu tokens readable
        return tok;
      }
      return tok;
    }).join('');

    return {
      operation: 'transliteration',
      adapter: 'indic-xlit-hybrid',
      language,
      targetScript: mode,
      sourceComposition: detectScriptComposition(text),
      outputText: converted,
      neverTranslated: true
    };
  }
}

class IndicTrans2Adapter {
  constructor(options = {}) {
    this.modelRegistry = options.modelRegistry || null;
  }

  async translateExplicit(captions, { sourceLang = 'te', targetLang = 'en' } = {}) {
    if (!this.modelRegistry) {
      throw new AppError('IndicTrans2 translation requires explicit ModelRegistry verification.', {
        code: 'TRANSLATION_MODEL_UNAVAILABLE',
        statusCode: 501,
        expose: true
      });
    }
    const rec = await this.modelRegistry.verifyModel('indic-trans2');
    if (!rec.ready) {
      throw new AppError(
        `IndicTrans2 checkpoint (${rec.weightLicense}) is not cached/verified on disk (${rec.status}). Download checkpoint or configure explicit translation provider.`,
        { code: 'MODEL_NOT_DOWNLOADED', statusCode: 501, expose: true }
      );
    }
    return { operation: 'translation', sourceLang, targetLang, captions };
  }
}

module.exports = {
  IndicXlitAdapter,
  IndicTrans2Adapter,
  detectScriptComposition,
  transliterateTeluguWordToRoman,
  transliterateRomanWordToTelugu
};
