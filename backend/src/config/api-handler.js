// Builds the request handler for the API on Vercel.
// A configuration error no longer exits the function process. Every request gets a 503
// and the startup log names the problem variables, never their values.
import { ConfigError, apiEnv, loadConfig } from './env.js';

const UNCONFIGURED_BODY = JSON.stringify({
  success: false,
  error: { code: 'SERVICE_NOT_CONFIGURED', message: 'The service is not configured for this deployment.' },
});

export function unconfiguredHandler(problems, logger) {
  logger.fatal({ module: 'startup', problems }, 'API configuration is invalid. Every request answers 503.');
  return (req, res) => {
    res.statusCode = 503;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.setHeader('cache-control', 'no-store');
    res.end(UNCONFIGURED_BODY);
  };
}

// build receives the validated config and returns the real handler (the Express app).
// Errors other than ConfigError still fail the start, so real defects stay loud.
export function createApiHandler({ env = process.env, logger, build }) {
  let config;
  try {
    config = loadConfig(apiEnv(env));
  } catch (err) {
    if (err instanceof ConfigError) return unconfiguredHandler(err.problems, logger);
    throw err;
  }
  return build(config);
}
