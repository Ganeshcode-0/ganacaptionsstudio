/**
 * Job processor factory connecting queue workers to storage, FFmpeg/FFprobe,
 * AI providers, and idempotent usage ledger deductions.
 */

const { ValidationError } = require('../errors/app-errors');
const { verifyExportMetadata, verifyExportArtifact } = require('../media/export-artifact-verifier');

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
      const requestedProvider = String(job.provider || job.payload.provider || 'elevenlabs').toLowerCase();
      if (requestedProvider !== 'elevenlabs') {
        throw new ValidationError('Queued transcription job rejected: only ElevenLabs is enabled.');
      }
      const provider = providerRegistry.get('elevenlabs');
      const model = providerRegistry.resolveModel('elevenlabs', job.payload.model || 'scribe_v1');
      provider.requireConfigured();
      const language = job.payload.language || 'auto';
      const billedMinutes = Math.max(1, Math.ceil((Number(job.payload.durationSec) || 60) / 60));
      const ownerAdmin = job.isOwnerAdmin === true;

      let trialReservation = { reservedMinutes: 0, alreadyConsumed: false };
      if (entitlementService && !ownerAdmin) {
        trialReservation = await entitlementService.reserveTrialMinutes({
          userId: job.userId,
          jobId: job.id,
          units: billedMinutes
        });
      }
      const trialMinutes = Math.min(billedMinutes, Number(trialReservation.reservedMinutes || 0));
      const shouldCommitTrial = trialMinutes > 0 && !trialReservation.alreadyConsumed;
      const monthlyMinutes = Math.max(0, billedMinutes - trialMinutes);
      let monthlyQuotaConsumed = false;

      try {
        if (entitlementService && monthlyMinutes > 0) {
          await entitlementService.assertAndConsumeQuota({
            userId: job.userId,
            jobId: job.id,
            metricType: 'ai_minutes',
            units: monthlyMinutes,
            isOwnerAdmin: ownerAdmin
          });
          monthlyQuotaConsumed = !ownerAdmin;
        }
      } catch (error) {
        if (shouldCommitTrial) {
          await entitlementService.releaseTrialMinutes({ jobId: job.id }).catch(() => {});
        }
        throw error;
      }

      let transcript;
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
        transcript = await provider.transcribe(audioBuffer, {
          language,
          model,
          durationSec: job.payload.durationSec,
          signal: ctx.signal
        });
      } catch (error) {
        if (shouldCommitTrial) {
          await entitlementService.releaseTrialMinutes({ jobId: job.id }).catch(() => {});
        }
        if (monthlyQuotaConsumed) {
          await entitlementService.refundQuota({ jobId: job.id, metricType: 'ai_minutes' }).catch(() => {});
        }
        throw error;
      }

      if (shouldCommitTrial) {
        await entitlementService.commitTrialMinutes({ jobId: job.id });
      }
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
      const artifactInput = output && (output.videoBuffer || output.filePath || output.outputPath);
      if (artifactInput || (output && output.metadata)) {
        const expected = job.payload?.expectedExport || {
          container: job.payload?.container || job.payload?.format || 'mp4',
          width: job.payload?.width,
          height: job.payload?.height,
          fps: job.payload?.fps,
          requireVideo: job.payload?.requireVideo !== false,
          requireAudio: job.payload?.requireAudio,
          evenDimensions: job.payload?.evenDimensions !== false,
          sourceVideo: job.payload?.sourceVideo,
          allowUpscale: job.payload?.allowUpscale
        };
        const verification = output.metadata && !artifactInput
          ? verifyExportMetadata(output.metadata, expected)
          : await verifyExportArtifact(artifactInput, expected, {
            probeMedia: typeof mediaTools.probeMedia === 'function'
              ? mediaTools.probeMedia
              : (typeof mediaTools.probe === 'function' ? mediaTools.probe : undefined),
            probeOptions: { signal: ctx.signal }
          });
        if (!verification.ok) {
          throw new ValidationError(
            `Export artifact verification failed: ${verification.issues.map(i => i.code).join(', ')}`,
            { code: 'EXPORT_VERIFICATION_FAILED', issues: verification.issues }
          );
        }
        output.verification = verification;
      }
      await ctx.reportProgress(100);
      return output;
    }
  };
}

module.exports = { createJobHandlers };
