# Gana Captions Studio — Complete API Reference

This document provides the definitive HTTP API specification for Gana Captions Studio backend services.

## Common Headers

| Header | Description | Required | Example |
| :--- | :--- | :--- | :--- |
| `Content-Type` | MIME type of request body | For POST/PATCH | `application/json` |
| `Authorization` | Bearer JWT from Supabase Auth | Protected routes | `Bearer eyJhbGci...` |
| `X-Request-Id` | Unique client request identifier | Optional (echoed in response) | `550e8400-e29b-41d4-a716-446655440000` |
| `Idempotency-Key`| Prevents duplicate queue jobs | Optional | `tx:user123:req456` |

---

## 1. System Health & Public Config

### `GET /health`
Liveness probe used by Render load balancer.
- **Auth**: None (Public)
- **Response `200 OK`**:
```json
{
  "ok": true,
  "status": "alive",
  "requestId": "uuid"
}
```

### `GET /ready`
Readiness probe evaluating downstream dependencies.
- **Auth**: None (Public)
- **Response `200 OK` or `503 Service Unavailable`**:
```json
{
  "ok": true,
  "checks": {
    "authConfigured": true,
    "databaseConfigured": true,
    "storageReady": true,
    "queueReady": true,
    "providersReady": true
  },
  "requestId": "uuid"
}
```

### `GET /api/public-config`
Exposes non-sensitive public runtime settings to the frontend.
- **Auth**: None (Public)
- **Response `200 OK`**:
```json
{
  "success": true,
  "supabaseUrl": "https://bjclzgplwieezifzvhkl.supabase.co",
  "supabasePublishableKey": "sb_publishable_...",
  "razorpayMode": "test",
  "providers": {
    "gemini": { "configured": false, "status": "NOT_CONFIGURED" },
    "sarvam": { "configured": false, "status": "NOT_CONFIGURED" },
    "groq": { "configured": false, "status": "NOT_CONFIGURED" },
    "elevenlabs": { "configured": false, "status": "NOT_CONFIGURED" }
  },
  "storage": {
    "mode": "byos",
    "localFirst": true,
    "r2Configured": false,
    "byosProviders": {
      "google-drive": { "configured": false, "connected": false, "status": "NOT_CONFIGURED" },
      "onedrive": { "configured": false, "connected": false, "status": "NOT_CONFIGURED" },
      "dropbox": { "configured": false, "connected": false, "status": "NOT_CONFIGURED" }
    }
  }
}
```

---

## 2. Storage & BYOS Routes (`/api/storage/byos`)

### `GET /api/storage/byos/status`
Returns connection status for user-authorized cloud storage providers.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**:
```json
{
  "success": true,
  "mode": "byos",
  "providers": {
    "google-drive": { "configured": true, "connected": false, "status": "CONNECT_REQUIRED", "message": "User authorization required. Connect your personal google-drive account." },
    "onedrive": { "configured": false, "connected": false, "status": "NOT_CONFIGURED", "message": "onedrive integration is not configured on this server." },
    "dropbox": { "configured": false, "connected": false, "status": "NOT_CONFIGURED", "message": "dropbox integration is not configured on this server." }
  }
}
```

### `POST /api/storage/byos/connect`
Records explicit user OAuth authorization grant for a BYOS provider.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "provider": "google-drive",
  "accessToken": "user_oauth_token",
  "accountEmail": "creator@example.com",
  "expiresInSec": 3600
}
```
- **Response `200 OK`**:
```json
{
  "success": true,
  "status": {
    "provider": "google-drive",
    "configured": true,
    "connected": true,
    "status": "CONNECTED",
    "accountEmail": "creator@example.com"
  }
}
```

### `POST /api/storage/byos/disconnect`
Revokes user authorization grant.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "provider": "google-drive" }`
- **Response `200 OK`**: `{ "success": true, "status": { "provider": "google-drive", "disconnected": true, "status": "CONNECT_REQUIRED" } }`

---

## 3. Workflow A: Caption Studio (`/api/projects`)

### `GET /api/projects`
List projects owned by the authenticated user with safe pagination.
- **Headers**: `Authorization: Bearer <token>`
- **Query Params**: `limit` (default 20), `offset` (default 0)
- **Response `200 OK`**: `{ "success": true, "projects": [ ... ], "pagination": { "limit": 20, "offset": 0 } }`

