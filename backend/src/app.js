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
const { Readable } = require('stream');
const { attachRequestId } = require('./middleware/request-id');
const { createRateLimiter } = require('./middleware/rate-limit');
const { readRawBody, readJsonBody } = require('./middleware/validation');
const { sendJsonError } = require('./middleware/error-handler');
const { createAuthMiddleware } = require('./middleware/authentication');
const { requireRole, requireOwnerAdmin, requireVerifiedOwnerOnly, isVerifiedOwnerAdmin } = require('./middleware/authorization');
const { AdminService } = require('./admin/admin-service');
const { OwnerTokenVault } = require('./drive/owner-token-vault');
const { OwnerDriveOAuth } = require('./drive/owner-oauth');
const { CentralDriveService } = require('./drive/central-drive-service');
const { DriveStateStore } = require('./drive/drive-state-store');
const { DriveChangesSync } = require('./drive/drive-changes-sync');
const { DriveRetentionService } = require('./drive/retention-cleanup');
const { createLogger } = require('./utils/logger');
const { buildOwnedObjectKey } = require('./storage/storage-interface');
const {
  validateProjectCreate,
  validateUploadUrlRequest,
  validateTranscriptionRequest,
  validateTranslationRequest,
  validateSaveConfigPayload,
  validateCheckoutRequest,
  validateVerifyPaymentPayload,
  validatePagination
} = require('./schemas/api-schemas');
const { AuthenticationError, ForbiddenError, NotFoundError, ValidationError } = require('./errors/app-errors');
const { writeEnvFileAtomic } = require('./config/env');
const { extractAudio } = require('./media/ffmpeg-pipeline');
const { handleRazorpayWebhook, runPaymentReconciliation } = require('./billing/webhook-handler');
const { ByosProviderManager } = require('./storage/byos-provider');
const { RoughCutStudioService, NleBridgeService } = require('./workflows/workflows');

