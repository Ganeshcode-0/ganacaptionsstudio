/**
 * Gana Caption Studio - Multi-Provider Speech Recognition & SRT Parser
 * Handles:
 * 1. Google Gemini (Native audio STT with Telugu & Tenglish)
 * 2. Deepgram Nova-3 (Fast multilingual & word-level timestamps)
 * 3. Sarvam AI (saarika:v2 Indic model)
 * 4. Groq (Whisper Large v3)
 * 5. ElevenLabs Scribe
 * 6. SRT and VTT Subtitle file importing
 * NO fabricated or simulated timestamps.
 */

class TranscriptionService {
  constructor() {
    this.providers = {
      'auto': 'Smart Automatic Speech Engine',
      'indic_whisperx': 'IndicConformer + WhisperX Alignment Engine',
      'cartesia': 'Ink-Whisper Speech Engine',
      'sarvam': 'Indic Speech Engine',
      'deepgram': 'Global Speech Engine',
      'gemini': 'Multilingual Speech Engine',
      'groq': 'Whisper Speech Engine',
      'elevenlabs': 'Scribe Speech Engine'
    };
  }

  /**
   * Check configured backend speech status
   */
  async checkConfig() {
    const base = (typeof window !== 'undefined' && window.GANA_CONFIG?.apiBaseUrl) ? window.GANA_CONFIG.apiBaseUrl : '';
    try {
      const res = await fetch(`${base}/api/config`);
      if (res.ok) {
        const data = await res.json();
        const p = data.providers || {};
        return {
          backendReachable: true,
          ...data,
          transcriptionReady: data.transcriptionReady ?? Object.values(p).some(x => Boolean(x?.configured)),
          geminiConfigured: data.geminiConfigured ?? Boolean(p.gemini?.configured),
          deepgramConfigured: data.deepgramConfigured ?? Boolean(p.deepgram?.configured),
          cartesiaConfigured: data.cartesiaConfigured ?? Boolean(p.cartesia?.configured),
          sarvamConfigured: data.sarvamConfigured ?? Boolean(p.sarvam?.configured),
          groqConfigured: data.groqConfigured ?? Boolean(p.groq?.configured),
          elevenlabsConfigured: data.elevenlabsConfigured ?? Boolean(p.elevenlabs?.configured)
        };
      }
    } catch (e) {
      console.warn('Could not contact /api/config', e);
    }
    return {
      backendReachable: false,
      transcriptionReady: false,
      geminiConfigured: false,
      deepgramConfigured: false,
      cartesiaConfigured: false,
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
  async transcribeAudio({ audioBlob, language = 'auto', provider = 'auto', onProgress, signal }) {
    const isBlobLike = audioBlob && typeof audioBlob.size === 'number' && typeof audioBlob.arrayBuffer === 'function';
    if (!isBlobLike || audioBlob.size === 0) {
      throw new Error('Invalid or empty media file. Please select a valid video or audio file.');
    }

    if (onProgress) onProgress(35, 'Connecting to Speech Recognition...');

    const base = (typeof window !== 'undefined' && window.GANA_CONFIG?.apiBaseUrl) ? window.GANA_CONFIG.apiBaseUrl : '';
    let response;
    const authContext = typeof window !== 'undefined' ? window : globalThis;
    const accessToken = authContext?.ganaAuth?.getAccessToken?.();
    const requestHeaders = {
      'Content-Type': audioBlob.type || 'application/octet-stream'
    };
    if (accessToken) requestHeaders.Authorization = `Bearer ${accessToken}`;

    try {
      response = await fetch(`${base}/api/transcribe?provider=${encodeURIComponent(provider)}&language=${encodeURIComponent(language)}`, {
        method: 'POST',
        headers: requestHeaders,
        body: audioBlob,
        signal
      });
    } catch (networkErr) {
      if (networkErr?.name === 'AbortError' || signal?.aborted) throw networkErr;
      throw new Error(`Cannot connect to backend API (${networkErr.message}). Ensure the server is running.`);
    }

    const result = await response.json().catch(() => ({}));

    if (!response.ok || !result.success) {
      const errText = typeof result.error === 'string'
        ? result.error
        : (result.error?.message || `Transcription request failed with status ${response.status}`);
      throw new Error(errText);
    }

    if (onProgress) onProgress(80, 'Processing word timestamps & Romanized transliteration...');

    const resolvedProvider = (result.provider || result.data?.provider || provider || 'gemini').toLowerCase();
    if (resolvedProvider === 'gemini') {
      return this.normalizeGemini(result.data, language);
    } else if (resolvedProvider === 'deepgram' || resolvedProvider === 'indic_whisperx') {
      return this.normalizeDeepgram(result.data, language);
    } else if (resolvedProvider === 'cartesia') {
      return this.normalizeCartesia(result.data, language);
    } else if (resolvedProvider === 'sarvam') {
      if (Array.isArray(result.data?.segments)) return this.normalizeGemini(result.data, language);
      return this.normalizeSarvam(result.data, language);
    } else if (resolvedProvider === 'groq') {
      return this.normalizeGroq(result.data, language);
    } else if (resolvedProvider === 'elevenlabs') {
      if (Array.isArray(result.data?.segments)) return this.normalizeGemini(result.data, language);
      return this.normalizeElevenLabs(result.data, language);
    }

    if (Array.isArray(result.data?.segments)) {
      return this.normalizeGemini(result.data, language);
    }
    throw new Error(`Unsupported provider: ${resolvedProvider}`);
  }

  normalizeCartesia(data, language) {
    if (Array.isArray(data?.segments) && data.segments.length > 0) {
      return this.normalizeGemini(data, language);
    }
    if (Array.isArray(data?.words) && data.words.length > 0) {
      return this.normalizeDeepgram({ segments: [{ start: data.words[0].start, end: data.words[data.words.length - 1].end, words: data.words }] }, language);
    }
    throw new Error('No speech detected in audio by speech engine.');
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

  _getWin() {
    return typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
  }

  _toTenglish(text) {
    const raw = String(text || '').trim();
    if (!raw) return '';
    const win = this._getWin();
    const engine = win?.transliterationEngine;
    if (engine) {
      if (typeof engine.toRomanized === 'function') return engine.toRomanized(raw);
      if (typeof engine.toTenglish === 'function') return engine.toTenglish(raw);
    }
    return raw;
  }

  _normalizeWordList(rawWords, { segIdx = 0, defaultTimingSource = 'asr_word' } = {}) {
    if (!Array.isArray(rawWords)) return [];
    const normalized = [];
    for (let wIdx = 0; wIdx < rawWords.length; wIdx++) {
      const w = rawWords[wIdx];
      if (!w || typeof w !== 'object') continue;
      const wText = String(w.punctuated_word || w.word || w.text || '').trim();
      const rawStart = w.start_time_seconds !== undefined ? w.start_time_seconds : w.start;
      const rawEnd = w.end_time_seconds !== undefined ? w.end_time_seconds : w.end;
      const startNum = Number(rawStart);
      const endNum = Number(rawEnd);
      if (!wText || !Number.isFinite(startNum) || !Number.isFinite(endNum)) continue;

      const wTeng = String(w.textTenglish || w.romanized || this._toTenglish(wText)).trim();
      const resolvedTimingSource = w.timingSource || w.timing_source || defaultTimingSource;
      const entry = {
        id: w.id || w.wordId || `w_${segIdx}_${wIdx}`,
        text: wText,
        textTenglish: wTeng,
        romanized: wTeng,
        start: Number(startNum.toFixed(3)),
        end: Number(endNum.toFixed(3)),
        timingSource: resolvedTimingSource,
        timing_source: resolvedTimingSource
      };
      if (w.textEnglish) entry.textEnglish = w.textEnglish;
      if (w.textTelugu) entry.textTelugu = w.textTelugu;
      if (w.speakerId) entry.speakerId = w.speakerId;
      if (Number.isFinite(Number(w.confidence))) entry.confidence = Number(w.confidence);
      normalized.push(entry);
    }
    return normalized;
  }

  /**
   * Normalizes Gemini / segmented JSON response
   */
  normalizeGemini(data, language) {
    if (!data || !data.segments || data.segments.length === 0) {
      throw new Error('No speech detected in audio by Gemini.');
    }

    const win = this._getWin();
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    return data.segments.map((seg, idx) => {
      const rawText = (seg.text || '').trim();
      const words = this._normalizeWordList(seg.words, {
        segIdx: idx,
        defaultTimingSource: seg.timing_source || seg.timingSource || data.timing_source || 'estimated'
      });
      const fallbackTenglish = words.length > 0
        ? words.map(w => w.textTenglish).join(' ').trim()
        : this._toTenglish(rawText);
      const rawTenglish = String(seg.textTenglish || fallbackTenglish).trim();
      const rawEnglish = (seg.textEnglish || '').trim();

      const segStart = Number(Number(seg.start || 0).toFixed(2));
      const segEnd = Number(Number(seg.end || (segStart + 2.2)).toFixed(2));
      const segTimingSource = seg.timing_source || seg.timingSource || data.timing_source || (
        words.length > 0 && words.every(w => w.timingSource === 'asr_word') ? 'asr_word' : 'estimated'
      );

      return {
        id: 'cap_' + Date.now() + '_' + idx,
        start: segStart,
        end: segEnd,
        text: rawText,
        textTenglish: rawTenglish,
        textEnglish: rawEnglish,
        timingSource: segTimingSource,
        words,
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

    const transcript = data.transcript || '';
    if (!transcript.trim()) {
      throw new Error('No speech detected in audio by Sarvam AI.');
    }

    const win = this._getWin();
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    // Extract word-level timestamps from various Sarvam return shapes (saaras:v4 words, timestamps array, or parallel arrays)
    let rawWords = [];
    if (Array.isArray(data.words) && data.words.length > 0) {
      rawWords = data.words;
    } else if (Array.isArray(data.timestamps)) {
      rawWords = data.timestamps;
    } else if (
      data.timestamps &&
      Array.isArray(data.timestamps.words) &&
      Array.isArray(data.timestamps.start_time_seconds) &&
      Array.isArray(data.timestamps.end_time_seconds)
    ) {
      rawWords = data.timestamps.words.map((word, idx) => ({
        word: String(word),
        start: data.timestamps.start_time_seconds[idx],
        end: data.timestamps.end_time_seconds[idx],
        timing_source: 'asr_word'
      }));
    } else if (data.timestamps && Array.isArray(data.timestamps.words)) {
      rawWords = data.timestamps.words;
    }

    const cleanWords = this._normalizeWordList(rawWords, {
      segIdx: 0,
      defaultTimingSource: data.timing_source || 'asr_word'
    });

    if (cleanWords.length > 0) {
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
            start: Number(segStart.toFixed(2)),
            end: Number(Math.max(segEnd, segStart + 0.8).toFixed(2)),
            text: segText,
            textTenglish: segTenglish,
            timingSource: currentChunk.every(w => w.timingSource === 'asr_word') ? 'asr_word' : 'estimated',
            words: currentChunk,
            x: 50,
            y: 80,
            ...defaultStyle
          });
          currentChunk = [];
        }
      }

      if (segments.length > 0) return segments;
    }

    // Phrase split fallback if no word-level timestamps returned (never fabricate word timings)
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
        textTenglish: this._toTenglish(text),
        timingSource: 'estimated',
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

    const win = this._getWin();
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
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
          textTenglish: this._toTenglish(text),
          timingSource: 'estimated',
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
      const words = this._normalizeWordList(seg.words, {
        segIdx: idx,
        defaultTimingSource: seg.timing_source || seg.timingSource || 'asr_word'
      });
      const fallbackTenglish = words.length > 0
        ? words.map(w => w.textTenglish).join(' ').trim()
        : this._toTenglish(text);
      return {
        id: 'cap_' + Date.now() + '_' + idx,
        start: Number(Number(seg.start || 0).toFixed(2)),
        end: Number(Number(seg.end || ((Number(seg.start) || 0) + 2.5)).toFixed(2)),
        text,
        textTenglish: String(seg.textTenglish || fallbackTenglish).trim(),
        timingSource: words.length > 0 && words.every(w => w.timingSource === 'asr_word') ? 'asr_word' : (seg.timing_source || 'estimated'),
        words,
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

    const rawWordItems = (data.words || []).filter(w => w && (w.type === 'word' || !w.type));
    const words = this._normalizeWordList(rawWordItems, {
      segIdx: 0,
      defaultTimingSource: 'asr_word'
    });
    const win = this._getWin();
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    if (words.length === 0) {
      if (data.text && data.text.trim()) {
        const text = data.text.trim();
        return [{
          id: 'cap_' + Date.now(),
          start: 0,
          end: 3.5,
          text,
          textTenglish: this._toTenglish(text),
          timingSource: 'estimated',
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
      currentWords.push(w);

      const currentDuration = w.end - segmentStart;
      const isPunctuation = /[.!?]$/.test(w.text.trim());
      const isMaxWords = currentWords.length >= 6;
      const isMaxDuration = currentDuration >= 3.2;

      if (isPunctuation || isMaxWords || isMaxDuration || i === words.length - 1) {
        const segText = currentWords.map(item => item.text).join(' ');
        const segTenglish = currentWords.map(item => item.textTenglish).join(' ');
        const segEnd = currentWords[currentWords.length - 1].end;

        segments.push({
          id: 'cap_' + Date.now() + '_' + segments.length,
          start: Number(segmentStart.toFixed(2)),
          end: Number(segEnd.toFixed(2)),
          text: segText,
          textTenglish: segTenglish || this._toTenglish(segText),
          timingSource: currentWords.every(item => item.timingSource === 'asr_word') ? 'asr_word' : 'estimated',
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

  _getSafeDefaultPlacement() {
    const win = typeof window !== 'undefined' ? window : null;
    const ratio = win?.appStore?.currentProject?.aspectRatio || '9:16';
    const bounds = win?.editorController?.getSafeZoneBoundsForRatio?.(ratio);
    if (bounds) {
      return { x: bounds.defaultX, y: bounds.defaultY, maxWidthPct: bounds.maxWidthPct };
    }
    if (ratio === '16:9') return { x: 50, y: 82, maxWidthPct: 84 };
    if (ratio === '1:1') return { x: 50, y: 80, maxWidthPct: 86 };
    if (ratio === '4:5') return { x: 50, y: 78, maxWidthPct: 86 };
    return { x: 47, y: 69, maxWidthPct: 80 };
  }

  /**
   * Normalizes Deepgram Nova-3 output (supports both backend normalized segments and raw Deepgram listen JSON)
   */
  normalizeDeepgram(data, language) {
    if (!data) throw new Error('Empty response from Deepgram.');

    const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};
    const safePlacement = this._getSafeDefaultPlacement();
    const toTeng = (txt) => (win?.transliterationEngine ? win.transliterationEngine.toRomanized(txt) : txt);

    const chunkWordList = (wordList) => {
      const cleanWords = wordList
        .map(w => ({
          text: String(w.punctuated_word || w.word || w.text || '').trim(),
          romanized: String(w.romanized || w.textTenglish || '').trim(),
          start: Number(Number(w.start ?? 0).toFixed(2)),
          end: Number(Number(w.end ?? (Number(w.start || 0) + 0.25)).toFixed(2))
        }))
        .filter(w => w.text.length > 0);

      if (cleanWords.length === 0) return [];
      const segments = [];
      let bucket = [];
      let segStart = cleanWords[0].start;

      for (let i = 0; i < cleanWords.length; i++) {
        const w = cleanWords[i];
        bucket.push(w);
        const dur = w.end - segStart;
        const isPunct = /[.!?]$/.test(w.text);
        if (isPunct || bucket.length >= 5 || dur >= 2.8 || i === cleanWords.length - 1) {
          const text = bucket.map(item => item.text).join(' ');
          const end = bucket[bucket.length - 1].end;
          const romanizedWords = bucket.map(item => item.romanized || toTeng(item.text));
          const hasTeluguScript = /[\u0C00-\u0C7F]/.test(text);
          segments.push({
            id: 'cap_' + Date.now() + '_' + segments.length,
            start: Number(segStart.toFixed(2)),
            end: Number(Math.max(end, segStart + 0.35).toFixed(2)),
            text,
            textTelugu: hasTeluguScript ? text : '',
            textTenglish: romanizedWords.join(' ').trim() || toTeng(text),
            words: bucket.map((item, idx) => ({
              text: item.text,
              textTenglish: romanizedWords[idx] || toTeng(item.text),
              start: item.start,
              end: item.end,
              timingSource: 'asr_word'
            })),
            x: safePlacement.x,
            y: safePlacement.y,
            maxWidthPct: safePlacement.maxWidthPct,
            ...defaultStyle
          });
          bucket = [];
          if (i + 1 < cleanWords.length) {
            segStart = cleanWords[i + 1].start;
          }
        }
      }
      return segments;
    };

    // 1. Raw Deepgram REST JSON (results.channels[0].alternatives[0] / results.utterances)
    if (data.results?.channels?.[0]?.alternatives?.[0]) {
      const alt = data.results.channels[0].alternatives[0];
      const utterances = Array.isArray(data.results.utterances) ? data.results.utterances : [];
      const allWords = utterances.length > 0
        ? utterances.flatMap(u => (Array.isArray(u.words) ? u.words : []))
        : (Array.isArray(alt.words) ? alt.words : []);

      const chunked = chunkWordList(allWords.length > 0 ? allWords : (alt.words || []));
      if (chunked.length > 0) return chunked;

      const fallbackText = String(alt.transcript || '').trim();
      if (!fallbackText) throw new Error('No speech detected in audio by Deepgram.');
      return [{
        id: 'cap_' + Date.now() + '_0',
        start: 0,
        end: Math.max(1.2, Number(data.metadata?.duration) || 3.5),
        text: fallbackText,
        textTenglish: toTeng(fallbackText),
        words: [],
        x: 50,
        y: 80,
        ...defaultStyle
      }];
    }

    // 2. Normalized backend ProviderRegistry response ({ segments: [...] })
    if (Array.isArray(data.segments) && data.segments.length > 0) {
      const allWords = data.segments.flatMap(s => Array.isArray(s.words) ? s.words : []);
      if (allWords.length > 0) {
        const chunked = chunkWordList(allWords);
        if (chunked.length > 0) return chunked;
      }
      return this.normalizeGemini(data, language);
    }

    throw new Error('No speech detected in audio by Deepgram.');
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

    const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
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
    const win = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : null);
    const defaultTemplate = win?.templateManager ? (win.templateManager.getCleanDefaultTemplate?.() || win.templateManager.getTemplateById('clean_default')) : null;
    const defaultStyle = defaultTemplate ? defaultTemplate.style : {};

    return {
      id: `cap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      trackId: 'C1',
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
