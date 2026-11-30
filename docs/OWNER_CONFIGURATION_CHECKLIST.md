# Gana Captions Studio — Owner Configuration Checklist

This checklist is for the project owner. The application framework, database repositories, BYOS adapters, FFmpeg pipeline, and web servers are fully implemented and tested.

To bring the platform into live production, complete these steps at your convenience:

---

## [ ] 1. Connect Supabase Database & Auth Credentials
Set these environment variables in Render:
- `DATABASE_URL`: Found in Supabase Dashboard -> Project Settings -> Database -> Connection string (URI).
- `SUPABASE_URL`: `https://bjclzgplwieezifzvhkl.supabase.co`
- `SUPABASE_PUBLISHABLE_KEY`: Found in Supabase Dashboard -> Project Settings -> API.
- `SUPABASE_SERVICE_ROLE_KEY`: Found in Supabase Dashboard -> Project Settings -> API.
- `SUPABASE_JWT_SECRET`: Found in Supabase Dashboard -> Project Settings -> API -> JWT Settings.

Then execute the three migrations listed in `docs/DATABASE_MIGRATION_GUIDE.md` via the Supabase SQL Editor.
*(Note: Live project `bjclzgplwieezifzvhkl` is currently untouched and has no application tables applied yet).*

---

## [ ] 2. Optional: Configure BYOS (Bring Your Own Storage) OAuth
If you wish to allow creators to connect their personal cloud drives:
- **Google Drive**: Register a Google Cloud OAuth Client ID and set `GOOGLE_DRIVE_CLIENT_ID`.
- **OneDrive**: Register an Azure App ID and set `ONEDRIVE_CLIENT_ID`.
- **Dropbox**: Register a Dropbox App Key and set `DROPBOX_APP_KEY`.

*(The server generates standard OAuth 2.0 URLs via `GET /api/storage/byos/auth-url` and validates authorization codes via `POST /api/storage/byos/connect`. Direct access token injection is strictly rejected. If unconfigured, the app operates smoothly in default Local Mode where user files remain strictly on their local machine).*

---

## [ ] 3. Optional: Cloudflare R2 Media Storage
R2 is an **optional enterprise adapter, disabled by default**:
- Normal operation does **not** require R2; media is processed local-first.
- Supabase Storage is strictly restricted to database metadata and will reject video storage.
- If you choose to enable R2 archive, set `ENABLE_OPTIONAL_R2_ARCHIVE=true`, create `gana-media-private` in Cloudflare, and set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_ENDPOINT`.

---

## [ ] 4. Add Private AI Provider API Keys (When Ready)
When ready to enable live server-side AI transcription and translation, enter your API keys into your Render Dashboard:
- `GEMINI_API_KEY`: Obtain from [Google AI Studio](https://aistudio.google.com).
- `SARVAM_API_KEY`: Obtain from [Sarvam AI](https://sarvam.ai) for high-accuracy Telugu ASR.
- `GROQ_API_KEY`: Obtain from [Groq Cloud](https://console.groq.com) for Whisper ASR.
- `ELEVENLABS_API_KEY`: Obtain from [ElevenLabs](https://elevenlabs.io).

---

## [ ] 5. Payment Gateway Integration (Deferred)
When you are ready to accept live payments from creators:
1. Obtain Razorpay credentials from the Razorpay Dashboard (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
2. Set `RAZORPAY_MODE=live` (or keep `test`).
3. Add the webhook endpoint to Razorpay:
   `https://<your-render-app>.onrender.com/api/webhooks/razorpay`
