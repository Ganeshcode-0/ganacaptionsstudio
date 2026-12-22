/**
 * Owner-scoped Project & Media repository supporting PostgreSQL SQL queries
 * AND deterministic in-memory isolated testing.
 *
 * SECURITY RULE: Supabase `service_role` bypasses RLS. Every read, update,
 * and delete enforces authenticated `actorUserId` ownership in Node.js.
 */

const crypto = require('crypto');
const { AuthenticationError, ForbiddenError, NotFoundError } = require('../errors/app-errors');

function requireActorUserId(actorUserId) {
  if (!actorUserId || typeof actorUserId !== 'string') {
    throw new AuthenticationError('Authenticated actor userId is required for repository operations.');
  }
  return actorUserId;
}

function parseJsonField(val, fallback = {}) {
  if (val === undefined || val === null) return fallback;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return (parsed && typeof parsed === 'object') ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }
  if (typeof val === 'object') return val;
  return fallback;
}

/**
 * Normalizes snake_case PostgreSQL project rows (e.g. editor_state_json, user_id)
 * into canonical application model properties while safely parsing JSON fields.
 */
function normalizeProjectRow(row) {
  if (!row) return null;
  const editorState = parseJsonField(row.editor_state_json ?? row.editorState, {});
  return {
    id: row.id,
    userId: row.user_id ?? row.userId,
    title: row.title,
    language: row.language || 'auto',
    templateId: row.template_id ?? row.templateId ?? null,
    brandKitId: row.brand_kit_id ?? row.brandKitId ?? null,
    editorState,
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null
  };
}

/**
 * Normalizes snake_case PostgreSQL media_assets rows into canonical camelCase properties.
 */
function normalizeMediaAssetRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id ?? row.userId,
    projectId: row.project_id ?? row.projectId,
    assetRole: row.asset_role ?? row.assetRole ?? 'source_video',
    storageProvider: row.storage_provider ?? row.storageProvider ?? 'local',
    r2Bucket: row.r2_bucket ?? row.r2Bucket ?? null,
    r2ObjectKey: row.r2_object_key ?? row.r2ObjectKey ?? null,
    mimeType: row.mime_type ?? row.mimeType,
    sizeBytes: Number(row.size_bytes ?? row.sizeBytes ?? 0),
    durationSec: row.duration_sec !== undefined && row.duration_sec !== null
      ? Number(row.duration_sec)
      : (row.durationSec ?? null),
    checksumSha256: row.checksum_sha256 ?? row.checksumSha256 ?? null,
    status: row.status,
    createdAt: row.created_at ?? row.createdAt ?? null,
    updatedAt: row.updated_at ?? row.updatedAt ?? null
  };
}

class PostgresProjectRepository {
  constructor(db) {
    this.db = db;
  }

