/**
 * Deepgram Speech-to-Text adapter (nova-3) with utterance segmentation,
 * language detection / Indic codes, and true ASR word-level timestamps.
 */

const { BaseTranscriptionProvider, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');
const { transliterationEngine } = require('../../../../js/transliteration');

class DeepgramProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('deepgram', options);
    this.baseUrl = options.baseUrl || 'https://api.deepgram.com';
    this.model = options.model || 'nova-3';
  }

  async testConnection(options = {}) {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'deepgram', status: 'unconfigured' };
    }
    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/v1/projects`,
      { method: 'GET', headers: { Authorization: `Token ${this.apiKey}` } },
      { ...options, maxRetries: 0 }
    );
    return {
      success: true,
      configured: true,
      provider: 'deepgram',
      status: 'connected',
      projectCount: Array.isArray(data?.projects) ? data.projects.length : 0,
      message: 'Connected to Deepgram API!'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const canonicalLang = this.normalizeLanguage(options.language || 'auto');
    const mappedLang = this.mapLanguage(canonicalLang);
    // Deepgram Nova-3 natively covers English, Hindi, Telugu (te), Tamil (ta), Kannada (kn), Bengali (bn), Marathi (mr), etc.
    const selectedModel = options.model || this.model;

    const params = new URLSearchParams({
      model: selectedModel,
      smart_format: 'true',
      punctuate: 'true',
      utterances: 'true'
    });
    if (mappedLang) {
      params.set('language', mappedLang);
    } else {
      params.set('detect_language', 'true');
    }

    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/v1/listen?${params.toString()}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${this.apiKey}`,
          'Content-Type': options.mimeType || 'audio/wav'
        },
        body: audioBuffer
      },
      options
    );

    const channel = data?.results?.channels?.[0];
    const alt = channel?.alternatives?.[0];
    if (!alt || typeof alt.transcript !== 'string') {
      throw new ProviderError('Deepgram response missing transcript field.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'deepgram'
      });
    }

    const normalizeWordList = (list) => (
      Array.isArray(list)
        ? list
            .filter(w => w && typeof (w.punctuated_word || w.word) === 'string' && Number.isFinite(Number(w.start)) && Number.isFinite(Number(w.end)))
            .map(w => {
              const rawWord = String(w.punctuated_word || w.word).trim();
              const romanized = transliterationEngine ? transliterationEngine.toRomanized(rawWord) : rawWord;
              return {
                word: rawWord,
                romanized,
                textTenglish: romanized,
                start: Number(w.start),
                end: Number(w.end),
                confidence: Number.isFinite(Number(w.confidence)) ? Number(w.confidence) : undefined,
                speakerId: w.speaker !== undefined && w.speaker !== null ? `speaker_${w.speaker}` : undefined,
                timing_source: 'asr_word'
              };
            })
            .filter(w => w.word.length > 0)
        : []
    );

    const channelWords = normalizeWordList(alt.words);
    const rawUtterances = Array.isArray(data?.results?.utterances) && data.results.utterances.length > 0
      ? data.results.utterances
      : null;

    const detectedLang = String(channel?.detected_language || mappedLang || '').toLowerCase();
    const isTelugu = detectedLang === 'te' || detectedLang.startsWith('te-');
    const isEnglish = detectedLang === 'en' || detectedLang.startsWith('en-');
    const toRoman = (txt) => (transliterationEngine ? transliterationEngine.toRomanized(txt) : txt);

    let segments;
    let hasAnyRealWords = false;

    if (rawUtterances) {
      segments = rawUtterances.map((utt) => {
        const segText = String(utt.transcript || '').trim();
        const uStart = Number.isFinite(Number(utt.start)) ? Number(utt.start) : 0;
        const uEndRaw = Number(utt.end);
        const uEnd = Number.isFinite(uEndRaw) && uEndRaw > uStart ? uEndRaw : uStart + 0.5;
        let uttWords = normalizeWordList(utt.words);
        if (uttWords.length === 0 && channelWords.length > 0) {
          uttWords = channelWords.filter(w => w.start >= uStart - 0.05 && w.end <= uEnd + 0.05);
        }
        const segReal = uttWords.length > 0;
        if (segReal) hasAnyRealWords = true;
        const resolvedWords = segReal ? uttWords : buildEstimatedWords(segText, uStart, uEnd).map(w => ({
          ...w,
          romanized: toRoman(w.word),
          textTenglish: toRoman(w.word)
        }));
        const segRoman = segReal
          ? resolvedWords.map(w => w.romanized || toRoman(w.word)).join(' ').trim()
          : toRoman(segText);
        return {
          start: uStart,
          end: uEnd,
          text: segText,
          textTelugu: isTelugu ? segText : '',
          textTenglish: segRoman,
          textRomanized: segRoman,
          textEnglish: isEnglish ? segText : '',
          timing_source: segReal ? 'asr_word' : 'estimated',
          words: resolvedWords
        };
      });
    } else {
      const segText = alt.transcript.trim();
      hasAnyRealWords = channelWords.length > 0;
      const start = hasAnyRealWords ? channelWords[0].start : 0;
      const end = hasAnyRealWords
        ? channelWords[channelWords.length - 1].end
        : Math.max(0.5, Number(options.durationSec || data?.metadata?.duration) || 1);
      const resolvedWords = hasAnyRealWords ? channelWords : buildEstimatedWords(segText, start, end).map(w => ({
        ...w,
        romanized: toRoman(w.word),
        textTenglish: toRoman(w.word)
      }));
      const segRoman = hasAnyRealWords
        ? resolvedWords.map(w => w.romanized || toRoman(w.word)).join(' ').trim()
        : toRoman(segText);
      segments = [{
        start,
        end,
        text: segText,
        textTelugu: isTelugu ? segText : '',
        textTenglish: segRoman,
        textRomanized: segRoman,
        textEnglish: isEnglish ? segText : '',
        timing_source: hasAnyRealWords ? 'asr_word' : 'estimated',
        words: resolvedWords
      }];
    }

    return {
      provider: 'deepgram',
      model: selectedModel,
      timing_source: hasAnyRealWords ? 'asr_word' : 'estimated',
      detectedLanguage: detectedLang || undefined,
      segments,
      raw: data
    };
  }
}

module.exports = { DeepgramProvider };
