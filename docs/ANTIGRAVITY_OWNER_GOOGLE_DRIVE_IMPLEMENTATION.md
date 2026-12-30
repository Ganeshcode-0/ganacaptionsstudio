> **Current owner decision override (2026-12-30):** Customer/admin login `ganacaptionsstudio@gmail.com` is separate from the central Google Drive storage owner. `GOOGLE_DRIVE_OWNER_EMAIL` must identify the separate Drive owner account; do not infer or hard-code it as the admin email. Customer transcription is ElevenLabs Scribe (`scribe_v1`) only on every plan, with no silent provider fallback. The full 16-template catalogue remains available (no five-template limit). Supabase stores auth/PostgreSQL metadata, not primary media bytes. These current decisions take precedence wherever the older text below differs.

# Antigravity Implementation Task — Gana Captions Studio Owner Google Drive Storage

## Mission

Implement the complete owner-owned Google Drive storage system for Gana Captions Studio in this repository. This is an engineering task, not a proposal-only task. Inspect the existing implementation, change the code, add tests, run the test suite, and commit the completed work to the feature branch.

Repository: Ganeshcode-0/ganacaptionsstudio
Work branch: feat/gdrive-primary-and-admin-center
Live Render service: https://ganacaptionsstudio.onrender.com
Current Render production branch: deploy/render-docker-repair

Do not modify the production branch, main, or master. Do not change Render's production branch, trigger a deployment, or create/upgrade paid resources. Make changes only on feat/gdrive-primary-and-admin-center and report any deployment blocker that needs owner action.

## Non-negotiable product decisions

1. The storage account is a separate owner-operated Google account configured by GOOGLE_DRIVE_OWNER_EMAIL. Verify its current quota through the Drive API; never assume it is the app admin login or describe it as unlimited. Treat this as a shared application-wide quota, not 5 TB per customer. Add quota monitoring and low-space warnings; do not describe it as unlimited.
2. Customers must NOT connect their own Google Drive accounts. One owner-authorized Drive connection stores all customers' data.
3. Do NOT use Supabase Storage for videos, audio, exports, thumbnails, or other project assets.
4. Do NOT use Supabase PostgreSQL as the canonical store for project manifests, captions, timings, fonts, timeline state, or media references. Store the complete project manifest and media in the owner's Google Drive. Existing Supabase Auth may remain only as the customer identity/sign-in provider if required by the current app; it is not the project storage layer.
5. Do NOT use Cloudflare R2 as the default or fallback media archive. R2 is not part of this requested architecture. Do not silently fall back to Supabase or R2 if Drive is unavailable.
6. Keep customer identity separate from owner Drive authorization. Customer Google sign-in identifies the customer. It must not grant each customer access to their personal Drive and must not carry the owner's Drive token.
7. The owner Drive OAuth flow is server-side and owner-only. The Drive OAuth identity must match the separately configured, verified GOOGLE_DRIVE_OWNER_EMAIL. App admin access remains a separate authorization check for ganacaptionsstudio@gmail.com.
8. Never expose the owner's access token, refresh token, OAuth client secret, or encryption key to browser JavaScript, localStorage, URL parameters, API responses, logs, or Git.
9. Do not display Google Drive as connected until an actual owner OAuth exchange succeeds and the refresh token is saved in durable protected storage.
10. Do not break existing caption editing, rough cut, export, transcription routing, or other unrelated functionality. Use ElevenLabs Scribe (scribe_v1) as the only active customer transcription engine on every plan. Do not expose alternate customer providers or silently fall back.

## Repository facts to inspect before changing code

The feature branch already contains a multi-module backend. Inspect at least:
- backend/src/server.js
- backend/src/app.js
- backend/src/config/env.js
- backend/src/storage/byos-provider.js
- backend/src/storage/storage-interface.js
- backend/src/repositories/project-repository.js
- backend/src/middleware/authentication.js
- backend/src/middleware/authorization.js
- js/auth.js
- js/store.js
- js/cloud-ui.js
- js/database.js or whichever module creates window.localDatabase
- all project creation, save, open, upload, export, and settings code
- Dockerfile, package.json, Render configuration, and all existing tests

