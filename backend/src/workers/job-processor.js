/**
 * Job processor factory connecting queue workers to storage, FFmpeg/FFprobe,
 * AI providers, and idempotent usage ledger deductions.
 */

const { ValidationError } = require('../errors/app-errors');

async function refundJobUsageIfPresent(entitlementService, job) {
  if (!entitlementService || typeof entitlementService.refundQuota !== 'function' || !job?.id) return;
  const metricType = job.jobType === 'transcription' ? 'ai_minutes'
    : job.jobType === 'export' ? 'exports'
    : null;
  if (!metricType) return;
  // The refund ledger is idempotent and safely returns not_found when usage
  // was never reserved for this job.
  return await entitlementService.refundQuota({ jobId: job.id, metricType });
}

async function refundUsageAfterTerminalFailure(entitlementService, job, metricType, debit, error, options = {}) {
  if (!entitlementService || !debit || debit.ownerBypass || typeof entitlementService.refundQuota !== 'function') return;

  // A first attempt reports deducted=true. A retry of the same idempotent job
  // reports deducted=false + deduplicated=true (the original debit still exists),
  // so terminal failure must refund that original reservation as well.
  const debitExists = debit.deducted === true ||
    debit.deduplicated === true ||
    Boolean(debit.entryId || debit.entry?.deltaUnits);
  if (!debitExists) return;

  const attempts = Number(job?.attempts);
  const maxAttempts = Number(job?.maxAttempts ?? job?.max_attempts);
  const terminalFailure = options.cancelled === true ||
    error?.retryable === false ||
    (Number.isFinite(attempts) && Number.isFinite(maxAttempts) && maxAttempts > 0 && attempts >= maxAttempts);
  if (!terminalFailure) return;

  try {
    await entitlementService.refundQuota({ jobId: job.id, metricType });
  } catch (refundError) {
    // Preserve the original processing error without assuming thrown values are Error objects.
    if (error && typeof error === 'object') {
      error.quotaRefundFailed = true;
      error.quotaRefundError = refundError?.message || 'Quota refund failed.';
    }
  }
}

function createJobHandlers({ providerRegistry, storage, mediaTools, entitlementService, projectRepo } = {}) {
  return {
    async ffprobe(job, ctx) {
      if (!mediaTools || typeof mediaTools.probe !== 'function') {
        throw new ValidationError('Media probe tool is not configured in worker.');
      }
      await ctx.reportProgress(25);
      const info = await mediaTools.probe(job.payload, { signal: ctx.signal });
      await ctx.reportProgress(100);
      return info;
    },

    async audio_extract(job, ctx) {
      if (!mediaTools || typeof mediaTools.extractAudio !== 'function') {
        throw new ValidationError('FFmpeg audio extractor is not configured in worker.');
      }
      await ctx.reportProgress(20);
      const out = await mediaTools.extractAudio(job.payload, { signal: ctx.signal, storage });
      await ctx.reportProgress(100);
      return out;
    },

    async transcription(job, ctx) {
      if (!providerRegistry) throw new ValidationError('ProviderRegistry is required.');
      const routingOptions = job.payload.routingOptions || null;
      const provider = routingOptions
        ? null
        : providerRegistry.get(job.provider || job.payload.provider || 'gemini');
      if (routingOptions) {
        const selected = providerRegistry.selectForPlan(routingOptions);
        selected.primary.requireConfigured();
      }
      const language = job.payload.language || 'auto';
      const billedMinutes = Math.max(1, Math.ceil((Number(job.payload.durationSec) || 60) / 60));
      const debit = entitlementService
        ? await entitlementService.assertAndConsumeQuota({
            userId: job.userId,
            jobId: job.id,
            metricType: 'ai_minutes',
            units: billedMinutes,
            isOwnerAdmin: job.payload.routingOptions?.isOwnerAdmin === true
          })
        : null;

      try {
        await ctx.reportProgress(15);
        let audioBuffer;
        if (Buffer.isBuffer(job.payload.audioBuffer)) {
          audioBuffer = job.payload.audioBuffer;
        } else {
          if (!storage) {
            throw new ValidationError('Server archive storage is disabled in local-first mode. Media must be processed locally or via optional R2 storage.');
          }
          audioBuffer = await storage.getObject(job.payload.audioObjectKey);
        }
        await ctx.reportProgress(50);

        const transcript = routingOptions && typeof providerRegistry.transcribeWithPlanRouting === 'function'
          ? await providerRegistry.transcribeWithPlanRouting(audioBuffer, {
              ...routingOptions,
              language,
              durationSec: job.payload.durationSec,
              signal: ctx.signal
            })
          : await provider.transcribe(audioBuffer, {
              language,
              durationSec: job.payload.durationSec,
              signal: ctx.signal
            });
        await ctx.reportProgress(90);

        if (projectRepo && job.projectId && typeof projectRepo.saveTranscript === 'function') {
          await projectRepo.saveTranscript(job.userId, job.projectId, transcript.segments);
        }
        return transcript;
      } catch (error) {
        await refundUsageAfterTerminalFailure(entitlementService, job, 'ai_minutes', debit, error, { cancelled: typeof ctx.isCancelled === 'function' ? await ctx.isCancelled() : false });
        throw error;
      }
    },

    async translation(job, ctx) {
      if (!providerRegistry) throw new ValidationError('ProviderRegistry is required.');
      const provider = providerRegistry.get(job.provider || 'gemini');
      await ctx.reportProgress(30);
      const res = await provider.translate(job.payload.texts, job.payload.targetLang, { signal: ctx.signal });
      await ctx.reportProgress(100);
      return res;
    },

    async export(job, ctx) {
      if (!mediaTools || typeof mediaTools.renderExport !== 'function') {
        throw new ValidationError('Export media renderer is not configured in worker.');
      }
      const debit = entitlementService
        ? await entitlementService.assertAndConsumeQuota({
            userId: job.userId,
            jobId: job.id,
            metricType: 'exports',
            units: 1
          })
        : null;

      try {
        await ctx.reportProgress(10);
        const output = await mediaTools.renderExport(job.payload, {
          signal: ctx.signal,
          storage,
          onProgress: pct => ctx.reportProgress(pct)
        });
        await ctx.reportProgress(100);
        return output;
      } catch (error) {
        await refundUsageAfterTerminalFailure(entitlementService, job, 'exports', debit, error, { cancelled: typeof ctx.isCancelled === 'function' ? await ctx.isCancelled() : false });
        throw error;
      }
    },

    async onCancelled(job) {
      return await refundJobUsageIfPresent(entitlementService, job);
    },

    async onTerminalFailure(job) {
      return await refundJobUsageIfPresent(entitlementService, job);
    }
  };
}

module.exports = { createJobHandlers };
