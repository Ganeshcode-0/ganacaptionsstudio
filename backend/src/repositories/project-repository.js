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
}

module.exports = {
  requireActorUserId,
  PostgresProjectRepository,
  InMemoryProjectRepository
};
