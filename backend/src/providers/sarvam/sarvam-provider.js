/**
 * Sarvam AI transcription adapter (saarika:v2) with regional language codes and word timing honesty.
 */

const { BaseTranscriptionProvider, buildMultipartBody, buildEstimatedWords } = require('../base-provider');
const { ProviderError } = require('../../errors/app-errors');

class SarvamProvider extends BaseTranscriptionProvider {
  constructor(options = {}) {
    super('sarvam', options);
    this.baseUrl = options.baseUrl || 'https://api.sarvam.ai';
  }

  async testConnection() {
    if (!this.isConfigured()) {
      return { success: false, configured: false, provider: 'sarvam', status: 'unconfigured' };
    }
    // Sarvam has no documented lightweight unbilled ping endpoint; report configured-unverified honestly
    return {
      success: false,
      configured: true,
      provider: 'sarvam',
      status: 'configured_unverified',
      message: 'Sarvam API key is configured, but live remote validation requires a transcription call.'
    };
  }

  async transcribe(audioBuffer, options = {}) {
    this.requireConfigured();
    this.validateAudioInput(audioBuffer);
    const langCode = this.mapLanguage(options.language || 'te');

    const { contentType, body } = buildMultipartBody(
      [
        { name: 'model', value: 'saarika:v2' },
        ...(langCode !== 'unknown' ? [{ name: 'language_code', value: langCode }] : []),
        { name: 'with_timestamps', value: 'true' }
      ],
      [{ name: 'file', filename: 'audio.wav', contentType: 'audio/wav', buffer: audioBuffer }]
    );

    const { data } = await this.requestJsonWithRetry(
      `${this.baseUrl}/speech-to-text`,
      {
        method: 'POST',
        headers: {
          'api-subscription-key': this.apiKey,
          'Content-Type': contentType
        },
        body
      },
      options
    );

    if (!data || typeof data.transcript !== 'string') {
      throw new ProviderError('Sarvam response missing transcript field.', {
        code: 'PROVIDER_MALFORMED_RESPONSE',
        statusCode: 502,
        provider: 'sarvam'
      });
    }

    const timestamps = data.timestamps;
    const hasWordTimings = Boolean(
      timestamps &&
      Array.isArray(timestamps.words) &&
      Array.isArray(timestamps.start_time_seconds) &&
      Array.isArray(timestamps.end_time_seconds) &&
      timestamps.words.length > 0 &&
      timestamps.words.length === timestamps.start_time_seconds.length &&
      timestamps.words.length === timestamps.end_time_seconds.length
    );

    const words = hasWordTimings
      ? timestamps.words.map((word, idx) => ({
          word: String(word),
          start: Number(timestamps.start_time_seconds[idx]),
          end: Number(timestamps.end_time_seconds[idx]),
          timing_source: 'asr_word'
        }))
      : buildEstimatedWords(data.transcript, 0, Number(options.durationSec) || undefined);

    const start = words.length > 0 ? words[0].start : 0;
    const end = words.length > 0 ? words[words.length - 1].end : Math.max(0.5, Number(options.durationSec) || 1);

    return {
      provider: 'sarvam',
      model: 'saarika:v2',
      languageCode: data.language_code || langCode,
      timing_source: hasWordTimings ? 'asr_word' : 'estimated',
      segments: [{
        start,
        end,
        text: data.transcript,
        textTelugu: String(data.language_code || langCode).startsWith('te') ? data.transcript : '',
        textTenglish: '',
        textEnglish: '',
        timing_source: hasWordTimings ? 'asr_word' : 'estimated',
        words
      }]
    };
  }
}

module.exports = { SarvamProvider };
