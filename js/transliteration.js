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
  "వీడియోను": "video",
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
  "సబ్స్క్రైబ్": "subscribe",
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
  "త్రీ": "three",
  "ఉంది": "undi",
  "వస్తుంది": "vasthundi",
  "మంచి": "manchi",
  "చెప్పండి": "cheppandi",
  "రండి": "randi",
  "అవును": "avunu",
  "కాదు": "kaadu",
  "తెలుగు": "telugu",
  "తెలియదు": "teliyadu",
  "తర్వాత": "tarvaatha",
  "ఒక": "oka",
  "ఇక": "ika",
  "పద": "pada",
  "కథ": "katha",
  "బాగుంది": "baagundi",
  "చూడండి": "choodandi",
  "నేర్చుకోండి": "nerchukondi",
  "చేస్తున్నారు": "chestunnaru",
  "చేస్తున్నాను": "chestunnanu",
  "అందరికీ": "andariki",
  "అందరూ": "andaroo",
  "కొత్త": "kotta",
  "మొత్తం": "mottam",
  "అంతా": "antaa",
  "అవుతుంది": "avuthundi",
  "ఉంటాయి": "untaayi",
  "మాత్రమే": "maathrame",
  "వచ్చింది": "vacchindi",
  "వచ్చాను": "vacchaanu",
  "ఎందుకు": "enduku",
  "ఎక్కడ": "ekkada",
  "ఎప్పుడు": "eppudu",
  "ఎవరు": "evaru",
  "ఏంటి": "enti",
  "కానీ": "kaani",
  "అయితే": "aithe",
  "కూడా": "kooda",
  "తెలుసు": "telusu",
  "టైమ్": "time",
  "ఫోన్": "phone",
  "క్యాప్షన్": "caption",
  "క్యాప్షన్స్": "captions",
  "ఇంగ్లీష్": "english",
  "ప్రాజెక్ట్": "project",
  "అతను": "atanu",
  "అర్థమైంది": "artham ayyindi",
  "వృథా": "vrudhaa",
  "చేయకుండా": "cheyakunda",
  "త్వరగా": "tvaraga",
  "పూర్తి": "poorthi",
  "స్టార్ట్": "start",
  "యూట్యూబ్": "YouTube",
  "ఇన్స్టాగ్రామ్": "Instagram",
  "రీల్": "reel",
  "రీల్స్": "reels",
  "ఎడిట్": "edit",
  "ఎడిటింగ్": "editing",
  "అప్లోడ్": "upload",
  "డౌన్లోడ్": "download",
  "ఫ్రీ": "free",
  "ప్రో": "pro",
  "టెంప్లేట్": "template",
  "టెంప్లేట్స్": "templates",
  "ఆడియో": "audio",
  "వాయిస్": "voice",
  "కెమెరా": "camera",
  "స్క్రీన్": "screen",
  "షాట్": "shot",
  "క్వాలిటీ": "quality",
  "వీడియోలో": "video lo",
  "मैं": "main",
  "हूँ": "hoon",
  "हूं": "hoon",
  "है": "hai",
  "हैं": "hain",
  "नहीं": "nahi",
  "क्या": "kya",
  "कैसे": "kaise",
  "क्यों": "kyun",
  "क्योंकि": "kyunki",
  "अगर": "agar",
  "लेकिन": "lekin",
  "बहुत": "bahut",
  "अच्छा": "achha",
  "नमस्ते": "namaste",
  "धन्यवाद": "dhanyavaad",
  "दोस्त": "dost",
  "दोस्तों": "doston",
  "करते": "karte",
  "हम": "hum",
  "समझना": "samajhna",
  "वीडियो": "video",
  "सब्सक्राइब": "subscribe"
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
  },
  bengali: {
    range: /[\u0980-\u09FF]/,
    virama: '\u09CD',
    vowels: {
      '\u0985': 'o', '\u0986': 'aa', '\u0987': 'i', '\u0988': 'ee', '\u0989': 'u', '\u098A': 'oo',
      '\u098B': 'ri', '\u098F': 'e', '\u0990': 'oi', '\u0993': 'o', '\u0994': 'ou'
    },
    matras: {
      '\u09BE': 'aa', '\u09BF': 'i', '\u09C0': 'ee', '\u09C1': 'u', '\u09C2': 'oo', '\u09C3': 'ri',
      '\u09C7': 'e', '\u09C8': 'oi', '\u09CB': 'o', '\u09CC': 'ou', '\u0982': 'ng', '\u0981': 'n', '\u0983': 'h'
    },
    consonants: {
      '\u0995': 'k', '\u0996': 'kh', '\u0997': 'g', '\u0998': 'gh', '\u0999': 'ng',
      '\u099A': 'ch', '\u099B': 'chh', '\u099C': 'j', '\u099D': 'jh', '\u099E': 'ny',
      '\u099F': 't', '\u09A0': 'th', '\u09A1': 'd', '\u09A2': 'dh', '\u09A3': 'n',
      '\u09A4': 't', '\u09A5': 'th', '\u09A6': 'd', '\u09A7': 'dh', '\u09A8': 'n',
      '\u09AA': 'p', '\u09AB': 'ph', '\u09AC': 'b', '\u09AD': 'bh', '\u09AE': 'm',
      '\u09AF': 'j', '\u09B0': 'r', '\u09B2': 'l', '\u09B6': 'sh', '\u09B7': 'sh',
      '\u09B8': 's', '\u09B9': 'h', '\u09DF': 'y', '\u09DC': 'r', '\u09DD': 'rh'
    },
    endSchwaDrop: true
  },
  gujarati: {
    range: /[\u0A80-\u0AFF]/,
    virama: '\u0ACD',
    vowels: {
      '\u0A85': 'a', '\u0A86': 'aa', '\u0A87': 'i', '\u0A88': 'ee', '\u0A89': 'u', '\u0A8A': 'oo',
      '\u0A8F': 'e', '\u0A90': 'ai', '\u0A93': 'o', '\u0A94': 'au'
    },
    matras: {
      '\u0ABE': 'aa', '\u0ABF': 'i', '\u0AC0': 'ee', '\u0AC1': 'u', '\u0AC2': 'oo',
      '\u0AC7': 'e', '\u0AC8': 'ai', '\u0ACB': 'o', '\u0ACC': 'au', '\u0A82': 'n', '\u0A83': 'h'
    },
    consonants: {
      '\u0A95': 'k', '\u0A96': 'kh', '\u0A97': 'g', '\u0A98': 'gh', '\u0A9A': 'ch', '\u0A9B': 'chh',
      '\u0A9C': 'j', '\u0A9D': 'jh', '\u0A9F': 't', '\u0AA0': 'th', '\u0AA1': 'd', '\u0AA2': 'dh',
      '\u0AA3': 'n', '\u0AA4': 't', '\u0AA5': 'th', '\u0AA6': 'd', '\u0AA7': 'dh', '\u0AA8': 'n',
      '\u0AAA': 'p', '\u0AAB': 'ph', '\u0AAC': 'b', '\u0AAD': 'bh', '\u0AAE': 'm', '\u0AAF': 'y',
      '\u0AB0': 'r', '\u0AB2': 'l', '\u0AB5': 'v', '\u0AB6': 'sh', '\u0AB7': 'sh', '\u0AB8': 's', '\u0AB9': 'h'
    },
    endSchwaDrop: true
  },
  gurmukhi: {
    range: /[\u0A00-\u0A7F]/,
    virama: '\u0A4D',
    vowels: {
      '\u0A05': 'a', '\u0A06': 'aa', '\u0A07': 'i', '\u0A08': 'ee', '\u0A09': 'u', '\u0A0A': 'oo',
      '\u0A0F': 'e', '\u0A10': 'ai', '\u0A13': 'o', '\u0A14': 'au'
    },
    matras: {
      '\u0A3E': 'aa', '\u0A3F': 'i', '\u0A40': 'ee', '\u0A41': 'u', '\u0A42': 'oo',
      '\u0A47': 'e', '\u0A48': 'ai', '\u0A4B': 'o', '\u0A4C': 'au', '\u0A02': 'n', '\u0A70': 'n'
    },
    consonants: {
      '\u0A15': 'k', '\u0A16': 'kh', '\u0A17': 'g', '\u0A18': 'gh', '\u0A1A': 'ch', '\u0A1B': 'chh',
      '\u0A1C': 'j', '\u0A1D': 'jh', '\u0A1F': 't', '\u0A20': 'th', '\u0A21': 'd', '\u0A22': 'dh',
      '\u0A23': 'n', '\u0A24': 't', '\u0A25': 'th', '\u0A26': 'd', '\u0A27': 'dh', '\u0A28': 'n',
      '\u0A2A': 'p', '\u0A2B': 'ph', '\u0A2C': 'b', '\u0A2D': 'bh', '\u0A2E': 'm', '\u0A2F': 'y',
      '\u0A30': 'r', '\u0A32': 'l', '\u0A35': 'v', '\u0A36': 'sh', '\u0A38': 's', '\u0A39': 'h'
    },
    endSchwaDrop: true
  }
});

