/**
 * Supabase Private Storage adapter targeting buckets:
 * `source-media`, `processed-media`, `exported-videos`, `user-assets`.
 * Enforces owner-prefixed object paths (`${userId}/${projectId}/...`) matching RLS policies.
 */

const { StorageAdapter, sanitizeFileName } = require('./storage-interface');
const { StorageError, ValidationError } = require('../errors/app-errors');

const PRIVATE_BUCKETS = Object.freeze({
  source_video: 'source-media',
  extracted_audio: 'processed-media',
  processed_media: 'processed-media',
  export_video: 'exported-videos',
  logo: 'user-assets'
});

class SupabaseStorageAdapter extends StorageAdapter {
  constructor(options = {}) {
    super();
    this.supabaseUrl = (options.supabaseUrl || '').replace(/\/+$/, '');
    this.serviceRoleKey = options.supabaseServiceRoleKey || '';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
    this.buckets = { ...PRIVATE_BUCKETS, ...(options.buckets || {}) };
  }

  requireConfigured() {
    if (!this.supabaseUrl || !this.serviceRoleKey) {
      throw new StorageError('Supabase Storage credentials (SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) are not configured.', {
        code: 'SUPABASE_STORAGE_NOT_CONFIGURED',
        statusCode: 500,
        expose: true
      });
    }
  }

  resolveBucket(assetRole, overrideBucket) {
    if (overrideBucket) return overrideBucket;
    return this.buckets[assetRole] || 'source-media';
  }

  buildUserObjectPath({ userId, projectId, assetId, fileName }) {
    if (!userId || !projectId || !assetId) {
      throw new ValidationError('userId, projectId, and assetId are required.');
    }
    return `${userId}/${projectId}/${assetId}_${sanitizeFileName(fileName)}`;
  }

  async storageFetch(apiPath, { method = 'GET', body, headers = {} } = {}) {
    this.requireConfigured();
    const res = await this.fetchImpl(`${this.supabaseUrl}/storage/v1${apiPath}`, {
      method,
      headers: {
        apikey: this.serviceRoleKey,
        Authorization: `Bearer ${this.serviceRoleKey}`,
        'Content-Type': 'application/json',
        ...headers
      },
      ...(body !== undefined ? { body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) } : {})
    });
    const text = await res.text();
    let data = {};
    if (text) {
      try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
    }
    if (!res.ok) {
      throw new StorageError(data?.message || data?.error || `Supabase Storage error HTTP ${res.status}`, {
        statusCode: res.status === 404 ? 404 : 502,
        expose: true
      });
    }
    return data;
  }

  async createSignedUploadUrl({ bucket, key }) {
    if (!bucket || !key) throw new ValidationError('bucket and key are required.');
    const encodedPath = key.split('/').map(encodeURIComponent).join('/');
    const data = await this.storageFetch(`/object/upload/sign/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: 'POST',
      body: {}
    });
    const relUrl = data.url || '';
    const fullUrl = relUrl.startsWith('http') ? relUrl : `${this.supabaseUrl}/storage/v1${relUrl}`;
    return { bucket, key, url: fullUrl, token: data.token || null };
  }

  async createSignedDownloadUrl({ bucket, key, expiresInSec = 300 }) {
    if (!bucket || !key) throw new ValidationError('bucket and key are required.');
    const encodedPath = key.split('/').map(encodeURIComponent).join('/');
    const data = await this.storageFetch(`/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: 'POST',
      body: { expiresIn: expiresInSec }
    });
    const relUrl = data.signedURL || data.signedUrl || '';
    const fullUrl = relUrl.startsWith('http') ? relUrl : `${this.supabaseUrl}/storage/v1${relUrl}`;
    return { bucket, key, url: fullUrl, expiresInSec };
  }

  async headObject({ bucket, key }) {
    const encodedPath = key.split('/').map(encodeURIComponent).join('/');
    const data = await this.storageFetch(`/object/info/authenticated/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: 'GET'
    });
    return {
      bucket,
      key,
      sizeBytes: Number(data?.metadata?.size || data?.size || 0),
      mimeType: data?.metadata?.mimetype || ''
    };
  }

  async deleteObject({ bucket, key }) {
    const encodedPath = key.split('/').map(encodeURIComponent).join('/');
    await this.storageFetch(`/object/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: 'DELETE'
    });
    return { deleted: true, bucket, key };
  }
}

module.exports = {
  PRIVATE_BUCKETS,
  SupabaseStorageAdapter
};
