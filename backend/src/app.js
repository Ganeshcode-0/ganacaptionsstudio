/**
 * Unified backend HTTP application connecting authentication, authorization,
 * repositories, storage, provider registry, job queue, entitlements, and Razorpay billing.
 *
 * Designed to mount cleanly behind canonical root `server.js` once PR #5 + Batch A complete.
 */

const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { attachRequestId } = require('./middleware/request-id');
const { createRateLimiter } = require('./middleware/rate-limit');
const { readRawBody, readJsonBody } = require('./middleware/validation');
const { sendJsonError } = require('./middleware/error-handler');
const { createAuthMiddleware } = require('./middleware/authentication');
const { requireRole } = require('./middleware/authorization');
const { createLogger } = require('./utils/logger');
const { buildOwnedObjectKey } = require('./storage/storage-interface');
const {
  validateProjectCreate,
  validateUploadUrlRequest,
  validateTranscriptionRequest,
  validateTranslationRequest,
  validateCheckoutRequest,
  validateVerifyPaymentPayload,
  validatePagination
} = require('./schemas/api-schemas');
const { AppError, ForbiddenError, NotFoundError, ValidationError } = require('./errors/app-errors');
const { handleRazorpayWebhook, runPaymentReconciliation } = require('./billing/webhook-handler');
const { ByosProviderManager } = require('./storage/byos-provider');
const { RoughCutStudioService, NleBridgeService } = require('./workflows/workflows');
const { buildCompositingPlan } = require('./roughcut/timeline-document');
const { ModelRegistry } = require('./models/model-registry');
const { PythonSidecarClient } = require('./models/python-sidecar-client');
const { IndicXlitAdapter } = require('./roughcut/indic-xlit');
const { normalizeTranscript } = require('./roughcut/transcript-pipeline');

