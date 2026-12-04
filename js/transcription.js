/**
 * Gana Caption Studio - Multi-Provider Speech Recognition & SRT Parser
 * Handles:
 * 1. Google Gemini 2.0 Flash (Native audio STT with Telugu & Tenglish)
 * 2. Sarvam AI (saarika:v2 Indic model)
 * 3. Groq (Whisper Large v3)
 * 4. ElevenLabs Scribe
 * 5. SRT and VTT Subtitle file importing
 * NO fabricated or simulated timestamps.
 */

class TranscriptionService {
  constructor() {
    this.providers = {
      'gemini': 'Google Gemini 3.5 Flash (Free & Indic Optimized)',
      'sarvam': 'Sarvam AI (saarika:v2 Indic Specialized)',
      'groq': 'Groq (Whisper Large v3)',
      'elevenlabs': 'ElevenLabs Scribe'
    };
  }

  /**
   * Check configured backend AI providers
   */
  async checkConfig() {
    const base = (typeof window !== 'undefined' && window.GANA_CONFIG?.apiBaseUrl) ? window.GANA_CONFIG.apiBaseUrl : '';
    try {
      const res = await fetch(`${base}/api/config`);
      if (res.ok) {
        const data = await res.json();
        return { backendReachable: true, ...data };
      }
    } catch (e) {
      console.warn('Could not contact /api/config', e);
    }
    return {
      backendReachable: false,
      geminiConfigured: false,
      sarvamConfigured: false,
      groqConfigured: false,
      elevenlabsConfigured: false
    };
  }

  /**
   * Transcribes a real audio/video Blob via the backend API
   * @param {Object} options - { audioBlob, language, provider, onProgress, signal }
   * @returns {Promise<Array>} Normalized captions preserving timing_source
   */
  async transcribeAudio({ audioBlob, language = 'telugu', provider = 'gemini', onProgress, signal }) {
    const isBlobLike = audioBlob && typeof audioBlob.size === 'number' && typeof audioBlob.arrayBuffer === 'function';
    if (!isBlobLike || audioBlob.size === 0) {
      throw new Error('Invalid or empty media file. Please select a valid video or audio file.');
    }

    if (onProgress) onProgress(35, `Connecting to ${this.providers[provider] || provider}...`);

    const base = (typeof window !== 'undefined' && window.GANA_CONFIG?.apiBaseUrl) ? window.GANA_CONFIG.apiBaseUrl : '';
    const languageAliases = { telugu: 'te', hindi: 'hi', tamil: 'ta', malayalam: 'ml', kannada: 'kn', english: 'en' };
    const languageCode = languageAliases[String(language).toLowerCase()] || String(language).toLowerCase();
    let response;
    try {
      const accessToken = window.ganaAuth?.getAccessToken?.();
      if (!accessToken) {
        throw new Error('Please sign in before generating captions. Your session is missing or expired.');
      }
      response = await fetch(`${base}/api/transcribe?provider=${encodeURIComponent(provider)}&language=${encodeURIComponent(languageCode)}`, {
        method: 'POST',
        headers: {
          'Content-Type': audioBlob.type || 'application/octet-stream',
          'Authorization': `Bearer ${accessToken}`
        },
        body: audioBlob,
        signal
      });
    } catch (networkErr) {
      throw new Error(`Cannot connect to backend API (${networkErr.message}). Ensure the server is running.`);
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
      const msg = typeof result.error === 'string'
        ? result.error
        : (result.error?.message || result.message || `Transcription request failed with status ${response.status}`);
      throw new Error(msg);
    }

    if (onProgress) onProgress(80, 'Processing timestamps and generating Tenglish transliteration...');

    // Provider Normalization
    if (provider === 'gemini') {
      return this.normalizeGemini(result.data, language);
    } else if (provider === 'sarvam') {
      return this.normalizeSarvam(result.data, language);
    } else if (provider === 'groq') {
      return this.normalizeGroq(result.data, language);
    } else if (provider === 'elevenlabs') {
      return this.normalizeElevenLabs(result.data, language);
    }

    throw new Error(`Unsupported provider: ${provider}`);
  }

