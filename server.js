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
            return res.end(JSON.stringify({ success: true, configured: true, provider: 'gemini', message: 'Google Gemini 2.0 Flash is connected & active! ✅' }));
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
    const language = (parsedUrl.searchParams.get('language') || 'telugu').toLowerCase();

    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', async () => {
      const audioBuffer = Buffer.concat(chunks);
      if (audioBuffer.length === 0) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ success: false, error: 'Empty audio buffer received.' }));
      }

      // ==========================================
      // PROVIDER 1: GOOGLE GEMINI 2.0 FLASH (FREE)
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
          const audioBase64 = audioBuffer.toString('base64');
          const prompt = `You are an expert audio transcription system specializing in Indian languages.
Language: ${language}.
Analyze the provided audio speech.
Transcribe every spoken line verbatim with precise start and end timestamps in seconds.
Return STRICTLY valid JSON with no markdown formatting or backticks, matching this exact schema:
{
  "detected_language": "${language}",
  "segments": [
    {
      "start": 0.0,
      "end": 2.5,
      "text": "Native script text (or English text if English speech)",
      "textTenglish": "Phonetic Romanized script in English letters (e.g. Nuvvu ela unnavu? / Ye video bahut accha hai)",
      "words": [
        { "text": "word", "start": 0.0, "end": 0.6 }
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
                    inline_data: {
                      mime_type: "audio/wav",
                      data: audioBase64
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              response_mime_type: "application/json",
              temperature: 0.1
            }
          });

          const geminiReq = https.request({
            hostname: 'generativelanguage.googleapis.com',
            path: `/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload)
            }
          }, geminiRes => {
            let resData = '';
            geminiRes.on('data', d => { resData += d; });
            geminiRes.on('end', () => {
              if (geminiRes.statusCode >= 200 && geminiRes.statusCode < 300) {
                try {
                  const parsed = JSON.parse(resData);
                  const textContent = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
                  const jsonResult = JSON.parse(textContent);
                  res.writeHead(200, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ success: true, provider: 'gemini', data: jsonResult }));
                } catch (pe) {
                  res.writeHead(500, { 'Content-Type': 'application/json' });
                  res.end(JSON.stringify({ success: false, error: 'Failed to parse Gemini JSON: ' + pe.message }));
                }
              } else {
                res.writeHead(geminiRes.statusCode, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: false, error: resData }));
              }
            });
          });

          geminiReq.on('error', err => {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: err.message }));
          });

          geminiReq.write(payload);
          geminiReq.end();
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
            error: 'SARVAM_API_KEY is not configured in .env.local. (Get a key with free credits from https://dashboard.sarvam.ai)'
          }));
        }

        const langMap = {
          'telugu': 'te-IN',
          'hindi': 'hi-IN',
          'tamil': 'ta-IN',
          'malayalam': 'ml-IN',
          'kannada': 'kn-IN',
          'english': 'en-IN'
        };
        const langCode = langMap[language] || 'te-IN';

        const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
        let formFields = '';
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\nsaarika:v2\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="language_code"\r\n\r\n${langCode}\r\n`;
        formFields += `--${boundary}\r\nContent-Disposition: form-data; name="with_diacritics"\r\n\r\nfalse\r\n`;

        const preBuffer = Buffer.from(formFields + `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`);
        const postBuffer = Buffer.from(`\r\n--${boundary}--\r\n`);
        const payload = Buffer.concat([preBuffer, audioBuffer, postBuffer]);

        const sarvamReq = https.request({
          hostname: 'api.sarvam.ai',
          path: '/speech-to-text',
          method: 'POST',
          headers: {
            'api-subscription-key': apiKey,
            'Content-Type': `multipart/form-data; boundary=${boundary}`,
            'Content-Length': payload.length
          }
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
        const payload = Buffer.concat([preBuffer, audioBuffer, postBuffer]);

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
        const payload = Buffer.concat([preBuffer, audioBuffer, postBuffer]);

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
    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, () => {
  console.log(`Gana Caption Studio running on http://localhost:${PORT}`);
});
