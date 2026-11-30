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
  }
}
```

---

## 2. Authentication Routes (`/api/auth`)

*(Authentication operations are securely handled through Supabase Auth integration).*

### `POST /api/auth/register`
- **Request Body**: `{ "email": "user@example.com", "password": "securePassword123" }`
- **Response `201 Created`**: `{ "success": true, "data": { "user": { "id": "...", "email": "..." } } }`

### `POST /api/auth/login`
- **Request Body**: `{ "email": "user@example.com", "password": "securePassword123" }`
- **Response `200 OK`**: `{ "success": true, "data": { "access_token": "...", "refresh_token": "..." } }`

### `POST /api/auth/refresh`
- **Request Body**: `{ "refresh_token": "..." }`
- **Response `200 OK`**: `{ "success": true, "data": { "access_token": "...", "refresh_token": "..." } }`

### `POST /api/auth/logout`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "userId": "..." }`

### `GET /api/auth/me`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "user": { "id": "...", "email": "...", "role": "authenticated" } }`

---

## 3. Project Management Routes (`/api/projects`)

### `GET /api/projects`
List projects owned by the authenticated user with safe pagination.
- **Headers**: `Authorization: Bearer <token>`
- **Query Params**: `limit` (default 20, max 100), `offset` (default 0)
- **Response `200 OK`**:
```json
{
  "success": true,
  "projects": [
    {
      "id": "proj-uuid",
      "user_id": "user-uuid",
      "title": "Telugu Reel Episode 1",
      "language": "te",
      "template_id": "minimal",
      "created_at": "2026-11-30T12:00:00Z",
      "updated_at": "2026-11-30T12:30:00Z"
    }
  ],
  "pagination": { "limit": 20, "offset": 0 }
}
```

### `POST /api/projects`
Create a new project record.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "title": "New Telugu Video",
  "language": "te",
  "templateId": "bold-stroke",
  "editorState": {}
}
```
- **Response `201 Created`**: `{ "success": true, "project": { ... } }`

### `GET /api/projects/:id`
Fetch a single project. Must be owned by the caller.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "project": { ... } }`
- **Errors**: `403 FORBIDDEN` (if owned by another user), `404 NOT_FOUND`

### `PATCH /api/projects/:id`
Update project title, language, template, or editor state JSON.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "title": "Updated Title", "language": "te" }`
- **Response `200 OK`**: `{ "success": true, "project": { ... } }`

### `DELETE /api/projects/:id`
Permanently delete project and associated media metadata.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "deleted": true, "id": "proj-uuid" }`

---

## 4. Media Storage & Upload Routes (`/api/media`)

### `POST /api/media/upload-url`
Authorizes media upload and generates an AWS4-HMAC-SHA256 presigned PUT URL for Cloudflare R2 direct client upload.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
```json
{
  "projectId": "proj-uuid",
  "fileName": "source_clip.mp4",
  "mimeType": "video/mp4",
  "sizeBytes": 52428800,
  "assetRole": "source_video"
}
```
- **Response `201 Created`**:
```json
{
  "success": true,
  "asset": {
    "id": "asset-uuid",
    "projectId": "proj-uuid",
    "assetRole": "source_video",
    "status": "pending"
  },
  "upload": {
    "url": "https://...r2.cloudflarestorage.com/gana-media-private/users/...?X-Amz-Signature=...",
    "key": "users/user-uuid/projects/proj-uuid/source_video/asset-uuid_source_clip.mp4",
    "expiresInSec": 300
  }
}
```

### `POST /api/media/complete-upload`
Marks a verified upload as ready for processing.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**: `{ "assetId": "asset-uuid" }`
- **Response `200 OK`**: `{ "success": true, "asset": { "id": "...", "status": "verified" } }`

### `DELETE /api/media/:id`
Deletes media record from database and removes object from R2 storage.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "deleted": true, "id": "asset-uuid" }`

---

## 5. Asynchronous AI Jobs (`/api/transcription`, `/api/translation`, `/api/jobs`)

### `POST /api/transcription`
Enqueues an asynchronous speech-to-text transcription job.
- **Headers**: `Authorization: Bearer <token>`, `Idempotency-Key: <unique-key>`
- **Request Body**:
```json
{
  "projectId": "proj-uuid",
  "audioObjectKey": "users/user-uuid/projects/.../audio.wav",
  "provider": "gemini",
  "language": "te",
  "durationSec": 45.5
}
```
- **Response `202 Accepted`**:
```json
{
  "success": true,
  "created": true,
  "job": {
    "id": "job-uuid",
    "jobType": "transcription",
    "status": "queued",
    "priority": 10
  }
}
```

### `GET /api/jobs/:id`
Polls current execution status and progress of an asynchronous job.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**:
```json
{
  "success": true,
  "job": {
    "id": "job-uuid",
    "status": "processing",
    "progressPct": 50,
    "attempts": 1,
    "result": null
  }
}
```
*(When finished, `status` becomes `"completed"` and `result` contains the timestamped word cues).*

### `POST /api/jobs/:id/cancel`
Cancels an active or pending job.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "job": { "id": "job-uuid", "status": "cancelled" } }`

---

## 6. Billing & Entitlements (`/api/plans`, `/api/billing`)

### `GET /api/plans`
Public catalog of available subscription tiers and quota limits.
- **Auth**: None (Public)
- **Response `200 OK`**: Lists `free`, `creator`, and `pro` plan details.

### `GET /api/billing/usage`
Returns current user's entitlement ledger and remaining quota.
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**: `{ "success": true, "entitlements": { "plan": "free", "aiMinutesRemaining": 30 } }`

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

---

## 7. Error Handling Standard

All error responses return structured JSON with safe error codes:
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human-readable explanation of error.",
    "requestId": "550e8400-e29b-41d4-a716-446655440000"
  }
}
```

### Standard Error Codes:
- `400 VALIDATION_ERROR`: Malformed input or exceeded limits.
- `401 AUTHENTICATION_REQUIRED`: Missing, invalid, or expired Bearer token.
- `403 FORBIDDEN`: Attempting to access another user's project/asset, or invalid CORS origin.
- `404 NOT_FOUND`: Resource does not exist or has been deleted.
- `409 CONFLICT`: Duplicate request or worker lease conflict.
- `429 RATE_LIMITED`: Exceeded 120 requests/minute threshold.
- `503 PAYMENT_NOT_CONFIGURED`: Deferred payment endpoints.
- `504 MEDIA_PROCESSING_TIMEOUT`: Video processing exceeded maximum timeout.
