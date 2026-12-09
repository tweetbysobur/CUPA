import { sendSuccess } from '../../utils/response.js';

export function createHealthController(healthService) {
  return {
    live(req, res) {
      sendSuccess(res, healthService.liveness());
    },

    async worker(req, res) {
      sendSuccess(res, await healthService.worker());
    },

    async ready(req, res) {
      const result = await healthService.readiness();
      if (result.status !== 'ready') {
        req.log?.warn({ module: 'health', errorCategory: 'dependency', checks: result.checks }, 'readiness check failed');
      }
      sendSuccess(res, result, result.status === 'ready' ? 200 : 503);
    },
  };
}
