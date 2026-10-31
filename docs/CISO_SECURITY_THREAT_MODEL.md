# Gana Caption Studio — CISO Threat Model & Defense-in-Depth Specification

## 1. Security Philosophy: Zero-Secret Client & Local-First Isolation
1. **Zero Secret Client Policy**: No third-party API credentials (Gemini, Sarvam, Groq, ElevenLabs) are ever delivered to the browser or stored in client-side storage.
2. **Local-First Data Isolation**: In the initial tier, user video media is kept inside the user's isolated origin in **IndexedDB (`GanaStudioDB`)**. No customer media sits in an unsecured public S3 bucket.
3. **Audio Sandboxing**: Video audio tracks are decoded in-browser via the `AudioContext` sandbox, and only pure PCM 16kHz mono WAV streams are transmitted to the backend proxy for transcription.

## 2. Threat Analysis & Mitigations
* **Path Traversal (OWASP A01)**: Prevented via `pathname.replace(/^(\.\.[\/\\])+/, '')` in `server.js`.
* **API Secret Leakage (OWASP A07)**: Keys are maintained in `.env.local` on the server host and proxied server-side via `POST /api/transcribe`.
* **Memory Exhaustion (DoS)**: In-browser audio downsampling limits network transmission to ~1MB per minute of speech, preventing server memory crashes.
* **Data Privacy**: Ephemeral inference prevents third-party AI training on user video assets.