Important existing mismatch to fix:
- backend/src/storage/byos-provider.js is currently structured around each user connecting their own cloud account. That is NOT the requested model. Do not reuse it as the primary owner Drive connection without separating owner Drive from user BYOS.
- js/auth.js currently has a requestDriveScope option in the customer Google sign-in flow and stores providerToken in the client session. Remove the owner Drive permission from customer sign-in. Customer sign-in should request only the identity scopes it needs.
- js/store.js currently stores project metadata in localStorage and relies on the local database for some media blobs. Move full offline project snapshots and local media persistence to IndexedDB. Do not put large videos in localStorage.
- backend/src/server.js is the feature branch's composition root. Verify Dockerfile and Render startup configuration actually use this entry point. Do not assume the root legacy server.js is the deployed entry point.

## A. Owner-only Google Drive OAuth

Implement a separate owner Drive OAuth connection using the Google OAuth web-server flow.

Use these environment variables:
- GOOGLE_DRIVE_CLIENT_ID
- GOOGLE_DRIVE_CLIENT_SECRET
- GOOGLE_DRIVE_REDIRECT_URI=https://ganacaptionsstudio.onrender.com/auth/google/callback
- GOOGLE_DRIVE_OWNER_EMAIL=<separate central Drive owner email>
- GOOGLE_DRIVE_TOKEN_ENCRYPTION_KEY
- GOOGLE_DRIVE_TOKEN_STORE_PATH (only when backed by durable persistent storage)
- optional GOOGLE_DRIVE_WEBHOOK_TOKEN / equivalent secure webhook secret

The exact registered Google Cloud redirect URI must be:
https://ganacaptionsstudio.onrender.com/auth/google/callback

Implement these routes, or document a better consistent route design while keeping the callback URI above:
- GET /api/admin/google-drive/connect — owner-authenticated; starts authorization and redirects to Google.
- GET /auth/google/callback — public callback protected by a cryptographically random, single-use, short-lived OAuth state created by the backend. Verify state and exchange the authorization code server-side.
- GET /api/admin/google-drive/status — owner-authenticated; reports real connection state, owner email, root folder ID, last successful sync, quota and token health, but never returns secrets.
- POST /api/admin/google-drive/reconnect — owner-authenticated; forces consent and safely replaces/retains tokens.
- POST /api/admin/google-drive/disconnect — owner-authenticated; revoke when appropriate and remove the stored token securely.

Request offline access and consent so a refresh token is issued. Preserve an existing refresh token if Google omits a new one during reauthorization. Verify Google identity server-side and require exact email matching GOOGLE_DRIVE_OWNER_EMAIL plus email_verified=true before accepting the owner connection. Validate issuer and OAuth client audience. Bind state to the initiating owner session and prevent replay/CSRF.

Request the minimal scopes needed for this design:
- openid
- email
- https://www.googleapis.com/auth/drive.file

Do not request full Drive access, Docs, drive.appdata, or broad read-only scopes without a demonstrated requirement. Create the Gana Captions Studio root folder and managed files through this application so they are within drive.file access. Document that drive.file does not grant visibility into unrelated files elsewhere in the owner's Drive.

### Durable token vault is a release blocker

The Render service is currently on the Free plan. Do not store refresh tokens only in process memory or on an ephemeral filesystem. Inspect current Render persistence capabilities and the existing deployment plan. Use an encrypted durable vault (for example, an encrypted token file on an explicitly configured persistent disk, with the encryption key supplied as a Render secret) only if that disk is actually durable for this service. If durable storage is not available on the current plan, do not fake persistence and do not upgrade or create paid resources. Implement the vault abstraction, tests, health/status reporting, and provide the exact owner action needed to enable durable storage. Never put the token in Supabase, a public Drive file, a GitHub file, a browser store, or logs.

## B. Central Drive project structure and access control

Create and manage one root folder in the owner's Drive:

Gana Captions Studio/
  users/
    {stableCustomerId}/
      projects/
        {projectId}/
          project.json
          assets/
            source/
            audio/
            proxies/
            thumbnails/
          exports/
          templates/
          fonts/

