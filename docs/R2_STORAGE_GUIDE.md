# Gana Captions Studio — Storage & BYOS Guide

This guide details the storage architecture of Gana Captions Studio: **BYOS (Bring Your Own Storage) as the primary default**, with **Cloudflare R2 as an optional enterprise adapter**.

---

## 1. Storage Philosophy: Bring Your Own Storage (BYOS)

Gana Captions Studio is intentionally designed **not to hoard or permanently archive user video footage**.

1. **Local Mode (Default)**:
   - Media files reside in the creator's browser memory and IndexedDB.
   - Project metadata and caption cue JSON are saved locally or synchronized to PostgreSQL.
   - Video files do not upload to Gana cloud servers unless explicit server-side processing (e.g. AI transcription) is requested.
2. **User-Authorized Cloud Storage (BYOS)**:
   - Creators can connect their own **Google Drive**, **OneDrive**, or **Dropbox** accounts.
   - All cloud interactions require explicit OAuth consent.
   - Access tokens are kept strictly in server-side session memory or encrypted token stores—never leaked to browser localStorage or client bundles.
   - If a provider is not configured by the server owner, the API truthfully reports `NOT_CONFIGURED`. If unlinked, it reports `CONNECT_REQUIRED`.
3. **No Permanent Cloud Archiving**:
   - Gana Captions Studio does not maintain permanent video repositories for users.
   - Background workers stage media files temporarily in `os.tmpdir()/gana-captions/` during processing and unlink all temporary files upon completion.

---

## 2. Optional Enterprise Adapter: Cloudflare R2

Cloudflare R2 is an **optional S3-compatible adapter** available for self-hosted instances or enterprise teams requiring central storage.

> [!IMPORTANT]
> **R2 IS DISABLED BY DEFAULT**
> - The application boots and operates completely without R2 credentials.
> - R2 credentials are NOT required in `.env` or in Render environment variables for standard usage.
> - `r2Configured` reports `false` in `GET /api/public-config` when unconfigured.

### 2.1 Configuration (Only if Owner Chooses to Enable R2)
If you explicitly choose to enable R2:
```env
R2_ACCOUNT_ID=your_cloudflare_account_id
R2_ACCESS_KEY_ID=your_r2_access_key_id
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
R2_BUCKET_MEDIA=gana-media-private
R2_BUCKET_EXPORTS=gana-exports-private
R2_ENDPOINT=https://your_cloudflare_account_id.r2.cloudflarestorage.com
```

### 2.2 Direct Client Upload Flow (When R2 is Enabled)
When R2 is enabled:
- The server generates AWS4-HMAC-SHA256 presigned PUT URLs using pure Node.js `crypto`.
- Direct uploads stream from browser to R2 without loading the Node.js server.
- Buckets remain private with strict CORS rules restricting uploads to the authorized application origin.
