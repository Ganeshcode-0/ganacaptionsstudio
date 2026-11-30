/**
 * Cloudflare R2 (S3-compatible) private storage adapter using pure Node crypto AWS4-HMAC-SHA256
 * presigned URLs & REST calls with zero external SDK dependencies.
 */

const crypto = require('crypto');
const { StorageAdapter } = require('./storage-interface');
const { StorageError, ValidationError } = require('../errors/app-errors');

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function getSigningKey(secretKey, dateStamp, region = 'auto', service = 's3') {
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}

function encodeR2Path(key) {
  return String(key).split('/').map(seg => encodeURIComponent(seg)).join('/');
}

class R2StorageAdapter extends StorageAdapter {
  constructor(options = {}) {
    super();
    this.endpoint = options.endpoint || '';
    this.accessKeyId = options.accessKeyId || '';
    this.secretAccessKey = options.secretAccessKey || '';
    this.bucketMedia = options.bucketMedia || '';
    this.bucketExports = options.bucketExports || '';
    this.region = options.region || 'auto';
    this.fetchImpl = options.fetchImpl || globalThis.fetch;
  }

  requireConfigured(bucket) {
    if (!this.endpoint || !this.accessKeyId || !this.secretAccessKey || !bucket) {
      throw new StorageError('Cloudflare R2 credentials or bucket are not configured.', {
        code: 'R2_NOT_CONFIGURED',
        statusCode: 500,
        expose: true
      });
    }
  }