Use opaque stable customer IDs from the verified authentication identity; do not use customer email addresses as folder names. Create a private customer folder and project folder. Do not share customer folders publicly and do not expose raw Drive access tokens or permanent public links.

Use Drive file IDs as canonical asset references. Store application metadata such as customer ID, project ID, asset role, schema version, and retention metadata in Drive appProperties where suitable. The backend must verify ownership on every read, write, list, download, and delete. Customers must only access their own project IDs even though the owner's Drive account owns every file.

Drive is the canonical cloud source of truth for:
- project manifest and project listing
- caption text and per-word/per-segment timings
- font family, font size, weight, color, stroke, outline, shadow, glow, animation and positioning
- text layers, caption tracks, timeline order, keyframes and playhead/project settings
- template IDs and template configuration/version
- rough-cut selections and edit decisions
- references to source video, audio, proxies, images, custom fonts and exports
- export metadata and export file IDs

The project manifest must be versioned and schema-migratable. Include project ID, owner/customer ID, schema version, monotonically increasing save sequence, content revision/hash, modified time, asset records, media IDs, and all serializable editing state. Do not serialize transient object URLs, DOM nodes, runtime objects, or access tokens.

## C. Media upload/download

Upload actual video/audio/export bytes into the owner's Drive. Use resumable uploads for large videos and robust retry/resume behavior. Do not send every large video through an in-memory JSON request. Enforce size/type validation, quotas, user ownership, and upload completion verification. Store Drive file IDs and checksums in the project manifest. Update existing files instead of creating duplicate files on every save.

Project edits that only change captions, timings, fonts, colors, animations, layers, or timeline state must update the project manifest only. They must NOT re-upload the original video. Upload a media asset only when that asset's bytes actually change.

Downloads must be streamed or otherwise memory-safe through authenticated backend routes. Never make a customer's private Drive file public to simplify browser playback. Ensure content disposition, range requests/streaming where needed, and authorization are handled safely.

Monitor the owner's Drive storage quota using the Drive API where supported. Display used/available storage and warnings in Admin. The 5 TB stated by the owner is an account-level shared limit, not a per-customer allowance.

## D. Local-first immediate save and offline recovery

This requirement is critical.

Every editing operation must be persisted locally to IndexedDB immediately or within the same event-loop transaction. This includes the full project manifest and local video/audio blobs, not just localStorage metadata. Request persistent browser storage using navigator.storage.persist() where supported, and check navigator.storage.estimate(). Handle quota exceeded errors and display a clear warning rather than silently dropping data.

Google Drive cannot be updated while the user's internet connection is unavailable. Do not implement or claim an impossible “upload while offline” behavior. Instead:
1. Persist every edit to IndexedDB first, whether online or offline.
2. Mark the project as dirty/pending cloud sync.
3. When online, batch changes and sync the latest complete manifest to Drive.
4. On reconnect and app startup, discover and retry all pending saves.
5. Never clear the local pending queue until Drive confirms the corresponding revision was stored.
6. Keep the local project recoverable if the user refreshes, closes the tab, closes the browser, exits a project, or loses internet.
7. Use pagehide/visibilitychange/exit flushes only as best-effort accelerators. Never rely on beforeunload or browser-close network completion for data safety.
8. If offline edits exist and the user opens the same project on a second device, show that the second device can only load the latest cloud-synced revision. Do not imply unsynced local edits are available there.

Use a durable IndexedDB outbox with per-project revision/sequence numbers and retry state. Do not use localStorage for large manifests or media blobs. Handle local quota exhaustion, browser storage eviction, deleted browser data, and unsupported persistent storage with honest user-facing messages.

### Reduce Google API calls

Do not call Drive for every keystroke or tiny UI state update. Persist locally immediately, then batch cloud writes:
- debounce ordinary changes (configurable initial value 3–5 seconds after inactivity)
- enforce a maximum backup interval while editing (initial value around 30 seconds)
- flush on explicit Save, project exit, visibility/pagehide when possible, and before sign-out
- resume pending queue on online event and app startup
- use one manifest update for many caption/style/timeline mutations
- use checksums/file version tracking so unchanged media is not re-uploaded

