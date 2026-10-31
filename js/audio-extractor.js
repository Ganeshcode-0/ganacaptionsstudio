/**
 * Gana Caption Studio - Audio Extractor
 * Extracts audio from user-uploaded video files into lightweight 16kHz mono WAV blobs.
 * Optimized for speech-to-text API transmission (drastically reduces payload size).
 */

class AudioExtractor {
  /**
   * Extracts audio from a File or Blob and returns a WAV Blob
   * @param {File|Blob} videoFile 
   * @param {Function} onProgress 
   * @returns {Promise<Blob>}
   */
  async extractAudio(videoFile, onProgress) {
    if (onProgress) onProgress(10, 'Reading video audio track in browser...');

    const arrayBuffer = await videoFile.arrayBuffer();
    if (onProgress) onProgress(30, 'Decoding audio channel data...');

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 });
    
    let audioBuffer;
    try {
      audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    } catch (e) {
      console.warn('AudioContext decode failed, falling back to direct video slice', e);
      return videoFile; // Fallback to raw file
    } finally {
      if (audioCtx.state !== 'closed') {
        audioCtx.close();
      }
    }

    if (onProgress) onProgress(60, 'Encoding speech audio stream (16kHz WAV)...');

    // Convert audioBuffer to 16kHz Mono WAV
    const numChannels = 1;
    const sampleRate = 16000;
    const format = 1; // PCM
    const bitDepth = 16;

    // Mix down to mono if stereo
    const length = audioBuffer.length;
    const monoData = new Float32Array(length);
    if (audioBuffer.numberOfChannels === 1) {
      monoData.set(audioBuffer.getChannelData(0));
    } else {
      const ch0 = audioBuffer.getChannelData(0);
      const ch1 = audioBuffer.getChannelData(1);
      for (let i = 0; i < length; i++) {
        monoData[i] = (ch0[i] + ch1[i]) * 0.5;
      }
    }

    // Convert Float32 to Int16 PCM
    const bytesPerSample = bitDepth / 8;
    const blockAlign = numChannels * bytesPerSample;
    const byteRate = sampleRate * blockAlign;
    const dataSize = length * blockAlign;
    const headerSize = 44;
    const totalSize = headerSize + dataSize;

    const buffer = new ArrayBuffer(totalSize);
    const view = new DataView(buffer);

    // RIFF identifier
    this.writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    this.writeString(view, 8, 'WAVE');

    // fmt sub-chunk
    this.writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
    view.setUint16(20, format, true); // AudioFormat
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitDepth, true);

    // data sub-chunk
    this.writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    // Write PCM samples
    let offset = 44;
    for (let i = 0; i < length; i++) {
      let sample = Math.max(-1, Math.min(1, monoData[i]));
      // Scale to 16-bit signed integer
      let intSample = sample < 0 ? sample * 0x8000 : sample * 0x7FFF;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }

    if (onProgress) onProgress(80, 'Audio extraction complete.');
    return new Blob([view], { type: 'audio/wav' });
  }

  writeString(view, offset, string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }
}

window.audioExtractor = new AudioExtractor();