const ROMANIZED_LABELS_BY_LANG = Object.freeze({
  auto: 'Romanized (Tenglish / Hinglish)',
  telugu: 'Tenglish',
  te: 'Tenglish',
  hindi: 'Hinglish',
  hi: 'Hinglish',
  tamil: 'Tanglish',
  ta: 'Tanglish',
  kannada: 'Kanglish',
  kn: 'Kanglish',
  malayalam: 'Manglish',
  ml: 'Manglish',
  bengali: 'Banglish',
  bn: 'Banglish',
  marathi: 'Marathinglish',
  mr: 'Marathinglish',
  gujarati: 'Gujlish',
  gu: 'Gujlish',
  punjabi: 'Punjablish',
  pa: 'Punjablish',
  english: 'English',
  en: 'English'
});

class TransliterationEngine {
  getRomanizedLabelForLanguage(lang = 'telugu') {
    const key = String(lang || 'telugu').toLowerCase().trim();
    return ROMANIZED_LABELS_BY_LANG[key] || 'Romanized';
  }
  /**
   * Translates or transliterates Telugu / Hindi / Tamil / Kannada / Malayalam script
   * into readable Romanized speech (Tenglish / Hinglish / Tanglish / Kanglish / Manglish).
   */
  toRomanized(inputText) {
    if (!inputText) return '';
    return this.toTenglish(inputText);
  }

