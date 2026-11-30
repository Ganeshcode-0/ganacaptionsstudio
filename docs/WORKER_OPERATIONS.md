# Gana Captions Studio — Background Worker Operations Guide

## 1. Overview
The background worker process executes heavy asynchronous media and AI tasks:
- **Audio Extraction**: Converts input video/audio to 16kHz mono 16-bit PCM WAV using FFmpeg.
- **AI Transcription**: Invokes Gemini, Sarvam, Groq, or ElevenLabs speech recognition providers.
- **Translation**: Translates Telugu or English caption cues into alternate target languages.
- **Server-Side Video Export**: Burns subtitles and overlays into rendered MP4 video files.

---

## 2. Worker Architecture & PostgreSQL Queue

```
+--------------------------------------------------------------------------+
|                      POSTGRESQL JOB QUEUE (ai_jobs)                      |
|  - States: queued -> processing -> completed | failed | cancelled        |
|  - Idempotency key deduplication (ON CONFLICT (idempotency_key) DO NOTHING)|
+--------------------------------------------------------------------------+
                                    ^
       FOR UPDATE SKIP LOCKED       |  Heartbeat / Complete / Fail
                                    v
+--------------------------------------------------------------------------+
|                   BACKGROUND WORKER PROCESS (worker.js)                  |
|  - Concurrency: WORKER_CONCURRENCY (default 2 threads)                   |
|  - Lease Duration: 600 seconds with 5-second periodic heartbeats        |
|  - AbortController cancellation hooks on lease loss                      |
|  - FFmpeg / FFprobe Media Pipeline                                       |
|  - Zero Permanent Disk Retention (Ephemeral os.tmpdir cleanup)           |
+--------------------------------------------------------------------------+
```

### 2.1 Concurrency & Leasing
- **Atomic Claiming**: Uses `WITH candidate AS (SELECT id FROM ai_jobs WHERE status IN ('queued', 'retry_wait') AND next_run_at <= NOW() ORDER BY priority DESC, next_run_at ASC FOR UPDATE SKIP LOCKED LIMIT 1) UPDATE ...`
- **Lease Duration**: Workers claim a lease for `JOB_TIMEOUT_SECONDS` (default 600s).
- **Heartbeats**: Every 5 seconds, an active worker renews its lease in PostgreSQL. If external cancellation occurs, the heartbeat detects the status change and aborts the in-flight task.
- **Crash Recovery**: If a worker process terminates abruptly, `reclaimExpiredLeases()` identifies jobs whose `locked_until < NOW()` and resets them to `'queued'` (if `attempts < max_attempts`) or marks them `'failed'` with code `LEASE_EXPIRED_MAX_ATTEMPTS`.

---

## 3. Ephemeral Worker Staging & Guaranteed Cleanup

> [!IMPORTANT]
> **ZERO PERMANENT VIDEO RETENTION BY DEFAULT**
> - The worker process does NOT maintain an archival video store on Render disks.
> - Media processing stages input files temporarily in `os.tmpdir()/gana-captions/`.
> - All temporary files (audio WAVs, subtitles SRTs, export MP4s) are guaranteed to be unlinked via `safeUnlink` in `finally` blocks upon completion, failure, cancellation, or timeout.
> - No persistent Render disk is attached or required.

---

## 4. Running Workers

### In-Process (Development / Small Scale):
The web server (`backend/src/server.js`) automatically launches in-process workers based on `WORKER_CONCURRENCY`.

### Dedicated Worker Process (Recommended for Render):
Run the standalone worker CLI:
```bash
node backend/src/workers/worker.js
```
On Render, deploy this as a **Background Worker Service** pointing to the same Dockerfile and repository.

---

## 5. FFmpeg Media Pipeline Operations

### Audio Extraction:
```bash
ffmpeg -y -i <inputPath> -vn -acodec pcm_s16le -ar 16000 -ac 1 <outputPath.wav>
```
- Hard timeout: 180 seconds.
- Subprocess escalation: SIGTERM, followed by SIGKILL after 2 seconds if still running.
- Preserves Telugu and Indic Unicode text tracks accurately without character corruption.
