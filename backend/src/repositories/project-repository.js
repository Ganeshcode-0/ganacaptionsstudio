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
    return res.rows;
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
    return res.rows[0];
  }

  async createProject(actorUserId, input) {
    const uid = requireActorUserId(actorUserId);
    const res = await this.db.query(
      `INSERT INTO projects (user_id, title, language, template_id, brand_kit_id, editor_state_json)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [uid, input.title, input.language || 'auto', input.templateId || null, input.brandKitId || null, JSON.stringify(input.editorState || {})]
    );
    return res.rows[0];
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
    await this.getOwnedProject(uid, projectId);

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
      updates.push(`editor_state_json = $${idx++}`);
      params.push(JSON.stringify(patch.editorState));
    }

    if (updates.length === 0) {
      return this.getOwnedProject(uid, projectId);
    }

    updates.push('updated_at = NOW()');
    const sql = `UPDATE projects SET ${updates.join(', ')} WHERE id = $1 AND user_id = $2 RETURNING *`;
    const res = await this.db.query(sql, params);
    if (res.rows.length === 0) throw new NotFoundError('Project not found.');
    return res.rows[0];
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
    return res.rows[0];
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
    return res.rows[0];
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
    return res.rows[0];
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
    const captionId = crypto.randomUUID();
    const res = await this.db.query(
      `INSERT INTO captions (id, project_id, version_num, segments_json)
       VALUES ($1, $2, 1, $3)
       RETURNING *`,
      [captionId, projectId, JSON.stringify(segments || [])]
    );
    return res.rows[0];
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
      editorState: input.editorState || {},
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
      r2ObjectKey: assetInput.r2ObjectKey,
      mimeType: assetInput.mimeType,
      sizeBytes: assetInput.sizeBytes,
      status: assetInput.status || 'pending',
      createdAt: new Date().toISOString()
    };
    this.mediaAssets.set(record.id, record);
    return record;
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
  PostgresProjectRepository,
  InMemoryProjectRepository
};
