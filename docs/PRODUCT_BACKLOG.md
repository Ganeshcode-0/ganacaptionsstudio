# Gana Captions Studio — Prioritized Product Backlog

> **Current owner decisions (2026-12-30) take precedence:** ElevenLabs Scribe only for every plan, no fallback; all 16 canonical templates customer-accessible with no five-template cap; separate central Drive owner account; Supabase auth/PostgreSQL metadata only; Free retention 7 days and paid retention 98 days; no live Razorpay until approved live IDs and keys are supplied.

| Priority | Workstream | Current requirement | Status |
|---|---|---|---|
| P0 | Customer transcription | ElevenLabs Scribe `scribe_v1` only on all plans; direct API, queue worker and Rough Cut reject alternate engines; no fallback. | IMPLEMENTED on development branch; CI verification pending |
| P0 | Caption templates | Complete 16-template catalogue with search; preserve IDs and project compatibility. No five-item restriction. | IMPLEMENTED on development branch; CI verification pending |
| P0 | Central storage | Owner-authorized central Google Drive for primary media; customer-isolated data; encrypted durable owner token; resumable upload and conflict handling. | Backend present; live end-to-end verification required |
| P0 | Quotas and retention | Free 200 MB / 7 days; paid 98 days; server-side plan storage and per-file limits; Team values remain unapproved. | Updated on development branch; CI verification pending |
| P0 | Production safety | Cloudflare Pages + Render, both tracking `deploy/render-docker-repair`; promote only a verified commit. No live billing or paid infrastructure without approval. | Pipeline exists; candidate not yet promoted |
| P1 | Premium Captions editor | Per-word editing/timing, global and individual styling, multi-layer templates, real timeline trim/move/split, dockable panels and preview/export parity. | Implementation present; full browser QA remains |
| P1 | AI Rough Cut | Separate workspace, script matching, transcript-aware suggestions, manual review, multi-track timeline, B-roll, punch-in, undo/redo and genuine MP4 rendering. Cloud ASR uses ElevenLabs Scribe. | Workspace/render pipeline present; full live QA remains |
| P1 | Export | MP4 only when renderer actually outputs MP4; preserve A/V sync, timing, aspect, fonts, styles and animation; verify with FFprobe. | Export paths/tests present; real-browser/media QA required |
| P1 | Project lifecycle | Persistent Open/Rename/Duplicate/Delete; customer isolation; autosave, reconnect, offline retry and conflict recovery. | Existing modules present; audit actions in browser |
| P2 | Design finishing | Searchable animation presets, advanced colour wheel/saturation picker, movable Captions/Templates panels, refined export UI, SFX and timeline controls. | Partial; interaction/visual QA remains |
| P2 | Marketplace and teams | Private/free/paid creator templates, ownership and entitlement enforcement; four-member Team workspace and shared usage. | Partial; requires implementation audit |
| P2 | Admin and operations | Customer/plan/usage/storage, font review, templates, audit/security, retention and health. Secret values never appear in customer UI. | Backend modules present; verify screens and operations |
| BLOCKED | Live billing | Razorpay production plan IDs, live keys, webhook secret and owner launch approval. | BLOCKED — no live IDs/authorization |
| BLOCKED | Team storage policy | Team customer storage and per-file cap. | BLOCKED — owner has not supplied values |

## Release acceptance

A feature is VERIFIED only when the current branch CI passes and the relevant browser/API/media workflow has evidence. Distinguish unit tests, mocked provider tests, browser tests, live external API tests and production health checks. Never claim a live ElevenLabs call, Drive owner token, MP4 render or payment works based only on a mock.
