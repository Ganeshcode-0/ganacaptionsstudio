/**
 * Job processor factory connecting queue workers to storage, FFmpeg/FFprobe,
 * AI providers, and idempotent usage ledger deductions.
 */

const { ValidationError } = require('../errors/app-errors');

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
      const provider = providerRegistry.get(job.provider || job.payload.provider || 'gemini');
      const language = job.payload.language || 'auto';
      const billedMinutes = Math.max(1, Math.ceil((Number(job.payload.durationSec) || 60) / 60));

      if (entitlementService) {
        await entitlementService.assertAndConsumeQuota({
          userId: job.userId,
          jobId: job.id,
          metricType: 'ai_minutes',
          units: billedMinutes
        });
      }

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

      const transcript = await provider.transcribe(audioBuffer, {
        language,
        durationSec: job.payload.durationSec,
        signal: ctx.signal
      });
      await ctx.reportProgress(90);

      if (projectRepo && job.projectId && typeof projectRepo.saveTranscript === 'function') {
        await projectRepo.saveTranscript(job.userId, job.projectId, transcript.segments);
      }
      return transcript;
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
      if (entitlementService) {
        await entitlementService.assertAndConsumeQuota({
          userId: job.userId,
          jobId: job.id,
          metricType: 'exports',
          units: 1
        });
      }
      await ctx.reportProgress(10);
      const output = await mediaTools.renderExport(job.payload, {
        signal: ctx.signal,
        storage,
        onProgress: pct => ctx.reportProgress(pct)
      });
      await ctx.reportProgress(100);
      return output;
    }
  };
}

module.exports = { createJobHandlers };