Show truthful save states: Saved on this device, Waiting for internet, Syncing to Drive, Saved to Drive, Sync failed. “Saved to Drive” must only appear after Google confirms success.

## E. Bidirectional sync — Studio to Drive and Drive to Studio

Implement both directions:
1. Studio edits update the owner's Drive project manifest/assets after batching.
2. Changes made directly in the managed Drive folders/files are detected and reflected in the Studio project.

Use Drive Changes API:
- obtain and persist start page tokens
- register changes.watch notifications to a public HTTPS webhook on the Render backend
- validate webhook channel/resource identifiers and a high-entropy channel token
- notifications are only signals; call changes.list with the saved page token to retrieve actual changes
- process all pages, persist the next page token only after successful processing, and make processing idempotent
- detect file content updates, renames, moves, trash/deletion, and folder changes for managed files
- fetch updated project.json and reconcile it into local/cloud project state
- push a change notification to active clients (SSE/WebSocket or the existing supported mechanism)
- perform changes.list polling on app open and periodically as a fallback; webhooks are not guaranteed delivery
- renew watch channels before expiration and record expiry
- support a full reconciliation scan if page tokens become invalid or webhook delivery is missed

Implement conflict detection. Never blindly overwrite a newer external Drive change with a stale local snapshot. Compare Drive version/modifiedTime/ETag or an app-managed revision and local save sequence. If the local project has unsynced edits and Drive also changed, preserve both versions and provide a recoverable conflict copy or deterministic merge; do not discard either side. Prevent save loops when a change made by the app generates its own Drive notification.

The app should pick up external changes after the backend processes them; do not claim millisecond synchronization. Surface the latest Drive modified time and conflict status.

## F. Retention and automatic deletion

Default policies:
- Free Creator: 7 days
- Pro Creator: 14 weeks = 98 days

These are admin-configurable values, not hardcoded constants. Add retention settings to the existing Admin Control Center. Include:
- enable/disable cleanup
- Free Creator retention days (default 7)
- Pro Creator retention days (default 98)
- whether a policy change applies to already-uploaded assets or only new uploads
- which asset roles are covered
- last cleanup run, next run, deleted count, failures, and audit history

Default deletion scope should include original source videos, video proxies/derived video files, temporary render videos, and exported video files after their retention period. Keep project.json, captions, word timings, fonts/style settings, timeline, template selection and other non-video project metadata. Make audio-asset retention separately configurable so the owner can decide whether extracted audio is deleted with the source video.

Set expiresAt when each media asset is created, using the plan and policy active at upload time. Store role, uploadedAt, expiresAt, planAtUpload, policyVersion, and Drive file ID in the manifest/appProperties. Make cleanup idempotent, paginated, rate-limit-aware, retryable, and auditable. Permanently delete expired Drive media files (not merely move them to Trash if that would continue consuming quota). Never delete a project folder or project manifest as a side effect of media cleanup. After deletion, update manifest status so the project UI reports that the source media expired and requires re-upload before playback/rendering.

Implement a runnable cleanup command and tests. A reliable scheduled runner is required. Check what the current Render plan supports. Do not create a paid Render Cron Job or upgrade the service without owner approval. If the current Free service cannot provide a guaranteed scheduler, implement the cleanup job and document the precise external scheduling/plan action needed; do not label cleanup as guaranteed until a scheduler is configured. A best-effort in-process timer alone is not a guaranteed daily cleanup mechanism on a sleeping free web service.

## G. Admin UI and diagnostics

Add an owner-only Google Drive section to admin.html:
- Connect/Connect again/Disconnect
- true connection status and verified owner email
- Drive root folder status
- storage quota used/available
- last successful project sync
- last changes feed check and webhook channel expiry
- Free Creator and Pro Creator retention policy controls
- cleanup status/errors
- pending/conflicted sync counts
- safe diagnostic messages, never tokens

Only the verified owner may access these controls. The app admin identity is ganacaptionsstudio@gmail.com; Drive OAuth must match the separately configured GOOGLE_DRIVE_OWNER_EMAIL. Verify email_verified server-side on every admin API request; do not trust a frontend email check.

## H. Frontend behavior

