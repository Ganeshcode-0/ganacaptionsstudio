# Gana Captions Studio — Backend Runtime Audit

> **Historical runtime audit.** This was written before the current production server composition and authenticated Studio V2 flow. Its statements about login being deferred, local-only user workflows and API readiness are not authoritative for the current build. Use live endpoints and the current backend source code for release decisions.

## 1. Audit Overview
This audit inspects the complete Node.js backend runtime implementation in `backend/src/`. It verifies module boundaries, dependency injection, environment configuration validation, database connectivity, storage adapters, job queues, worker processing, and error handling.

| Module | Location | Status | Verified Capabilities |
| :--- | :--- | :--- | :--- |
| **Server Composition Root** | `backend/src/server.js` | **Ready** | Validates env, wires DI dependencies, starts HTTP server, graceful shutdown |
| **HTTP App & Router** | `backend/src/app.js` | **Ready** | CORS, Rate limiting, Request IDs, Auth guard, Static asset serving, BYOS endpoints, Workflow endpoints |
| **Env Validator** | `backend/src/config/env.js` | **Ready** | Strict production checks (R2 is optional and not required), secret masking, atomic file writes |
| **Database Pool** | `backend/src/database/pg-pool.js` | **Ready** | Parameterized queries, SSL configuration, healthCheck probe, graceful end |
| **Project Repository** | `backend/src/repositories/project-repository.js` | **Ready** | Ownership enforcement (`WHERE id = $1 AND user_id = $2`), CRUD, Media registration |
| **PostgreSQL Queue** | `backend/src/queue/postgres-queue.js` | **Ready** | Atomic claims via `FOR UPDATE SKIP LOCKED`, leases, heartbeats, exponential backoff |
| **Worker Process** | `backend/src/workers/worker.js` | **Ready** | Concurrency bounds, heartbeat renewal, AbortSignal handling, standalone CLI runner |
| **Job Processor** | `backend/src/workers/job-processor.js` | **Ready** | Connects FFmpeg media tools, AI providers, storage, and quota enforcement |
| **FFmpeg Media Tools** | `backend/src/media/ffmpeg-pipeline.js` | **Ready** | Media probe, 16kHz mono WAV extraction, sub-process timeouts, temp file cleanup |
| **BYOS Provider Manager** | `backend/src/storage/byos-provider.js` | **Ready** | Honest `NOT_CONFIGURED` / `CONNECT_REQUIRED` statuses, zero simulated cloud connections |
| **R2 Storage Adapter** | `backend/src/storage/r2.storage.js` | **Ready (Optional)** | Disabled by default; pure crypto AWS4 presigned URLs, multipart uploads |
| **AI Providers** | `backend/src/providers/` | **Ready** | Gemini, Sarvam, Groq, ElevenLabs with normalized word timestamps and retry logic |
| **Workflows Service** | `backend/src/workflows/workflows.js` | **Ready** | Independent Caption Studio, AI Rough Cut Studio, and NLE Bridge services |
| **Auth Service & Guard**| `backend/src/middleware/authentication.js` | **Ready (Dormant)** | ES256 JWKS verification, HS256 fallback, token expiration & tampering checks |
| **Entitlements & Plans**| `backend/src/billing/` | **Ready (Dormant)** | Plan catalog, quota assertion, deferred payment boundary (`PAYMENT_NOT_CONFIGURED`) |

---

## 2. Clarification on Dormant Backend Groundwork vs. Deferred Features

### Authentication & Profiles
- **Backend Groundwork**: The repository contains `AuthService` (`backend/src/services/auth-service.js`) and tests verifying signup, login, refresh, and profile management against Supabase Auth API specifications.
- **Why this exists**: It provides fully implemented and test-verified backend contracts for Supabase Auth so that when authentication is activated in the future, backend contracts are already established and verified.
- **Current Operational Reality**: **Gana user login and authentication is intentionally DEFERRED on the frontend and in active user workflows.** Users are not forced to register or log in. The editor operates local-first. Unauthenticated requests to cloud-dependent endpoints are safely rejected with `401 AUTHENTICATION_REQUIRED` or disabled. No fake accounts or mock sessions are created.

### Payment & Billing
- **Backend Groundwork**: `RazorpayGatewayClient`, `EntitlementService`, and `handleRazorpayWebhook` are implemented and unit-tested in isolation against synthetic payloads and HMAC rotations.
- **Current Operational Reality**: Live billing is **NOT activated**. Requests to `/api/billing/checkout` return honest `503 Service Unavailable` with `PAYMENT_NOT_CONFIGURED`. No simulated payments or fake credits exist.

---

## 3. Storage Architecture: BYOS (Bring Your Own Storage)

- **Default Mode**: Local storage (IndexedDB in browser, local temporary file staging in worker).
- **R2 Status**: Optional enterprise storage adapter. It is **disabled by default** and **not required** for normal operation. The server boots cleanly without any R2 credentials.
- **Cloud BYOS Status**: Google Drive, OneDrive, and Dropbox integrations report `NOT_CONFIGURED` if server OAuth client credentials are not configured, or `CONNECT_REQUIRED` if user authorization is needed.
- **Worker Ephemeral Staging**: Temporary files in `os.tmpdir()/gana-captions/` are unlinked in `finally` blocks upon job completion, failure, cancellation, or timeout. No permanent video storage occurs on the Render worker disk.

---

## 4. Workflows Demonstration & State Isolation

The backend runtime separates:
1. **Caption Studio**: Duration-preserving subtitle editor.
2. **AI Rough Cut Studio**: Analyzes silences and pauses, maintains non-destructive EDL cuts, allows accept/reject per cut, and provides promotion to a *new* Caption Studio project without altering the rough cut project.
3. **NLE Bridge**: Generates standard exchange files (`fcpxml`, `cmx3600_edl`, `premiere_csv`, `srt`, `vtt`). It does not modify rough-cut decisions or advertise desktop plugins.
