/**
 * Authorization middleware enforcing RBAC, verified owner/admin privileges,
 * and resource ownership in Node.js independently of PostgreSQL RLS
 * (preventing service_role bypass / IDOR / email spoofing).
 */

const { AuthenticationError, ForbiddenError } = require('../errors/app-errors');

const DEFAULT_OWNER_ADMIN_EMAIL = 'ganacaptionsstudio@gmail.com';

function getOwnerAdminEmail() {
  return String(process.env.OWNER_ADMIN_EMAIL || DEFAULT_OWNER_ADMIN_EMAIL).trim().toLowerCase();
}

function isVerifiedOwnerAdmin(user) {
  if (!user || typeof user !== 'object') return false;
  const emailVerified = user.emailVerified === true || user.claims?.email_verified === true;
  if (!emailVerified) return false;
  const email = typeof user.email === 'string' ? user.email.trim().toLowerCase() : '';
  return Boolean(email) && email === getOwnerAdminEmail();
}

function resolveEffectiveRole(user) {
  if (isVerifiedOwnerAdmin(user)) return 'owner_admin';
  if (user?.role === 'admin') return 'admin';
  return 'user';
}

function requireAuthenticatedUser(req) {
  if (!req?.user?.id) {
    throw new AuthenticationError('Authenticated user session is required.');
  }
  return req.user;
}

function requireRole(req, requiredRole) {
  const user = requireAuthenticatedUser(req);
  const effectiveRole = resolveEffectiveRole(user);
  if (requiredRole === 'admin' && (effectiveRole === 'admin' || effectiveRole === 'owner_admin')) {
    return user;
  }
  if (effectiveRole !== requiredRole && user.role !== requiredRole) {
    throw new ForbiddenError(`Requires "${requiredRole}" privileges.`);
  }
  return user;
}

function requireOwnerAdmin(req) {
  const user = requireAuthenticatedUser(req);
  if (!isVerifiedOwnerAdmin(user) && user.role !== 'admin') {
    throw new ForbiddenError('Owner/admin privileges required.');
  }
  return user;
}

/**
 * Strict owner-only gate for Central Google Drive controls.
 * General 'admin' roles are rejected — ONLY verified ganacaptionsstudio@gmail.com passes.
 */
function requireVerifiedOwnerOnly(req) {
  const user = requireAuthenticatedUser(req);
  if (!isVerifiedOwnerAdmin(user)) {
    throw new ForbiddenError('Central Google Drive controls require verified owner account.');
  }
  return user;
}

async function requireResourceOwnership(req, loadResourceFn) {
  const user = requireAuthenticatedUser(req);
  const resource = await loadResourceFn(user.id);
  const ownerId = resource?.userId || resource?.user_id;
  if (!ownerId || ownerId !== user.id) {
    throw new ForbiddenError('Authenticated user does not own the requested resource.');
  }
  return resource;
}

module.exports = {
  DEFAULT_OWNER_ADMIN_EMAIL,
  getOwnerAdminEmail,
  isVerifiedOwnerAdmin,
  resolveEffectiveRole,
  requireAuthenticatedUser,
  requireRole,
  requireOwnerAdmin,
  requireVerifiedOwnerOnly,
  requireResourceOwnership
};