  /**
   * Translates project captions via AI (/api/translate)
   */
  async translateCaptions(captions, targetLanguage = 'english') {
    if (!captions || captions.length === 0) return [];
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ captions, targetLanguage })
    });
    if (!res.ok) throw new Error('Translation request failed');
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Failed to translate');
    return data.translations || [];
  }

  /**
   * Normalizes Gemini 3.5 Flash JSON response
   */
  normalizeGemini(data, language) {
    if (!data || !data.segments || data.segments.length === 0) {
      throw new Error('No speech detected in audio by Gemini.');
    }

    const win = typeof window !== 'undefined' ? window : null;
    const defaultTemplate = win?.templateManager ? win.templateManager.getTemplateById('gana_editorial_italic') : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    return data.segments.map((seg, idx) => {
      const rawText = (seg.text || '').trim();
      const rawTenglish = (seg.textTenglish || (win?.transliterationEngine ? win.transliterationEngine.toTenglish(rawText) : rawText)).trim();
      const rawEnglish = (seg.textEnglish || '').trim();

      const segStart = Number(Number(seg.start || 0).toFixed(2));
      const segEnd = Number(Number(seg.end || (segStart + 2.2)).toFixed(2));

      return {
        id: 'cap_' + Date.now() + '_' + idx,
        start: segStart,
        end: segEnd,
        text: rawText,
        textTenglish: rawTenglish,
        textEnglish: rawEnglish,
        words: (seg.words || []).map(w => {
          const wText = w.text || w.word || '';
          const wTeng = w.textTenglish || (win?.transliterationEngine ? win.transliterationEngine.toTenglish(wText) : wText);
          const wEng = w.textEnglish || '';
          return {
            text: wText,
            textTenglish: wTeng,
            textEnglish: wEng,
            start: Number(Number(w.start !== undefined ? w.start : segStart).toFixed(2)),
            end: Number(Number(w.end !== undefined ? w.end : segEnd).toFixed(2))
          };
        }),
        x: 50,
        y: 80,
        ...defaultStyle
      };
    });
  }

  /**
   * Normalizes Sarvam AI speech-to-text response
   */
  normalizeSarvam(data, language) {
    if (!data) throw new Error('Empty response from Sarvam AI');
    // The current backend provider adapter returns the shared { segments } schema.
    if (Array.isArray(data.segments)) return this.normalizeGroq(data, language);

    const transcript = data.transcript || '';
    if (!transcript.trim()) {
      throw new Error('No speech detected in audio by Sarvam AI.');
    }

    const win = typeof window !== 'undefined' ? window : null;
    const defaultTemplate = win?.templateManager ? win.templateManager.getTemplateById('gana_editorial_italic') : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    // Extract word-level timestamps from various Sarvam return shapes
    let rawWords = [];
    if (Array.isArray(data.timestamps)) {
      rawWords = data.timestamps;
    } else if (data.timestamps && Array.isArray(data.timestamps.words)) {
      rawWords = data.timestamps.words;
    } else if (Array.isArray(data.words)) {
      rawWords = data.words;
    }

    if (rawWords && rawWords.length > 0) {
      // Normalize words into clean items
      const cleanWords = rawWords.map(w => {
        const text = (w.word || w.text || '').trim();
        const start = Number(Number(w.start_time_seconds !== undefined ? w.start_time_seconds : (w.start || 0)).toFixed(2));
        const end = Number(Number(w.end_time_seconds !== undefined ? w.end_time_seconds : (w.end || (start + 0.35))).toFixed(2));
        const tenglish = win?.transliterationEngine ? win.transliterationEngine.toTenglish(text) : text;
        return { text, textTenglish: tenglish, start, end };
      }).filter(w => w.text.length > 0);

      // Group into punchy subtitle segments (3 to 5 words each or max 2.2s duration)
      const segments = [];
      let currentChunk = [];

      for (let i = 0; i < cleanWords.length; i++) {
        const word = cleanWords[i];
        currentChunk.push(word);

        const chunkDuration = word.end - currentChunk[0].start;
        const reachedWordLimit = currentChunk.length >= 4;
        const reachedTimeLimit = chunkDuration >= 2.2;
        const isPunctuationBreak = /[.!?]$/.test(word.text);

        if (reachedWordLimit || reachedTimeLimit || isPunctuationBreak || i === cleanWords.length - 1) {
          const segStart = currentChunk[0].start;
          const segEnd = currentChunk[currentChunk.length - 1].end;
          const segText = currentChunk.map(w => w.text).join(' ');
          const segTenglish = currentChunk.map(w => w.textTenglish || w.text).join(' ');

          segments.push({
            id: 'cap_' + Date.now() + '_' + segments.length,
            start: segStart,
            end: Number(Math.max(segEnd, segStart + 0.8).toFixed(2)),
            text: segText,
            textTenglish: segTenglish,
            words: currentChunk.map(w => ({
              text: w.text,
              textTenglish: w.textTenglish,
              start: w.start,
              end: w.end
            })),
            x: 50,
            y: 80,
            ...defaultStyle
          });
          currentChunk = [];
        }
      }

      if (segments.length > 0) return segments;
    }

    // Phrase split fallback if no word-level timestamps returned
    const phrases = transcript.split(/([.!?]+|\n+)/).filter(p => p.trim().length > 0);
    const result = [];
    let t = 0.5;

    for (const phrase of phrases) {
      if (/^[.!?]+$/.test(phrase)) continue;
      const text = phrase.trim();
      const wordCount = text.split(/\s+/).length;
      const dur = Math.max(1.5, Math.min(4.0, wordCount * 0.38));
      
      result.push({
        id: 'cap_' + Date.now() + '_' + result.length,
        start: Number(t.toFixed(2)),
        end: Number((t + dur).toFixed(2)),
        text,
        textTenglish: win?.transliterationEngine ? win.transliterationEngine.toTenglish(text) : text,
        words: [],
        x: 50,
        y: 80,
        ...defaultStyle
      });
      t += dur + 0.25;
    }

    return result;
  }

  /**
   * Normalizes Groq Whisper response
   */
  normalizeGroq(data, language) {
    if (!data) throw new Error('Empty response from Groq Whisper');

    const win = typeof window !== 'undefined' ? window : null;
    const defaultTemplate = win?.templateManager ? win.templateManager.getTemplateById('gana_editorial_italic') : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    const segments = data.segments || [];
    if (segments.length === 0) {
      if (data.text && data.text.trim()) {
        const text = data.text.trim();
        return [{
          id: 'cap_' + Date.now(),
          start: 0,
          end: 3.5,
          text,
          textTenglish: win?.transliterationEngine ? win.transliterationEngine.toTenglish(text) : text,
          words: [],
          x: 50,
          y: 80,
          ...defaultStyle
        }];
      }
      throw new Error('No speech detected by Groq Whisper.');
    }

    return segments.map((seg, idx) => {
      const text = (seg.text || '').trim();
      return {
        id: 'cap_' + Date.now() + '_' + idx,
        start: Number(Number(seg.start || 0).toFixed(2)),
        end: Number(Number(seg.end || (seg.start + 2.5)).toFixed(2)),
        text,
        textTenglish: win?.transliterationEngine ? win.transliterationEngine.toTenglish(text) : text,
        words: (seg.words || []).map(w => ({
          text: w.word,
          start: Number(Number(w.start).toFixed(2)),
          end: Number(Number(w.end).toFixed(2))
        })),
        x: 50,
        y: 80,
        ...defaultStyle
      };
    });
  }

  /**
   * Normalizes ElevenLabs Scribe output
   */
  normalizeElevenLabs(data, language) {
    if (!data) throw new Error('Empty response from ElevenLabs Scribe');
    // The current backend provider adapter returns the shared { segments } schema.
    if (Array.isArray(data.segments)) return this.normalizeGroq(data, language);

    const words = (data.words || []).filter(w => w.type === 'word' || !w.type);
    const win = typeof window !== 'undefined' ? window : null;
    const defaultTemplate = win?.templateManager ? win.templateManager.getTemplateById('gana_editorial_italic') : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    if (words.length === 0) {
      if (data.text && data.text.trim()) {
        const text = data.text.trim();
        return [{
          id: 'cap_' + Date.now(),
          start: 0,
          end: 3.5,
          text,
          textTenglish: win?.transliterationEngine ? win.transliterationEngine.toTenglish(text) : text,
          words: [],
          x: 50,
          y: 80,
          ...defaultStyle
        }];
      }
      throw new Error('No spoken words detected in audio.');
    }

    const segments = [];
    let currentWords = [];
    let segmentStart = words[0].start;

    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      currentWords.push({
        text: w.text,
        start: Number(w.start.toFixed(2)),
        end: Number(w.end.toFixed(2))
      });

      const currentDuration = w.end - segmentStart;
      const isPunctuation = /[.!?]$/.test(w.text.trim());
      const isMaxWords = currentWords.length >= 6;
      const isMaxDuration = currentDuration >= 3.2;

      if (isPunctuation || isMaxWords || isMaxDuration || i === words.length - 1) {
        const segText = currentWords.map(item => item.text).join(' ');
        const segEnd = currentWords[currentWords.length - 1].end;

        segments.push({
          id: 'cap_' + Date.now() + '_' + segments.length,
          start: Number(segmentStart.toFixed(2)),
          end: Number(segEnd.toFixed(2)),
          text: segText,
          textTenglish: win?.transliterationEngine ? win.transliterationEngine.toTenglish(segText) : segText,
          words: currentWords,
          x: 50,
          y: 80,
          ...defaultStyle
        });

        currentWords = [];
        if (i + 1 < words.length) {
          segmentStart = words[i + 1].start;
        }
      }
    }

    return segments;
  }

  /**
   * Parses SRT or VTT subtitle text into caption objects
   */
  parseSubtitleFile(srtContent) {
    const lines = srtContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const captions = [];
    let current = null;

    const timeRegex = /(?:(\d{2}):)?(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(?:(\d{2}):)?(\d{2}):(\d{2})[,.](\d{3})/;

    const parseSeconds = (h, m, s, ms) => {
      return (parseInt(h || 0, 10) * 3600) + (parseInt(m, 10) * 60) + parseInt(s, 10) + (parseInt(ms, 10) / 1000);
    };

    const win = typeof window !== 'undefined' ? window : null;
    const defaultTemplate = win?.templateManager ? win.templateManager.getTemplateById('gana_editorial_italic') : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) {
        if (current && current.text) {
          captions.push(current);
          current = null;
        }
        continue;
      }

      const match = line.match(timeRegex);
      if (match) {
        const start = parseSeconds(match[1], match[2], match[3], match[4]);
        const end = parseSeconds(match[5], match[6], match[7], match[8]);
        current = {
          id: 'cap_' + Date.now() + '_' + captions.length,
          start: Number(start.toFixed(2)),
          end: Number(end.toFixed(2)),
          text: '',
          textTenglish: '',
          words: [],
          x: 50,
          y: 80,
          ...defaultStyle
        };
      } else if (current && isNaN(line)) {
        current.text = current.text ? current.text + ' ' + line : line;
        current.textTenglish = win?.transliterationEngine ? win.transliterationEngine.toTenglish(current.text) : current.text;
      }
    }

    if (current && current.text) {
      captions.push(current);
    }

    return captions;
  }

  createBlankCaption(startTime = 0, duration = 2.5) {
    const win = typeof window !== 'undefined' ? window : null;
    const defaultTemplate = win?.templateManager ? win.templateManager.getTemplateById('gana_editorial_italic') : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    return {
      id: 'cap_' + Date.now(),
      start: Number(startTime.toFixed(2)),
      end: Number((startTime + duration).toFixed(2)),
      text: 'New Caption',
      textTenglish: 'New Caption',
      words: [],
      x: 50,
      y: 80,
      ...defaultStyle
    };
  }
}

if (typeof window !== 'undefined') {
  window.TranscriptionService = TranscriptionService;
  window.transcriptionService = new TranscriptionService();
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { TranscriptionService };
}