function createBackendApp(deps = {}) {
  const config = deps.config;
  const logger = deps.logger || createLogger({ service: 'gana-api' });
  const rateLimiter = deps.rateLimiter || createRateLimiter({ maxRequests: 120, windowMs: 60_000 });
  const authMiddleware = deps.authMiddleware || createAuthMiddleware({
    supabaseUrl: config?.supabase?.url,
    supabasePublishableKey: config?.supabase?.publishableKey,
    jwtSecret: config?.supabase?.jwtSecret,
    fetchImpl: deps.fetchImpl
  });

  const authService = deps.authService;
  const projectRepo = deps.projectRepo;
  const storage = deps.storage;
  const queue = deps.queue;
  const providerRegistry = deps.providerRegistry;
  const entitlementService = deps.entitlementService;
  const planCatalog = deps.planCatalog;
  const billingService = deps.billingService;
  const billingStore = deps.billingStore;
  const gateway = deps.gateway;
  const byosManager = deps.byosManager || new ByosProviderManager({ config: config?.byos });
  const modelRegistry = deps.modelRegistry || new ModelRegistry();
  const sidecarClient = deps.sidecarClient || new PythonSidecarClient();
  const indicXlit = new IndicXlitAdapter({ modelRegistry });
  const roughCutService = deps.roughCutService || new RoughCutStudioService({
    projectRepo,
    mediaTools: deps.mediaTools,
    storage,
    providerRegistry,
    modelRegistry,
    sidecarClient
  });
  const maxBodyBytes = (config?.maxUploadSizeMb || 200) * 1024 * 1024;
  let shuttingDown = false;

  const frontendDir = deps.frontendDir || path.resolve(__dirname, '../..');
  const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.mp4': 'video/mp4',
    '.wav': 'audio/wav',
    '.mp3': 'audio/mpeg',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.txt': 'text/plain; charset=utf-8'
  };

  async function tryServeStatic(reqPath, res) {
    let relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const safeRel = path.normalize(relPath).replace(/^(\.\.[\/\\])+/, '');
    let target = path.join(frontendDir, safeRel);
    const resolvedRel = path.relative(frontendDir, target);
    if (resolvedRel.startsWith('..') || path.isAbsolute(resolvedRel)) {
      return false;
    }

    try {
      let stats = await fsp.stat(target);
      if (stats.isDirectory()) {
        target = path.join(target, 'index.html');
        stats = await fsp.stat(target);
      }
      const ext = path.extname(target).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stats.size,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
      });
      fs.createReadStream(target).pipe(res);
      return true;
    } catch (_) {
      if (!path.extname(reqPath) && reqPath !== '/health' && reqPath !== '/ready') {
        const indexPath = path.join(frontendDir, 'index.html');
        try {
          const indexStats = await fsp.stat(indexPath);
          res.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Length': indexStats.size,
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY',
            'Cache-Control': 'no-cache'
          });
          fs.createReadStream(indexPath).pipe(res);
          return true;
        } catch (_) {}
      }
      return false;
    }
  }

  function applyCorsHeaders(req, res) {
    const origin = req.headers.origin;
    const allowed = config?.allowedFrontendOrigins || [];
    if (origin) {
      let sameOrigin = false;
      const reqHost = req.headers.host;
      if (reqHost && !reqHost.includes('*')) {
        try {
          sameOrigin = new URL(origin).host === reqHost;
        } catch (_) {}
      }
      if (!sameOrigin && !allowed.includes(origin)) {
        throw new ForbiddenError('CORS origin not allowed.');
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Id');
    }
  }

  function sendJson(res, statusCode, payload) {
    res.writeHead(statusCode, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(payload));
  }

  async function handleRequest(req, res) {
    const requestId = attachRequestId(req, res);
    try {
      applyCorsHeaders(req, res);
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }

      if (shuttingDown) {
        return sendJson(res, 503, { success: false, error: { code: 'SHUTTING_DOWN', message: 'Server is draining.' } });
      }

      const clientIp = req.socket?.remoteAddress || 'unknown';
      rateLimiter.check(`${clientIp}:${req.url}`);

      const urlObj = new URL(req.url, 'http://localhost');
      const pathname = urlObj.pathname;
      const method = req.method.toUpperCase();

      // Health & Readiness Probes
      if (pathname === '/health' && method === 'GET') {
        return sendJson(res, 200, { ok: true, status: 'alive', requestId });
      }
      if (pathname === '/ready' && method === 'GET') {
        const effectiveStorageMode = config?.storageMode || 'local-first';
        const readyChecks = {
          authConfigured: Boolean(config?.supabase?.url || config?.supabase?.jwtSecret),
          databaseConfigured: Boolean(config?.databaseUrl || projectRepo),
          storageReady: effectiveStorageMode === 'local-first' || Boolean(storage),
          queueReady: Boolean(queue),
          providersReady: Boolean(providerRegistry)
        };
        const isReady = readyChecks.storageReady && readyChecks.queueReady && readyChecks.providersReady;
        return sendJson(res, isReady ? 200 : 503, { ok: isReady, checks: readyChecks, requestId });
      }

      // Safe Public Config (NEVER includes service_role or private API keys)
      if (pathname === '/api/public-config' && method === 'GET') {
        const effectiveStorageMode = config?.storageMode || 'local-first';
        const r2Configured = Boolean(
          effectiveStorageMode === 'optional-r2' &&
          config?.enableOptionalR2Archive &&
          config?.r2?.endpoint &&
          config?.r2?.accessKeyId &&
          config?.r2?.bucketMedia
        );
        return sendJson(res, 200, {
          success: true,
          supabaseUrl: config?.supabase?.url || '',
          supabasePublishableKey: config?.supabase?.publishableKey || '',
          razorpayMode: config?.razorpay?.mode || 'test',
          providers: providerRegistry ? providerRegistry.listStatus() : {},
          storage: {
            mode: effectiveStorageMode,
            localFirst: effectiveStorageMode === 'local-first',
            r2Configured,
            byosProviders: byosManager.listUserProviders('anonymous')
          }
        });
      }

      // Serve Static Frontend Assets (GET requests not prefixed with /api/)
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        const served = await tryServeStatic(pathname, res);
        if (served) return;
        throw new NotFoundError(`Endpoint GET ${pathname} not found.`);
      }

      // Auth Routes (Gana account registration and login are intentionally deferred)
      if (pathname === '/api/auth/register' && method === 'POST') {
        return sendJson(res, 501, {
          success: false,
          error: {
            code: 'AUTH_DEFERRED',
            message: 'Gana account registration and login are intentionally deferred. Gana Captions Studio operates in local-first mode without requiring account creation.'
          }
        });
      }
      if (pathname === '/api/auth/login' && method === 'POST') {
        return sendJson(res, 501, {
          success: false,
          error: {
            code: 'AUTH_DEFERRED',
            message: 'Gana account registration and login are intentionally deferred. Gana Captions Studio operates in local-first mode without requiring account creation.'
          }
        });
      }
      if (pathname === '/api/auth/refresh' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const data = await authService.refresh(body.refresh_token || body.refreshToken);
        return sendJson(res, 200, { success: true, data });
      }
      if (pathname === '/api/auth/forgot-password' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const data = await authService.forgotPassword(body.email, body.redirectTo);
        return sendJson(res, 200, { success: true, data });
      }
      if (pathname === '/api/auth/reset-password' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const authHeader = req.headers.authorization || '';
        const token = authHeader.replace(/^Bearer\s+/i, '').trim() || body.accessToken;
        const data = await authService.resetPassword(token, body.password || body.newPassword);
        return sendJson(res, 200, { success: true, data });
      }
      if (pathname === '/api/auth/logout' && method === 'POST') {
        const user = await authMiddleware.authenticateRequest(req);
        const token = req.headers.authorization.replace(/^Bearer\s+/i, '').trim();
        await authService.logout(token);
        return sendJson(res, 200, { success: true, userId: user.id });
      }
      if ((pathname === '/api/auth/me' || pathname === '/api/users/me') && method === 'GET') {
        const user = await authMiddleware.authenticateRequest(req);
        const profile = await authService.getProfile(user.id);
        return sendJson(res, 200, { success: true, user: { id: user.id, email: user.email, role: user.role, ...profile } });
      }
      if (pathname === '/api/users/me' && method === 'PATCH') {
        const user = await authMiddleware.authenticateRequest(req);
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const updated = await authService.updateProfile(user.id, body);
        return sendJson(res, 200, { success: true, profile: updated });
      }
      if (pathname === '/api/users/me' && method === 'DELETE') {
        const user = await authMiddleware.authenticateRequest(req);
        const resDel = await authService.deleteAccount(user.id);
        return sendJson(res, 200, { success: true, ...resDel });
      }

      // Public Plans Catalog
      if (pathname === '/api/plans' && method === 'GET') {
        return sendJson(res, 200, { success: true, plans: planCatalog.listPlans() });
      }

      // Public Read-Only Model Registry & Rough-Cut Capabilities (never exposes keys/tokens)
      if (pathname === '/api/models/registry' && method === 'GET') {
        const [registry, sidecar] = await Promise.all([
          modelRegistry.listModels(),
          sidecarClient.getStatus()
        ]);
        return sendJson(res, 200, {
          success: true,
          cacheDir: registry.cacheDir,
          models: registry.models,
          excludedModels: registry.excludedModels,
          sidecar
        });
      }

      if (pathname === '/api/rough-cut/capabilities' && method === 'GET') {
        return sendJson(res, 200, {
          success: true,
          transcription: roughCutService.transcriptPipeline.getCapabilities()
        });
      }

      // Raw-Body Signed Razorpay Webhook (unauthenticated externally; verified via raw Buffer HMAC)
      if (pathname === '/api/webhooks/razorpay' && method === 'POST') {
        const rawBodyBuffer = await readRawBody(req, { maxBytes: 512 * 1024 });
        const result = await handleRazorpayWebhook({
          rawBodyBuffer,
          signatureHeader: req.headers['x-razorpay-signature'],
          eventIdHeader: req.headers['x-razorpay-event-id'],
          webhookSecret: config?.razorpay?.webhookSecret || '',
          previousWebhookSecret: config?.razorpay?.webhookSecretPrevious || '',
          rotationUntilIso: config?.razorpay?.webhookRotationUntil || '',
          store: billingStore,
          entitlementStore: entitlementService?.store
        });
        return sendJson(res, 200, { success: true, ...result });
      }

      // Fail-closed local stateless helper: permits unauthenticated requests ONLY when auth is intentionally deferred
      // and no Authorization header is sent; if auth is configured or Authorization header is sent, validates strictly.
      const authenticateOrLocalStateless = async () => {
        const authConfigured = Boolean(config?.supabase?.url || config?.supabase?.jwtSecret);
        if (req.headers.authorization || authConfigured) {
          return authMiddleware.authenticateRequest(req);
        }
        return { id: 'local-offline', email: 'local@ganacaptions.local', role: 'authenticated', isLocalAnonymous: true };
      };

      // Local-first Ephemeral Transliteration (IndicXlit — strictly separate from translation)
      if (pathname === '/api/rough-cut/indic-xlit' && method === 'POST') {
        await authenticateOrLocalStateless();
        const body = await readJsonBody(req, { maxBytes: 256 * 1024 });
        const result = await indicXlit.transliterateText(body.text || '', {
          targetScript: body.targetScript || 'tenglish',
          language: body.language || body.sourceLanguage || 'te'
        });
        return sendJson(res, 200, { success: true, ...result });
      }

      // Local-first Ephemeral Media Transcription (multipart-free JSON/base64 bounded buffer; cleans temp WAV immediately)
      if (pathname === '/api/rough-cut/transcribe-ephemeral' && method === 'POST') {
        await authenticateOrLocalStateless();
        const body = await readJsonBody(req, { maxBytes: Math.min(maxBodyBytes, 150 * 1024 * 1024) });
        if (body.filePath !== undefined || body.url !== undefined || body.mediaUrl !== undefined || body.objectKey !== undefined) {
          throw new ValidationError('Arbitrary file paths, object keys, and remote URLs are forbidden.');
        }
        if (!body.audioBase64 || typeof body.audioBase64 !== 'string') {
          throw new ValidationError('audioBase64 is required for ephemeral transcription.');
        }
        const mediaBuffer = Buffer.from(body.audioBase64, 'base64');
        if (!mediaBuffer || mediaBuffer.length === 0) {
          throw new ValidationError('Decoded media buffer is empty.');
        }
        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) controller.abort();
        });
        let audioBuffer = mediaBuffer;
        const mimeType = String(body.mimeType || '').toLowerCase();
        if (deps.mediaTools && typeof deps.mediaTools.extractAudio === 'function' && !mimeType.includes('wav')) {
          const extracted = await deps.mediaTools.extractAudio(mediaBuffer, { signal: controller.signal });
          audioBuffer = extracted.audioBuffer;
        }
        const transcript = await roughCutService.transcriptPipeline.transcribeBuffer(audioBuffer, {
          provider: body.provider || 'faster-whisper',
          model: body.model || 'tiny',
          language: body.language || 'auto',
          allowDownload: Boolean(body.allowDownload),
          durationSec: Number(body.durationSec) || undefined,
          signal: controller.signal
        });
        return sendJson(res, 200, { success: true, transcript });
      }

      // Local-first Ephemeral Multi-Track Rough Cut MP4 Render
      if (pathname === '/api/rough-cut/render-ephemeral' && method === 'POST') {
        await authenticateOrLocalStateless();
        const body = await readJsonBody(req, { maxBytes: Math.min(maxBodyBytes, 180 * 1024 * 1024) });
        if (body.filePath !== undefined || body.url !== undefined || body.mediaUrl !== undefined || body.objectKey !== undefined) {
          throw new ValidationError('Arbitrary file paths, object keys, and remote URLs are forbidden.');
        }
        if (!deps.mediaTools || typeof deps.mediaTools.renderMultiTrackRoughCut !== 'function') {
          throw new AppError('FFmpeg multi-track rendering pipeline is unavailable.', {
            code: 'FFMPEG_UNAVAILABLE',
            statusCode: 503,
            expose: true
          });
        }
        const compPlan = body.timelineDocument
          ? buildCompositingPlan(body.timelineDocument)
          : body.compositingPlan;
        if (!compPlan || !Array.isArray(compPlan.videoLayers) || compPlan.videoLayers.length === 0) {
          throw new ValidationError('Non-empty timelineDocument or compositingPlan with videoLayers is required.');
        }
        const rawAssets = Array.isArray(body.assets) ? body.assets : [];
        if (rawAssets.length === 0) {
          throw new ValidationError('At least one encoded media asset buffer is required in assets[].');
        }
        const assetMap = new Map();
        for (const item of rawAssets) {
          if (!item?.assetId || !item?.dataBase64) {
            throw new ValidationError('Each item in assets[] must provide assetId and dataBase64.');
          }
          if (item.filePath !== undefined || item.url !== undefined || item.objectKey !== undefined) {
            throw new ValidationError('Arbitrary file paths, object keys, and remote URLs are forbidden inside assets[].');
          }
          const buf = Buffer.from(item.dataBase64, 'base64');
          if (!buf.length) throw new ValidationError(`Asset "${item.assetId}" decoded to empty buffer.`);
          assetMap.set(String(item.assetId), buf);
        }

        const controller = new AbortController();
        res.on('close', () => {
          if (!res.writableFinished) controller.abort();
        });
        const renderOut = await deps.mediaTools.renderMultiTrackRoughCut(compPlan, assetMap, {
          ...(body.options || {}),
          signal: controller.signal
        });
        if (body.responseFormat === 'metadata') {
          return sendJson(res, 200, {
            success: true,
            sizeBytes: renderOut.sizeBytes,
            durationSec: renderOut.durationSec,
            expectedDurationSec: renderOut.expectedDurationSec,
            mimeType: renderOut.mimeType,
            compositingPlan: compPlan
          });
        }
        res.writeHead(200, {
          'Content-Type': renderOut.mimeType || 'video/mp4',
          'Content-Length': renderOut.videoBuffer.length,
          'Content-Disposition': 'attachment; filename="gana-rough-cut.mp4"',
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store'
        });
        return res.end(renderOut.videoBuffer);
      }

      // Protected Routes Require Valid Authenticated User
      const user = await authMiddleware.authenticateRequest(req);

      // Model Registry Management (authenticated; no credentials returned)
      const modelActionMatch = pathname.match(/^\/api\/models\/([^/]+)\/(verify|download|cancel)$/);
      if (modelActionMatch && method === 'POST') {
        const modelId = decodeURIComponent(modelActionMatch[1]);
        const action = modelActionMatch[2];
        if (action === 'verify') {
          const model = await modelRegistry.verifyModel(modelId);
          return sendJson(res, 200, { success: true, model });
        }
        if (action === 'cancel') {
          const cancelled = modelRegistry.cancelDownload(modelId);
          return sendJson(res, 200, { success: true, cancelled });
        }
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const model = await modelRegistry.downloadModel(modelId, {
          acceptLicenseTerms: Boolean(body.acceptLicenseTerms),
          hfToken: body.hfToken || process.env.HF_TOKEN || ''
        });
        return sendJson(res, 200, { success: true, model });
      }

      // Projects CRUD
      if (pathname === '/api/projects' && method === 'GET') {
        const { limit, offset } = validatePagination(urlObj.searchParams);
        const projects = await projectRepo.listByUser(user.id, { limit, offset });
        return sendJson(res, 200, { success: true, projects, pagination: { limit, offset } });
      }
      if (pathname === '/api/projects' && method === 'POST') {
        const existing = await projectRepo.listByUser(user.id, { limit: 100, offset: 0 });
        entitlementService.assertCanCreateProject(user.id, existing.length);
        const body = validateProjectCreate(await readJsonBody(req, { maxBytes: 64 * 1024 }));
        const project = await projectRepo.createProject(user.id, body);
        return sendJson(res, 201, { success: true, project });
      }

      const projectMatch = pathname.match(/^\/api\/projects\/([^/]+)$/);
      if (projectMatch) {
        const projectId = decodeURIComponent(projectMatch[1]);
        if (method === 'GET') {
          const project = await projectRepo.getOwnedProject(user.id, projectId);
          return sendJson(res, 200, { success: true, project });
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req, { maxBytes: 64 * 1024 });
          const updated = await projectRepo.updateOwnedProject(user.id, projectId, body);
          return sendJson(res, 200, { success: true, project: updated });
        }
        if (method === 'DELETE') {
          const del = await projectRepo.deleteOwnedProject(user.id, projectId);
          return sendJson(res, 200, { success: true, ...del });
        }
      }

      // Media Upload Authorization & Assets (Enforces ownership, canonical local-first default, and disallows Supabase video storage)
      if (pathname === '/api/media/upload-url' && method === 'POST') {
        const rawBody = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const body = validateUploadUrlRequest(rawBody);
        if (body.sizeBytes > maxBodyBytes) {
          throw new ValidationError(`File size ${body.sizeBytes} exceeds maximum allowed upload limit.`);
        }

        if (rawBody.storageDestination && !['optional-r2', 'r2'].includes(rawBody.storageDestination)) {
          const isSupaDest = rawBody.storageDestination === 'supabase' || rawBody.storageDestination === 'supabase-storage';
          return sendJson(res, 400, {
            success: false,
            error: {
              code: isSupaDest ? 'SUPABASE_VIDEO_STORAGE_BLOCKED' : 'UNSUPPORTED_STORAGE_DESTINATION',
              message: isSupaDest
                ? 'Supabase Storage is restricted to database metadata and cannot store video archives.'
                : `Unsupported storage destination "${rawBody.storageDestination}".`
            }
          });
        }

        // Ownership check MUST run before storage-mode checks
        await projectRepo.getOwnedProject(user.id, body.projectId);

        // Architecture check: Supabase Storage is strictly forbidden for video storage
        if (storage && storage.constructor && storage.constructor.name === 'SupabaseStorageAdapter') {
          return sendJson(res, 400, {
            success: false,
            error: {
              code: 'SUPABASE_VIDEO_STORAGE_BLOCKED',
              message: 'Supabase Storage is restricted to database metadata. Storing source video archives in Supabase is strictly disallowed by architecture.'
            }
          });
        }

        const effectiveStorageMode = config?.storageMode || 'local-first';
        if (effectiveStorageMode !== 'optional-r2' || !config?.enableOptionalR2Archive) {
          return sendJson(res, 400, {
            success: false,
            error: {
              code: 'BYOS_LOCAL_FIRST_MODE',
              message: 'Direct cloud upload URL is disabled in local-first mode. Source media remains on your device or your personal cloud storage. Optional R2 video archiving is disabled.'
            }
          });
        }

        if (!storage || (storage.constructor && storage.constructor.name === 'LocalStorageAdapter')) {
          return sendJson(res, 400, {
            success: false,
            error: {
              code: 'BYOS_LOCAL_FIRST_MODE',
              message: 'Cloud signed upload URLs are unavailable without configured optional R2 archive storage. Server temp storage cannot issue user upload URLs.'
            }
          });
        }

        const assetId = crypto.randomUUID();
        const objectKey = typeof storage.buildUserObjectPath === 'function'
          ? storage.buildUserObjectPath({ userId: user.id, projectId: body.projectId, assetId, fileName: body.fileName })
          : buildOwnedObjectKey({ userId: user.id, projectId: body.projectId, assetRole: body.assetRole, assetId, fileName: body.fileName });
        const bucket = typeof storage.resolveBucket === 'function' ? storage.resolveBucket(body.assetRole) : undefined;
        const signed = await storage.createSignedUploadUrl({ bucket, key: objectKey, expiresInSec: 300 });
        if (config?.mode === 'production' && /127\.0\.0\.1|localhost/i.test(String(signed?.url || ''))) {
          throw new ValidationError('Refusing to expose localhost upload URL in production environment.');
        }
        const asset = await projectRepo.registerMediaAsset(user.id, {
          id: assetId,
          projectId: body.projectId,
          assetRole: body.assetRole,
          storageProvider: 'r2',
          r2Bucket: bucket || config?.r2?.bucketMedia || 'gana-media-private',
          r2ObjectKey: objectKey,
          mimeType: body.mimeType,
          sizeBytes: body.sizeBytes,
          status: 'pending'
        });
        return sendJson(res, 201, { success: true, asset, upload: signed });
      }

      if (pathname === '/api/media/complete-upload' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const asset = await projectRepo.getOwnedMediaAsset(user.id, body.assetId);
        asset.status = 'verified';
        return sendJson(res, 200, { success: true, asset });
      }

      const mediaMatch = pathname.match(/^\/api\/media\/([^/]+)$/);
      if (mediaMatch) {
        const assetId = decodeURIComponent(mediaMatch[1]);
        const asset = await projectRepo.getOwnedMediaAsset(user.id, assetId);
        if (method === 'GET') {
          return sendJson(res, 200, { success: true, asset });
        }
        if (method === 'DELETE') {
          await storage.deleteObject({ key: asset.r2ObjectKey });
          return sendJson(res, 200, { success: true, deleted: true, id: assetId });
        }
      }

      // Async Transcription & Translation Queue Routes
      if (pathname === '/api/transcription' && method === 'POST') {
        const body = validateTranscriptionRequest(await readJsonBody(req, { maxBytes: 64 * 1024 }));
        providerRegistry.get(body.provider); // Validate provider before queueing
        if (body.projectId) await projectRepo.getOwnedProject(user.id, body.projectId);
        const key = req.headers['idempotency-key'] || `tx:${user.id}:${body.projectId || 'none'}:${body.provider}:${crypto.randomUUID()}`;
        const queued = await Promise.resolve(queue.enqueue({
          userId: user.id,
          projectId: body.projectId,
          jobType: 'transcription',
          provider: body.provider,
          payload: body,
          idempotencyKey: key
        }));
        return sendJson(res, 202, { success: true, created: queued.created, job: queued.job });
      }

      if (pathname === '/api/translation' && method === 'POST') {
        const body = validateTranslationRequest(await readJsonBody(req, { maxBytes: 256 * 1024 }));
        const key = req.headers['idempotency-key'] || `tr:${user.id}:${crypto.randomUUID()}`;
        const queued = await Promise.resolve(queue.enqueue({
          userId: user.id,
          projectId: null,
          jobType: 'translation',
          provider: 'gemini',
          payload: body,
          idempotencyKey: key
        }));
        return sendJson(res, 202, { success: true, created: queued.created, job: queued.job });
      }

      const jobMatch = pathname.match(/^\/api\/jobs\/([^/]+)(?:\/(cancel|progress))?$/);
      if (jobMatch) {
        const jobId = decodeURIComponent(jobMatch[1]);
        const subAction = jobMatch[2];
        if (subAction === 'cancel' && method === 'POST') {
          const cancelled = await Promise.resolve(queue.cancelOwnedJob(user.id, jobId));
          return sendJson(res, 200, { success: true, job: cancelled });
        }
        if (method === 'GET') {
          const job = await Promise.resolve(queue.getOwnedJob(user.id, jobId));
          return sendJson(res, 200, { success: true, job });
        }
      }

      // ─── BYOS (Bring Your Own Storage) Endpoints ─────────────────────────
      if (pathname === '/api/storage/byos/status' && method === 'GET') {
        const providers = byosManager.listUserProviders(user.id);
        return sendJson(res, 200, { success: true, mode: 'byos', providers });
      }

      if (pathname === '/api/storage/byos/auth-url' && method === 'GET') {
        const provider = urlObj.searchParams.get('provider');
        const redirectUri = urlObj.searchParams.get('redirectUri');
        const authData = byosManager.getAuthorizationUrl(provider, { redirectUri, userId: user.id });
        return sendJson(res, 200, { success: true, ...authData });
      }

      if (pathname === '/api/storage/byos/connect' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        if (body.accessToken || body.refreshToken || body.token) {
          throw new ValidationError('Direct access-token submission is rejected. Server-side OAuth authorization-code exchange is required.');
        }
        const result = await byosManager.exchangeAuthorizationCode(user.id, body.provider, body);
        return sendJson(res, result.statusCode || 501, {
          success: false,
          error: {
            code: result.code || 'BYOS_OAUTH_DEFERRED_PENDING_AUTH',
            provider: result.provider,
            status: result.status,
            message: result.message
          }
        });
      }

      if (pathname === '/api/storage/byos/disconnect' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const status = byosManager.disconnectUser(user.id, body.provider);
        return sendJson(res, 200, { success: true, status });
      }

      // ─── Workflow B: AI Rough Cut Studio Endpoints ────────────────────────
      if (pathname === '/api/rough-cut/projects' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
        const project = await roughCutService.createRoughCutProject(user.id, body);
        return sendJson(res, 201, { success: true, project });
      }

      if (pathname === '/api/rough-cut/analyze' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
        if (body.mediaInput !== undefined || body.filePath !== undefined || body.objectKey !== undefined || body.url !== undefined || body.mediaUrl !== undefined) {
          throw new ValidationError('Arbitrary client-provided file paths, object keys, and remote URLs are forbidden. Provide an owned assetId.');
        }
        const project = await roughCutService.analyzeMediaSilence(
          user.id,
          body.roughCutId,
          { assetId: body.assetId },
          body.options
        );
        return sendJson(res, 200, { success: true, project });
      }

      if (pathname === '/api/rough-cut/detect-silence' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 128 * 1024 });
        const project = await roughCutService.detectSilenceCuts(user.id, body.roughCutId, body.silenceRanges);
        return sendJson(res, 200, { success: true, project });
      }

      if (pathname === '/api/rough-cut/analyze-intelligence' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 512 * 1024 });
        if (body.mediaInput !== undefined || body.filePath !== undefined || body.objectKey !== undefined || body.url !== undefined || body.mediaUrl !== undefined) {
          throw new ValidationError('Arbitrary client-provided file paths, object keys, and remote URLs are forbidden. Provide an owned assetId or structured transcript.');
        }
        const project = await roughCutService.analyzeTranscriptIntelligence(user.id, body.roughCutId, {
          assetId: body.assetId,
          transcript: body.transcript,
          silenceRanges: body.silenceRanges,
          sceneChanges: body.sceneChanges,
          audioMetrics: body.audioMetrics,
          options: body.options
        });
        return sendJson(res, 200, { success: true, project });
      }

      const roughCutSpeakersRoute = pathname.match(/^\/api\/rough-cut\/([^/]+)\/speakers$/);
      if (roughCutSpeakersRoute && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutSpeakersRoute[1]);
        const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
        const result = await roughCutService.updateSpeakerAssignments(user.id, roughCutId, body);
        return sendJson(res, 200, { success: true, ...result });
      }

      const roughCutSuggestionMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/suggestions\/([^/]+)\/review$/);
      if (roughCutSuggestionMatch && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutSuggestionMatch[1]);
        const suggestionId = decodeURIComponent(roughCutSuggestionMatch[2]);
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const result = await roughCutService.reviewSuggestion(user.id, roughCutId, suggestionId, body);
        return sendJson(res, 200, { success: true, ...result });
      }

      const roughCutBulkMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/bulk-review$/);
      if (roughCutBulkMatch && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutBulkMatch[1]);
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const result = await roughCutService.bulkReviewByCategory(user.id, roughCutId, body);
        return sendJson(res, 200, { success: true, ...result });
      }

      const roughCutUndoMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/undo$/);
      if (roughCutUndoMatch && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutUndoMatch[1]);
        const result = await roughCutService.undo(user.id, roughCutId);
        return sendJson(res, 200, { success: true, ...result });
      }

      const roughCutRedoMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/redo$/);
      if (roughCutRedoMatch && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutRedoMatch[1]);
        const result = await roughCutService.redo(user.id, roughCutId);
        return sendJson(res, 200, { success: true, ...result });
      }

      const roughCutTimelineMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/timeline$/);
      if (roughCutTimelineMatch && method === 'GET') {
        const roughCutId = decodeURIComponent(roughCutTimelineMatch[1]);
        const plan = await roughCutService.getTimelinePlan(user.id, roughCutId);
        return sendJson(res, 200, { success: true, timeline: plan });
      }

      const roughCutScriptMatchRoute = pathname.match(/^\/api\/rough-cut\/([^/]+)\/script-match$/);
      if (roughCutScriptMatchRoute && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutScriptMatchRoute[1]);
        const body = await readJsonBody(req, { maxBytes: 512 * 1024 });
        const alignment = await roughCutService.attachAndMatchScript(user.id, roughCutId, body);
        return sendJson(res, 200, { success: true, scriptMatch: alignment });
      }

      const roughCutScriptOverrideRoute = pathname.match(/^\/api\/rough-cut\/([^/]+)\/script-match\/override$/);
      if (roughCutScriptOverrideRoute && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutScriptOverrideRoute[1]);
        const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
        const alignment = await roughCutService.correctScriptMatch(user.id, roughCutId, body.spokenSentenceId, body.scriptSentenceId);
        return sendJson(res, 200, { success: true, scriptMatch: alignment });
      }

      const roughCutMediaRoute = pathname.match(/^\/api\/rough-cut\/([^/]+)\/media$/);
      if (roughCutMediaRoute && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutMediaRoute[1]);
        const body = await readJsonBody(req, { maxBytes: 64 * 1024 });
        if (body.filePath !== undefined || body.url !== undefined || body.mediaUrl !== undefined) {
          throw new ValidationError('Arbitrary filesystem paths and remote URLs are forbidden.');
        }
        const mediaResult = await roughCutService.registerProjectMedia(user.id, roughCutId, body);
        return sendJson(res, 201, { success: true, ...mediaResult });
      }

      const roughCutTimelineOpRoute = pathname.match(/^\/api\/rough-cut\/([^/]+)\/timeline-op$/);
      if (roughCutTimelineOpRoute && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutTimelineOpRoute[1]);
        const body = await readJsonBody(req, { maxBytes: 64 * 1024 });
        const opResult = await roughCutService.applyTimelineEdit(user.id, roughCutId, body);
        return sendJson(res, 200, { success: true, ...opResult });
      }

      const roughCutRenderMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/render$/);
      if (roughCutRenderMatch && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutRenderMatch[1]);
        const body = await readJsonBody(req, { maxBytes: 64 * 1024 });
        if (body.mediaInput !== undefined || body.filePath !== undefined || body.objectKey !== undefined || body.url !== undefined || body.mediaUrl !== undefined) {
          throw new ValidationError('Arbitrary file paths, remote URLs, and object keys are forbidden. Provide owned assetId / assetIds.');
        }
        const renderSpec = body.assetIds
          ? { assetId: body.assetId, assetIds: body.assetIds }
          : { assetId: body.assetId };
        const renderOut = await roughCutService.renderEditedVideo(user.id, roughCutId, renderSpec, body.options || {});
        if (body.responseFormat === 'metadata') {
          return sendJson(res, 200, {
            success: true,
            sizeBytes: renderOut.sizeBytes,
            durationSec: renderOut.durationSec,
            expectedDurationSec: renderOut.expectedDurationSec,
            mimeType: renderOut.mimeType,
            keepRanges: renderOut.keepRanges,
            compositingPlan: renderOut.compositingPlan
          });
        }
        res.writeHead(200, {
          'Content-Type': renderOut.mimeType || 'video/mp4',
          'Content-Length': renderOut.videoBuffer.length,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store'
        });
        return res.end(renderOut.videoBuffer);
      }

      const roughCutReviewMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/cuts\/([^/]+)$/);
      if (roughCutReviewMatch && method === 'PATCH') {
        const roughCutId = decodeURIComponent(roughCutReviewMatch[1]);
        const cutId = decodeURIComponent(roughCutReviewMatch[2]);
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const decision = await roughCutService.reviewCut(user.id, roughCutId, cutId, { accepted: Boolean(body.accepted) });
        return sendJson(res, 200, { success: true, decision });
      }

      const roughCutEdlMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/edl$/);
      if (roughCutEdlMatch && method === 'GET') {
        const roughCutId = decodeURIComponent(roughCutEdlMatch[1]);
        const edl = await roughCutService.generateEdl(user.id, roughCutId);
        return sendJson(res, 200, { success: true, edl });
      }

      const roughCutPromoteMatch = pathname.match(/^\/api\/rough-cut\/([^/]+)\/promote$/);
      if (roughCutPromoteMatch && method === 'POST') {
        const roughCutId = decodeURIComponent(roughCutPromoteMatch[1]);
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const result = await roughCutService.promoteToCaptionStudioProject(user.id, roughCutId, body);
        return sendJson(res, 201, { success: true, ...result });
      }

      // ─── Workflow C: NLE Bridge Endpoints (Caption Interchange Only) ──────
      if (pathname === '/api/nle-bridge/export' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 512 * 1024 });
        const normFormat = (body.format || '').toLowerCase().trim();
        const formatted = NleBridgeService.exportCaptions(body.format, body.captions, body.options);
        const isMarkerCommentExport = ['premiere_csv', 'premiere_marker_csv', 'premiere_markers'].includes(normFormat);
        return sendJson(res, 200, {
          success: true,
          workflow: 'nle_bridge',
          format: normFormat,
          isMarkerCommentExport,
          ...(isMarkerCommentExport ? { note: 'Premiere Pro Marker CSV exports timeline comment markers, not native closed caption tracks.' } : {}),
          content: formatted
        });
      }

      // User Billing & Usage Routes
      if (pathname === '/api/billing/usage' && method === 'GET') {
        return sendJson(res, 200, { success: true, entitlements: entitlementService.getUserEntitlements(user.id) });
      }
      if (pathname === '/api/billing/checkout' && method === 'POST') {
        if (!billingService) {
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'PAYMENT_NOT_CONFIGURED',
              message: 'Payment gateway integration is intentionally deferred and not configured.'
            }
          });
        }
        const body = validateCheckoutRequest(await readJsonBody(req, { maxBytes: 16 * 1024 }));
        const checkout = await billingService.createCheckout(user.id, body);
        return sendJson(res, 201, { success: true, checkout });
      }
      if (pathname === '/api/billing/verify' && method === 'POST') {
        if (!billingService) {
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'PAYMENT_NOT_CONFIGURED',
              message: 'Payment gateway integration is intentionally deferred and not configured.'
            }
          });
        }
        const body = validateVerifyPaymentPayload(await readJsonBody(req, { maxBytes: 16 * 1024 }));
        const verified = await billingService.verifyCheckoutPayment(user.id, body);
        return sendJson(res, 200, { success: true, verified });
      }

      // Admin / Internal Billing Reconciliation (strictly blocked for regular users)
      if (pathname === '/api/admin/billing/reconcile' && method === 'POST') {
        requireRole(req, 'admin');
        const reconciled = await runPaymentReconciliation({ actor: user, billingStore, gateway });
        return sendJson(res, 200, { success: true, ...reconciled });
      }

      throw new NotFoundError(`Endpoint ${method} ${pathname} not found.`);
    } catch (err) {
      return sendJsonError(res, err, { requestId, logger });
    }
  }

  return {
    handleRequest,
    beginShutdown() { shuttingDown = true; }
  };
}

module.exports = { createBackendApp };
