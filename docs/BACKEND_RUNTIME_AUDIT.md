# Gana Captions Studio — Backend Runtime Audit

## 1. Audit Overview
This audit inspects the complete Node.js backend runtime implementation in `backend/src/`. It verifies module boundaries, dependency injection, environment configuration validation, database connectivity, storage adapters, job queues, worker processing, and error handling.

| Module | Location | Status | Verified Capabilities |
| :--- | :--- | :--- | :--- |
| **Server Composition Root** | `backend/src/server.js` | **Ready** | Validates env, wires DI dependencies, starts HTTP server, graceful shutdown |
| **HTTP App & Router** | `backend/src/app.js` | **Ready** | CORS, Rate limiting, Request IDs, Auth guard, Static asset serving, Billing fallback |
| **Env Validator** | `backend/src/config/env.js` | **Ready** | Strict production checks, secret masking, atomic file writes |
| **Database Pool** | `backend/src/database/pg-pool.js` | **Ready** | Parameterized queries, SSL configuration, healthCheck probe, graceful end |
| **Project Repository** | `backend/src/repositories/project-repository.js` | **Ready** | Ownership enforcement (`WHERE id = $1 AND user_id = $2`), CRUD, Media registration |
| **PostgreSQL Queue** | `backend/src/queue/postgres-queue.js` | **Ready** | Atomic claims via `FOR UPDATE SKIP LOCKED`, leases, heartbeats, exponential backoff |
| **Worker Process** | `backend/src/workers/worker.js` | **Ready** | Concurrency bounds, heartbeat renewal, AbortSignal handling, standalone CLI runner |
| **Job Processor** | `backend/src/workers/job-processor.js` | **Ready** | Connects FFmpeg media tools, AI providers, storage, and quota enforcement |
| **FFmpeg Media Tools** | `backend/src/media/ffmpeg-pipeline.js` | **Ready** | Media probe, 16kHz mono WAV extraction, sub-process timeouts, temp file cleanup |
| **R2 Storage Adapter** | `backend/src/storage/r2.storage.js` | **Ready** | Pure crypto AWS4 presigned URLs, multipart uploads, getObject/putObject buffers |
| **AI Providers** | `backend/src/providers/` | **Ready** | Gemini, Sarvam, Groq, ElevenLabs with normalized word timestamps and retry logic |
| **Auth Service & Guard**| `backend/src/middleware/authentication.js` | **Ready** | ES256 JWKS verification, HS256 fallback, token expiration & tampering checks |
| **Entitlements & Plans**| `backend/src/billing/` | **Ready** | Plan catalog, quota assertion, deferred payment boundary (`PAYMENT_NOT_CONFIGURED`) |

---

## 2. Server Startup & Graceful Shutdown Verification

### 2.1 Composition Root (`server.js`)
When executed (`node backend/src/server.js`):
1. **Environment Phase**: Calls `loadAndValidateEnv(process.env)`. If required variables are missing in production mode, prints startup fatal error and exits with code 1.
2. **Database Phase**:
   - If `DATABASE_URL` is configured, creates a managed PostgreSQL pool with SSL enabled.
   - If `DATABASE_URL` is absent, falls back cleanly to `InMemoryProjectRepository` and logs a prominent warning.
3. **Storage Phase**:
   - If `R2_*` credentials exist, instantiates `R2StorageAdapter`.
   - If `SUPABASE_*` credentials exist, instantiates `SupabaseStorageAdapter`.
   - Otherwise, mounts isolated local filesystem storage (`LocalStorageAdapter`).
4. **Queue & Workers Phase**:
   - Mounts `PostgresJobQueue` (or in-memory queue fallback).
   - Initializes `BackgroundWorker` pool with `WORKER_CONCURRENCY` workers.
5. **HTTP Phase**:
   - Creates HTTP server listening on `HOST:PORT` (default `0.0.0.0:10000` on Render).
6. **Graceful Shutdown**:
   - Catches `SIGTERM` and `SIGINT`.
   - Signals `beginShutdown()`, causing new requests to receive `503 SHUTTING_DOWN`.
   - Stops background workers from claiming new jobs.
   - Drains in-flight requests with a 15-second hard timeout.
   - Closes the PostgreSQL database pool.
   - Exits cleanly with code 0.

---

## 3. Worker Architecture & Resilience

The background worker subsystem is tested against the following failure modes:
1. **Process Crash Recovery**: Leases have an expiration timestamp (`locked_until`). If a worker crashes, the lease expires and `reclaimExpiredLeases()` re-enqueues the job or marks it failed if `max_attempts` is reached.
2. **Cancellation**: Calling `/api/jobs/:id/cancel` sets the status to `cancelled`. The active worker's heartbeat detects the lease loss and triggers `controller.abort()`, terminating active subprocesses immediately.
3. **Subprocess Timeouts**: If FFmpeg hangs during processing, `ffmpeg-pipeline.js` executes SIGTERM followed by SIGKILL, preventing orphaned child processes.

---

## 4. Health & Observability Endpoints

- **`GET /health`**: Returns HTTP 200 `{ ok: true, status: 'alive', requestId: '...' }` for Render load balancers.
- **`GET /ready`**: Evaluates downstream dependencies (Database, Storage, Queue, Providers) and returns HTTP 200 if operational, or HTTP 503 if critical dependencies are down.
- **`GET /api/public-config`**: Exposes public Supabase endpoint and active AI provider availability flags. Never discloses secret keys.
