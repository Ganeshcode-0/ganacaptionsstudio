/**
 * Gana Captions Studio — Centralized Frontend HTTP API Client
 * Supports timeout + AbortController cancellation, X-Request-Id tracing,
 * Bearer auth injection, normalized error messages, and zero secret storage.
 */

(function initGanaApiClient(globalScope) {
  function generateRequestId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `req_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  class ApiClientError extends Error {
    constructor(message, { status = 0, code = 'API_ERROR', requestId = '', details = null } = {}) {
      super(message);
      this.name = 'ApiClientError';
      this.status = status;
      this.code = code;
      this.requestId = requestId;
      this.details = details;
    }
  }

  class GanaApiClient {
    constructor(options = {}) {
      const cfg = options.config || globalScope.GANA_CONFIG || {};
      this.baseUrl = (options.baseUrl ?? cfg.apiBaseUrl ?? '').replace(/\/+$/, '');
      this.defaultTimeoutMs = options.timeoutMs || cfg.requestTimeoutMs || 30_000;
      this.fetchImpl = options.fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalScope) : null);
      this.getAccessToken = options.getAccessToken || (() => null);
      this.onUnauthorized = options.onUnauthorized || null;
    }

    async request(path, {
      method = 'GET',
      body,
      headers = {},
      timeoutMs = this.defaultTimeoutMs,
      signal,
      auth = false,
      retryOn401 = true,
      rawBody = false
    } = {}) {
      if (!this.fetchImpl) {
        throw new ApiClientError('Fetch API unavailable in this environment.', { code: 'NO_FETCH' });
      }

      const requestId = generateRequestId();
      if (signal?.aborted) {
        throw new ApiClientError('Request cancelled by user.', {
          status: 0,
          code: 'CANCELLED',
          requestId
        });
      }
      const controller = new AbortController();
      let timedOut = false;

      const onAbort = () => controller.abort(signal.reason || new Error('Cancelled'));
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      let timer = null;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);
      }

      const reqHeaders = {
        'X-Request-Id': requestId,
        ...headers
      };
      if (body !== undefined && !rawBody && !reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
      if (auth) {
        const token = await Promise.resolve(this.getAccessToken());
        if (!token) {
          if (timer) clearTimeout(timer);
          throw new ApiClientError('Authentication session required.', { status: 401, code: 'AUTH_REQUIRED', requestId });
        }
        reqHeaders.Authorization = `Bearer ${token}`;
      }

      try {
        const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers: reqHeaders,
          body: body === undefined ? undefined : (rawBody ? body : JSON.stringify(body)),
          signal: controller.signal
        });

        if (res.status === 401 && auth && retryOn401 && typeof this.onUnauthorized === 'function') {
          const refreshed = await this.onUnauthorized();
          if (refreshed) {
            return this.request(path, {
              method,
              body,
              headers,
              timeoutMs,
              signal,
              auth,
              retryOn401: false,
              rawBody
            });
          }
        }

        const text = await res.text();
        let data = {};
        if (text) {
          try { data = JSON.parse(text); } catch (_) { data = { raw: text }; }
        }

        if (!res.ok) {
          const errObj = data?.error || {};
          throw new ApiClientError(
            errObj.message || data?.message || `Request failed with HTTP ${res.status}`,
            {
              status: res.status,
              code: errObj.code || `HTTP_${res.status}`,
              requestId: errObj.requestId || requestId,
              details: errObj.details || null
            }
          );
        }

        return data;
      } catch (err) {
        if (err instanceof ApiClientError) throw err;
        if (timedOut) {
          throw new ApiClientError(`Request timed out after ${timeoutMs}ms`, {
            status: 504,
            code: 'TIMEOUT',
            requestId
          });
        }
        if (signal?.aborted) {
          throw new ApiClientError('Request cancelled by user.', {
            status: 0,
            code: 'CANCELLED',
            requestId
          });
        }
        throw new ApiClientError(`Backend unreachable (${err.message || 'Network error'})`, {
          status: 0,
          code: 'NETWORK_ERROR',
          requestId
        });
      } finally {
        if (timer) clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }

    getPublicConfig(options) {
      return this.request('/api/public-config', { method: 'GET', ...options });
    }

    getHealth(options) {
      return this.request('/health', { method: 'GET', ...options });
    }

    getDevProviderConfig(options) {
      return this.request('/api/config', { method: 'GET', ...options });
    }
  }

  globalScope.GanaApiClient = GanaApiClient;
  globalScope.ApiClientError = ApiClientError;
  globalScope.ganaApiClient = new GanaApiClient();

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GanaApiClient, ApiClientError, generateRequestId };
  }
})(typeof window !== 'undefined' ? window : globalThis);
