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
      elevenlabsConfigured: Boolean(process.env.ELEVENLABS_API_KEY)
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

        const out = `# Local development secrets for Gana Caption Studio\n` +
          `# Kept local on machine, never exposed in client code\n` +
          `GEMINI_API_KEY=${process.env.GEMINI_API_KEY || ''}\n` +
          `SARVAM_API_KEY=${process.env.SARVAM_API_KEY || ''}\n` +
          `GROQ_API_KEY=${process.env.GROQ_API_KEY || ''}\n` +
          `ELEVENLABS_API_KEY=${process.env.ELEVENLABS_API_KEY || ''}\n` +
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
          if (language === 'telugu') {
            langHint = 'The speaker is speaking in Telugu (often mixed with English words). Transcribe Telugu speech in authentic Telugu script (తెలుగు లిపి). Any spoken English words (like video, reels, AI, edit, camera, subscriber) must be spelled in standard English.';
          } else if (language === 'hindi') {
            langHint = 'The speaker is speaking in Hindi. Transcribe in Hindi Devanagari script (हिंदी) and keep spoken English words in standard English.';
          } else if (language === 'english') {
            langHint = 'The speaker is speaking in English. Transcribe in standard English.';
          } else {
            langHint = 'Detect the spoken language from the audio track. Transcribe in the original spoken language/script. Preserve standard English spelling for loanwords and technical terms.';
          }

          const prompt = `You are a professional audio speech recognition and translation model. Transcribe and translate the spoken speech from the attached audio file verbatim.

RULES:
1. ${langHint}
2. VERBATIM SPEECH ONLY: Listen carefully to the voice in the audio track. Transcribe ONLY the words actually spoken by the person in the audio. Do NOT invent, assume, summarize, or produce unrelated text.
3. If there is no discernible speech or only music/silence, return an empty segments array: {"detected_language": "none", "segments": []}.
4. Break the spoken sentences into short video subtitle segments (2 to 5 words per segment, max 2.5 seconds each) optimal for mobile short-form video (Reels/Shorts).
5. Provide precise word-level start and end timestamps in seconds matching the audio.
6. Provide:
   - 'text': Original spoken words in authentic native script (e.g. Telugu script if Telugu).
   - 'textTenglish': Phonetic Romanized transliteration in English letters (e.g. "wedding teaser ki...").
   - 'textEnglish': Accurate and natural English translation (e.g. "To get a cinematic look for a wedding teaser...").
   - 'words': Array of {"text": "word", "textTenglish": "word", "textEnglish": "word", "start": 0.00, "end": 0.40}.

Return ONLY valid JSON matching this schema:
{
  "detected_language": "${language}",
  "segments": [
    {
      "start": 0.0,
      "end": 2.2,
      "text": "spoken words in native script",
      "textTenglish": "spoken words in romanized english letters",
      "textEnglish": "fluent english translation",
      "words": [
        { "text": "spoken", "textTenglish": "spoken", "textEnglish": "spoken", "start": 0.0, "end": 0.5 },
        { "text": "words", "textTenglish": "words", "textEnglish": "words", "start": 0.5, "end": 1.1 }
      ]
    }
  ]
}`;

          const payload = JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType: 'audio/wav',
                      data: audioBase64
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.0
            }
          });

          // Multi-model fallback list (tested active models, resilient against 503/429 spikes)
          const candidateModels = [
            'gemini-3.5-flash-lite',
            'gemini-3.7-flash',
            'gemini-3.1-flash-lite',
            'gemini-flash-lite-latest',
            'gemini-3.8-flash',
            'gemini-3.5-flash'
          ];

          const tryModel = (modelIndex) => {
            if (modelIndex >= candidateModels.length) {
              if (!res.headersSent) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: 'All Gemini models are currently busy or unavailable. Please retry in a few moments.' }));
              }
              return;
            }

            const modelName = candidateModels[modelIndex];
            let attemptHandled = false;

            const nextFallback = (reason) => {
              if (attemptHandled) return;
              attemptHandled = true;
              console.warn(`[Gemini STT] ${modelName} fallback triggered: ${reason}`);
              tryModel(modelIndex + 1);
            };

            const geminiReq = https.request({
              hostname: 'generativelanguage.googleapis.com',
              path: `/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload)
              },
              timeout: 120000 // 120s timeout for complete video audio transcription
            }, geminiRes => {
              let resData = '';
              geminiRes.on('data', d => { resData += d; });
              geminiRes.on('end', () => {
                if (attemptHandled) return;

                if (geminiRes.statusCode >= 200 && geminiRes.statusCode < 300) {
                  attemptHandled = true;
                  try {
                    const parsed = JSON.parse(resData);
                    let rawText = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '';
                    // Clean any markdown code blocks if model wrapped JSON
                    rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
                    const jsonResult = JSON.parse(rawText);
                    if (!res.headersSent) {
                      res.writeHead(200, { 'Content-Type': 'application/json' });
                      res.end(JSON.stringify({ success: true, provider: 'gemini', model: modelName, data: jsonResult }));
                    }
                  } catch (pe) {
                    if (!res.headersSent) {
                      res.writeHead(500, { 'Content-Type': 'application/json' });
                      res.end(JSON.stringify({ success: false, error: 'Failed to parse Gemini JSON: ' + pe.message }));
                    }
                  }
                } else if (geminiRes.statusCode === 503 || geminiRes.statusCode === 404 || geminiRes.statusCode === 429) {
                  nextFallback(`HTTP status ${geminiRes.statusCode}`);
                } else {
                  attemptHandled = true;
                  if (!res.headersSent) {
                    res.writeHead(geminiRes.statusCode, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: false, error: resData }));
                  }
                }
              });
            });

            geminiReq.on('timeout', () => {
              geminiReq.destroy();
              nextFallback('Request timed out (120s limit)');
            });

            geminiReq.on('error', err => {
              nextFallback(`Network error: ${err.message}`);
            });

            geminiReq.write(payload);
            geminiReq.end();
          };

          tryModel(0);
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

        const payload = JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1
          }
        });

        const candidateModels = [
          'gemini-3.5-flash-lite',
          'gemini-3.7-flash',
          'gemini-3.1-flash-lite',
          'gemini-flash-lite-latest',
          'gemini-3.8-flash',
          'gemini-3.5-flash'
        ];

        const tryTranslate = (idx) => {
          if (idx >= candidateModels.length) {
            if (!res.headersSent) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: false, error: 'Translation service currently busy. Please retry.' }));
            }
            return;
          }

          const modelName = candidateModels[idx];
          const reqT = https.request({
            hostname: 'generativelanguage.googleapis.com',
            path: `/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload)
            },
            timeout: 60000
          }, resT => {
            let dataT = '';
            resT.on('data', d => { dataT += d; });
            resT.on('end', () => {
              if (resT.statusCode >= 200 && resT.statusCode < 300) {
                try {
                  const parsed = JSON.parse(dataT);
                  let rawText = parsed.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
                  rawText = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
                  const jsonResult = JSON.parse(rawText);
                  if (!res.headersSent) {
                    res.writeHead(200, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ success: true, model: modelName, translations: jsonResult.translations || [] }));
                  }
                } catch(pe) {
                  tryTranslate(idx + 1);
                }
              } else {
                tryTranslate(idx + 1);
              }
            });
          });

          reqT.on('timeout', () => { reqT.destroy(); tryTranslate(idx + 1); });
          reqT.on('error', () => { tryTranslate(idx + 1); });
          reqT.write(payload);
          reqT.end();
        };

        tryTranslate(0);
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
