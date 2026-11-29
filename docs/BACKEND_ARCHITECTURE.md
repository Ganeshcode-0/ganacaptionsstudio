# GANA CAPTIONS STUDIO — BACKEND ARCHITECTURE

## 1. Maturity Status Definitions

Do not confuse code preparation with deployed integration:
1. **Code built**: Module files implemented cleanly and verified by unit/contract tests (`backend/src/*`, `backend/database/*`, `tests/backend/*`).
2. **Integrated**: Wired into canonical `server.js` HTTP routes and executed against live PostgreSQL. *(Pending PR #5 merge + Batches A–K)*
3. **Connected**: Live cloud accounts/keys (`Supabase`, `Cloudflare R2`, `Gemini/Sarvam/Groq/ElevenLabs`, `Razorpay test/live`) configured and verified. *(Pending owner provisioning & approval)*
4. **Production ready**: Security hardening, browser E2E, staging deploy, and measured load benchmarks completed.

## 2. Canonical Entrypoint & Module Structure

- Canonical runtime entrypoint remains root `server.js` (no second competing HTTP server).
- Under `backend/`:
  - `src/config/env.js`: Mode-aware env parsing, redaction summary, CR/LF/NUL sanitization, serialized atomic `.env` updates preserving custom variables.
  - `src/errors/app-errors.js` & `src/utils/logger.js`: Structured error hierarchy and automatic secret/token log redaction.
  - `src/schemas/api-schemas.js` & `src/middleware/`: Correlation request IDs, rate limiting, bounded JSON reading (`413`), centralized error responder, Supabase JWT verification (`HS256`/`RS256`/`ES256` + remote `/auth/v1/user`), RBAC, and explicit resource-ownership guards.
  - `src/providers/`: Unified adapter contract (`gemini`, `sarvam`, `groq`, `elevenlabs`) with timeouts, `AbortSignal`, bounded transient retries, `401`/`403` fail-fast, explicit `timing_source` (`asr_word` vs `estimated`), and mocked test support.
  - `src/storage/`: Magic-byte + SHA-256 validator, canonical/symlink-safe `LocalStorageAdapter`, and dependency-free `R2StorageAdapter` implementing AWS4-HMAC-SHA256 presigned URLs & multipart S3 operations.
  - `src/repositories/`: Owner-scoped SQL repository + in-memory test double explicitly enforcing `user_id` ownership even when connected with Supabase `service_role`.
  - `src/queue/` & `src/workers/`: Job state machine, `PostgresJobQueue` (`FOR UPDATE SKIP LOCKED`, leases, heartbeats, crash lease recovery), `BackgroundWorker` loop, and worker job handlers.
  - `src/billing/`: Configurable Free/Creator/Pro quota catalog (`PROVISIONAL_UNPRICED`), retry-safe `EntitlementService` (`usage_ledger`), `RazorpayGatewayClient` + exact subscription/order signature verification, raw-body webhook verifier with secret-rotation support, and admin/worker-only reconciliation.
  - `database/migrations/` & `database/seeds/`: Reversible PostgreSQL DDL + RLS policies across all 19 tables.

## 3. Supabase `service_role` & Tenant Isolation Guardrail

- Supabase's `service_role` key bypasses PostgreSQL Row Level Security.
- Every backend repository query (`PostgresProjectRepository`, `InMemoryProjectRepository`, billing lookups) explicitly checks authenticated `actorUserId` ownership (`WHERE id = $1 AND user_id = $2`). Client-supplied `userId` headers or body fields are never trusted.
