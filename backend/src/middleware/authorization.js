/**
 * Authorization middleware enforcing RBAC and resource ownership in Node.js
 * independently of PostgreSQL RLS (preventing service_role bypass / IDOR).
 */

const { AuthenticationError, ForbiddenError } = require('../errors/app-errors');

function requireAuthenticatedUser(req) {
  if (!req?.user?.id) {
    throw new AuthenticationError('Authenticated user session is required.');
  }
  return req.user;
}

function requireRole(req, requiredRole) {
  const user = requireAuthenticatedUser(req);
  if (user.role !== requiredRole) {
    throw new ForbiddenError(`Requires "${requiredRole}" privileges.`);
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
  requireAuthenticatedUser,
  requireRole,
  requireResourceOwnership
};