  _isTeluguLabial(ch) {
    return ch === '\u0C2A' || ch === '\u0C2B' || ch === '\u0C2C' || ch === '\u0C2D' || ch === '\u0C2E';
  }

  _isIndicLabial(ch) {
    return (
      ch === '\u092A' || ch === '\u092B' || ch === '\u092C' || ch === '\u092D' || ch === '\u092E' ||
      ch === '\u0BAA' || ch === '\u0BAE' ||
      ch === '\u0CAA' || ch === '\u0CAB' || ch === '\u0CAC' || ch === '\u0CAD' || ch === '\u0CAE' ||
      ch === '\u0D2A' || ch === '\u0D2B' || ch === '\u0D2C' || ch === '\u0D2D' || ch === '\u0D2E' ||
      ch === '\u09AA' || ch === '\u09AB' || ch === '\u09AC' || ch === '\u09AD' || ch === '\u09AE'
    );
  }

  _transliterateWithTable(token, table) {
    let output = '';
    const cleanToken = String(token || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
    const len = cleanToken.length;
    const NUKTA_MAP = { '\u0915': 'q', '\u0916': 'kh', '\u0917': 'gh', '\u091C': 'z', '\u0921': 'r', '\u0922': 'rh', '\u092B': 'f' };
    for (let i = 0; i < len; i++) {
      let char = cleanToken[i];
      let nextChar = i + 1 < len ? cleanToken[i + 1] : null;
      if (table.vowels[char]) {
        // Devanagari word-final long ई after another vowel reads as conversational 'i' (भाई -> bhai, मुंबई -> mumbai)
        if (char === '\u0908' && i === len - 1 && i > 0) {
          output += 'i';
        } else {
          output += table.vowels[char];
        }
        continue;
      }
      if (table.consonants[char]) {
        let cRoman = table.consonants[char];
        if (nextChar === '\u093C') {
          cRoman = NUKTA_MAP[char] || cRoman;
          i++;
          nextChar = i + 1 < len ? cleanToken[i + 1] : null;
        }
        if (nextChar === table.virama) {
          output += cRoman;
          i++;
        } else if (nextChar && table.matras[nextChar]) {
          // Contextual nasalization for Devanagari/Indic anusvara inside a word
          if (nextChar === '\u0902' || nextChar === '\u0901') {
            const afterNasal = i + 2 < len ? cleanToken[i + 2] : null;
            const nasal = afterNasal
              ? (this._isIndicLabial(afterNasal) ? 'm' : 'n')
              : (table === INDIC_SCRIPT_TABLES.devanagari ? 'n' : 'm');
            output += cRoman + 'a' + nasal;
          } else {
            output += cRoman + table.matras[nextChar];
          }
          i++;
        } else {
          // Medial schwa syncope in Hindi/Devanagari when a simple CV syllable follows a bare C
          const nextIsConsonant = nextChar && Boolean(table.consonants[nextChar]);
          const afterNext = i + 2 < len ? cleanToken[i + 2] : null;
          const nextHasVowelOrMatra = Boolean(afterNext && table.matras[afterNext] && afterNext !== table.virama);
          const prevEndedWithVowel = /[aeiou]$/.test(output);
          const shouldDropMedialSchwa = Boolean(
            table.endSchwaDrop &&
            i > 0 &&
            i < len - 1 &&
            prevEndedWithVowel &&
            nextIsConsonant &&
            nextHasVowelOrMatra
          );
          if (table.endSchwaDrop && i === len - 1) {
            output += cRoman;
          } else if (shouldDropMedialSchwa) {
            output += cRoman;
          } else {
            output += cRoman + 'a';
          }
        }
        continue;
      }
      if (table.matras[char]) {
        if (char === '\u0902' || char === '\u0901' || char === '\u0C82' || char === '\u0D02' || char === '\u0B82') {
          output += nextChar
            ? (this._isIndicLabial(nextChar) ? 'm' : 'n')
            : (table === INDIC_SCRIPT_TABLES.devanagari ? 'n' : 'm');
        } else {
          output += table.matras[char];
        }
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

    const normalizedText = String(teluguText).replace(/[\u200B-\u200D\uFEFF]/g, '');
    const words = normalizedText.split(/(\s+|[.,!?;:"'()\[\]{}“”‘’—\-])/);
    const resultWords = words.map(w => {
      const cleanW = w.trim();
      if (!cleanW) return w;
      if (POPULAR_TENGLISH_PHRASES[cleanW]) {
        return POPULAR_TENGLISH_PHRASES[cleanW];
      }
      const tokenTable = Object.values(INDIC_SCRIPT_TABLES).find(t => t.range.test(cleanW)) || null;
      if (tokenTable) {
        return this._transliterateWithTable(cleanW, tokenTable);
      }
      return this.transliterateTeluguToken(w);
    });

    return resultWords.join('');
  }

  transliterateTeluguToken(token) {
    let output = '';
    const cleanToken = String(token || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
    const len = cleanToken.length;

    for (let i = 0; i < len; i++) {
      const char = cleanToken[i];
      const prevChar = i > 0 ? cleanToken[i - 1] : null;
      const nextChar = i + 1 < len ? cleanToken[i + 1] : null;

      // Independent Vowel
      if (TELUGU_VOWELS[char]) {
        output += TELUGU_VOWELS[char];
        continue;
      }

      // Consonant
      if (TELUGU_CONSONANTS[char]) {
        let cRoman = TELUGU_CONSONANTS[char];
        // Conversational word-initial త and post-virama conjunct త (భక్తి, గుర్తు, నమస్తే, కొత్త) read as 't'
        if (char === '\u0C24' && (i === 0 || prevChar === VIRAMA)) {
          cRoman = 't';
        }
        // Geminate త్త -> 'tt' (not 'thth')
        if (char === '\u0C24' && nextChar === VIRAMA && i + 2 < len && cleanToken[i + 2] === '\u0C24') {
          cRoman = 't';
        }
        // Geminate చ్చ -> 'cch' (first చ -> 'c' before చ్చ)
        if (char === '\u0C1A' && nextChar === VIRAMA && i + 2 < len && cleanToken[i + 2] === '\u0C1A') {
          cRoman = 'c';
        }
        // Conjunct జ్ఞ -> 'gny'
        if (char === '\u0C1C' && nextChar === VIRAMA && i + 2 < len && cleanToken[i + 2] === '\u0C1E') {
          output += 'gny';
          i += 2;
          const afterJna = i + 1 < len ? cleanToken[i + 1] : null;
          if (afterJna && TELUGU_MATRAS[afterJna]) {
            if (afterJna === '\u0C02') {
              const afterSunna = i + 2 < len ? cleanToken[i + 2] : null;
              output += 'a' + ((!afterSunna || this._isTeluguLabial(afterSunna)) ? 'm' : 'n');
            } else {
              output += TELUGU_MATRAS[afterJna];
            }
            i++;
          } else {
            output += 'a';
          }
          continue;
        }

        if (nextChar === VIRAMA) {
          output += cRoman;
          i++;
        } else if (nextChar && TELUGU_MATRAS[nextChar]) {
          if (nextChar === '\u0C02') {
            const afterSunna = i + 2 < len ? cleanToken[i + 2] : null;
            const nasal = (!afterSunna || this._isTeluguLabial(afterSunna)) ? 'm' : 'n';
            output += cRoman + 'a' + nasal;
          } else {
            output += cRoman + TELUGU_MATRAS[nextChar];
          }
          i++;
        } else {
          // Inherent 'a' vowel (explicit -u always carries the ు matra)
          output += cRoman + 'a';
        }
        continue;
      }

      // Standalone Sunna / Matra
      if (TELUGU_MATRAS[char]) {
        if (char === '\u0C02') {
          output += (!nextChar || this._isTeluguLabial(nextChar)) ? 'm' : 'n';
        } else {
          output += TELUGU_MATRAS[char];
        }
        continue;
      }

      // English letters, numbers, punctuation
      output += char;
    }

    return output;
  }

  /**
   * Romanizes an array of native word records immutably.
   * Preserves each native word ID, start/end timestamps, and timing provenance,
   * storing Romanized text (textTenglish & romanized) on the single native record
   * even when 1-to-many transliteration produces multiple space-separated tokens.
   */
  romanizeWords(words, options = {}) {
    if (!Array.isArray(words)) return [];
    const idPrefix = options.idPrefix || 'w';
    return words.map((w, idx) => {
      if (!w || typeof w !== 'object') return w;
      const nativeText = String(w.text ?? w.word ?? '').trim();
      const existingRoman = String(w.textTenglish || w.romanized || '').trim();
      const roman = existingRoman || this.toRomanized(nativeText);
      const preservedId = w.id || w.wordId || `${idPrefix}_${idx + 1}`;
      return {
        ...w,
        id: preservedId,
        romanized: roman,
        textTenglish: roman
      };
    });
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
    } else if (scriptMode === 'mixed') {
      // Mixed Telugu + English: preserve English technical words alongside Telugu native script
      if (caption.textMixed) return caption.textMixed;
      const base = caption.text || caption.textTelugu || caption.textTenglish || '';
      return base;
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
          : subWords.map(w => w.textTenglish || w.romanized || this.toTenglish(w.text || w.word || '')).join(' ').trim();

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

const TELUGU_TENGLISH_GOLDEN_DATASET = Object.freeze([
  { telugu: 'నేను బాగున్నాను.', tenglish: 'nenu baagunnaanu.' },
  { telugu: 'కొత్త వీడియో చాలా బాగుంది.', tenglish: 'kotta video chaala baagundi.' },
  { telugu: 'మీరు ఈరోజు ఎక్కడికి వెళ్తున్నారు?', tenglish: 'meeru eeroju ekkadiki veltunnaaru?' },
  { telugu: 'నాకు తెలుగు మరియు ఇంగ్లీష్ రెండూ తెలుసు.', tenglish: 'naaku telugu mariyu english rendoo telusu.' },
  { telugu: 'మనం రేపు కొత్త ప్రాజెక్ట్ ప్రారంభిద్దాం.', tenglish: 'manam repu kotta project praarambhiddaam.' },
  { telugu: 'దయచేసి వీడియోను అప్లోడ్ చేయండి.', tenglish: 'dayachesi video upload cheyandi.' },
  { telugu: 'చిన్న పిల్లలు బయట ఆడుకుంటున్నారు.', tenglish: 'chinna pillalu bayata aadukuntunnaaru.' },
  { telugu: 'అతను చెప్పిన మాట నాకు అర్థమైంది.', tenglish: 'atanu cheppina maata naaku artham ayyindi.' },
  { telugu: 'మొత్తం సమయం వృథా చేయకుండా త్వరగా పని పూర్తి చేయాలి.', tenglish: 'mottam samayam vrudhaa cheyakunda tvaraga pani poorthi cheyaali.' },
  { telugu: 'సబ్‌స్క్రైబ్ చేయండి, కొత్త వీడియోలు వస్తాయి.', tenglish: 'subscribe cheyandi, kotta videolu vastaayi.' }
]);

function buildTenglishRomanizationPrompt(teluguText) {
  const examples = TELUGU_TENGLISH_GOLDEN_DATASET
    .map((p, idx) => `${idx + 1}. Input: ${p.telugu}\n   Output: ${p.tenglish}`)
    .join('\n');
  return [
    '# ROLE: GANA TELUGU-TENGLISH ROMANIZATION ENGINE',
    'Convert Telugu text into natural, readable Romanised Telugu (Tenglish). Preserve exact meaning and word order; do NOT translate.',
    'Rules: aa/ee/oo for long vowels; tt/cch/pp/kk/nn/ll for doubled consonants; handle virama/conjuncts/zero-width chars; preserve punctuation and English loanwords (video, project, upload, subscribe).',
    '',
    '## TRAINING EXAMPLES',
    examples,
    '',
    'Return only the romanised Tenglish text.',
    `Input:\n${String(teluguText || '')}`
  ].join('\n');
}

const sharedTransliterationEngine = new TransliterationEngine();
if (typeof window !== 'undefined') {
  window.transliterationEngine = sharedTransliterationEngine;
} else if (typeof globalThis !== 'undefined' && !globalThis.transliterationEngine) {
  globalThis.transliterationEngine = sharedTransliterationEngine;
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TransliterationEngine,
    transliterationEngine: sharedTransliterationEngine,
    TELUGU_TENGLISH_GOLDEN_DATASET,
    buildTenglishRomanizationPrompt
  };
}
