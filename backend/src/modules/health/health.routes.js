import { Router } from 'express';
import { createHealthController } from './health.controller.js';
import { createHealthService } from './health.service.js';

export function createHealthRouter({ prisma, config }) {
  const controller = createHealthController(createHealthService({ prisma, config }));
  const router = Router();
  router.get('/', controller.live); // liveness
  router.get('/ready', controller.ready); // readiness
  router.get('/worker', controller.worker); // background worker heartbeat, from the job table
  return router;
}