  /**
   * Generates a canonical AWS4-HMAC-SHA256 query-signed presigned URL for PutObject, GetObject, or UploadPart.
   */
  createPresignedUrl({ method = 'GET', bucket, key, expiresInSec = 300, queryParams = {}, now = new Date() }) {
    const targetBucket = bucket || this.bucketMedia;
    this.requireConfigured(targetBucket);
    if (!key) throw new ValidationError('Object key is required for R2 presigned URL.');

    const endpointUrl = new URL(this.endpoint);
    const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = iso.slice(0, 8);
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;
    const canonicalUri = `/${encodeURIComponent(targetBucket)}/${encodeR2Path(key)}`;

    const params = {
      ...queryParams,
      'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
      'X-Amz-Credential': `${this.accessKeyId}/${credentialScope}`,
      'X-Amz-Date': iso,
      'X-Amz-Expires': String(expiresInSec),
      'X-Amz-SignedHeaders': 'host'
    };

    const canonicalQuery = Object.keys(params)
      .sort()
      .map(k => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`)
      .join('&');

    const canonicalHeaders = `host:${endpointUrl.host}\n`;
    const canonicalRequest = [
      method.toUpperCase(),
      canonicalUri,
      canonicalQuery,
      canonicalHeaders,
      'host',
      'UNSIGNED-PAYLOAD'
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      iso,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const signingKey = getSigningKey(this.secretAccessKey, dateStamp, this.region, 's3');
    const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

    return {
      url: `${endpointUrl.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`,
      key,
      bucket: targetBucket,
      expiresInSec
    };
  }

  async createSignedUploadUrl({ bucket, key, expiresInSec = 300, now }) {
    return this.createPresignedUrl({ method: 'PUT', bucket, key, expiresInSec, now });
  }

  async createSignedDownloadUrl({ bucket, key, expiresInSec = 300, now }) {
    return this.createPresignedUrl({ method: 'GET', bucket, key, expiresInSec, now });
  }

  async createMultipartPartUrl({ bucket, key, uploadId, partNumber, expiresInSec = 300, now }) {
    if (!uploadId || !Number.isInteger(partNumber) || partNumber < 1) {
      throw new ValidationError('Valid uploadId and partNumber >= 1 are required.');
    }
    return this.createPresignedUrl({
      method: 'PUT',
      bucket,
      key,
      expiresInSec,
      queryParams: { partNumber: String(partNumber), uploadId },
      now
    });
  }

  async signedRestRequest({ method, bucket, key, query = '', body = Buffer.alloc(0), contentType }) {
    const targetBucket = bucket || this.bucketMedia;
    this.requireConfigured(targetBucket);

    const endpointUrl = new URL(this.endpoint);
    const now = new Date();
    const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = iso.slice(0, 8);
    const canonicalUri = `/${encodeURIComponent(targetBucket)}/${encodeR2Path(key)}`;
    const payloadHash = sha256Hex(body);
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;

    const headersToSign = {
      host: endpointUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': iso
    };
    const signedHeaderNames = Object.keys(headersToSign).sort().join(';');
    const canonicalHeaders = Object.keys(headersToSign).sort().map(k => `${k}:${headersToSign[k]}\n`).join('');

    const canonicalRequest = [
      method.toUpperCase(),
      canonicalUri,
      query,
      canonicalHeaders,
      signedHeaderNames,
      payloadHash
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      iso,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const signingKey = getSigningKey(this.secretAccessKey, dateStamp, this.region, 's3');
    const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

    const reqHeaders = {
      'x-amz-date': iso,
      'x-amz-content-sha256': payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames}, Signature=${signature}`
    };
    if (contentType) reqHeaders['Content-Type'] = contentType;

    const fullUrl = `${endpointUrl.origin}${canonicalUri}${query ? `?${query}` : ''}`;
    const res = await this.fetchImpl(fullUrl, {
      method,
      headers: reqHeaders,
      ...(method === 'GET' || method === 'HEAD' || method === 'DELETE' ? {} : { body })
    });
    const text = await res.text();
    if (!res.ok) {
      throw new StorageError(`R2 ${method} failed with HTTP ${res.status}`, {
        statusCode: res.status === 404 ? 404 : 502,
        expose: true
      });
    }
    return { status: res.status, headers: res.headers, text };
  }

  async initiateMultipartUpload({ bucket, key }) {
    const res = await this.signedRestRequest({ method: 'POST', bucket, key, query: 'uploads=' });
    const match = res.text.match(/<UploadId>([^<]+)<\/UploadId>/);
    if (!match) throw new StorageError('R2 CreateMultipartUpload missing UploadId.');
    return { uploadId: match[1], key, bucket: bucket || this.bucketMedia };
  }

  async completeMultipartUpload({ bucket, key, uploadId, parts }) {
    if (!uploadId || !Array.isArray(parts) || parts.length === 0) {
      throw new ValidationError('uploadId and non-empty parts array are required.');
    }
    const xmlParts = [...parts]
      .sort((a, b) => a.partNumber - b.partNumber)
      .map(p => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${p.etag}</ETag></Part>`)
      .join('');
    const xmlBody = Buffer.from(`<CompleteMultipartUpload>${xmlParts}</CompleteMultipartUpload>`, 'utf8');
    await this.signedRestRequest({
      method: 'POST',
      bucket,
      key,
      query: `uploadId=${encodeURIComponent(uploadId)}`,
      body: xmlBody,
      contentType: 'application/xml'
    });
    return { completed: true, key, uploadId };
  }

  async abortMultipartUpload({ bucket, key, uploadId }) {
    await this.signedRestRequest({
      method: 'DELETE',
      bucket,
      key,
      query: `uploadId=${encodeURIComponent(uploadId)}`
    });
    return { aborted: true, key, uploadId };
  }

  async headObject({ bucket, key }) {
    const res = await this.signedRestRequest({ method: 'HEAD', bucket, key });
    const size = Number(res.headers.get?.('content-length') || 0);
    return { key, sizeBytes: size, etag: res.headers.get?.('etag') || '' };
  }

  async deleteObject({ bucket, key } = {}) {
    await this.signedRestRequest({ method: 'DELETE', bucket, key });
    return { deleted: true, key };
  }

  async getObject(keyOrOptions) {
    const key = typeof keyOrOptions === 'string' ? keyOrOptions : keyOrOptions.key;
    const bucket = typeof keyOrOptions === 'string' ? this.bucketMedia : (keyOrOptions.bucket || this.bucketMedia);
    const targetBucket = bucket || this.bucketMedia;
    this.requireConfigured(targetBucket);

    const endpointUrl = new URL(this.endpoint);
    const now = new Date();
    const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = iso.slice(0, 8);
    const canonicalUri = `/${encodeURIComponent(targetBucket)}/${encodeR2Path(key)}`;
    const payloadHash = sha256Hex(Buffer.alloc(0));
    const credentialScope = `${dateStamp}/${this.region}/s3/aws4_request`;

    const headersToSign = {
      host: endpointUrl.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': iso
    };
    const signedHeaderNames = Object.keys(headersToSign).sort().join(';');
    const canonicalHeaders = Object.keys(headersToSign).sort().map(k => `${k}:${headersToSign[k]}\n`).join('');

    const canonicalRequest = [
      'GET',
      canonicalUri,
      '',
      canonicalHeaders,
      signedHeaderNames,
      payloadHash
    ].join('\n');

    const stringToSign = [
      'AWS4-HMAC-SHA256',
      iso,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const signingKey = getSigningKey(this.secretAccessKey, dateStamp, this.region, 's3');
    const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

    const reqHeaders = {
      'x-amz-date': iso,
      'x-amz-content-sha256': payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${this.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaderNames}, Signature=${signature}`
    };

    const fullUrl = `${endpointUrl.origin}${canonicalUri}`;
    const res = await this.fetchImpl(fullUrl, {
      method: 'GET',
      headers: reqHeaders
    });
    if (!res.ok) {
      throw new StorageError(`R2 GET failed with HTTP ${res.status}`, {
        statusCode: res.status === 404 ? 404 : 502,
        expose: true
      });
    }
    const arrayBuffer = await res.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async putObject(keyOrOptions, bufferArg, contentTypeArg) {
    let key, bucket, body, contentType;
    if (typeof keyOrOptions === 'string') {
      key = keyOrOptions;
      bucket = this.bucketMedia;
      body = bufferArg || Buffer.alloc(0);
      contentType = contentTypeArg || 'application/octet-stream';
    } else {
      key = keyOrOptions.key;
      bucket = keyOrOptions.bucket || this.bucketMedia;
      body = keyOrOptions.body || bufferArg || Buffer.alloc(0);
      contentType = keyOrOptions.contentType || contentTypeArg || 'application/octet-stream';
    }

    await this.signedRestRequest({
      method: 'PUT',
      bucket,
      key,
      body,
      contentType
    });
    return { ok: true, key, bucket };
  }
}

module.exports = { R2StorageAdapter };