- Customer sign-in remains separate from Drive owner authorization.
- Remove Drive scope request from customer Google sign-in and remove the default checked “Google Drive sync consent” that asks each customer for their Drive.
- Customers must not see “connect your personal Google Drive.”
- Automatically use central Gana Drive storage once the owner connection is configured.
- Project list loads from the customer's Drive user folder through authenticated backend APIs.
- Create, rename, archive, reopen, and delete project flows must update Drive consistently.
- Show local/cloud sync state and offline state visibly.
- On startup, restore local unsynced work first, then reconcile with the latest cloud version.
- If cloud and local states differ, use revision/conflict handling described above.

## I. Security, reliability and tests

Add automated tests for at least:
- OAuth state creation, expiry, replay rejection, and owner-session binding
- wrong owner email and unverified email rejection
- authorization code exchange and refresh token preservation
- encrypted token storage and restart/reload behavior
- no token or secret leaks in responses/logs/browser state
- customer isolation across two customer IDs
- Drive folder creation and project manifest CRUD
- resumable media upload behavior and retry
- manifest-only save does not upload video again
- batching/debounce and maximum backup interval
- IndexedDB autosave, refresh recovery, offline editing, reconnect queue replay
- local quota exceeded / persistence denied handling
- changes.list pagination and idempotency
- webhook verification, renewal and expired channels
- external Drive edit reconciliation
- conflict resolution without data loss
- Free 7-day and Pro 98-day expiry
- retention deletes media but preserves project manifest/captions/timings/settings
- cleanup retry/idempotency and audit log
- project reopen after refresh, logout/login, and on a second device (cloud-synced state)
- existing transcription, rough-cut, templates, timeline and export tests remain green

Run:
- npm run syntax-check
- npm test
- any new storage/auth/Drive integration tests
- git diff --check

Use mocked Google API responses for normal CI tests; do not make live paid Google API calls or access real customer data in tests. Add an owner-only non-destructive Drive connection test that can be run after credentials are configured.

## J. Deployment and owner handoff

Do not deploy or change the live Render branch. The Render service currently reports:
- service name: ganacaptionsstudio
- URL: https://ganacaptionsstudio.onrender.com
- deployed branch: deploy/render-docker-repair
- plan: Free
- runtime: Docker
- health check: /health

The feature branch is not the live branch. Verify the Dockerfile and start command match the backend entry point before describing deployment readiness.

At the end, report:
1. files changed and design decisions
2. test commands and actual results
3. what works without credentials
4. exact Render environment variable names still required (never ask the owner to paste secrets into chat)
5. exact Google Cloud Console settings:
   - Authorized JavaScript origin: https://ganacaptionsstudio.pages.dev
   - Authorized redirect URI: https://ganacaptionsstudio.onrender.com/auth/google/callback
   - Drive scope: https://www.googleapis.com/auth/drive.file
   - app owner-admin authorization, plus a Google identity check against GOOGLE_DRIVE_OWNER_EMAIL
6. whether durable token storage is possible on the current Render Free plan; if not, state the exact blocker and safe options without creating paid resources
7. whether a guaranteed scheduler is configured for retention cleanup; if not, state the required owner action
8. remaining limitations and any unimplemented behavior

Do not report a task as complete merely because UI buttons or placeholder APIs exist. Verify end-to-end behavior with mocked APIs and state clearly what still needs the owner's Google Cloud and Render configuration.

## Execution order

1. Audit feature branch and write a concise implementation plan.
2. Implement owner-only OAuth and secure durable token-vault abstraction.
3. Implement central Google Drive storage adapter and project manifest repository.
4. Wire backend project/media APIs to Drive and enforce customer ownership.
5. Implement IndexedDB local-first persistence and offline outbox.
6. Implement bidirectional Drive Changes API sync and conflict handling.
7. Implement configurable 7-day / 98-day retention and cleanup runner.
8. Update admin and customer UI to reflect the correct central-storage model.
9. Add tests, run the full suite, fix failures, and commit to feat/gdrive-primary-and-admin-center.
10. Provide exact handoff instructions. Do not deploy.

Start by inspecting the current branch and its tests. Do not stop after producing a plan; implement the work.
