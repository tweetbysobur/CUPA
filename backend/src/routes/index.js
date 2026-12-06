import { Router } from 'express';
import { createHealthRouter } from '../modules/health/health.routes.js';

// Central route registration. Product modules are added here once built.
export function createApiRouter(deps) {
  const router = Router();
  router.use('/health', createHealthRouter(deps));
  return router;
}
