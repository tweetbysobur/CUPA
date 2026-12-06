import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

// Central environment configuration. Validated once at startup.
// Secrets are read from the process environment only and never logged.

const NODE_ENVS = ['development', 'test', 'production'];
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'];

export class ConfigError extends Error {
  constructor(problems) {
    super(`Invalid configuration: ${problems.join('; ')}`);
    this.name = 'ConfigError';
    this.problems = problems;
  }
}

function intValue(raw, name, { min, max, fallback }, problems) {
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) {
    problems.push(`${name} must be an integer`);
    return fallback;
  }
  const value = Number(raw);
  if (value < min || value > max) problems.push(`${name} must be between ${min} and ${max}`);
  return value;
}

function databaseUrl(raw, problems) {
  if (!raw) {
    problems.push('DATABASE_URL is required');
    return undefined;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    problems.push('DATABASE_URL is not a valid URL');
    return undefined;
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    problems.push('DATABASE_URL must use the postgresql:// scheme');
  }
  return raw;
}

function corsOrigins(raw, problems) {
  if (!raw) return [];
  const origins = raw.split(',').map((o) => o.trim()).filter(Boolean);
  for (const origin of origins) {
    if (origin === '*') {
      problems.push('CORS_ORIGIN must list explicit origins, not *');
      continue;
    }
    try {
      const u = new URL(origin);
      if (u.origin !== origin) problems.push(`CORS_ORIGIN entry ${origin} must be a bare origin`);
    } catch {
      problems.push(`CORS_ORIGIN entry ${origin} is not a valid origin`);
    }
  }
  return origins;
}

/**
 * Build a frozen configuration object from an environment map.
 * Throws ConfigError listing every problem found.
 */
export function loadConfig(env = process.env) {
  const problems = [];

  const nodeEnv = env.NODE_ENV || 'development';
  if (!NODE_ENVS.includes(nodeEnv)) problems.push(`NODE_ENV must be one of ${NODE_ENVS.join(', ')}`);

  const logLevel = env.LOG_LEVEL || (nodeEnv === 'production' ? 'info' : 'debug');
  if (!LOG_LEVELS.includes(logLevel)) problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}`);

  const bodyLimit = env.REQUEST_BODY_LIMIT || '100kb';
  if (!/^\d+(b|kb|mb)$/i.test(bodyLimit)) problems.push('REQUEST_BODY_LIMIT must look like 100kb');

  const config = {
    nodeEnv,
    isProduction: nodeEnv === 'production',
    port: intValue(env.PORT, 'PORT', { min: 0, max: 65535, fallback: 3000 }, problems),
    logLevel,
    corsOrigins: corsOrigins(env.CORS_ORIGIN, problems),
    databaseUrl: databaseUrl(env.DATABASE_URL, problems),
    databaseReadyTimeoutMs: intValue(env.DATABASE_READY_TIMEOUT_MS, 'DATABASE_READY_TIMEOUT_MS', { min: 100, max: 30000, fallback: 2000 }, problems),
    shutdownTimeoutMs: intValue(env.SHUTDOWN_TIMEOUT_MS, 'SHUTDOWN_TIMEOUT_MS', { min: 1000, max: 120000, fallback: 10000 }, problems),
    requestBodyLimit: bodyLimit,
    worker: {
      // Unique per process. In containers every instance runs as PID 1, so the PID alone would collide.
      id: env.WORKER_ID || `worker-${hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`,
      pollIntervalMs: intValue(env.WORKER_POLL_INTERVAL_MS, 'WORKER_POLL_INTERVAL_MS', { min: 100, max: 60000, fallback: 2000 }, problems),
      lockDurationMs: intValue(env.WORKER_LOCK_DURATION_MS, 'WORKER_LOCK_DURATION_MS', { min: 5000, max: 3600000, fallback: 60000 }, problems),
    },
  };

  if (problems.length) throw new ConfigError(problems);
  return Object.freeze({ ...config, worker: Object.freeze(config.worker) });
}

/**
 * Environment for the worker process. The worker connects only through
 * WORKER_DATABASE_URL (the cupa_worker role) and never falls back to
 * DATABASE_URL, which belongs to the API role.
 */
export function workerEnv(env = process.env) {
  if (!env.WORKER_DATABASE_URL) {
    throw new ConfigError(['WORKER_DATABASE_URL is required for the worker']);
  }
  return { ...env, DATABASE_URL: env.WORKER_DATABASE_URL };
}

/**
 * Environment for the API on Vercel. The Neon integration owns DATABASE_URL there
 * (owner role), so the API connects only through API_DATABASE_URL (cupa_api)
 * and never falls back to DATABASE_URL.
 */
export function apiEnv(env = process.env) {
  if (!env.API_DATABASE_URL) {
    throw new ConfigError(['API_DATABASE_URL is required for the API on Vercel']);
  }
  return { ...env, DATABASE_URL: env.API_DATABASE_URL };
}
