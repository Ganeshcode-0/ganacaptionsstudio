/**
 * Gana Captions Studio — Direct Signed Upload Client (R2 / Supabase Storage)
 * Validates file type & size, computes SHA-256 checksum, uploads directly to signed
 * object URL with progress + AbortController cancellation, and confirms completion.
 * Never sends huge source video payloads via JSON API endpoints.
 */

(function initGanaUploadClient(globalScope) {
  const ALLOWED_EXTENSIONS = ['.mp4', '.webm', '.mov', '.wav', '.mp3'];
  const ALLOWED_MIME_PREFIXES = ['video/', 'audio/'];

  function getWebCrypto() {
    if (typeof globalScope !== 'undefined' && globalScope.crypto && globalScope.crypto.subtle) return globalScope.crypto;
    if (typeof crypto !== 'undefined' && crypto.subtle) return crypto;
    try {
      if (typeof require === 'function') return require('crypto').webcrypto;
    } catch (_) {}
    return null;
  }

  async function computeFileSha256Hex(file) {
    const webCrypto = getWebCrypto();
    if (!file || typeof file.arrayBuffer !== 'function' || !webCrypto || !webCrypto.subtle) {
      return null;
    }
    const buf = await file.arrayBuffer();
    const hash = await webCrypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  function validateMediaFile(file, maxBytes = 500 * 1024 * 1024) {
    if (!file || typeof file.size !== 'number' || file.size <= 0) {
      throw new Error('Selected file is empty or unreadable.');
    }
    if (file.size > maxBytes) {
      const limitMb = Math.round(maxBytes / (1024 * 1024));
      throw new Error(`File exceeds maximum supported upload size (${limitMb} MB).`);
    }
    const name = String(file.name || '').toLowerCase();
    const extValid = ALLOWED_EXTENSIONS.some(ext => name.endsWith(ext));
    const mimeValid = !file.type || ALLOWED_MIME_PREFIXES.some(p => file.type.startsWith(p));
    if (!extValid || !mimeValid) {
      throw new Error(`Unsupported media file format (${file.name || file.type}). Allowed: MP4, WebM, MOV, WAV, MP3.`);
    }
    return true;
  }

  class UploadClient {
    constructor(options = {}) {
      this.apiClient = options.apiClient || globalScope.ganaApiClient;
      this.config = options.config || globalScope.GANA_CONFIG || {};
      this.fetchImpl = options.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalScope) : null);
    }

    async uploadDirect({ projectId, file, assetRole = 'source_video', signal, onProgress }) {
      const maxBytes = this.config.maxUploadBytes || 500 * 1024 * 1024;
      validateMediaFile(file, maxBytes);

      if (onProgress) onProgress(5, 'Calculating file checksum...');
      const checksumSha256 = await computeFileSha256Hex(file);

      if (signal?.aborted) throw new Error('Upload cancelled.');
      if (onProgress) onProgress(15, 'Requesting private upload authorization...');

      const init = await this.apiClient.request('/api/media/upload-url', {
        method: 'POST',
        auth: true,
        signal,
        body: {
          projectId,
          fileName: file.name || 'video.mp4',
          mimeType: file.type || 'video/mp4',
          sizeBytes: file.size,
          assetRole
        }
      });

      if (!init?.upload?.url || !init?.asset?.id) {
        throw new Error('Backend did not return a signed upload URL.');
      }

      if (onProgress) onProgress(35, 'Uploading video to private cloud storage...');
      const putRes = await this.fetchImpl(init.upload.url, {
        method: 'PUT',
        headers: {
          'Content-Type': file.type || 'application/octet-stream'
        },
        body: file,
        signal
      });

      if (!putRes.ok) {
        throw new Error(`Cloud upload failed with status ${putRes.status}.`);
      }

      if (onProgress) onProgress(85, 'Verifying uploaded file integrity...');
      const confirmed = await this.apiClient.request('/api/media/complete-upload', {
        method: 'POST',
        auth: true,
        signal,
        body: {
          assetId: init.asset.id,
          ...(checksumSha256 ? { checksumSha256 } : {})
        }
      });

      if (onProgress) onProgress(100, 'Upload complete.');
      return confirmed.asset || init.asset;
    }
  }

  globalScope.UploadClient = UploadClient;
  globalScope.validateMediaFile = validateMediaFile;
  globalScope.ganaUploadClient = new UploadClient();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { UploadClient, validateMediaFile, computeFileSha256Hex, ALLOWED_EXTENSIONS };
  }
})(typeof window !== 'undefined' ? window : globalThis);
