# Gana Captions Studio — Cloudflare R2 Storage Guide

Cloudflare R2 provides S3-compatible private object storage with **zero egress fees**, making it ideal for hosting user video uploads and audio extraction caches.

---

## 1. R2 Architecture & Security Principles

- **No Public Read**: Buckets remain completely private. No unauthorized public reads or anonymous uploads are permitted.
- **Signed Direct Upload**: Browsers upload media directly to R2 using AWS4-HMAC-SHA256 presigned URLs generated server-side. Media streams bypass the Render web server, saving CPU and bandwidth.
- **Deterministic Object Key Isolation**:
  Object keys strictly follow the owner-scoped convention:
  ```
  users/{userId}/projects/{projectId}/{assetRole}/{assetId}_{filename}
  ```
- **Zero AWS SDK Dependencies**: `R2StorageAdapter` (`backend/src/storage/r2.storage.js`) uses pure Node.js `crypto` to generate RFC-compliant AWS4 signatures, keeping the bundle lightweight and free of heavy external AWS SDKs.

---

## 2. Bucket Creation & Configuration

In the Cloudflare Dashboard:
1. Navigate to **R2 Object Storage**.
2. Create two buckets:
   - `gana-media-private`: Stores raw user video uploads, audio WAVs, and project media.
   - `gana-exports-private`: Stores finished exported MP4 videos.

### 2.1 CORS Rules
To allow direct browser uploads from your frontend domain, apply the following CORS rule to both buckets:

```json
[
  {
    "AllowedOrigins": [
      "https://ganacaptionsstudio.onrender.com",
      "http://localhost:3000",
      "http://127.0.0.1:3000"
    ],
    "AllowedMethods": [
      "GET",
      "PUT",
      "HEAD"
    ],
    "AllowedHeaders": [
      "Content-Type",
      "x-amz-content-sha256",
      "x-amz-date",
      "Authorization"
    ],
    "ExposeHeaders": [
      "ETag",
      "Content-Length"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

---

## 3. Environment Variables Configuration

Set these variables in your Render Web Service and Worker dashboards:

```env
R2_ACCOUNT_ID=your_cloudflare_account_id
R2_ACCESS_KEY_ID=your_r2_access_key_id
R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
R2_BUCKET_MEDIA=gana-media-private
R2_BUCKET_EXPORTS=gana-exports-private
R2_ENDPOINT=https://your_cloudflare_account_id.r2.cloudflarestorage.com
```

---

## 4. Direct Client Upload Lifecycle Flow

```
+----------+             +-------------------+             +------------------+
|  Client  |             |  Render Backend   |             |  Cloudflare R2   |
+----------+             +-------------------+             +------------------+
     |                             |                                 |
     | 1. POST /api/media/upload-url (fileName, size, role)         |
     |---------------------------->|                                 |
     |                             | 2. Validates ownership & quota  |
     |                             | 3. Computes AWS4 presigned PUT  |
     | 4. Returns { url, key }     |                                 |
     |<----------------------------|                                 |
     |                                                               |
     | 5. Direct PUT binary stream to R2 (bypasses Node.js server)  |
     |-------------------------------------------------------------->|
     |                                                               |
     | 6. POST /api/media/complete-upload (assetId)                  |
     |---------------------------->|                                 |
     |                             | 7. Marks asset status 'verified'|
     | 8. Upload Complete (200 OK) |                                 |
     |<----------------------------|                                 |
```