  async listByUser(actorUserId, { limit = 20, offset = 0 } = {}) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `SELECT id, user_id, title, language, template_id, brand_kit_id, editor_state_json, created_at, updated_at
       FROM projects
       WHERE user_id = $1
       ORDER BY updated_at DESC
       LIMIT $2 OFFSET $3`,
      [uid, limit, offset]
    );
    return res.rows.map(normalizeProjectRow);
  }

  async getOwnedProject(actorUserId, projectId) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `SELECT id, user_id, title, language, template_id, brand_kit_id, editor_state_json, created_at, updated_at
       FROM projects
       WHERE id = $1 AND user_id = $2`,
      [projectId, uid]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Project not found.');
    }
    return normalizeProjectRow(res.rows[0]);
  }

  async createProject(actorUserId, input) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `INSERT INTO projects (user_id, title, language, template_id, brand_kit_id, editor_state_json)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [uid, input.title, input.language || 'auto', input.templateId || null, input.brandKitId || null, JSON.stringify(input.editorState || {})]
    );
    return normalizeProjectRow(res.rows[0]);
  }

  async deleteOwnedProject(actorUserId, projectId) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `DELETE FROM projects WHERE id = $1 AND user_id = $2 RETURNING id`,
      [projectId, uid]
    );
    if (res.rows.length === 0) throw new NotFoundError('Project not found.');
    return { deleted: true, id: projectId };
  }

  async updateOwnedProject(actorUserId, projectId, patch) {
    const uid = requireActorUserId(actorUserId);
    const existing = await this.getOwnedProject(uid, projectId);

    const updates = [];
    const params = [projectId, uid];
    let idx = 3;

    if (patch.title !== undefined) {
      updates.push(`title = $${idx++}`);
      params.push(patch.title);
    }
    if (patch.language !== undefined) {
      updates.push(`language = $${idx++}`);
      params.push(patch.language);
    }
    if (patch.templateId !== undefined) {
      updates.push(`template_id = $${idx++}`);
      params.push(patch.templateId);
    }
    if (patch.brandKitId !== undefined) {
      updates.push(`brand_kit_id = $${idx++}`);
      params.push(patch.brandKitId);
    }
    if (patch.editorState !== undefined) {
      const mergedState = { ...(existing.editorState || {}), ...patch.editorState };
      updates.push(`editor_state_json = $${idx++}`);
      params.push(JSON.stringify(mergedState));
    }

    if (updates.length === 0) {
      return existing;
    }

    updates.push('updated_at = NOW()');
    const sql = `UPDATE projects SET ${updates.join(', ')} WHERE id = $1 AND user_id = $2 RETURNING *`;
    const res = await this.db.query(sql, params);
    if (res.rows.length === 0) throw new NotFoundError('Project not found.');
    return normalizeProjectRow(res.rows[0]);
  }

  async registerMediaAsset(actorUserId, assetInput) {
    const uid = requireActorUserId(actorUserId);
    await this.getOwnedProject(uid, assetInput.projectId);
    const assetId = assetInput.id || crypto.randomUUID();
    const res = await this.db.query(
      `INSERT INTO media_assets
        (id, user_id, project_id, asset_role, storage_provider, r2_bucket, r2_object_key, mime_type, size_bytes, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        assetId,
        uid,
        assetInput.projectId,
        assetInput.assetRole || 'source_video',
        assetInput.storageProvider || 'r2',
        assetInput.r2Bucket || 'media',
        assetInput.r2ObjectKey,
        assetInput.mimeType,
        assetInput.sizeBytes || 0,
        assetInput.status || 'pending'
      ]
    );
    return normalizeMediaAssetRow(res.rows[0]);
  }

  async getOwnedMediaAsset(actorUserId, assetId) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `SELECT * FROM media_assets WHERE id = $1 AND user_id = $2`,
      [assetId, uid]
    );
    if (res.rows.length === 0) {
      throw new NotFoundError('Media asset not found.');
    }
    return normalizeMediaAssetRow(res.rows[0]);
  }

  async updateMediaAssetStatus(actorUserId, assetId, status, extra = {}) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `UPDATE media_assets
       SET status = $3,
           duration_sec = COALESCE($4, duration_sec),
           checksum_sha256 = COALESCE($5, checksum_sha256),
           updated_at = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING *`,
      [assetId, uid, status, extra.durationSec || null, extra.checksumSha256 || null]
    );
    if (res.rows.length === 0) throw new NotFoundError('Media asset not found.');
    return normalizeMediaAssetRow(res.rows[0]);
  }

  async deleteMediaAsset(actorUserId, assetId) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `DELETE FROM media_assets WHERE id = $1 AND user_id = $2 RETURNING id`,
      [assetId, uid]
    );
    if (res.rows.length === 0) throw new NotFoundError('Media asset not found.');
    return { deleted: true, id: assetId };
  }

  async saveTranscript(actorUserId, projectId, segments) {
    const uid = requireActorUserId(actorUserId);
    await this.getOwnedProject(uid, projectId);
    const safeSegments = Array.isArray(segments) ? segments : [];
    const res = await this.db.query(
      `WITH deleted AS (
         DELETE FROM captions
         WHERE project_id = $1 AND user_id = $2
       )
       INSERT INTO captions (
         project_id, user_id, sort_order, start_sec, end_sec,
         text_original, text_telugu, text_tenglish, text_english,
         words_json, timing_source, style_json
       )
       SELECT
         $1,
         $2,
         (entry.ordinality - 1)::INTEGER,
         COALESCE(NULLIF(entry.segment->>'start', '')::NUMERIC, 0),
         GREATEST(
           COALESCE(NULLIF(entry.segment->>'end', '')::NUMERIC, 0),
           COALESCE(NULLIF(entry.segment->>'start', '')::NUMERIC, 0)
         ),
         COALESCE(entry.segment->>'textOriginal', entry.segment->>'text', ''),
         COALESCE(entry.segment->>'textTelugu', ''),
         COALESCE(entry.segment->>'textTenglish', ''),
         COALESCE(entry.segment->>'textEnglish', ''),
         COALESCE(entry.segment->'words', '[]'::jsonb),
         CASE
           WHEN entry.segment->>'timing_source' IN ('asr_word', 'estimated', 'manual')
             THEN entry.segment->>'timing_source'
           ELSE 'estimated'
         END,
         COALESCE(entry.segment->'style', '{}'::jsonb)
       FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS entry(segment, ordinality)
       RETURNING *`,
      [projectId, uid, JSON.stringify(safeSegments)]
    );
    return res.rows;
  }
}

