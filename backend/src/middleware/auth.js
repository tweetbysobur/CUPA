// Authentication and authorization boundary.
//
// The authentication method is an open product decision (D-9), and so is
// whether records can exist without an account (D-17). Until they are decided,
// no identity is ever established, so every protected route fails closed
// with 401. No credential, password or session is stored.
import { AuthenticationRequiredError, ForbiddenError } from '../utils/errors.js';

// Placeholder for the future identity resolver. It must derive the user from
// verified server-side state, never from a client-supplied user id
// (SECURITY_MODEL.md 5).
export function resolveIdentity() {
  return (req, res, next) => {
    req.auth = null;
    next();
  };
}

export function requireAuthenticatedUser() {
  return (req, res, next) => {
    if (!req.auth?.userId) return next(new AuthenticationRequiredError());
    return next();
  };
}

// Service-layer ownership check. Database constraints remain the primary
// boundary (DATABASE_SCHEMA.md 18.3); this is the second layer.
export function assertOwnership(auth, ownerUserId) {
  if (!auth?.userId) throw new AuthenticationRequiredError();
  if (!ownerUserId || ownerUserId !== auth.userId) throw new ForbiddenError();
}
