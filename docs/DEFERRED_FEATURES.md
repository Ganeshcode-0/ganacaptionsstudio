# Gana Captions Studio — Intentionally Deferred Features Specification

> **Historical status document.** This file describes earlier decisions where account login and BYOS were deferred. The current codebase includes Supabase Google authentication and a central owner Google Drive service. Do not treat the deferred status statements below as current product status; check the README, owner checklist and live runtime configuration.

This document details the architecture, boundaries, and integration contracts for the four intentionally deferred areas.

---

## 1. Feature A: Payment Gateway Integration

### Status: DEFERRED (`PAYMENT_NOT_CONFIGURED`)
- **Reason**: Owner will configure merchant payment credentials when ready to accept live transactions.
- **Behavior**:
  - Live billing, Stripe, and Razorpay charges are NOT activated.
  - No mock or fake successful charges are returned.
  - Requests to `/api/billing/checkout` and `/api/billing/verify` return:
    ```json
    {
      "success": false,
      "error": {
        "code": "PAYMENT_NOT_CONFIGURED",
        "message": "Payment gateway integration is intentionally deferred and not configured."
      }
    }
    ```
    with HTTP status `503 Service Unavailable`.
  - Public plan listings via `GET /api/plans` remain accessible and return free, creator, and pro plan limits.
  - The webhook verifier (`backend/src/billing/webhook-handler.js`) and plan entitlement ledger (`backend/src/billing/entitlement-service.js`) are fully implemented and verified via automated test suites.

---

## 2. Feature B: Login and Authentication

### Status: DEFERRED (`AUTH_DEFERRED`)
- **Reason**: Allows creators to use the local-first video editor immediately without friction, while maintaining strict cloud security boundaries.
- **Behavior & Endpoints**:
  - Active HTTP routes `POST /api/auth/register` and `POST /api/auth/login` return HTTP `501 Not Implemented` with error code `AUTH_DEFERRED`:
    ```json
    {
      "success": false,
      "error": {
        "code": "AUTH_DEFERRED",
        "message": "Gana account registration and login are intentionally deferred. Gana Captions Studio operates in local-first mode without requiring account creation."
      }
    }
    ```
  - The local editor functions 100% offline in browser memory and IndexedDB (`js/db.js`, `js/store.js`).
  - No fake accounts, mock sessions, or arbitrary logins are enabled.
- **Clarification on Dormant Backend Groundwork**:
  - The repository contains backend services (`backend/src/services/auth-service.js`) and isolated unit tests that verify Supabase Auth contracts (signup, login, refresh, profile deletion).
  - This exists as *dormant groundwork* so the backend will not require architectural redesign when authentication is scheduled and enabled.
  - While Gana user login is deferred, BYOS OAuth code exchanges report `BYOS_OAUTH_DEFERRED_PENDING_AUTH` to prevent unowned token vaults without user identity ownership.

---

## 3. Feature C: Caption Templates

### Status: PRESERVED (6 Built-In Templates)
- **Reason**: The existing six cinematic caption templates are fully functional and well-tuned.
- **Built-in Styles**:
  1. `minimal`: Clean, unobtrusive modern captions.
  2. `bold-stroke`: High-contrast outlined text popular in viral reels.
  3. `boxed-highlight`: Word-level karaoke highlighting in rectangular pills.
  4. `retro-pop`: Colorful stylized text with playful drop shadows.
  5. `neon-glow`: Vibrant luminescent styling for nighttime or gaming aesthetic.
  6. `cinema-sub`: Traditional cinema letterboxed subtitles.
- **Behavior**:
  - No templates have been removed, rewritten, or inflated.
  - Templates engine in `js/templates.js` faithfully renders all 6 presets.

---

## 4. Feature D: Private AI Provider API Keys

### Status: DEFERRED
- **Reason**: Protects owner credentials and prevents accidental API expenditure during development.
- **Behavior**:
  - No live keys for Google Gemini, Sarvam, Groq, or ElevenLabs are embedded in source code or committed to Git.
  - If keys are missing, the server marks each provider as `NOT_CONFIGURED` in `GET /api/public-config`.
  - Any call to `/api/transcription` targeting an unconfigured provider returns a clear, honest error:
    `"Provider <name> is not configured with an API key."`
  - Automated tests use isolated mock providers and synthetic WAV audio.
  - Once the owner enters keys into Render environment variables, the server activates the providers dynamically without any code modifications.
