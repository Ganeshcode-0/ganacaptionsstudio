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
const { ForbiddenError, NotFoundError, ValidationError } = require('./errors/app-errors');
const { writeEnvFileAtomic } = require('./config/env');
const { extractAudio } = require('./media/ffmpeg-pipeline');
const { parseWavMetadata } = require('./media/wav-metadata');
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
    fetchImpl: deps.fetchImpl
  });

  const db = deps.db || null;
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
    ownerEmail: config?.ownerDrive?.ownerEmail || config?.ownerAdminEmail || 'ganacaptionsstudio@gmail.com',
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
    schedulerConfigured: process.env.RETENTION_SCHEDULER_CONFIGURED === 'true'
  });
  const roughCutService = deps.roughCutService || new RoughCutStudioService({
    projectRepo,
    mediaTools: deps.mediaTools,
    storage,
    providerRegistry
  });
  const indicShiftService = deps.indicShiftService || null;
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
      '/admin': 'admin.html',
      // Retire the legacy editor URL so it cannot bypass the current auth-first entry.
      '/legacy-studio': 'index.html',
      '/legacy-studio.html': 'index.html'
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
        const databaseConfigured = Boolean(
          config?.databaseUrl &&
          db &&
          db.isConfigured !== false &&
          typeof db.healthCheck === 'function'
        );
        const databaseHealth = databaseConfigured
          ? await db.healthCheck().catch(() => ({ ok: false }))
          : { ok: false };
        const databaseConnected = Boolean(databaseHealth?.ok);
        const driveStatus = await ownerDriveOAuth.getStatus().catch(() => ({
          configured: false,
          connected: false,
          durability: { durablePersistenceAvailable: false }
        }));
        const driveConnected = Boolean(driveStatus.connected);
        const driveDurable = Boolean(driveStatus.durability?.durablePersistenceAvailable);
        const centralDriveReady = Boolean(driveStatus.configured && driveConnected && driveDurable);
        const providerStatuses = providerRegistry?.listStatus?.() || {};
        const configuredProviderCount = Object.values(providerStatuses)
          .filter((provider) => Boolean(provider?.configured)).length;
        const providersReady = configuredProviderCount > 0;
        const storageReady = effectiveStorageMode === 'optional-r2'
          ? Boolean(storage)
          : centralDriveReady;
        const authConfigured = Boolean(
          config?.supabase?.url &&
          config?.supabase?.publishableKey &&
          (config?.supabase?.jwksUrl || config?.supabase?.jwtSecret)
        );
        const readyChecks = {
          authConfigured,
          databaseConfigured,
          databaseConnected,
          storageMode: effectiveStorageMode,
          localFirstMode: effectiveStorageMode === 'local-first',
          googleDriveConfigured: Boolean(driveStatus.configured),
          googleDriveConnected: driveConnected,
          googleDriveDurable: driveDurable,
          storageReady,
          queueReady: Boolean(queue && databaseConnected),
          providersReady,
          configuredProviderCount
        };
        const isReady = readyChecks.authConfigured &&
          readyChecks.databaseConnected &&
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
          if (envUpdates.GROQ_API_KEY !== undefined) providerRegistry.get('groq').apiKey = envUpdates.GROQ_API_KEY;
          if (envUpdates.ELEVENLABS_API_KEY !== undefined) providerRegistry.get('elevenlabs').apiKey = envUpdates.ELEVENLABS_API_KEY;
          if (envUpdates.DEEPGRAM_API_KEY !== undefined) providerRegistry.get('deepgram').apiKey = envUpdates.DEEPGRAM_API_KEY;
        }
        return sendJson(res, 200, { success: true, message: 'Configuration saved to .env.local.' });
      }

      // Direct Caption Studio Audio/Video Transcription Proxy.
      // Authentication and quota reservation are mandatory on this path; CORS
      // is not authentication and must never protect paid provider credentials.
      if (pathname === '/api/transcribe' && method === 'POST') {
        if (!providerRegistry) {
          throw new ValidationError('AI provider registry is not configured.');
        }
        if (!entitlementService) {
          return sendJson(res, 503, {
            success: false,
            error: { code: 'ENTITLEMENTS_UNAVAILABLE', message: 'Usage metering is unavailable.' }
          });
        }

        const authUser = await authMiddleware.authenticateRequest(req);
        const ownerAdmin = isVerifiedOwnerAdmin(authUser);
        let planCode = ownerAdmin ? 'owner_admin' : 'free';
        if (!ownerAdmin && entitlementService?.store?.getUserPlan) {
          planCode = (await entitlementService.store.getUserPlan(authUser.id)) || 'free';
        } else if (!ownerAdmin && entitlementService?.store?.getEffectivePlan) {
          const effectivePlan = await entitlementService.store.getEffectivePlan(authUser.id);
          planCode = effectivePlan?.planCode || 'free';
        }

        const rawProviderParam = (urlObj.searchParams.get('provider') || 'auto').toLowerCase();
        const language = (urlObj.searchParams.get('language') || 'auto').toLowerCase();
        const mode = urlObj.searchParams.get('mode') || undefined;
        const scriptMode = urlObj.searchParams.get('scriptMode') || undefined;
        const providerSettings = typeof adminService?.getProviderSettings === 'function'
          ? await adminService.getProviderSettings()
          : { activeProvider: 'groq', fallbackEnabled: false };
        const defaultProvider = ['groq', 'deepgram'].includes(providerSettings.activeProvider)
          ? providerSettings.activeProvider
          : 'groq';
        const routingOptions = {
          planCode,
          requestedProvider: rawProviderParam,
          defaultProvider,
          fallbackEnabled: Boolean(providerSettings.fallbackEnabled)
        };
        const { primary } = providerRegistry.selectForPlan(routingOptions);
        const providerName = primary.name;
        primary.requireConfigured();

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
              ? (buf) => deps.mediaTools.extractAudio({ buffer: buf })
              : (buf) => extractAudio(buf);
            const extracted = await extractor(rawMedia);
            audioBuffer = extracted.audioBuffer;
            durationSec = extracted.durationSec;
            mimeType = 'audio/wav';
          } catch (ffErr) {
            // Never call a provider with unknown duration: the server must not
            // guess a one-minute debit for an arbitrary-length audio/video file.
            throw new ValidationError(`Unable to extract audio and determine upload duration safely: ${ffErr.message}`);
          }
        } else {
          try {
            const wav = parseWavMetadata(rawMedia);
            if (!wav) throw new ValidationError('Uploaded WAV file is malformed.');
            durationSec = wav.durationSec;
          } catch (wavError) {
            throw new ValidationError(`Unable to determine uploaded WAV duration safely: ${wavError.message}`);
          }
          mimeType = 'audio/wav';
        }

        const billedMinutes = Math.max(1, Math.ceil((Number(durationSec) || 60) / 60));
        const quotaJobId = crypto.randomUUID();
        const debit = await entitlementService.assertAndConsumeQuota({
          userId: authUser.id,
          jobId: quotaJobId,
          metricType: 'ai_minutes',
          units: billedMinutes,
          isOwnerAdmin: ownerAdmin
        });

        let result;
        try {
          result = await providerRegistry.transcribeWithPlanRouting(audioBuffer, {
            ...routingOptions,
            language,
            mode,
            scriptMode,
            durationSec,
            mimeType
          });
        } catch (error) {
          if (debit?.deducted) {
            try {
              await entitlementService.refundQuota({ jobId: quotaJobId, metricType: 'ai_minutes' });
            } catch (refundError) {
              if (error && typeof error === 'object') {
                error.quotaRefundFailed = true;
                error.quotaRefundError = refundError?.message || 'Quota refund failed.';
              }
            }
          }
          throw error;
        }

        return sendJson(res, 200, {
          success: true,
          planCode,
          billedMinutes: ownerAdmin ? 0 : billedMinutes,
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

      // Google OAuth is the only supported sign-in method for this product.
      // Keep password-based endpoints explicitly disabled at the API boundary.
      if (
        (pathname === '/api/auth/register' || pathname === '/api/auth/login') &&
        method === 'POST'
      ) {
        return sendJson(res, 403, {
          success: false,
          error: {
            code: 'GOOGLE_AUTH_ONLY',
            message: 'Password-based registration and login are disabled. Continue with Google.'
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

      // Webhook processing stays disabled until event deduplication and billing
      // state transitions are persisted atomically in PostgreSQL.
      if (pathname === '/api/webhooks/razorpay' && method === 'POST') {
        return sendJson(res, 503, {
          success: false,
          error: {
            code: 'PAYMENT_NOT_CONFIGURED',
            message: 'Payment webhooks are disabled until durable PostgreSQL billing persistence is available.'
          }
        });
      }

      // Protected Routes Require Valid Authenticated User
      const user = await authMiddleware.authenticateRequest(req);

      // Indic Shift text tokenization is a separate authenticated utility.
      // It does not invoke speech providers, consume transcription quota, or alter captions.
      if (pathname === '/api/indic-shift/analyze' && method === 'POST') {
        if (!indicShiftService) {
          return sendJson(res, 503, {
            success: false,
            error: { code: 'INDIC_SHIFT_UNAVAILABLE', message: 'Indic Shift is not installed in this runtime.' }
          });
        }
        const body = await readJsonBody(req, { maxBytes: 64 * 1024 });
        try {
          const result = await indicShiftService.analyze({
            text: body?.text,
            model: body?.model || '262k'
          });
          return sendJson(res, 200, { success: true, result });
        } catch (error) {
          if (error.code === 'INVALID_INPUT' || error.code === 'INDIC_SHIFT_INVALID_REQUEST') {
            return sendJson(res, 400, {
              success: false,
              error: { code: error.code, message: error.message }
            });
          }
          if (error.code === 'INDIC_SHIFT_BUSY') {
            return sendJson(res, 429, {
              success: false,
              error: { code: error.code, message: error.message }
            });
          }
          if (error.code === 'INDIC_SHIFT_TIMEOUT' || error.code === 'INDIC_SHIFT_UNAVAILABLE') {
            return sendJson(res, error.code === 'INDIC_SHIFT_TIMEOUT' ? 504 : 503, {
              success: false,
              error: { code: error.code, message: error.message }
            });
          }
          throw error;
        }
      }

      // Projects CRUD
      if (pathname === '/api/projects' && method === 'GET') {
        const { limit, offset } = validatePagination(urlObj.searchParams);
        const projects = await projectRepo.listByUser(user.id, { limit, offset });
        return sendJson(res, 200, { success: true, projects, pagination: { limit, offset } });
      }
      if (pathname === '/api/projects' && method === 'POST') {
        const existing = await projectRepo.listByUser(user.id, { limit: 100, offset: 0 });
        await entitlementService.assertCanCreateProjectAsync(user.id, existing.length, { isOwnerAdmin: isVerifiedOwnerAdmin(user) });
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
        if (!body.assetId) throw new ValidationError('assetId is required.');
        const asset = await projectRepo.getOwnedMediaAsset(user.id, body.assetId);
        if (!storage || typeof storage.headObject !== 'function') {
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'UPLOAD_VERIFICATION_UNAVAILABLE',
              message: 'This server cannot verify uploaded cloud objects.'
            }
          });
        }
        let remoteObject;
        try {
          remoteObject = await storage.headObject({ bucket: asset.r2Bucket, key: asset.r2ObjectKey });
        } catch (_) {
          return sendJson(res, 400, {
            success: false,
            error: {
              code: 'UPLOAD_OBJECT_NOT_FOUND',
              message: 'The uploaded media object could not be verified in cloud storage.'
            }
          });
        }
        if (Number(remoteObject?.sizeBytes) !== Number(asset.sizeBytes)) {
          return sendJson(res, 400, {
            success: false,
            error: {
              code: 'UPLOAD_SIZE_MISMATCH',
              message: 'The stored object size does not match the declared upload size.'
            }
          });
        }
        const updatedAsset = await projectRepo.updateMediaAssetStatus(user.id, body.assetId, 'verified', {
          durationSec: body.durationSec,
          checksumSha256: body.checksumSha256
        });
        return sendJson(res, 200, { success: true, asset: updatedAsset });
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
        await projectRepo.getOwnedProject(user.id, body.projectId);

        // This queued path requires an extracted-audio asset reachable by the
        // server worker. In local-first/Drive-only mode, fail clearly instead
        // of enqueueing a job that cannot read the browser-owned media.
        const asyncMediaStorageReady =
          config?.storageMode === 'optional-r2' &&
          config?.enableOptionalR2Archive === true &&
          Boolean(storage && typeof storage.getObject === 'function');
        if (!asyncMediaStorageReady) {
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'ASYNC_MEDIA_STORAGE_UNAVAILABLE',
              message: 'Background transcription requires optional R2 archive storage. Use direct transcription while local-first or Drive-only media storage is active.'
            }
          });
        }
        if (!body.mediaAssetId) {
          throw new ValidationError('mediaAssetId is required for background transcription.');
        }
        const mediaAsset = await projectRepo.getOwnedMediaAsset(user.id, body.mediaAssetId);
        if (mediaAsset.projectId !== body.projectId ||
            mediaAsset.assetRole !== 'extracted_audio' ||
            mediaAsset.status !== 'verified' ||
            !mediaAsset.r2ObjectKey) {
          throw new ValidationError('Background transcription requires a verified extracted_audio asset owned by this project.');
        }

        const plan = await entitlementService.store.getEffectivePlan(user.id);
        const savedProviderSettings = await adminService.getProviderSettings();
        const routingOptions = {
          planCode: plan?.planCode || 'free',
          requestedProvider: body.provider,
          defaultProvider: ['groq', 'deepgram'].includes(savedProviderSettings.activeProvider)
            ? savedProviderSettings.activeProvider
            : 'groq',
          fallbackEnabled: Boolean(savedProviderSettings.fallbackEnabled),
          isOwnerAdmin: isVerifiedOwnerAdmin(user)
        };
        const { primary } = providerRegistry.selectForPlan(routingOptions);
        primary.requireConfigured();

        const key = req.headers['idempotency-key'] || `tx:${user.id}:${body.projectId}:${body.mediaAssetId}:${crypto.randomUUID()}`;
        const queued = await Promise.resolve(queue.enqueue({
          userId: user.id,
          projectId: body.projectId,
          jobType: 'transcription',
          provider: primary.name,
          payload: {
            ...body,
            audioObjectKey: mediaAsset.r2ObjectKey,
            durationSec: mediaAsset.durationSec || 60,
            routingOptions
          },
          idempotencyKey: key
        }));
        return sendJson(res, 202, { success: true, created: queued.created, job: queued.job });
      }

      if (pathname === '/api/translation' && method === 'POST') {
        const body = validateTranslationRequest(await readJsonBody(req, { maxBytes: 256 * 1024 }));
        await projectRepo.getOwnedProject(user.id, body.projectId);
        const key = req.headers['idempotency-key'] || `tr:${user.id}:${body.projectId}:${crypto.randomUUID()}`;
        const queued = await Promise.resolve(queue.enqueue({
          userId: user.id,
          projectId: body.projectId,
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
          entitlements: await entitlementService.getUserEntitlementsAsync(user.id, undefined, {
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
        const ownerAdmin = isVerifiedOwnerAdmin(user);
        const storageEntitlements = ownerAdmin
          ? null
          : await entitlementService?.getUserEntitlementsAsync?.(user.id);
        const planCode = ownerAdmin ? 'owner_admin' : (storageEntitlements?.planCode || 'free');
        const rawCustomerLimit = storageEntitlements?.limits?.maxStorageBytes;
        const customerLimitBytes = Number.isFinite(Number(rawCustomerLimit)) && Number(rawCustomerLimit) > 0
          ? Number(rawCustomerLimit)
          : null;
        const sizeBytes = Number(body.sizeBytes || 0);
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
          bytes: sizeBytes,
          customerLimitBytes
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
          const quota = await driveRetentionService.commitReservation(uploadSessionId, statusOut.file?.size);
          if (!quota.committed) {
            throw new Error('Drive upload completed but its storage reservation could not be finalized.');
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
            const quota = await driveRetentionService.commitReservation(uploadSessionId, out.file?.size);
            if (!quota.committed) {
              throw new Error('Drive upload completed but its storage reservation could not be finalized.');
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
          return sendJson(res, 503, {
            success: false,
            error: {
              code: 'PAYMENT_NOT_CONFIGURED',
              message: 'Payment reconciliation is disabled until durable PostgreSQL billing persistence is available.'
            }
          });
        }

        if (pathname === '/api/admin/overview' && method === 'GET') {
          return sendJson(res, 200, { success: true, overview: await adminService.getOverview() });
        }

        if (pathname === '/api/admin/users' && method === 'GET') {
          return sendJson(res, 200, { success: true, users: await adminService.listUsers() });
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
          return sendJson(res, 200, { success: true, usage: await adminService.getUsageReport() });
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
          // Hydrate persisted retention/quota state before reading its summary;
          // otherwise a fresh process can report zero usage until the first upload.
          const retentionPolicy = await driveRetentionService.getPolicy();
          const appStorageQuota = driveRetentionService.getQuotaSummary();
          return sendJson(res, 200, {
            success: true,
            googleDrive: {
              ...oauthStatus,
              rootFolderId,
              lastSyncAt: centralDriveService.lastSyncAt,
              quota,
              appStorageQuota,
              changesSync: driveChangesSync.getStatus(),
              retention: retentionPolicy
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