/**
 * In-memory transactional repository implementing identical ownership checks
 * for isolated Node unit & IDOR isolation tests without needing a live Postgres host.
 */
class InMemoryProjectRepository {
  constructor() {
    this.projects = new Map();
    this.mediaAssets = new Map();
    this.captions = new Map();
  }

  async listByUser(actorUserId, { limit = 20, offset = 0 } = {}) {
    const uid = requireActorUserId(actorUserId);
    const all = [...this.projects.values()]
      .filter(p => p.userId === uid)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return all.slice(offset, offset + limit);
  }

  async createProject(actorUserId, input) {
    const uid = requireActorUserId(actorUserId);
    const now = new Date().toISOString();
    const record = {
      id: input.id || crypto.randomUUID(),
      userId: uid,
      title: input.title,
      language: input.language || 'auto',
      templateId: input.templateId || null,
      brandKitId: input.brandKitId || null,
      editorState: parseJsonField(input.editorState, {}),
      createdAt: now,
      updatedAt: now
    };
    this.projects.set(record.id, record);
    return record;
  }

  async getOwnedProject(actorUserId, projectId) {
    const uid = requireActorUserId(actorUserId);
    const record = this.projects.get(projectId);
    if (!record) throw new NotFoundError('Project not found.');
    if (record.userId !== uid) throw new ForbiddenError('Cannot access another user project.');
    return record;
  }

  async updateOwnedProject(actorUserId, projectId, patch) {
    const project = await this.getOwnedProject(actorUserId, projectId);
    const updated = {
      ...project,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.language !== undefined ? { language: patch.language } : {}),
      ...(patch.templateId !== undefined ? { templateId: patch.templateId } : {}),
      ...(patch.brandKitId !== undefined ? { brandKitId: patch.brandKitId } : {}),
      ...(patch.editorState !== undefined ? { editorState: { ...(project.editorState || {}), ...patch.editorState } } : {}),
      updatedAt: new Date().toISOString()
    };
    this.projects.set(projectId, updated);
    return updated;
  }

  async deleteOwnedProject(actorUserId, projectId) {
    await this.getOwnedProject(actorUserId, projectId);
    this.projects.delete(projectId);
    for (const [aid, asset] of this.mediaAssets.entries()) {
      if (asset.projectId === projectId) this.mediaAssets.delete(aid);
    }
    this.captions.delete(projectId);
    return { deleted: true, id: projectId };
  }

  async registerMediaAsset(actorUserId, assetInput) {
    const project = await this.getOwnedProject(actorUserId, assetInput.projectId);
    const record = {
      id: assetInput.id || crypto.randomUUID(),
      userId: project.userId,
      projectId: project.id,
      assetRole: assetInput.assetRole || 'source_video',
      storageProvider: assetInput.storageProvider || 'r2',
      r2Bucket: assetInput.r2Bucket || 'media',
      r2ObjectKey: assetInput.r2ObjectKey,
      mimeType: assetInput.mimeType,
      sizeBytes: assetInput.sizeBytes,
      status: assetInput.status || 'pending',
      createdAt: new Date().toISOString()
    };
    this.mediaAssets.set(record.id, record);
    return record;
  }

  async updateMediaAssetStatus(actorUserId, assetId, status, extra = {}) {
    const asset = await this.getOwnedMediaAsset(actorUserId, assetId);
    asset.status = status;
    if (extra.durationSec !== undefined && extra.durationSec !== null) {
      asset.durationSec = Number(extra.durationSec);
    }
    if (extra.checksumSha256) asset.checksumSha256 = extra.checksumSha256;
    asset.updatedAt = new Date().toISOString();
    this.mediaAssets.set(assetId, asset);
    return asset;
  }

  async getOwnedMediaAsset(actorUserId, assetId) {
    const uid = requireActorUserId(actorUserId);
    const asset = this.mediaAssets.get(assetId);
    if (!asset) throw new NotFoundError('Media asset not found.');
    if (asset.userId !== uid) throw new ForbiddenError('Cannot access another user media asset.');
    return asset;
  }

  async saveTranscript(actorUserId, projectId, segments) {
    await this.getOwnedProject(actorUserId, projectId);
    this.captions.set(projectId, segments);
    return { projectId, segments };
  }
}

module.exports = {
  requireActorUserId,
  parseJsonField,
  normalizeProjectRow,
  normalizeMediaAssetRow,
  PostgresProjectRepository,
  InMemoryProjectRepository
};
