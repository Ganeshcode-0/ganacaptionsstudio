# Gana Captions Studio — Founder Decision Log

> Current owner-approved rules (2026-12-30): ElevenLabs Scribe only; all 16 canonical templates available; central Drive owner identity separate from app admin; Supabase is auth/PostgreSQL metadata only; Free retention 7 days and paid retention 98 days; no live billing without explicit approval. Historical entries below do not override these rules.

| Date | Decision | Reason & Context | Financial & Technical Impact |
| :--- | :--- | :--- | :--- |
| **2026-10-31** | **Client-Side Rendering Engine** | Use browser rendering where appropriate, while retaining real server-side rendering only where configured and verified. | Avoid unnecessary always-on GPU infrastructure; never claim MP4 unless output is valid MP4. |
| **2026-10-31** | **Local-First Editing Cache (IndexedDB)** | Preserve responsive editing and offline recovery while cloud media is stored centrally. | IndexedDB is an offline cache/outbox, not permanent cloud storage. |
| **2026-10-31 (superseded 2026-12-30)** | **Historical Multi-Provider Speech Routing Proposal** | An early prototype considered Gemini, Sarvam and other provider adapters. | Superseded: customer transcription uses ElevenLabs Scribe only; no provider selector or silent fallback. |
| **2026-10-31** | **Elimination of Mockups / Fake Demo** | Use actual uploaded media, actual processing and verified exports. | No fabricated progress, transcripts, export formats or live-service claims. |

## Current release rules

- Customer ASR is ElevenLabs Scribe `scribe_v1` for every plan. Do not use alternative provider routing or fallback.
- All 16 canonical caption templates remain customer-accessible. Do not reintroduce a five-template cap or break saved project IDs.
- Gana brand palette: white and blue are primary, orange is the distinctive accent, and black is used sparingly. Keep editing preview surfaces neutral where needed for media accuracy, but keep interactive chrome and marketing surfaces on-brand.
- App admin/login account is `ganacaptionsstudio@gmail.com`; central Drive owner is a separate identity configured by `GOOGLE_DRIVE_OWNER_EMAIL`.
- Central owner Drive stores primary media. Supabase stores authentication and PostgreSQL metadata, not media bytes.
- Free media: 200 MB and 7-day retention. Paid media retention: 98 days. Team per-customer/per-file limits remain unapproved.
- Razorpay stays test/deferred until approved live IDs, credentials and launch authorization exist.
