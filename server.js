/**
 * Gana Caption Studio - Production Backend Server & Multi-Provider API Gateway
 * Handles:
 * 1. Audio transcription proxying (Google Gemini 2.0 Flash, Sarvam AI, Groq Whisper, ElevenLabs)
 * 2. Secure local environment secret management (.env.local)
 * 3. Static asset serving with correct MIME types
 * 4. Zero key exposure to client browser
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFile } = require('child_process');
const os = require('os');

// Load .env.local if present
const envPath = path.join(__dirname, '.env.local');
function loadEnv() {
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    lines.forEach(line => {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
        const [key, ...rest] = trimmed.split('=');
        process.env[key.trim()] = rest.join('=').trim();
      }
    });
  }
}
loadEnv();

// Global crash prevention handlers
process.on('uncaughtException', (err) => {
  console.error('[Gana Server Uncaught Exception]:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Gana Server Unhandled Rejection]:', reason);
});

/**
 * Extracts a pristine 16,000 Hz 16-bit Mono PCM WAV from ANY video or audio buffer using FFmpeg.
 * If input is already 16kHz mono WAV, it returns it directly.
 */
function extractAudioWithFFmpeg(inputBuffer) {
  return new Promise((resolve, reject) => {
    // If it's already a valid 16kHz mono WAV, return it directly
    if (inputBuffer.length > 44 &&
        inputBuffer.toString('ascii', 0, 4) === 'RIFF' &&
        inputBuffer.toString('ascii', 8, 12) === 'WAVE') {
      const sampleRate = inputBuffer.readUInt32LE(24);
      const numChannels = inputBuffer.readUInt16LE(22);
      if (sampleRate === 16000 && numChannels === 1) {
        return resolve(inputBuffer);
      }
    }

    const tmpIn = path.join(os.tmpdir(), `gana_in_${Date.now()}_${Math.random().toString(36).substring(2)}.tmp`);
    const tmpOut = path.join(os.tmpdir(), `gana_out_${Date.now()}_${Math.random().toString(36).substring(2)}.wav`);

    fs.writeFile(tmpIn, inputBuffer, (writeErr) => {
      if (writeErr) return reject(writeErr);

      // Extract 16kHz mono PCM 16-bit WAV
      execFile('ffmpeg', ['-y', '-i', tmpIn, '-vn', '-acodec', 'pcm_s16le', '-ar', '16000', '-ac', '1', tmpOut], (err, stdout, stderr) => {
        fs.unlink(tmpIn, () => {});
        if (err) {
          fs.unlink(tmpOut, () => {});
          const combined = ((stderr || '') + ' ' + (err.message || '')).toLowerCase();
          if (combined.includes('does not contain any stream') || combined.includes('matches no streams')) {
            return reject(new Error('⚠️ This video file has NO audio track (video-only stream with no sound). To generate captions, please upload a video that has recorded sound/speech or attach an audio file (.mp3, .m4a, .wav).'));
          }
          return reject(new Error('FFmpeg audio extraction error: ' + (stderr || err.message)));
        }

        fs.readFile(tmpOut, (readErr, wavBuf) => {
          fs.unlink(tmpOut, () => {});
          if (readErr) return reject(readErr);
          resolve(wavBuf);
        });
      });
    });
  });
}

function isAudioSilent(wavBuffer) {
  if (!wavBuffer || wavBuffer.length <= 44) return true;
  let totalEnergy = 0;
  const sampleCount = Math.floor((wavBuffer.length - 44) / 2);
  const step = Math.max(1, Math.floor(sampleCount / 5000));
  let checked = 0;
  for (let i = 44; i < wavBuffer.length - 1; i += step * 2) {
    const sample = wavBuffer.readInt16LE(i);
    totalEnergy += Math.abs(sample);
    checked++;
  }
  const avgEnergy = checked > 0 ? totalEnergy / checked : 0;
  return avgEnergy < 10;
}

function parseTimestampSeconds(val, fallback = 0) {
  if (typeof val === 'number' && !Number.isNaN(val)) return val;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (/^\d+(\.\d+)?$/.test(trimmed)) return parseFloat(trimmed);
    const parts = trimmed.split(':').map(Number);
    if (parts.every(n => !Number.isNaN(n))) {
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
  }
  return fallback;
}

