# Gana Caption Studio 🎬

**Gana Caption Studio** is a complete, production-oriented video captioning and editing software platform built for Instagram Reels, YouTube Shorts, and regional-language creators.

---

## 🌟 The Four Core Foundations

Unlike mockups or landing pages with fake preloaded videos, Gana Caption Studio is a **fully working software product** built on four verified pillars:

1. **Actual Speech-to-Text Transcription**:
   - **Google Gemini 2.0 Flash** *(100% Free via Google AI Studio)*: Superior phonetic understanding of Telugu, Tenglish, Hindi, Hinglish, Tamil, Malayalam, and English with precise timestamps.
   - **Sarvam AI (`saarika:v2`)**: Specialized for authentic Indian regional accents and dialects.
   - **Groq (Whisper Large v3)**: Ultra-fast open-weights Whisper ASR.
   - **ElevenLabs Scribe**: Word-level timestamps for English and international speech.
   - **SRT / VTT Import**: Instant subtitle import for existing captions.
   - **In-Browser Audio Extraction**: Extracts 16kHz mono WAV streams using Web Audio API before transmission, keeping payloads small and fast.

2. **Actual Caption Editor & Tenglish Transliteration Engine**:
   - **Telugu & Tenglish Mode**: Converts native Telugu script (*తెలుగు లిపి*) into conversational Romanized Tenglish (*"Nuvvu ela unnavu?"*) algorithmically, with immediate editing capability.
   - **15+ High-Engagement Creator Templates**: Karaoke Pop, Hormozi Bold, Neon Cyberpunk, Telugu Heritage Gold, Minimal Frosted Pill, MrBeast Viral, etc.
   - **Canvas Drag & Resize**: Drag captions directly on the video frame, resize fonts via corner handles, adjust stroke, shadow, glow blur, and background bubbles.

3. **Actual Synchronized Timeline**:
   - Interactive playhead, time ruler, duration sync, horizontal zoom (0.5x – 3x), and start/end time trimming handles.
   - The video duration remains true to the original file even if captions end earlier.

4. **Actual Video Export System**:
   - Frame-by-frame HTML5 Canvas rendering + MediaRecorder stream capture.
   - Burns in styled captions and optional watermark ("Gana Studio ✨").
   - Preserves original video audio track via Web Audio Destination node.
   - Downloads a genuine, playable `.webm` / `.mp4` video.

---

## 🚀 Quick Start on Windows

### 1. Launch the Application
In your terminal or PowerShell inside `C:\Users\mogil\.gemini\antigravity\scratch\gana-caption-studio`:
```powershell
node server.js
```
*(Or run `powershell -ExecutionPolicy Bypass -File .\run-server.ps1`)*

Open your browser to: **`http://localhost:3000`**

### 2. Configure Free AI Transcription (Takes 30 Seconds)
1. In the top navigation bar, click **⚙️ Settings**.
2. Get your free API key from **[Google AI Studio](https://aistudio.google.com)**.
3. Paste it under **Google Gemini API Key** and click **Save Settings**.
   *(It is securely saved into `.env.local` on your computer and never exposed to the browser).*

> **Note**: Even with zero API keys configured, you can immediately upload your own videos, import `.srt` files, or write and style captions manually!

---

## 🧪 Testing the Complete Real Workflow

1. Open `http://localhost:3000/`.
2. Click **"Create Captions ✨"** or **"Launch Studio Now ✨"**.
3. Choose any MP4 or WebM video from your computer.
4. Select aspect ratio (**9:16** for Reels/Shorts, **16:9** for YouTube, **1:1** for Square).
5. Choose **Telugu (తెలుగు / Tenglish)** or your preferred language, and click **Start Project 🚀**.
6. Inside the Studio:
   - Press **Space** to play/pause with original audio.
   - Drag captions anywhere on the video frame.
   - Switch between **తెలుగు**, **Tenglish**, and **English** modes in the top toolbar.
   - Change templates from the left sidebar.
   - Scrub and trim captions on the bottom timeline.
7. Click **Export Video ✨**:
   - Toggle the watermark on or off.
   - Watch the frame-by-frame rendering progress.
   - Click **Download Captioned Video** to save the real output video!

---

## 📁 Architecture & File Structure

```
gana-caption-studio/
├── index.html            # Semantic HTML (Landing page, Dashboard, Video Studio, Modals)
├── server.js             # Node.js backend proxy (Gemini, Sarvam, Groq, ElevenLabs, Static files)
├── run-server.ps1        # PowerShell alternative server with .NET HttpListener
├── .env.example          # Environment variables reference template
├── .env.local            # Local secrets (never committed, protected from browser)
├── assets/
│   └── logo.svg          # Brand identity SVG
├── css/
│   ├── main.css          # Design system, variables, typography, reset
│   ├── landing.css       # Landing page sections, showcase cards
│   ├── dashboard.css     # Projects workspace grid, empty states
│   ├── editor.css        # Studio canvas, toolbar, inspector panels
│   └── timeline.css       # Ruler, caption tracks, playhead, trim handles
└── js/
    ├── app.js            # App coordinator, view navigation, modal flows
    ├── db.js             # IndexedDB storage for multi-GB local video blobs
    ├── store.js          # Project state manager with undo/redo history
    ├── audio-extractor.js# In-browser 16kHz mono WAV extraction
    ├── transcription.js  # Provider client (Gemini, Sarvam, Groq, ElevenLabs, SRT)
    ├── transliteration.js# Telugu Unicode to Romanized Tenglish algorithmic engine
    ├── templates.js      # 15+ creator caption template definitions
    ├── editor.js         # Video player sync, direct canvas drag/resize, inspector
    ├── timeline.js       # Playhead scrubber, zoom, clip trim handles
    └── export.js         # MediaRecorder + Canvas rendering & audio burning pipeline
```