function createBackendApp(deps = {}) {
  const config = deps.config;
  const logger = deps.logger || createLogger({ service: 'gana-api' });
  const rateLimiter = deps.rateLimiter || createRateLimiter({ maxRequests: 120, windowMs: 60_000 });
  const authMiddleware = deps.authMiddleware || createAuthMiddleware({
    supabaseUrl: config?.supabase?.url,
    supabasePublishableKey: config?.supabase?.publishableKey,
    jwtSecret: config?.supabase?.jwtSecret,
    ownerAdminEmail: config?.ownerAdminEmail,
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
  const adminService = deps.adminService || new AdminService({
    entitlementService,
    billingStore,
    projectRepo,
    providerRegistry,
    ownerAdminEmail: config?.ownerAdminEmail
  });
  const ownerTokenVault = deps.ownerTokenVault || new OwnerTokenVault({
    storePath: config?.ownerDrive?.tokenStorePath || '',
    db: deps.db || null,
    encryptionKey: config?.ownerDrive?.tokenEncryptionKey || '',
    durableDiskConfirmed: Boolean(config?.ownerDrive?.tokenStorePath && process.env.RENDER_PERSISTENT_DISK === 'true')
  });
  const ownerDriveOAuth = deps.ownerDriveOAuth || new OwnerDriveOAuth({
    clientId: config?.ownerDrive?.clientId || '',
    clientSecret: config?.ownerDrive?.clientSecret || '',
    redirectUri: config?.ownerDrive?.redirectUri || 'https://ganacaptionsstudio.onrender.com/auth/google/callback',
    ownerEmail: config?.ownerDrive?.ownerEmail || '',
    adminEmail: config?.ownerAdminEmail || 'ganacaptionsstudio@gmail.com',
    vault: ownerTokenVault,
    fetchImpl: deps.fetchImpl
  });
  const driveStateStore = deps.driveStateStore || new DriveStateStore({
    storePath: config?.ownerDrive?.tokenStorePath ? `${config.ownerDrive.tokenStorePath}.state.json` : '',
    db: deps.db || null
  });
  const centralDriveService = deps.centralDriveService || new CentralDriveService({
    ownerOAuth: ownerDriveOAuth,
    stateStore: driveStateStore,
    fetchImpl: deps.fetchImpl
  });
  const driveChangesSync = deps.driveChangesSync || new DriveChangesSync({
    driveService: centralDriveService,
    stateStore: driveStateStore,
    webhookToken: config?.ownerDrive?.webhookToken || ''
  });
  const driveRetentionService = deps.driveRetentionService || new DriveRetentionService({
    driveService: centralDriveService,
    adminService,
    stateStore: driveStateStore,
    planCatalog,
    schedulerConfigured: process.env.RETENTION_SCHEDULER_CONFIGURED !== 'false' && process.env.NODE_ENV !== 'test'
  });
  const roughCutService = deps.roughCutService || new RoughCutStudioService({
    projectRepo,
    mediaTools: deps.mediaTools,
    storage,
    providerRegistry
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
    // Render does not process Cloudflare Pages' _redirects file. Keep public
    // entry routes consistent across both hosts by resolving them here.
    const routeAliases = {
      '/studio-v2': 'studio-v2.html',
      '/studio': 'studio-v2.html',
      '/projects': 'studio-v2.html',
      '/legacy-studio': 'legacy-studio.html',
      '/admin': 'admin.html'
    };
    let relPath = routeAliases[reqPath] || (reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, ''));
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
        try { sameOrigin = new URL(origin).host === reqHost; } catch (_) {}
      }
      if (!sameOrigin && !allowed.includes(origin)) {
        throw new ForbiddenError('CORS origin not allowed.');
      }
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Request-Id, Content-Range, Range, X-Upload-Session-Id, X-Asset-Checksum, X-Idempotency-Key');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges, X-Upload-Session-Id');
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
      if (pathname === '/auth/google/callback' && method === 'GET') {
        const result = await ownerDriveOAuth.handleCallback({
          code: urlObj.searchParams.get('code') || '',
          state: urlObj.searchParams.get('state') || '',
          error: urlObj.searchParams.get('error') || ''
        });
        await adminService.recordAudit({
          actor: { id: null, email: result.ownerEmail, role: 'owner_admin' },
          action: 'owner_drive.oauth_connected',
          targetType: 'google_drive',
          targetId: 'central_owner',
          metadata: { durability: result.durability }
        });
        if (urlObj.searchParams.get('format') === 'json') {
          return sendJson(res, 200, { success: true, ...result });
        }
        const frontendBase = (config?.allowedFrontendOrigins?.[0] || 'https://ganacaptionsstudio.pages.dev').replace(/\/+$/, '');
        res.writeHead(302, { Location: `${frontendBase}/admin.html?drive=connected` });
        return res.end();
      }
      if (pathname === '/api/webhooks/google-drive/changes' && method === 'POST') {
        driveChangesSync.verifyWebhookHeaders(req.headers);
        const pollOut = await driveChangesSync.pollChanges();
        return sendJson(res, 200, { success: true, ...pollOut });
      }
      if (pathname === '/ready' && method === 'GET') {
        const effectiveStorageMode = config?.storageMode || 'local-first';
        const dbHealth = typeof deps.db?.healthCheck === 'function'
          ? await deps.db.healthCheck()
          : { ok: false, code: 'DATABASE_HEALTH_CHECK_UNAVAILABLE' };
        const readyChecks = {
          authConfigured: Boolean(config?.supabase?.url && (config?.supabase?.publishableKey || config?.supabase?.anonKey || config?.supabase?.jwtSecret)),
          databaseConfigured: Boolean(config?.databaseUrl),
          databaseReachable: Boolean(dbHealth?.ok),
          databaseError: dbHealth?.ok ? null : (dbHealth?.code || 'DATABASE_UNAVAILABLE'),
          storageReady: effectiveStorageMode === 'local-first' || Boolean(storage),
          queueReady: Boolean(queue),
          providersReady: Boolean(providerRegistry)
        };
        const isReady = readyChecks.authConfigured &&
          readyChecks.databaseConfigured &&
          readyChecks.databaseReachable &&
          readyChecks.storageReady &&
          readyChecks.queueReady &&
          readyChecks.providersReady;
        return sendJson(res, isReady ? 200 : 503, { ok: isReady, checks: readyChecks, requestId });
      }

      // Safe Public Config (NEVER includes service_role or private API keys)
      if ((pathname === '/api/public-config' || pathname === '/api/config') && method === 'GET') {
        const effectiveStorageMode = config?.storageMode || 'local-first';
        const r2Configured = Boolean(
          effectiveStorageMode === 'optional-r2' &&
          config?.enableOptionalR2Archive &&
          config?.r2?.endpoint &&
          config?.r2?.accessKeyId &&
          config?.r2?.bucketMedia
        );
        const providersStatus = providerRegistry ? providerRegistry.listStatus() : {};
        const transcriptionReady = Object.values(providersStatus).some(p => Boolean(p && p.configured));
        return sendJson(res, 200, {
          success: true,
          supabaseUrl: config?.supabase?.url || '',
          supabasePublishableKey: config?.supabase?.publishableKey || '',
          razorpayMode: config?.razorpay?.mode || 'test',
          transcriptionReady,
          providers: providersStatus,
          geminiConfigured: Boolean(providersStatus.gemini?.configured),
          sarvamConfigured: Boolean(providersStatus.sarvam?.configured),
          cartesiaConfigured: Boolean(providersStatus.cartesia?.configured),
          groqConfigured: Boolean(providersStatus.groq?.configured),
          elevenlabsConfigured: Boolean(providersStatus.elevenlabs?.configured),
          deepgramConfigured: Boolean(providersStatus.deepgram?.configured),
          chariotConfigured: Boolean(providersStatus.chariot?.configured),
          storage: {
            mode: effectiveStorageMode,
            localFirst: effectiveStorageMode === 'local-first',
            r2Configured,
            byosProviders: byosManager.listUserProviders('anonymous')
          }
        });
      }

      // Public Non-Sensitive Endpoints
      if (pathname === '/api/rough-cut/capabilities' && method === 'GET') {
        return sendJson(res, 200, {
          success: true,
          transcription: roughCutService.transcriptPipeline.getCapabilities()
        });
      }

      // Public-safe model catalogue. API keys are never returned; plan access is checked server-side.
      if (pathname === '/api/transcription-options' && method === 'GET') {
        if (!providerRegistry) {
          return sendJson(res, 503, { success: false, error: 'Provider registry unavailable.' });
        }
        let planCode = 'free';
        let ownerAdmin = false;
        if (req.headers?.authorization && authMiddleware?.authenticateRequest) {
          const authUser = await authMiddleware.authenticateRequest(req);
          ownerAdmin = isVerifiedOwnerAdmin(authUser);
          if (ownerAdmin) {
            planCode = 'owner_admin';
          } else if (typeof entitlementService?.store?.getEffectivePlan === 'function') {
            const effectivePlan = await entitlementService.store.getEffectivePlan(authUser.id);
            planCode = effectivePlan?.planCode || 'free';
          } else if (typeof entitlementService?.getUserEntitlements === 'function') {
            const entitlements = await entitlementService.getUserEntitlements(authUser.id);
            planCode = entitlements?.planCode || 'free';
          }
        }
        return sendJson(res, 200, {
          success: true,
          planCode,
          ownerAdmin: ownerAdmin,
          providers: ownerAdmin ? providerRegistry.listTranscriptionOptions({ planCode }) : []
        });
      }

      // Provider Connection Diagnostics (no secrets returned)
      if (pathname === '/api/test-connection' && method === 'GET') {
        if (!providerRegistry) {
          return sendJson(res, 503, { success: false, error: 'Provider registry unavailable.' });
        }
        const providerName = (urlObj.searchParams.get('provider') || 'gemini').toLowerCase();
        const providerObj = providerRegistry.get(providerName);
        try {
          const result = await providerObj.testConnection();
          return sendJson(res, 200, result);
        } catch (connErr) {
          return sendJson(res, 200, {
            success: false,
            configured: providerObj.isConfigured(),
            provider: providerName,
            status: 'error',
            error: connErr.message
          });
        }
      }

      // Local-Loopback Non-Production Env Config Writer
      if (pathname === '/api/save-config' && method === 'POST') {
        const isLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(clientIp);
        if (config?.mode === 'production' || config?.nodeEnv === 'production' || !isLoopback) {
          return sendJson(res, 403, {
            success: false,
            error: 'Runtime key saving is disabled in production. Set provider keys in Render Environment Variables.'
          });
        }
        const rawBody = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const envUpdates = validateSaveConfigPayload(rawBody);
        const envPath = path.resolve(frontendDir, '.env.local');
        await writeEnvFileAtomic(envPath, envUpdates, { targetEnv: process.env });
        if (providerRegistry) {
          if (envUpdates.GEMINI_API_KEY !== undefined) providerRegistry.get('gemini').apiKey = envUpdates.GEMINI_API_KEY;
          if (envUpdates.SARVAM_API_KEY !== undefined) providerRegistry.get('sarvam').apiKey = envUpdates.SARVAM_API_KEY;
          if (envUpdates.CARTESIA_API_KEY !== undefined) providerRegistry.get('cartesia').apiKey = envUpdates.CARTESIA_API_KEY;
          if (envUpdates.GNANI_PRISMA_API_KEY !== undefined) providerRegistry.get('gnani').apiKey = envUpdates.GNANI_PRISMA_API_KEY;
          if (envUpdates.GNANI_API_KEY !== undefined) providerRegistry.get('gnani').apiKey = envUpdates.GNANI_API_KEY;
          if (envUpdates.GROQ_API_KEY !== undefined) providerRegistry.get('groq').apiKey = envUpdates.GROQ_API_KEY;
          if (envUpdates.ELEVENLABS_API_KEY !== undefined) providerRegistry.get('elevenlabs').apiKey = envUpdates.ELEVENLABS_API_KEY;
          if (envUpdates.DEEPGRAM_API_KEY !== undefined) providerRegistry.get('deepgram').apiKey = envUpdates.DEEPGRAM_API_KEY;
          if (envUpdates.CHARIOT_API_KEY !== undefined) providerRegistry.get('chariot').apiKey = envUpdates.CHARIOT_API_KEY;
        }
        return sendJson(res, 200, { success: true, message: 'Configuration saved to .env.local.' });
      }

      // Direct Caption Studio Audio/Video Transcription Proxy (with server-side Free/Pro plan routing)
      if (pathname === '/api/transcribe' && method === 'POST') {
        const transcriptionStartedAt = Date.now();
        if (!providerRegistry) {
          throw new ValidationError('AI provider registry is not configured.');
        }
        const transcriptionAbortController = new AbortController();
        const abortTranscriptionOnDisconnect = () => {
          if (!res.writableEnded && !transcriptionAbortController.signal.aborted) {
            transcriptionAbortController.abort(new Error('Transcription client disconnected.'));
          }
        };
        req.once('aborted', abortTranscriptionOnDisconnect);
        res.once('close', abortTranscriptionOnDisconnect);

        const rawProviderParam = (urlObj.searchParams.get('provider') || 'auto').toLowerCase();
        const rawModelParam = urlObj.searchParams.get('model') || undefined;
        const language = (urlObj.searchParams.get('language') || 'auto').toLowerCase();
        const mode = urlObj.searchParams.get('mode') || undefined;
        const scriptMode = urlObj.searchParams.get('scriptMode') || undefined;

        // Direct transcription is account-gated so the lifetime trial cannot be bypassed anonymously.
        let planCode = 'free';
        let ownerAdmin = false;
        let authenticatedUserId = null;
        if (!req.headers?.authorization || !authMiddleware?.authenticateRequest) {
          throw new AuthenticationError('Google sign-in is required before transcription.');
        }
        const authUser = await authMiddleware.authenticateRequest(req);
        authenticatedUserId = authUser.id;
        ownerAdmin = isVerifiedOwnerAdmin(authUser);
        if (ownerAdmin) {
          planCode = 'owner_admin';
        } else if (typeof entitlementService?.store?.getEffectivePlan === 'function') {
          const effectivePlan = await entitlementService.store.getEffectivePlan(authUser.id);
          planCode = effectivePlan?.planCode || 'free';
        } else if (typeof entitlementService?.getUserEntitlements === 'function') {
          const entitlements = await entitlementService.getUserEntitlements(authUser.id);
          planCode = entitlements?.planCode || 'free';
        }

        if (!ownerAdmin && (rawProviderParam !== 'auto' || rawModelParam)) {
          throw new ForbiddenError('Manual transcription provider/model selection is restricted to the verified owner account.');
        }

        const { primary } = providerRegistry.selectForPlan({ planCode, requestedProvider: rawProviderParam });
        const providerName = primary.name;
        const resolvedModel = providerRegistry.resolveModel(providerName, rawModelParam);
        primary.requireConfigured();
        logger.info?.({
          msg: 'Transcription request accepted',
          requestId: req.requestId,
          ownerAdmin,
          requestedProvider: rawProviderParam,
          provider: providerName,
          model: resolvedModel
        });

        const rawMedia = await readRawBody(req, { maxBytes: Math.min(maxBodyBytes, 200 * 1024 * 1024) });
        if (!rawMedia || rawMedia.length === 0) {
          throw new ValidationError('Uploaded audio/video payload cannot be empty.');
        }

        const isWav = rawMedia.length > 12 &&
          rawMedia.toString('ascii', 0, 4) === 'RIFF' &&
          rawMedia.toString('ascii', 8, 12) === 'WAVE';

        let audioBuffer = rawMedia;
        let durationSec;
        let mimeType = req.headers['content-type'] || 'audio/wav';

        if (!isWav) {
          try {
            const extractor = typeof deps.mediaTools?.extractAudio === 'function'
              ? (buf) => deps.mediaTools.extractAudio({ buffer: buf }, { signal: transcriptionAbortController.signal })
              : (buf) => extractAudio(buf, { signal: transcriptionAbortController.signal });
            const extracted = await extractor(rawMedia);
            audioBuffer = extracted.audioBuffer;
            durationSec = extracted.durationSec;
            mimeType = 'audio/wav';
          } catch (ffErr) {
            if (providerName !== 'deepgram' && providerName !== 'cartesia') {
              throw ffErr;
            }
          }
        } else {
          durationSec = Math.max(0.5, Math.round(((Math.max(0, rawMedia.length - 44)) / 32000) * 100) / 100);
          mimeType = 'audio/wav';
        }

        if (transcriptionAbortController.signal.aborted) {
          throw new ValidationError('Transcription was cancelled because the client disconnected.');
        }
        logger.info?.({
          msg: 'Transcription audio prepared',
          requestId: req.requestId,
          provider: providerName,
          model: resolvedModel,
          sourceBytes: rawMedia.length,
          audioBytes: audioBuffer.length,
          durationSec: Number.isFinite(durationSec) ? durationSec : undefined,
          preparationMs: Date.now() - transcriptionStartedAt
        });
        logger.info?.({
          msg: 'Transcription provider request started',
          requestId: req.requestId,
          provider: providerName,
          model: resolvedModel,
          audioBytes: audioBuffer.length
        });
        const providerStartedAt = Date.now();
        const requestIdForBilling = String(req.requestId || '');
        const billingJobId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestIdForBilling)
          ? requestIdForBilling
          : crypto.randomUUID();
        const billedMinutes = Math.max(1, Math.ceil((Number(durationSec) || 60) / 60));
        let trialReservation = { reservedMinutes: 0, alreadyConsumed: false };
        if (entitlementService && !ownerAdmin) {
          trialReservation = await entitlementService.reserveTrialMinutes({ userId: authenticatedUserId, jobId: billingJobId, units: billedMinutes });
        }
        const trialMinutes = Math.min(billedMinutes, Number(trialReservation.reservedMinutes || 0));
        const shouldCommitTrial = trialMinutes > 0 && !trialReservation.alreadyConsumed;
        const monthlyMinutes = Math.max(0, billedMinutes - trialMinutes);
        let monthlyQuotaConsumed = false;
        try {
          if (entitlementService && monthlyMinutes > 0) {
            await entitlementService.assertAndConsumeQuota({
              userId: authenticatedUserId, jobId: billingJobId, metricType: 'ai_minutes', units: monthlyMinutes,
              isOwnerAdmin: ownerAdmin, provider: providerName, model: resolvedModel, videoDurationSec: durationSec
            });
            monthlyQuotaConsumed = !ownerAdmin;
          }
        } catch (quotaError) {
          if (shouldCommitTrial) await entitlementService.releaseTrialMinutes({ jobId: billingJobId }).catch(() => {});
          throw quotaError;
        }
        let result;
        try {
          result = await providerRegistry.transcribeWithPlanRouting(audioBuffer, {
            signal: transcriptionAbortController.signal,
            planCode,
            requestedProvider: rawProviderParam,
            model: rawModelParam,
            language,
            mode,
            scriptMode,
            durationSec,
            mimeType
          });
          logger.info?.({
            msg: 'Transcription provider request succeeded',
            requestId: req.requestId,
            provider: result.provider || providerName,
            model: result.model || resolvedModel,
            elapsedMs: Date.now() - providerStartedAt,
            segmentCount: Array.isArray(result.segments) ? result.segments.length : 0,
            timingSource: result.timing_source || 'estimated'
          });
        } catch (providerError) {
          if (shouldCommitTrial) await entitlementService.releaseTrialMinutes({ jobId: billingJobId }).catch(() => {});
          if (monthlyQuotaConsumed) await entitlementService.refundQuota({ jobId: billingJobId, metricType: 'ai_minutes' }).catch(() => {});
          logger.error?.({
            msg: 'Transcription provider request failed',
            requestId: req.requestId,
            provider: providerName,
            model: resolvedModel,
            elapsedMs: Date.now() - providerStartedAt,
            code: providerError?.code || 'PROVIDER_FAILED',
            statusCode: providerError?.statusCode || 502
          });
          throw providerError;
        }
        if (shouldCommitTrial) await entitlementService.commitTrialMinutes({ jobId: billingJobId });
        return sendJson(res, 200, {
          success: true,
          planCode,
          provider: result.provider || providerName,
          model: result.model,
          language: result.language || language,
          timing_source: result.timing_source,
          data: result
        });
      }

      // Serve Static Frontend Assets (GET requests not prefixed with /api/)
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        const served = await tryServeStatic(pathname, res);
        if (served) return;
        throw new NotFoundError(`Endpoint GET ${pathname} not found.`);
      }

      // Supabase Auth Routes (live REST proxy when configured, 503 AUTH_NOT_CONFIGURED otherwise)
      if (pathname === '/api/auth/register' && method === 'POST') {
        if (!authService?.supabaseUrl || !authService?.anonKey) {
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'AUTH_NOT_CONFIGURED',
              message: 'Supabase authentication credentials are not configured on this server yet.'
            }
          });
        }
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const data = await authService.register({
          email: body.email,
          password: body.password,
          displayName: body.displayName || ''
        });
        return sendJson(res, 200, { success: true, data });
      }
      if (pathname === '/api/auth/login' && method === 'POST') {
        if (!authService?.supabaseUrl || !authService?.anonKey) {
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'AUTH_NOT_CONFIGURED',
              message: 'Supabase authentication credentials are not configured on this server yet.'
            }
          });
        }
        const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
        const data = await authService.login({
          email: body.email,
          password: body.password
        });
        return sendJson(res, 200, { success: true, data });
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

      // Protected Routes Require Valid Authenticated User
      const user = await authMiddleware.authenticateRequest(req);

      // Projects CRUD
      if (pathname === '/api/projects' && method === 'GET') {
        const { limit, offset } = validatePagination(urlObj.searchParams);
        const projects = await projectRepo.listByUser(user.id, { limit, offset });
        return sendJson(res, 200, { success: true, projects, pagination: { limit, offset } });
      }
      if (pathname === '/api/projects' && method === 'POST') {
        const existing = await projectRepo.listByUser(user.id, { limit: 100, offset: 0 });
        await entitlementService.assertCanCreateProject(user.id, existing.length);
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
          isOwnerAdmin: isVerifiedOwnerAdmin(user),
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

      // ElevenLabs voice-over generation for Rough Cut. API credentials stay server-side.
      if (pathname === '/api/rough-cut/voiceover/voices' && method === 'GET') {
        const elevenLabs = providerRegistry?.get?.('elevenlabs');
        if (!elevenLabs?.apiKey) {
          return sendJson(res, 503, { success: false, error: { code: 'ELEVENLABS_NOT_CONFIGURED', message: 'ElevenLabs is not configured on the Gana server.' } });
        }
        const voicesResponse = await fetch('https://api.elevenlabs.io/v1/voices?page_size=100', {
          method: 'GET',
          headers: { 'xi-api-key': elevenLabs.apiKey }
        });
        if (!voicesResponse.ok) {
          const detail = await voicesResponse.text().catch(() => '');
          return sendJson(res, 502, { success: false, error: { code: 'ELEVENLABS_VOICES_FAILED', message: detail.slice(0, 500) || 'Could not load ElevenLabs voices.' } });
        }
        const payload = await voicesResponse.json();
        const voices = (Array.isArray(payload.voices) ? payload.voices : []).map(voice => ({
          voiceId: String(voice.voice_id || ''),
          name: String(voice.name || 'Unnamed voice'),
          category: String(voice.category || ''),
          labels: voice.labels && typeof voice.labels === 'object' ? voice.labels : {}
        })).filter(voice => voice.voiceId);
        return sendJson(res, 200, { success: true, voices });
      }

      if (pathname === '/api/rough-cut/voiceover' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 64 * 1024 });
        const text = String(body.text || '').trim();
        const voiceId = String(body.voiceId || '').trim();
        const modelId = String(body.modelId || 'eleven_multilingual_v2').trim();
        if (!text || text.length > 5000) {
          throw new ValidationError('Voice-over text must contain between 1 and 5,000 characters.');
        }
        if (!/^[A-Za-z0-9_-]{8,128}$/.test(voiceId)) {
          throw new ValidationError('Select a valid ElevenLabs voice before generating audio.');
        }
        if (!['eleven_multilingual_v2', 'eleven_v3', 'eleven_flash_v2_5', 'eleven_v4'].includes(modelId)) {
          throw new ValidationError('Unsupported ElevenLabs text-to-speech model.');
        }
        const elevenLabs = providerRegistry?.get?.('elevenlabs');
        if (!elevenLabs?.apiKey) {
          return sendJson(res, 503, { success: false, error: { code: 'ELEVENLABS_NOT_CONFIGURED', message: 'ElevenLabs is not configured on the Gana server.' } });
        }
        const voiceSettings = body.voiceSettings && typeof body.voiceSettings === 'object' ? body.voiceSettings : {};
        const clampVoiceSetting = (key, fallback) => {
          const value = Number(voiceSettings[key]);
          return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
        };
        const ttsResponse = await fetch('https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(voiceId) + '?output_format=mp3_44100_128', {
          method: 'POST',
          headers: {
            'xi-api-key': elevenLabs.apiKey,
            'Content-Type': 'application/json',
            'Accept': 'audio/mpeg'
          },
          body: JSON.stringify({
            text,
            model_id: modelId,
            voice_settings: {
              stability: clampVoiceSetting('stability', 0.5),
              similarity_boost: clampVoiceSetting('similarityBoost', 0.75),
              style: clampVoiceSetting('style', 0),
              use_speaker_boost: voiceSettings.useSpeakerBoost !== false
            }
          })
        });
        if (!ttsResponse.ok) {
          const detail = await ttsResponse.text().catch(() => '');
          return sendJson(res, 502, { success: false, error: { code: 'ELEVENLABS_TTS_FAILED', message: detail.slice(0, 700) || 'ElevenLabs could not generate this voice-over.' } });
        }
        const audioBuffer = Buffer.from(await ttsResponse.arrayBuffer());
        if (!audioBuffer.length || audioBuffer.length > 25 * 1024 * 1024) {
          throw new ValidationError('Generated voice-over audio is empty or exceeds the 25 MB response limit.');
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', 'audio/mpeg');
        res.setHeader('Content-Length', String(audioBuffer.length));
        res.setHeader('Content-Disposition', 'inline; filename="gana-voiceover.mp3"');
        res.setHeader('Cache-Control', 'no-store');
        res.end(audioBuffer);
        return;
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
      if (pathname === '/api/billing/plans' && method === 'GET') {
        const plans = planCatalog ? planCatalog.listPlans() : [];
        return sendJson(res, 200, { success: true, plans });
      }
      if (pathname === '/api/billing/usage' && method === 'GET') {
        return sendJson(res, 200, {
          success: true,
          entitlements: await entitlementService.getUserEntitlements(user.id, undefined, {
            isOwnerAdmin: isVerifiedOwnerAdmin(user)
          })
        });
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
        if (String(body.currency || 'INR').toUpperCase() === 'USD' && (!planCatalog || !planCatalog.isUsdCheckoutEnabled(body.planCode))) {
          return sendJson(res, 400, {
            success: false,
            error: {
              code: 'USD_PRICING_NOT_CONFIGURED',
              message: 'USD checkout is disabled until approved USD prices are configured.'
            }
          });
        }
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

      // ─── Central Owner Google Drive Customer APIs (strict user.id isolation) ─
      if (pathname === '/api/drive/projects' && method === 'GET') {
        const projects = await centralDriveService.listCustomerProjects(user.id);
        return sendJson(res, 200, { success: true, projects });
      }
      const driveManifestMatch = pathname.match(/^\/api\/drive\/projects\/([^/]+)\/manifest$/);
      if (driveManifestMatch && method === 'PUT') {
        const projectId = decodeURIComponent(driveManifestMatch[1]);
        const body = await readJsonBody(req, { maxBytes: 4 * 1024 * 1024 });
        const result = await centralDriveService.saveOwnedProjectManifest(user.id, projectId, body.manifest || body, {
          expectedSequence: body.expectedSequence
        });
        if (result.conflict) {
          return sendJson(res, 409, { success: false, error: { code: 'SYNC_CONFLICT', message: 'Drive has a newer project revision.' }, ...result });
        }
        return sendJson(res, 200, { success: true, ...result });
      }
      const driveResumableInitMatch = pathname.match(/^\/api\/drive\/projects\/([^/]+)\/assets\/resumable-init$/);
      if (driveResumableInitMatch && method === 'POST') {
        const projectId = decodeURIComponent(driveResumableInitMatch[1]);
        const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
        const planCode = isVerifiedOwnerAdmin(user)
          ? 'owner_admin'
          : ((await entitlementService?.getUserEntitlements?.(user.id))?.planCode || 'free');
        const sizeBytes = Number(body.sizeBytes || 0);
        const uploadRole = body.role || 'source';
        // 0. Enforce per-plan project/video trial limit (e.g. 3 free trial videos) for new source uploads
        if (!isVerifiedOwnerAdmin(user) && uploadRole === 'source' && entitlementService?.assertProjectCreationAllowed) {
          const existingProjects = await centralDriveService.listCustomerProjects(user.id);
          const alreadyExists = Array.isArray(existingProjects) && existingProjects.some(p => p && (p.id === projectId || p.projectId === projectId));
          if (!alreadyExists) {
            await entitlementService.assertProjectCreationAllowed({
              userId: user.id,
              currentProjectCount: Array.isArray(existingProjects) ? existingProjects.length : 0
            });
          }
        }
        // 1. Verify project/asset ownership & validate metadata BEFORE reserving quota
        await centralDriveService.verifyUploadOwnershipAndValidate({
          customerId: user.id,
          projectId,
          role: body.role || 'source',
          filename: body.filename,
          mimeType: body.mimeType || 'video/mp4',
          sizeBytes,
          existingFileId: body.existingFileId || null
        });
        // 2. Reserve capacity atomically BEFORE creating Google Drive upload session
        const preSessionId = `up_${crypto.randomBytes(18).toString('hex')}`;
        await driveRetentionService.reserveUploadStorage({
          reservationId: preSessionId,
          customerId: user.id,
          planCode,
          bytes: sizeBytes
        });
        try {
          const expiresAt = await driveRetentionService.computeExpiresAtAsync({ planCode });
          const out = await centralDriveService.initiateResumableAssetUpload({
            customerId: user.id,
            projectId,
            uploadSessionId: preSessionId,
            assetId: body.assetId || null,
            role: body.role || 'source',
            filename: body.filename,
            mimeType: body.mimeType || 'video/mp4',
            sizeBytes,
            expectedChecksum: body.expectedChecksum || null,
            checksumAlgorithm: body.checksumAlgorithm || 'sha256',
            existingFileId: body.existingFileId || null,
            appProperties: {
              planAtUpload: planCode,
              expiresAt,
              uploadedAt: new Date().toISOString()
            }
          });
          return sendJson(res, 200, {
            success: true,
            expiresAt,
            planAtUpload: planCode,
            uploadSessionId: out.uploadSessionId,
            assetId: out.assetId
          });
        } catch (err) {
          await driveRetentionService.releaseReservation(preSessionId).catch(() => {});
          throw err;
        }
      }
      const driveSessionStatusMatch = pathname.match(/^\/api\/drive\/projects\/([^/]+)\/assets\/session\/([^/]+)\/status$/);
      if (driveSessionStatusMatch && method === 'GET') {
        const projectId = decodeURIComponent(driveSessionStatusMatch[1]);
        const uploadSessionId = decodeURIComponent(driveSessionStatusMatch[2]);
        const statusOut = await centralDriveService.queryUploadSessionStatus(user.id, projectId, uploadSessionId);
        if (statusOut.completed) {
          let quota = await driveRetentionService.commitReservation(uploadSessionId, statusOut.file?.size);
          if (!quota.committed) {
            quota = await driveRetentionService.recoverCompletedUploadReservation({
              reservationId: uploadSessionId,
              customerId: user.id,
              projectId,
              fileId: statusOut.file?.id,
              actualBytes: statusOut.file?.size
            });
          }
          if (!quota.committed) {
            throw new Error('Drive upload completed, but its quota reservation could not be verified or reconciled.');
          }
          await centralDriveService.finalizeUploadSession(uploadSessionId);
        }
        return sendJson(res, 200, { success: true, ...statusOut, quotaCommitted: Boolean(statusOut.completed) });
      }
      const driveChunkMatch = pathname.match(/^\/api\/drive\/projects\/([^/]+)\/assets\/chunk$/);
      if (driveChunkMatch && method === 'PUT') {
        const projectId = decodeURIComponent(driveChunkMatch[1]);
        if (req.headers['x-drive-upload-url']) {
          throw new ValidationError('Raw Google Drive upload URLs are forbidden. Provide opaque X-Upload-Session-Id.');
        }
        const uploadSessionId = String(req.headers['x-upload-session-id'] || urlObj.searchParams.get('uploadSessionId') || '').trim();
        const contentRange = req.headers['content-range'] || '';
        const chunkBuffer = await readRawBody(req, { maxBytes: 16 * 1024 * 1024 });
        try {
          const out = await centralDriveService.uploadChunkToOpaqueSession({
            customerId: user.id,
            projectId,
            uploadSessionId,
            chunkBuffer,
            contentRange
          });
          if (out.completed) {
            let quota = await driveRetentionService.commitReservation(uploadSessionId, out.file?.size);
            if (!quota.committed) {
              quota = await driveRetentionService.recoverCompletedUploadReservation({
                reservationId: uploadSessionId,
                customerId: user.id,
                projectId,
                fileId: out.file?.id,
                actualBytes: out.file?.size
              });
            }
            if (!quota.committed) {
              throw new Error('Drive upload completed, but its quota reservation could not be verified or reconciled.');
            }
            await centralDriveService.finalizeUploadSession(uploadSessionId);
          }
          return sendJson(res, 200, { success: true, ...out, quotaCommitted: Boolean(out.completed) });
        } catch (err) {
          if (err instanceof ValidationError) {
            await driveRetentionService.releaseReservation(uploadSessionId);
          }
          throw err;
        }
      }
      const driveStreamMatch = pathname.match(/^\/api\/drive\/projects\/([^/]+)\/assets\/([^/]+)\/stream$/);
      if (driveStreamMatch && method === 'GET') {
        const projectId = decodeURIComponent(driveStreamMatch[1]);
        const fileId = decodeURIComponent(driveStreamMatch[2]);
        const { meta, streamRes } = await centralDriveService.verifyAndStreamOwnedFile(user.id, projectId, fileId, req.headers.range || null);
        const outHeaders = {
          'Content-Type': streamRes.headers?.get?.('content-type') || meta.mimeType || 'application/octet-stream',
          'Content-Disposition': `inline; filename="${String(meta.name || 'asset').replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff'
        };
        const contentLen = streamRes.headers?.get?.('content-length') || meta.size;
        if (contentLen) outHeaders['Content-Length'] = String(contentLen);
        const contentRange = streamRes.headers?.get?.('content-range');
        if (contentRange) outHeaders['Content-Range'] = contentRange;

        res.writeHead(streamRes.status || 200, outHeaders);
        if (streamRes.body && typeof Readable.fromWeb === 'function') {
          const nodeStream = Readable.fromWeb(streamRes.body);
          nodeStream.on('error', () => { if (!res.writableEnded) res.end(); });
          return nodeStream.pipe(res);
        }
        const buf = Buffer.from(await streamRes.arrayBuffer());
        return res.end(buf);
      }
      const driveProjectMatch = pathname.match(/^\/api\/drive\/projects\/([^/]+)$/);
      if (driveProjectMatch) {
        const projectId = decodeURIComponent(driveProjectMatch[1]);
        if (method === 'GET') {
          const out = await centralDriveService.getOwnedProject(user.id, projectId);
          return sendJson(res, 200, { success: true, ...out });
        }
        if (method === 'DELETE') {
          const out = await centralDriveService.deleteOwnedProject(user.id, projectId);
          for (const mf of (out.deletedMediaFiles || [])) {
            await driveRetentionService.recordMediaDeletion({
              fileId: mf.fileId,
              customerId: user.id,
              bytes: mf.bytes
            });
          }
          return sendJson(res, 200, { success: true, ...out });
        }
      }
      if (pathname === '/api/drive/sync/poll' && method === 'GET') {
        const status = await ownerDriveOAuth.getStatus();
        if (!status.connected) {
          return sendJson(res, 200, { success: true, connected: false, updates: [] });
        }
        await driveChangesSync.pollChanges().catch(() => null);
        await driveChangesSync._hydrateFromStore?.();
        const updates = driveChangesSync.getCustomerUpdates(user.id);
        return sendJson(res, 200, { success: true, connected: true, updates });
      }
      if (pathname === '/api/drive/sync/ack' && method === 'POST') {
        const body = await readJsonBody(req, { maxBytes: 8 * 1024 });
        if (body.projectId) {
          await driveChangesSync.acknowledgeCustomerUpdate(user.id, String(body.projectId));
        }
        return sendJson(res, 200, { success: true });
      }

      // ─── Private Admin Control Center Routes (strictly 403 for non-admin) ─
      if (pathname.startsWith('/api/admin/')) {
        requireOwnerAdmin(req);

        if (pathname === '/api/admin/billing/reconcile' && method === 'POST') {
          const reconciled = await runPaymentReconciliation({ actor: user, billingStore, gateway });
          await adminService.recordAudit({ actor: user, action: 'billing.reconcile', targetType: 'billing', targetId: 'reconcile' });
          return sendJson(res, 200, { success: true, ...reconciled });
        }

        if (pathname === '/api/admin/overview' && method === 'GET') {
          const overview = await adminService.getOverview();
          const quotaSummary = driveRetentionService.getQuotaSummary();
          return sendJson(res, 200, { success: true, overview: { ...overview, storageSummary: quotaSummary } });
        }

        if (pathname === '/api/admin/users' && method === 'GET') {
          const users = await adminService.listUsers();
          const byCust = driveRetentionService.customerUsedBytes || {};
          const enriched = (Array.isArray(users) ? users : []).map(u => ({
            ...u,
            storageUsedBytes: Number(u.storageUsedBytes || byCust[u.userId] || 0)
          }));
          return sendJson(res, 200, { success: true, users: enriched });
        }
        const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
        if (adminUserMatch && method === 'GET') {
          return sendJson(res, 200, { success: true, user: await adminService.getUserDetail(decodeURIComponent(adminUserMatch[1])) });
        }

        if (pathname === '/api/admin/subscriptions' && method === 'GET') {
          return sendJson(res, 200, { success: true, subscriptions: await adminService.listSubscriptions() });
        }
        if (pathname === '/api/admin/payments' && method === 'GET') {
          return sendJson(res, 200, { success: true, ...(await adminService.listPayments()) });
        }
        if (pathname === '/api/admin/usage' && method === 'GET') {
          const usage = await adminService.getUsageReport();
          return sendJson(res, 200, { success: true, usage: { ...usage, storageSummary: driveRetentionService.getQuotaSummary() } });
        }

        if (pathname === '/api/admin/providers' && method === 'GET') {
          return sendJson(res, 200, { success: true, providers: await adminService.getProvidersStatus() });
        }
        if (pathname === '/api/admin/providers' && method === 'PATCH') {
          const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
          return sendJson(res, 200, { success: true, providers: await adminService.updateProviderSettings(user, body) });
        }

        if (pathname === '/api/admin/knowledge' && method === 'GET') {
          return sendJson(res, 200, { success: true, docs: await adminService.listKnowledgeDocs() });
        }
        if (pathname === '/api/admin/knowledge' && method === 'POST') {
          const body = await readJsonBody(req, { maxBytes: 128 * 1024 });
          return sendJson(res, 201, { success: true, doc: await adminService.createKnowledgeDoc(user, body) });
        }
        const kbMatch = pathname.match(/^\/api\/admin\/knowledge\/([^/]+)$/);
        if (kbMatch && method === 'PATCH') {
          const body = await readJsonBody(req, { maxBytes: 128 * 1024 });
          return sendJson(res, 200, { success: true, doc: await adminService.updateKnowledgeDoc(user, decodeURIComponent(kbMatch[1]), body) });
        }
        if (kbMatch && method === 'DELETE') {
          return sendJson(res, 200, { success: true, ...(await adminService.deleteKnowledgeDoc(user, decodeURIComponent(kbMatch[1]))) });
        }

        if (pathname === '/api/admin/integrations' && method === 'GET') {
          return sendJson(res, 200, { success: true, integrations: await adminService.listIntegrations() });
        }
        if (pathname === '/api/admin/integrations' && method === 'POST') {
          const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
          return sendJson(res, 201, { success: true, integration: await adminService.createIntegration(user, body) });
        }
        const intMatch = pathname.match(/^\/api\/admin\/integrations\/([^/]+)$/);
        if (intMatch && method === 'PATCH') {
          const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
          return sendJson(res, 200, { success: true, integration: await adminService.updateIntegration(user, decodeURIComponent(intMatch[1]), body) });
        }
        if (intMatch && method === 'DELETE') {
          return sendJson(res, 200, { success: true, ...(await adminService.deleteIntegration(user, decodeURIComponent(intMatch[1]))) });
        }

        if (pathname === '/api/admin/audit-logs' && method === 'GET') {
          const limit = urlObj.searchParams.get('limit') || '100';
          return sendJson(res, 200, { success: true, logs: await adminService.listAuditLogs({ limit }) });
        }

        // ─── Owner-Only Central Google Drive Admin Routes ──────────────────
        if (pathname.startsWith('/api/admin/google-drive/')) {
          requireVerifiedOwnerOnly(req);
        }
        if (pathname === '/api/admin/google-drive/connect' && method === 'GET') {
          const started = ownerDriveOAuth.startAuthorization({ ownerUser: user, forceConsent: true });
          if (urlObj.searchParams.get('redirect') === '1') {
            res.writeHead(302, { Location: started.authorizationUrl });
            return res.end();
          }
          return sendJson(res, 200, { success: true, authorizationUrl: started.authorizationUrl });
        }
        if (pathname === '/api/admin/google-drive/reconnect' && method === 'POST') {
          const started = ownerDriveOAuth.startAuthorization({ ownerUser: user, forceConsent: true });
          return sendJson(res, 200, { success: true, authorizationUrl: started.authorizationUrl });
        }
        if (pathname === '/api/admin/google-drive/disconnect' && method === 'POST') {
          const out = await ownerDriveOAuth.disconnect();
          await adminService.recordAudit({ actor: user, action: 'owner_drive.disconnected', targetType: 'google_drive', targetId: 'central_owner' });
          return sendJson(res, 200, { success: true, ...out });
        }
        if (pathname === '/api/admin/google-drive/status' && method === 'GET') {
          const oauthStatus = await ownerDriveOAuth.getStatus();
          let quota = null;
          let rootFolderId = null;
          if (oauthStatus.connected) {
            quota = await centralDriveService.getStorageQuota().catch((err) => ({ error: err.message }));
            rootFolderId = await centralDriveService.ensureRootFolder().catch(() => null);
          }
          await driveChangesSync._hydrateFromStore?.();
          return sendJson(res, 200, {
            success: true,
            googleDrive: {
              ...oauthStatus,
              rootFolderId,
              lastSyncAt: centralDriveService.lastSyncAt,
              quota,
              appStorageQuota: driveRetentionService.getQuotaSummary(),
              changesSync: driveChangesSync.getStatus(),
              retention: await driveRetentionService.getPolicy()
            }
          });
        }
        if (pathname === '/api/admin/google-drive/retention' && method === 'GET') {
          return sendJson(res, 200, { success: true, policy: await driveRetentionService.getPolicy() });
        }
        if (pathname === '/api/admin/google-drive/retention' && method === 'PATCH') {
          const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
          const policy = await driveRetentionService.updatePolicy(user, body);
          return sendJson(res, 200, { success: true, policy });
        }
        if (pathname === '/api/admin/google-drive/retention/run' && method === 'POST') {
          const body = await readJsonBody(req, { maxBytes: 8 * 1024 }).catch(() => ({}));
          const result = await driveRetentionService.runCleanup({ dryRun: Boolean(body.dryRun), actor: user });
          return sendJson(res, 200, { success: true, result });
        }
        if (pathname === '/api/admin/google-drive/retention/history' && method === 'GET') {
          return sendJson(res, 200, { success: true, history: await driveRetentionService.getHistory() });
        }
        if (pathname === '/api/admin/google-drive/changes/watch' && method === 'POST') {
          const channel = await driveChangesSync.registerWatchChannel();
          return sendJson(res, 200, { success: true, channel });
        }
        if (pathname === '/api/admin/google-drive/changes/poll' && method === 'POST') {
          const result = await driveChangesSync.pollChanges();
          return sendJson(res, 200, { success: true, ...result });
        }

        throw new NotFoundError(`Admin endpoint ${method} ${pathname} not found.`);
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