### `POST /api/projects`
Create a new Caption Studio project record.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "title": "Telugu Reel", "language": "te", "templateId": "bold-stroke" }`
- **Response `201 Created`**: `{ "success": true, "project": { ... } }`

### `GET /api/projects/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "project": { ... } }`

### `PATCH /api/projects/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "title": "Updated Title", "templateId": "neon-glow" }`
- **Response `200 OK`**: `{ "success": true, "project": { ... } }`

### `DELETE /api/projects/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "deleted": true, "id": "proj-uuid" }`

---

## 4. Workflow B: AI Rough Cut Studio (`/api/rough-cut`)

### `POST /api/rough-cut/projects`
Create an independent Rough Cut Studio workspace for analyzing video footage.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "sourceMediaId": "media-asset-id",
  "sourceDurationSec": 60.0,
  "title": "Podcast Episode 1 - Raw Takes"
}
```
- **Response `201 Created`**:
```json
{
  "success": true,
  "project": {
    "id": "rough-cut-uuid",
    "workflowType": "rough_cut",
    "sourceDurationSec": 60.0,
    "status": "analyzed",
    "proposedCuts": []
  }
}
```

### `POST /api/rough-cut/detect-silence`
Generates candidate silence/pause cuts non-destructively.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "roughCutId": "rough-cut-uuid",
  "silenceRanges": [
    { "startSec": 10.0, "endSec": 15.0, "reason": "long_pause" },
    { "startSec": 25.0, "endSec": 28.0, "reason": "mic_silence" }
  ]
}
```
- **Response `200 OK`**: `{ "success": true, "project": { ... "proposedCuts": [ ... ] } }`

### `PATCH /api/rough-cut/:id/cuts/:cutId`
Reviews a specific cut decision (accept or reject).
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "accepted": true }`
- **Response `200 OK`**:
```json
{
  "success": true,
  "decision": {
    "cutId": "cut_1_abc123",
    "accepted": true,
    "editedDurationSec": 55.0
  }
}
```

### `GET /api/rough-cut/:id/edl`
Exports the non-destructive Edit Decision List (EDL) for accepted cuts.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**:
```json
{
  "success": true,
  "edl": {
    "edlType": "CMX_3600_EDL",
    "roughCutId": "rough-cut-uuid",
    "sourceDurationSec": 60.0,
    "editedDurationSec": 55.0,
    "totalCuts": 2,
    "appliedCutsCount": 1,
    "cuts": [ ... ]
  }
}
```

### `POST /api/rough-cut/:id/promote`
Explicit user action that creates a **brand new, distinct Caption Studio project** from the approved rough cut.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "newTitle": "Podcast Episode 1 (Captions Edit)" }`
- **Response `201 Created`**:
```json
{
  "success": true,
  "promoted": true,
  "sourceRoughCutId": "rough-cut-uuid",
  "captionProject": {
    "id": "new-caption-proj-uuid",
    "title": "Podcast Episode 1 (Captions Edit)",
    "editorState": {
      "originRoughCutId": "rough-cut-uuid",
      "durationSec": 55.0,
      "isRoughCutPromotion": true
    }
  }
}
```

---

## 5. Workflow C: NLE Bridge (`/api/nle-bridge/export`)

### `POST /api/nle-bridge/export`
Formats caption tracks into standard NLE interchange formats.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "format": "fcpxml",
  "options": { "fps": 30, "title": "Telugu Reel" },
  "captions": [
    { "startSec": 0.5, "endSec": 2.5, "text": "నమస్కారం అందరికీ" },
    { "startSec": 2.6, "endSec": 5.0, "text": "స్వాగతం సుస్వాగతం" }
  ]
}
```
- **Supported Formats**: `fcpxml`, `cmx3600_edl`, `premiere_csv`, `srt`, `vtt`.
- **Response `200 OK`**:
```json
{
  "success": true,
  "format": "fcpxml",
  "content": "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<fcpxml version=\"1.9\">...</fcpxml>"
}
```

---

## 6. Asynchronous AI Jobs (`/api/transcription`, `/api/jobs`)

### `POST /api/transcription`
- **Headers**: `Authorization: Bearer <token>`, `Idempotency-Key: <unique-key>`
- **Request Body**:
```json
{
  "projectId": "proj-uuid",
  "audioObjectKey": "audio.wav",
  "provider": "gemini",
  "language": "te",
  "durationSec": 45.5
}
```
- **Response `202 Accepted`**: `{ "success": true, "created": true, "job": { "id": "job-uuid", "status": "queued" } }`

### `GET /api/jobs/:id`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "job": { "id": "job-uuid", "status": "processing", "progressPct": 50 } }`

### `POST /api/jobs/:id/cancel`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "job": { "id": "job-uuid", "status": "cancelled" } }`

---

## 7. Deferred Billing Endpoints

### `POST /api/billing/checkout` & `POST /api/billing/verify`
Intentionally deferred. Honest status code returned:
- **Response `503 Service Unavailable`**:
```json
{
  "success": false,
  "error": {
    "code": "PAYMENT_NOT_CONFIGURED",
    "message": "Payment gateway integration is intentionally deferred and not configured."
  }
}
```