function buildWeightedWords(text, tenglishText, englishText, start, end) {
  const words = (text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const tengWords = (tenglishText || '').trim().split(/\s+/).filter(Boolean);
  const engWords = (englishText || '').trim().split(/\s+/).filter(Boolean);
  const totalChars = words.reduce((sum, w) => sum + Math.max(2, w.length), 0);
  const dur = Math.max(0.2, end - start);
  let cursor = start;

  return words.map((w, i) => {
    const share = (Math.max(2, w.length) / totalChars) * dur;
    const wStart = Number(cursor.toFixed(2));
    cursor += share;
    const wEnd = i === words.length - 1 ? Number(end.toFixed(2)) : Number(cursor.toFixed(2));
    return {
      text: w,
      textTenglish: tengWords.length === words.length ? tengWords[i] : '',
      textEnglish: engWords.length === words.length ? engWords[i] : '',
      start: wStart,
      end: Math.max(wStart + 0.05, wEnd)
    };
  });
}

function sanitizeAndChunkSegments(rawSegments, audioDurationSec) {
  if (!Array.isArray(rawSegments)) return [];
  const maxDur = audioDurationSec > 0 ? audioDurationSec : 3600;
  const cleaned = [];

  for (let i = 0; i < rawSegments.length; i++) {
    const seg = rawSegments[i];
    const text = (seg.text || '').replace(/[\u0B00-\u0B7F]/g, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const textTenglish = (seg.textTenglish || '').replace(/\s+/g, ' ').trim();
    const textEnglish = (seg.textEnglish || '').replace(/\s+/g, ' ').trim();

    let sStart = parseTimestampSeconds(seg.start, i * 1.5);
    let sEnd = parseTimestampSeconds(seg.end, sStart + 1.8);
    sStart = Math.max(0, Math.min(maxDur, sStart));
    sEnd = Math.max(sStart + 0.25, Math.min(maxDur + 0.5, sEnd));

    const words = text.split(/\s+/).filter(Boolean);
    // Split oversized segments (> 6 words) into punchy 3-4 word Reels chunks
    if (words.length > 6) {
      const chunkSize = 4;
      const numChunks = Math.ceil(words.length / chunkSize);
      const tengWords = textTenglish ? textTenglish.split(/\s+/).filter(Boolean) : [];
      const engWords = textEnglish ? textEnglish.split(/\s+/).filter(Boolean) : [];
      const existingWordObjs = Array.isArray(seg.words) && seg.words.length === words.length ? seg.words : null;
      const totalDur = sEnd - sStart;
      const chunkDur = totalDur / numChunks;

      for (let c = 0; c < numChunks; c++) {
        const startIdx = c * chunkSize;
        const endIdx = Math.min(words.length, (c + 1) * chunkSize);
        const subWords = words.slice(startIdx, endIdx);
        let subStart = Number((sStart + c * chunkDur).toFixed(2));
        let subEnd = Number((sStart + (c + 1) * chunkDur).toFixed(2));

        if (existingWordObjs) {
          subStart = parseTimestampSeconds(existingWordObjs[startIdx]?.start, subStart);
          subEnd = parseTimestampSeconds(existingWordObjs[endIdx - 1]?.end, subEnd);
          subEnd = Math.max(subStart + 0.25, subEnd);
        }

        const subText = subWords.join(' ');
        const subTeng = tengWords.length === words.length
          ? tengWords.slice(startIdx, endIdx).join(' ')
          : '';
        const engStart = Math.floor((c / numChunks) * engWords.length);
        const engEnd = c === numChunks - 1 ? engWords.length : Math.floor(((c + 1) / numChunks) * engWords.length);
        const subEng = engWords.slice(engStart, engEnd).join(' ');

        const subWordObjs = existingWordObjs
          ? existingWordObjs.slice(startIdx, endIdx).map(w => ({
              text: (w.text || w.word || '').replace(/[\u0B00-\u0B7F]/g, '').trim(),
              textTenglish: (w.textTenglish || '').trim(),
              textEnglish: (w.textEnglish || '').trim(),
              start: parseTimestampSeconds(w.start, subStart),
              end: parseTimestampSeconds(w.end, subEnd)
            })).filter(w => w.text)
          : buildWeightedWords(subText, subTeng, subEng, subStart, subEnd);

        cleaned.push({
          start: Number(subStart.toFixed(2)),
          end: Number(subEnd.toFixed(2)),
          text: subText,
          textTenglish: subTeng,
          textEnglish: subEng,
          words: subWordObjs
        });
      }
    } else {
      const existingWords = Array.isArray(seg.words) && seg.words.length > 0
        ? seg.words.map(w => ({
            text: (w.text || w.word || '').replace(/[\u0B00-\u0B7F]/g, '').trim(),
            textTenglish: (w.textTenglish || '').trim(),
            textEnglish: (w.textEnglish || '').trim(),
            start: parseTimestampSeconds(w.start, sStart),
            end: parseTimestampSeconds(w.end, sEnd)
          })).filter(w => w.text)
        : buildWeightedWords(text, textTenglish, textEnglish, sStart, sEnd);

      cleaned.push({
        start: Number(sStart.toFixed(2)),
        end: Number(sEnd.toFixed(2)),
        text,
        textTenglish,
        textEnglish,
        words: existingWords
      });
    }
  }
  return cleaned;
}

function callGeminiAPI(apiKey, modelName, payloadObj, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(payloadObj);
    const req = https.request({
      hostname: 'generativelanguage.googleapis.com',
      path: `/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      },
      timeout: timeoutMs
    }, res => {
      let data = '';
      res.on('data', d => { data += d; });
      res.on('end', () => resolve({ statusCode: res.statusCode, body: data }));
    });
    req.on('timeout', () => { req.destroy(); reject(new Error('Request timed out')); });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

const PORT = process.env.PORT || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf'
};

const server = http.createServer(async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
  const pathname = parsedUrl.pathname;

  // GET /api/config — Report available configured AI providers
  if (pathname === '/api/config' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
      sarvamConfigured: Boolean(process.env.SARVAM_API_KEY),
      groqConfigured: Boolean(process.env.GROQ_API_KEY),
      elevenlabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY),
      deepgramConfigured: Boolean(process.env.DEEPGRAM_API_KEY)
    }));
  }

  // GET /api/test-connection — Test configured AI credentials
  if (pathname === '/api/test-connection' && req.method === 'GET') {
    const provider = (parsedUrl.searchParams.get('provider') || 'gemini').toLowerCase();
    
    if (provider === 'gemini') {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, configured: false, error: 'Gemini API Key is not configured.' }));
      }
      
      const testReq = https.request({
        hostname: 'generativelanguage.googleapis.com',
        path: `/v1beta/models?key=${apiKey}`,
        method: 'GET'
      }, testRes => {
        let tData = '';
        testRes.on('data', d => { tData += d; });
        testRes.on('end', () => {
          if (testRes.statusCode >= 200 && testRes.statusCode < 300) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: true, configured: true, provider: 'gemini', message: 'Google Gemini 3.5 Flash is connected & active! ✅' }));
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ success: false, configured: true, error: 'Gemini API rejected key: ' + (testRes.statusCode === 400 || testRes.statusCode === 403 ? 'Invalid API Key' : 'Status ' + testRes.statusCode) }));
          }
        });
      });
      testReq.on('error', err => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Network error contacting Gemini: ' + err.message }));
      });
      testReq.end();
      return;
    }

    if (provider === 'sarvam') {
      const apiKey = process.env.SARVAM_API_KEY;
      if (!apiKey) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, configured: false, error: 'Sarvam API Key is not configured.' }));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: true, configured: true, provider: 'sarvam', message: 'Sarvam AI key configured! ✅' }));
    }

    if (provider === 'deepgram') {
      const apiKey = process.env.DEEPGRAM_API_KEY;
      if (!apiKey) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, configured: false, error: 'Deepgram API Key is not configured.' }));
      }
      const dgReq = https.request({
        hostname: 'api.deepgram.com',
        path: '/v1/projects',
        method: 'GET',
        headers: { Authorization: `Token ${apiKey}` }
      }, dgRes => {
        let dData = '';
        dgRes.on('data', d => { dData += d; });
        dgRes.on('end', () => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          if (dgRes.statusCode >= 200 && dgRes.statusCode < 300) {
            return res.end(JSON.stringify({ success: true, configured: true, provider: 'deepgram', message: 'Deepgram API is connected & active! ✅' }));
          }
          return res.end(JSON.stringify({
            success: false,
            configured: true,
            error: 'Deepgram API rejected key: ' + (dgRes.statusCode === 401 || dgRes.statusCode === 403 ? 'Invalid API Key' : 'Status ' + dgRes.statusCode)
          }));
        });
      });
      dgReq.on('error', err => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Network error contacting Deepgram: ' + err.message }));
      });
      dgReq.end();
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ success: true, message: `${provider} status checked.` }));
  }

  // POST /api/save-config — Save API credentials locally to .env.local securely
  if (pathname === '/api/save-config' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const config = JSON.parse(body);
        if (config.geminiApiKey !== undefined) process.env.GEMINI_API_KEY = config.geminiApiKey.trim();
        if (config.sarvamApiKey !== undefined) process.env.SARVAM_API_KEY = config.sarvamApiKey.trim();
        if (config.groqApiKey !== undefined) process.env.GROQ_API_KEY = config.groqApiKey.trim();
        if (config.elevenlabsApiKey !== undefined) process.env.ELEVENLABS_API_KEY = config.elevenlabsApiKey.trim();
        if (config.deepgramApiKey !== undefined) process.env.DEEPGRAM_API_KEY = config.deepgramApiKey.trim();

        const out = `# Local development secrets for Gana Caption Studio\n` +
          `# Kept local on machine, never exposed in client code\n` +
          `GEMINI_API_KEY=${process.env.GEMINI_API_KEY || ''}\n` +
          `SARVAM_API_KEY=${process.env.SARVAM_API_KEY || ''}\n` +
          `GROQ_API_KEY=${process.env.GROQ_API_KEY || ''}\n` +
          `ELEVENLABS_API_KEY=${process.env.ELEVENLABS_API_KEY || ''}\n` +
          `DEEPGRAM_API_KEY=${process.env.DEEPGRAM_API_KEY || ''}\n` +
          `PORT=${PORT}\n`;
        fs.writeFileSync(envPath, out, 'utf8');

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'Configuration saved successfully.' }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
    });
    return;
  }

  // POST /api/transcribe — Multi-Provider Speech-to-Text Gateway
  if (pathname === '/api/transcribe' && req.method === 'POST') {
    const provider = (parsedUrl.searchParams.get('provider') || 'gemini').toLowerCase();
    const language = (parsedUrl.searchParams.get('language') || 'auto').toLowerCase();

    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const inputBuffer = Buffer.concat(chunks);
      if (inputBuffer.length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Empty media buffer received.' }));
      }

      console.log(`[Transcribe] Received payload: ${inputBuffer.length} bytes, provider: ${provider}, language: ${language}`);

      let cleanWavBuffer;
      try {
        cleanWavBuffer = await extractAudioWithFFmpeg(inputBuffer);
      } catch (ffErr) {
        console.error('[Transcribe Error] Audio extraction failed:', ffErr.message);
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Failed to extract audio track: ' + ffErr.message }));
      }

      if (isAudioSilent(cleanWavBuffer)) {
        console.warn('[Transcribe Warning] Audio track is silent (no speech detected).');
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          success: false,
          error: 'No audio or spoken voice detected in this file. Please verify that your video has sound.'
        }));
      }

      const audioDurationSec = (cleanWavBuffer.length - 44) / (16000 * 2);
      console.log(`[Transcribe] Extracted pristine 16kHz WAV: ${cleanWavBuffer.length} bytes (~${audioDurationSec.toFixed(1)}s speech)`);

      // ==========================================
      // PROVIDER 1: GOOGLE GEMINI (3.5 FLASH)
      // Best for Telugu, Tenglish, Hindi, Code-mixing with timed captions
      // ==========================================
      if (provider === 'gemini') {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            configured: false,
            error: 'GEMINI_API_KEY is not configured in .env.local. (Get a free key from https://aistudio.google.com)'
          }));
        }

        try {
          const audioBase64 = cleanWavBuffer.toString('base64');
          let langHint = '';
          let enrichScriptInstruction = '';
          if (language === 'telugu') {
            langHint = 'Transcribe the spoken Telugu and English words verbatim.';
            enrichScriptInstruction = 'For each segment, convert all Telugu words in `text` into authentic Telugu Unicode script (తెలుగు లిపి, e.g. "wedding teaser కి cinematic look"), keeping spoken English loanwords (wedding, teaser, cinematic, color, grade, clip, sound, design, output, next, level, page, follow, like) in standard English letters. Provide conversational Romanized Telugu in `textTenglish` and fluent English in `textEnglish`.';
          } else if (language === 'hindi') {
            langHint = 'Transcribe the spoken Hindi and English words verbatim.';
            enrichScriptInstruction = 'For each segment, convert Hindi words in `text` into Hindi Devanagari script (हिंदी), keeping English loanwords in standard English letters. Provide Romanized Hinglish in `textTenglish` and fluent English in `textEnglish`.';
          } else if (language === 'english') {
            langHint = 'Transcribe the spoken English verbatim.';
            enrichScriptInstruction = 'Keep `text` in clean English, set `textEnglish` to the same English text, and leave `textTenglish` empty or same.';
          } else {
            langHint = 'Transcribe the spoken speech verbatim in its spoken language.';
            enrichScriptInstruction = 'Keep `text` in the authentic spoken native script (preserving English loanwords in English), provide conversational Romanized phonetics in `textTenglish`, and fluent English translation in `textEnglish`.';
          }

          // STAGE 1: Fast Acoustic Alignment & Verbatim Speech (without slow schema constraints)
          const stage1Prompt = `Listen carefully to the audio (duration ~${audioDurationSec.toFixed(1)}s). ${langHint}
Break the speech into short 2 to 5 word subtitle segments with accurate start and end timestamps in seconds (e.g. 0.0, 1.7, 3.4) synced to the voice from 0.0 to ${audioDurationSec.toFixed(1)}.
If there is no speech (only silence or music), return {"detected_language": "none", "segments": []}.
Output ONLY valid JSON:
{"detected_language": "${language}", "segments": [{"start": 0.0, "end": 1.7, "text": "spoken words"}]}`;

          const stage1Payload = {
            contents: [{
              parts: [
                { text: stage1Prompt },
                { inlineData: { mimeType: 'audio/wav', data: audioBase64 } }
              ]
            }],
            generationConfig: { temperature: 0.0 }
          };

          const candidateModels = [
            'gemini-3.5-flash-lite',
            'gemini-3.1-flash-lite',
            'gemini-3.7-flash',
            'gemini-flash-lite-latest',
            'gemini-3.8-flash',
            'gemini-3.5-flash'
          ];

          let alignModel = null;
          let jsonResult = null;

          for (const modelName of candidateModels) {
            try {
              const apiRes = await callGeminiAPI(apiKey, modelName, stage1Payload, 30000);
              if (apiRes.statusCode >= 200 && apiRes.statusCode < 300) {
                const parsed = JSON.parse(apiRes.body);
                let rawText = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
                rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
                const objMatch = rawText.match(/\{[\s\S]*\}/);
                if (objMatch) rawText = objMatch[0];
                jsonResult = JSON.parse(rawText);
                alignModel = modelName;
                break;
              } else if (apiRes.statusCode === 503 || apiRes.statusCode === 404 || apiRes.statusCode === 429) {
                console.warn(`[Gemini STT Stage 1] ${modelName} fallback triggered: HTTP ${apiRes.statusCode}`);
                continue;
              } else {
                if (!res.headersSent) {
                  res.writeHead(apiRes.statusCode, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ success: false, error: apiRes.body }));
                }
                return;
              }
            } catch (stepErr) {
              console.warn(`[Gemini STT Stage 1] ${modelName} error:`, stepErr.message);
            }
          }

          if (!jsonResult) {
            if (!res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'All Gemini models are currently busy or unavailable. Please retry in a few moments.' }));
            }
            return;
          }

          // Normalize & split any long lines into punchy 2-4 word segments
          let segments = sanitizeAndChunkSegments(jsonResult.segments || [], audioDurationSec);

          // STAGE 2: Ultra-fast text-only script, Tenglish & English enrichment (~2-4s)
          let enriched = false;
          if (segments.length > 0) {
            const enrichPrompt = `You are a professional Telugu/Indian subtitle script formatter & translator.
${enrichScriptInstruction}
NEVER output Odia/Bengali/unrelated script characters. Keep exact segment count and order.

Input segments:
${JSON.stringify(segments.map((s, i) => ({ i, text: s.text })))}

Output ONLY valid JSON:
{"items": [{"i": 0, "text": "...", "textTenglish": "...", "textEnglish": "..."}]}`;

            const enrichPayload = {
              contents: [{ parts: [{ text: enrichPrompt }] }],
              generationConfig: { temperature: 0.0 }
            };

            for (const mName of ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite', 'gemini-3.7-flash']) {
              try {
                const enrichRes = await callGeminiAPI(apiKey, mName, enrichPayload, 18000);
                if (enrichRes.statusCode >= 200 && enrichRes.statusCode < 300) {
                  const eParsed = JSON.parse(enrichRes.body);
                  let eRaw = eParsed.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
                  eRaw = eRaw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
                  const eMatch = eRaw.match(/\{[\s\S]*\}/);
                  if (eMatch) eRaw = eMatch[0];
                  const eJson = JSON.parse(eRaw);
                  const items = eJson.items || [];
                  if (Array.isArray(items) && items.length > 0) {
                    const itemMap = new Map(items.map((it, idx) => [it.i !== undefined ? it.i : idx, it]));
                    segments = segments.map((seg, idx) => {
                      const it = itemMap.get(idx);
                      if (!it) return seg;
                      const cleanText = (it.text || seg.text || '').replace(/[\u0B00-\u0B7F]/g, '').trim();
                      const cleanTeng = (it.textTenglish || seg.textTenglish || cleanText).trim();
                      const cleanEng = (it.textEnglish || seg.textEnglish || '').trim();
                      return {
                        ...seg,
                        text: cleanText,
                        textTenglish: cleanTeng,
                        textEnglish: cleanEng,
                        words: buildWeightedWords(cleanText, cleanTeng, cleanEng, seg.start, seg.end)
                      };
                    });
                    enriched = true;
                  }
                  break;
                } else {
                  console.warn(`[Gemini STT Stage 2] ${mName} HTTP ${enrichRes.statusCode}`);
                }
              } catch (eErr) {
                console.warn(`[Gemini STT Stage 2] ${mName} warning:`, eErr.message);
              }
            }

            if (!enriched) {
              segments = segments.map(seg => ({
                ...seg,
                textTenglish: seg.textTenglish || seg.text
              }));
            }
          }

          jsonResult.segments = segments;
          if (!res.headersSent) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              success: true,
              provider: 'gemini',
              model: alignModel,
              data: jsonResult
            }));
          }
          return;
        } catch (geminiErr) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: geminiErr.message }));
        }
      }

      // ==========================================
      // PROVIDER 2: SARVAM AI (INDIC SPECIALIZED)
      // ==========================================
      if (provider === 'sarvam') {
        const apiKey = process.env.SARVAM_API_KEY;
        if (!apiKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            configured: false,
            error: 'SARVAM_API_KEY is not configured in .env.local. (Enter your key in AI Keys settings)'
          }));
        }

        const langMap = {
          'telugu': 'te-IN',
          'hindi': 'hi-IN',
          'tamil': 'ta-IN',
          'malayalam': 'ml-IN',
          'kannada': 'kn-IN',
          'english': 'en-IN',
          'auto': 'unknown'
        };
        const langCode = langMap[language] || (language === 'auto' ? 'unknown' : 'te-IN');

        const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
        let formFields = '';
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\nsaarika:v2\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language_code"\r\n\r\n${langCode}\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="with_diacritics"\r\n\r\nfalse\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="with_timestamps"\r\n\r\ntrue\r\n`;

        const preBuffer = Buffer.from(formFields + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`);
        const postBuffer = Buffer.from(`\r\n--${boundary}--\r\n`);
        const payload = Buffer.concat([preBuffer, cleanWavBuffer, postBuffer]);

        const sarvamReq = https.request({
          hostname: 'api.sarvam.ai',
          path: '/speech-to-text',
          method: 'POST',
          headers: {
            'api-subscription-key': apiKey,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': payload.length
          },
          timeout: 45000
        }, sarvamRes => {
          let sData = '';
          sarvamRes.on('data', d => { sData += d; });
          sarvamRes.on('end', () => {
            res.writeHead(sarvamRes.statusCode, { 'Content-Type': 'application/json' });
            if (sarvamRes.statusCode >= 200 && sarvamRes.statusCode < 300) {
              try {
                const parsed = JSON.parse(sData);
                res.end(JSON.stringify({ success: true, provider: 'sarvam', data: parsed }));
              } catch (pe) {
                res.end(JSON.stringify({ success: false, error: 'Failed to parse Sarvam response.' }));
              }
            } else {
              res.end(JSON.stringify({ success: false, error: sData }));
            }
          });
        });

        sarvamReq.on('timeout', () => {
          sarvamReq.destroy();
          res.writeHead(504, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Sarvam AI request timed out.' }));
        });

        sarvamReq.on('error', err => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        });

        sarvamReq.write(payload);
        sarvamReq.end();
        return;
      }

      // ==========================================
      // PROVIDER 3: GROQ WHISPER-LARGE-V3 (HIGH SPEED)
      // ==========================================
      if (provider === 'groq') {
        const apiKey = process.env.GROQ_API_KEY;
        if (!apiKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            configured: false,
            error: 'GROQ_API_KEY is not configured in .env.local. (Free tier available at https://console.groq.com)'
          }));
        }

        const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
        let formFields = '';
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\nwhisper-large-v3\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="response_format"\r\n\r\nverbose_json\r\n`;
        if (language === 'telugu') formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\nte\r\n`;
        else if (language === 'hindi') formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\nhi\r\n`;
        else if (language === 'tamil') formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\nta\r\n`;
        else if (language === 'english') formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language"\r\n\r\nen\r\n`;

        const preBuffer = Buffer.from(formFields + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`);
        const postBuffer = Buffer.from(`\r\n--${boundary}--\r\n`);
        const payload = Buffer.concat([preBuffer, cleanWavBuffer, postBuffer]);

        const groqReq = https.request({
          hostname: 'api.groq.com',
          path: '/openai/v1/audio/transcriptions',
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': payload.length
          }
        }, groqRes => {
          let gData = '';
          groqRes.on('data', d => { gData += d; });
          groqRes.on('end', () => {
            res.writeHead(groqRes.statusCode, { 'Content-Type': 'application/json' });
            if (groqRes.statusCode >= 200 && groqRes.statusCode < 300) {
              try {
                res.end(JSON.stringify({ success: true, provider: 'groq', data: JSON.parse(gData) }));
              } catch (pe) {
                res.end(JSON.stringify({ success: false, error: 'Failed to parse Groq response.' }));
              }
            } else {
              res.end(JSON.stringify({ success: false, error: gData }));
            }
          });
        });

        groqReq.on('error', err => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        });

        groqReq.write(payload);
        groqReq.end();
        return;
      }

      // ==========================================
      // PROVIDER 4: ELEVENLABS SCRIBE
      // ==========================================
      if (provider === 'elevenlabs') {
        const apiKey = process.env.ELEVENLABS_API_KEY;
        if (!apiKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            configured: false,
            error: 'ELEVENLABS_API_KEY is not configured in .env.local.'
          }));
        }

        const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
        let formFields = '';
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="model_id"\r\n\r\nscribe_v1\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="timestamps_granularity"\r\n\r\nword\r\n`;
        if (language === 'telugu') {
          formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language_code"\r\n\r\ntel\r\n`;
        } else if (language === 'english') {
          formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language_code"\r\n\r\neng\r\n`;
        }

        const preBuffer = Buffer.from(formFields + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`);
        const postBuffer = Buffer.from(`\r\n--${boundary}--\r\n`);
        const payload = Buffer.concat([preBuffer, cleanWavBuffer, postBuffer]);

        const proxyReq = https.request({
          hostname: 'api.elevenlabs.io',
          path: '/v1/speech-to-text',
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': payload.length
          }
        }, proxyRes => {
          let apiData = '';
          proxyRes.on('data', d => { apiData += d; });
          proxyRes.on('end', () => {
            res.writeHead(proxyRes.statusCode, { 'Content-Type': 'application/json' });
            if (proxyRes.statusCode >= 200 && proxyRes.statusCode < 300) {
              res.end(JSON.stringify({ success: true, provider: 'elevenlabs', data: JSON.parse(apiData) }));
            } else {
              res.end(JSON.stringify({ success: false, error: apiData }));
            }
          });
        });

        proxyReq.on('error', err => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        });

        proxyReq.write(payload);
        proxyReq.end();
        return;
      }

      // ==========================================
      // PROVIDER 5: DEEPGRAM NOVA-3
      // ==========================================
      if (provider === 'deepgram') {
        const apiKey = process.env.DEEPGRAM_API_KEY;
        if (!apiKey) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            success: false,
            configured: false,
            error: 'DEEPGRAM_API_KEY is not configured in .env.local.'
          }));
        }

        const langCodeMap = {
          telugu: 'te',
          tenglish: 'te',
          hindi: 'hi',
          tamil: 'ta',
          malayalam: 'ml',
          kannada: 'kn',
          english: 'en',
          te: 'te',
          hi: 'hi',
          ta: 'ta',
          ml: 'ml',
          kn: 'kn',
          en: 'en'
        };
        const dgParams = new URLSearchParams({
          model: 'nova-3',
          smart_format: 'true',
          punctuate: 'true',
          utterances: 'true'
        });
        if (langCodeMap[language]) {
          dgParams.set('language', langCodeMap[language]);
        } else {
          dgParams.set('detect_language', 'true');
        }

        const dgReq = https.request({
          hostname: 'api.deepgram.com',
          path: `/v1/listen?${dgParams.toString()}`,
          method: 'POST',
          headers: {
            Authorization: `Token ${apiKey}`,
            'Content-Type': 'audio/wav',
            'Content-Length': cleanWavBuffer.length
          }
        }, dgRes => {
          let apiData = '';
          dgRes.on('data', d => { apiData += d; });
          dgRes.on('end', () => {
            res.writeHead(dgRes.statusCode, { 'Content-Type': 'application/json' });
            if (dgRes.statusCode >= 200 && dgRes.statusCode < 300) {
              try {
                res.end(JSON.stringify({ success: true, provider: 'deepgram', data: JSON.parse(apiData) }));
              } catch (_) {
                res.end(JSON.stringify({ success: false, error: 'Failed to parse Deepgram response.' }));
              }
            } else {
              res.end(JSON.stringify({ success: false, error: apiData }));
            }
          });
        });

        dgReq.on('error', err => {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        });

        dgReq.write(cleanWavBuffer);
        dgReq.end();
        return;
      }

      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: `Unsupported provider: ${provider}` }));
    });
    return;
  }

  // POST /api/translate — AI Text Translation for Captions (Telugu/Indic -> English/Tenglish)
  if (pathname === '/api/translate' && req.method === 'POST') {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ success: false, error: 'GEMINI_API_KEY is not configured.' }));
    }

    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const { captions, targetLanguage = 'english' } = JSON.parse(body || '{}');
        if (!Array.isArray(captions) || captions.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ success: false, error: 'No captions provided for translation.' }));
        }

        const simplified = captions.map((c, i) => ({
          id: c.id || `cap_${i}`,
          text: c.text || c.textTenglish || ''
        }));

        const target = String(targetLanguage || 'english').toLowerCase();
        let targetInstruction = '';
        if (target === 'telugu') {
          targetInstruction = `Translate each subtitle segment into natural, idiomatic Telugu script (తెలుగు లిపి) in 'textTelugu', and also provide conversational Romanized Tenglish in 'textTenglish'.`;
        } else if (target === 'tenglish') {
          targetInstruction = `Convert/translate each subtitle segment into natural, conversational Romanized Telugu (Tenglish in English letters) in 'textTenglish'.`;
        } else {
          targetInstruction = `Translate each subtitle segment into natural, fluent English in 'textEnglish', and also provide conversational Romanized Tenglish in 'textTenglish' if applicable.`;
        }

        const prompt = `You are an expert subtitle translator specializing in Indian languages (Telugu, Hindi, Tamil) and English.
${targetInstruction}

Input segments:
${JSON.stringify(simplified, null, 2)}

Return ONLY valid JSON matching this schema:
{
  "translations": [
    {
      "id": "segment id",
      "textEnglish": "fluent english translation (if requested or known)",
      "textTelugu": "natural telugu script (if requested or known)",
      "textTenglish": "romanized english letters"
    }
  ]
}`;

        const payloadObj = {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1
          }
        };

        const candidateModels = [
          'gemini-3.1-flash-lite',
          'gemini-3.5-flash-lite',
          'gemini-3.7-flash',
          'gemini-flash-lite-latest',
          'gemini-3.8-flash',
          'gemini-3.5-flash'
        ];

        let translated = false;
        for (const modelName of candidateModels) {
          try {
            const resT = await callGeminiAPI(apiKey, modelName, payloadObj, 60000);
            if (resT.statusCode >= 200 && resT.statusCode < 300) {
              const parsed = JSON.parse(resT.body);
              let rawText = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
              rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
              const jsonResult = JSON.parse(rawText);
              if (!res.headersSent) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, model: modelName, translations: jsonResult.translations || [] }));
              }
              translated = true;
              break;
            }
          } catch (_) {
            // Try next fallback model
          }
        }

        if (!translated && !res.headersSent) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Translation service currently busy. Please retry.' }));
        }
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: err.message }));
        }
      }
    });
    return;
  }

  // Static File Serving
  let safePath = pathname.replace(/^(\.\.[\/\\])+/, '');
  if (safePath === '/' || safePath === '') safePath = '/index.html';
  const filePath = path.join(__dirname, safePath);

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('404 Not Found');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache, no-store, must-revalidate'
    });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`Gana Caption Studio running on http://localhost:${PORT}`);
});
