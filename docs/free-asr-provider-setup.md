# Free-plan multi-provider ASR

This document describes the isolated multi-provider ASR implementation. Adding provider code does not activate provider usage. Free-plan routing is intentionally opt-in to prevent an app deploy from silently consuming paid or account-level trial credits.

## Current default

`FREE_ASR_PROVIDER_ALLOWLIST` defaults to:

```env
FREE_ASR_PROVIDER_ALLOWLIST=groq,deepgram
FREE_ASR_PROVIDER_PRIORITY=groq,deepgram
```

Groq remains first, with Deepgram as a permitted fallback. Do not change this on production until the owner has configured each provider key, checked each provider's billing dashboard, and approved the shared monthly budget.

## Enabling the requested Free-plan providers

After credentials and provider-level spending caps have been configured, set the following in the backend secret manager:

```env
FREE_ASR_PROVIDER_ALLOWLIST=groq,deepgram,cartesia,chariot,gnani,gemini35
FREE_ASR_PROVIDER_PRIORITY=groq,cartesia,chariot,gemini35,deepgram,gnani
```

Supported values are `groq`, `deepgram`, `cartesia`, `chariot`, `gnani`, and `gemini35`. The server rejects unknown IDs. An explicitly selected provider must be present in the allowlist and have credentials configured. Automatic routing filters by the selected language and configured credentials, then applies the priority order.

The new IDs remain disabled when the allowlist environment variable is omitted. This is intentional.

## Provider credentials

| Provider ID | Backend environment variables |
|---|---|
| `groq` | `GROQ_API_KEY` |
| `deepgram` | `DEEPGRAM_API_KEY` |
| `cartesia` | `CARTESIA_API_KEY` |
| `chariot` | `CHARIOT_API_KEY` |
| `gnani` | `GNANI_PRISMA_API_KEY` |
| `gemini35` | `GEMINI35_SERVICE_ACCOUNT_JSON_B64`, `GEMINI35_PROJECT_ID`, optional `GEMINI35_LOCATION` (defaults to `global`) |

For Gemini 3.5, the service-account JSON must be base64 encoded before being stored as `GEMINI35_SERVICE_ACCOUNT_JSON_B64`. Grant the service account only the required Vertex AI invocation permissions. Never put credentials in frontend configuration, localStorage, or source control.

## Important response and timing differences

| Provider | Adapter model / endpoint | Word timing in this adapter |
|---|---|---|
| Groq | Whisper Large-v3 | Native word timestamps from verbose JSON |
| Deepgram | Nova-3 | Native word timestamps |
| Cartesia | Ink-Whisper batch STT | Native only when the upstream `words` array is returned; otherwise no word timestamps |
| Chariot | Chariot ASR file endpoint | Provider-estimated timestamps; do not describe these as precise native alignment |
| Gnani | Prisma v3 | Transcript only; the adapter returns no word timestamps because public API docs do not define a word-timestamp response |
| Gemini 3.5 | Vertex AI `gemini-3.5-transcribe` | Native word offsets in VERBATIM mode; provider marks word timing as experimental |

No adapter is allowed to manufacture word timings when upstream does not return them. If a provider lacks word boundaries, the response carries `timing_source: "none"` and an empty `words` array. The editor must show a clear timing-unavailable state or pass the transcript through an approved aligner; it must not pretend word timings are native.

## Plan policy

- Free users can only use provider IDs in `FREE_ASR_PROVIDER_ALLOWLIST`.
- Pro/Creator paid plans currently use Sarvam Saaras v4 for the existing Indic workflow.
- The plan is derived from authenticated server-side subscription data. The browser cannot upgrade its own plan by supplying a query parameter.
- The direct transcription route reserves the user's monthly AI-minute quota before upstream processing and refunds the reservation if all provider attempts fail.
- A fallback is attempted only for explicit rate-limit, quota, or provider-not-configured errors. Ambiguous 5xx/network failures do not automatically trigger another paid transcription.
- Gnani is not an automatic caption fallback because its documented REST response is transcript-only. It may be selected explicitly for transcript-only use, but the current caption timeline cannot claim per-word timing from it.
- Cartesia's batch `/stt` endpoint uses Ink-Whisper and is billed at 1 credit per 2 seconds of audio. The marketed 111-minute free allowance refers to Ink-2; do not assume the same minute allowance applies to batch Ink-Whisper. The batch model supports a broad language list, but language must be specified because omitted language defaults to English.

## Cost and compliance

Provider trial quotas and promotional credits are tied to the platform's provider account, not to each Gana user. "Free plan" means Gana chooses to subsidize use within its own budget; it does not make every upstream request free.

Before enabling a provider for customers:
1. Confirm commercial API terms and permitted use for a multi-tenant product.
2. Add its key to the server-side secret manager.
3. Apply provider-level budget or spending controls wherever available.
4. Run a non-production audio benchmark for the required languages.
5. Verify word timing, code-mix, spelling, timeout, rate-limit, and quota behavior.
6. Add it to the Free-plan allowlist only after approval.

Gnani's trial playground or developer credits must not be assumed to be a commercial production allowance. Confirm a commercial API agreement for multi-tenant use before enabling `gnani`.

## Test policy

Adapter unit tests use mocked HTTP responses only. They do not send audio to real providers. Do not run `/api/test-connection` on a production key as part of CI; it may use a real upstream service and is not necessary for adapter contract tests.
