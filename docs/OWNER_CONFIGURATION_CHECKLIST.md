# Gana Captions Studio — Owner Configuration Checklist

This checklist is for the project owner. The application framework, database repositories, storage adapters, FFmpeg pipeline, and web servers are fully implemented and tested.

To bring the platform into live production, complete these remaining four steps at your convenience:

---

## [ ] 1. Add Private AI Provider API Keys
When ready to enable live server-side AI transcription and translation, enter your API keys into your Render Dashboard environment variables:
- `GEMINI_API_KEY`: Obtain from [Google AI Studio](https://aistudio.google.com).
- `SARVAM_API_KEY`: Obtain from [Sarvam AI](https://sarvam.ai) for high-accuracy Telugu ASR.
- `GROQ_API_KEY`: Obtain from [Groq Cloud](https://console.groq.com) for Whisper ASR.
- `ELEVENLABS_API_KEY`: Obtain from [ElevenLabs](https://elevenlabs.io).

*Note: You do not need all four. Any key provided will automatically activate that provider in the server's provider registry.*

---

## [ ] 2. Connect Supabase Database & Auth Credentials
Set these environment variables in Render:
- `DATABASE_URL`: Found in Supabase Dashboard -> Project Settings -> Database -> Connection string (URI).
- `SUPABASE_URL`: `https://bjclzgplwieezifzvhkl.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY`: Found in Supabase Dashboard -> Project Settings -> API.
- `SUPABASE_SERVICE_ROLE_KEY`: Found in Supabase Dashboard -> Project Settings -> API.
- `SUPABASE_JWT_SECRET`: Found in Supabase Dashboard -> Project Settings -> API -> JWT Settings.

Then execute the three migrations listed in `docs/DATABASE_MIGRATION_GUIDE.md` via the Supabase SQL Editor.

---

## [ ] 3. Connect Cloudflare R2 Media Storage
In Cloudflare Dashboard -> R2:
1. Create buckets `gana-media-private` and `gana-exports-private`.
2. Apply the CORS policy from `docs/R2_STORAGE_GUIDE.md`.
3. Generate an API token with Admin read/write permissions.
4. Set the following environment variables in Render:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_ENDPOINT`

---

## [ ] 4. Payment Gateway Integration (When Ready)
When you are ready to accept live payments from creators:
1. Obtain Razorpay credentials from the Razorpay Dashboard:
   - `RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
   - `RAZORPAY_WEBHOOK_SECRET`
2. Set `RAZORPAY_MODE=live` (or keep `test` during staging).
3. Add the webhook endpoint to Razorpay:
   `https://<your-render-app>.onrender.com/api/webhooks/razorpay`
4. The system's existing webhook verifier and entitlement services will immediately start processing real checkout sessions.
