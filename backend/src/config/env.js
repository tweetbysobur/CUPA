import { randomBytes, randomUUID } from 'node:crypto';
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

function oneOf(raw, allowed) {
  return allowed.includes(raw) ? raw : null;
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

function appUrl(raw, isProduction, problems) {
  if (!raw) {
    if (isProduction) problems.push('APP_URL is required in production');
    return 'http://localhost:3001';
  }
  try {
    const u = new URL(raw);
    if (u.origin !== raw.replace(/\/$/, '')) problems.push('APP_URL must be a bare origin, for example https://usecupa.vercel.app');
    if (isProduction && u.protocol !== 'https:') problems.push('APP_URL must use https in production');
    return u.origin;
  } catch {
    problems.push('APP_URL is not a valid URL');
    return undefined;
  }
}

// Preview deployments have no fixed address. When APP_URL is unset on a Vercel preview, the
// branch link (VERCEL_BRANCH_URL, set by Vercel) is the origin, so open previews on that link.
function appUrlSource(env) {
  if (env.APP_URL) return env.APP_URL;
  const branchHost = (env.VERCEL_BRANCH_URL ?? '').trim();
  if (env.VERCEL_ENV === 'preview' && /^[a-z0-9.-]+$/i.test(branchHost)) return `https://${branchHost}`;
  return env.APP_URL;
}

// Signs CSRF tokens and encrypts the OAuth state cookie. Required in production.
// Outside production a random per-process value is used, so restarts sign everyone out.
function sessionSecret(raw, isProduction, problems) {
  if (raw && raw.length >= 32) return raw;
  if (raw) problems.push('SESSION_SECRET must be at least 32 characters');
  else if (isProduction) problems.push('SESSION_SECRET is required in production');
  return randomBytes(32).toString('hex');
}

// Google is optional: without all three values the Google endpoints report it unavailable.
// Values are trimmed: a space or line break pasted into a dashboard would
// otherwise make Google reject the client.
function google(env, problems) {
  const [clientId, clientSecret, redirectUri] = [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REDIRECT_URI].map((v) => (v ?? '').trim());
  const values = [clientId, clientSecret, redirectUri];
  if (values.every((v) => !v)) return null;
  if (values.some((v) => !v)) {
    problems.push('GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI must be set together');
    return null;
  }
  try {
    new URL(redirectUri);
  } catch {
    problems.push('GOOGLE_REDIRECT_URI is not a valid URL');
  }
  return Object.freeze({ clientId, clientSecret, redirectUri });
}

// CoinGecko Pro API (API_INTEGRATION.md 5.1). Optional: without a key no
// CoinGecko adapter is registered and its checks stay unavailable. The base URL
// is pinned to the verified Pro host so the key cannot be sent anywhere else.
const COINGECKO_PRO_BASE_URL = 'https://pro-api.coingecko.com/api/v3';
function coingecko(env, problems) {
  const apiKey = (env.COINGECKO_API_KEY ?? '').trim();
  const baseUrl = (env.COINGECKO_BASE_URL ?? '').trim().replace(/\/+$/, '') || COINGECKO_PRO_BASE_URL;
  if (baseUrl !== COINGECKO_PRO_BASE_URL) problems.push(`COINGECKO_BASE_URL must be ${COINGECKO_PRO_BASE_URL}`);
  if (!apiKey) return null;
  if (apiKey.length > 256 || /[^\x21-\x7e]/.test(apiKey)) problems.push('COINGECKO_API_KEY is malformed');
  return Object.freeze({ apiKey, baseUrl: COINGECKO_PRO_BASE_URL });
}

// Alchemy (API_INTEGRATION.md 5.4). Optional: without a key no Alchemy adapter
// is registered and native transfer checks stay unavailable. The key is sent
// only as a Bearer header to hosts fixed in the adapter, never configurable.
function alchemy(env, problems) {
  const apiKey = (env.ALCHEMY_API_KEY ?? '').trim();
  if (!apiKey) return null;
  if (apiKey.length > 256 || !/^[A-Za-z0-9_-]+$/.test(apiKey)) problems.push('ALCHEMY_API_KEY is malformed');
  return Object.freeze({ apiKey });
}

// GoPlus works without credentials. An app key and secret together raise the
// rate limit through a short-lived access token (API_INTEGRATION.md 5.5).
function goplus(env, problems) {
  const appKey = (env.GOPLUS_APP_KEY ?? '').trim();
  const appSecret = (env.GOPLUS_APP_SECRET ?? '').trim();
  if (!appKey && !appSecret) return null;
  if (!appKey || !appSecret) {
    problems.push('GOPLUS_APP_KEY and GOPLUS_APP_SECRET must be set together');
    return null;
  }
  const ok = (v) => v.length <= 256 && /^[A-Za-z0-9_-]+$/.test(v);
  if (!ok(appKey)) problems.push('GOPLUS_APP_KEY is malformed');
  if (!ok(appSecret)) problems.push('GOPLUS_APP_SECRET is malformed');
  return Object.freeze({ appKey, appSecret });
}

// D-7: the provider is the operator's choice. `none` delivers nothing and says so. `resend` and
// `postmark` need EMAIL_API_KEY and EMAIL_FROM. Neither is selected by default.
const EMAIL_PROVIDERS = ['none', 'resend', 'postmark'];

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

  const isProduction = nodeEnv === 'production';
  const emailProvider = env.EMAIL_PROVIDER || 'none';
  if (!EMAIL_PROVIDERS.includes(emailProvider)) problems.push(`EMAIL_PROVIDER must be one of ${EMAIL_PROVIDERS.join(', ')} `);
  if (emailProvider !== 'none') {
    if (!env.EMAIL_API_KEY) problems.push(`EMAIL_API_KEY is required when EMAIL_PROVIDER is ${emailProvider}`);
    if (!env.EMAIL_FROM || !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$|^[^<>]+<[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+>$/.test(env.EMAIL_FROM)) problems.push('EMAIL_FROM must be an address when EMAIL_PROVIDER is set');
  }
  const clientIpHeader = env.CLIENT_IP_HEADER ? env.CLIENT_IP_HEADER.toLowerCase() : null;
  if (clientIpHeader && !/^[a-z0-9-]+$/.test(clientIpHeader)) problems.push('CLIENT_IP_HEADER must be a header name');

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
    appUrl: appUrl(appUrlSource(env), isProduction, problems),
    sessionSecret: sessionSecret(env.SESSION_SECRET, isProduction, problems),
    sessionTtlHours: intValue(env.SESSION_TTL_HOURS, 'SESSION_TTL_HOURS', { min: 1, max: 720, fallback: 168 }, problems),
    clientIpHeader,
    google: google(env, problems),
    email: Object.freeze({ provider: emailProvider, from: env.EMAIL_FROM || null, apiKey: env.EMAIL_API_KEY || null }),
    // Telegram notifications. The bot token is used by the worker to send. The API needs the bot
    // username to build the link and the secret to check webhook calls. Nothing runs without them.
    telegram: Object.freeze({
      botToken: env.TELEGRAM_BOT_TOKEN && /^\d+:[A-Za-z0-9_-]{30,}$/.test(env.TELEGRAM_BOT_TOKEN) ? env.TELEGRAM_BOT_TOKEN : null,
      botUsername: env.TELEGRAM_BOT_USERNAME && /^[A-Za-z0-9_]{5,32}$/.test(env.TELEGRAM_BOT_USERNAME) ? env.TELEGRAM_BOT_USERNAME : null,
      webhookSecret: env.TELEGRAM_WEBHOOK_SECRET && /^[A-Za-z0-9_-]{16,256}$/.test(env.TELEGRAM_WEBHOOK_SECRET) ? env.TELEGRAM_WEBHOOK_SECRET : null,
    }),
    coingecko: coingecko(env, problems),
    alchemy: alchemy(env, problems),
    goplus: goplus(env, problems),
    worker: {
      // Unique per process. In containers every instance runs as PID 1, so the PID alone would collide.
      id: env.WORKER_ID || `worker-${hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`,
      pollIntervalMs: intValue(env.WORKER_POLL_INTERVAL_MS, 'WORKER_POLL_INTERVAL_MS', { min: 100, max: 60000, fallback: 2000 }, problems),
      lockDurationMs: intValue(env.WORKER_LOCK_DURATION_MS, 'WORKER_LOCK_DURATION_MS', { min: 5000, max: 3600000, fallback: 60000 }, problems),
      // Jobs run at the same time in one worker process. Provider budgets are per process.
      concurrency: intValue(env.WORKER_CONCURRENCY, 'WORKER_CONCURRENCY', { min: 1, max: 16, fallback: 4 }, problems),
    },
    // Continuous Monitoring (Phase 4). Polling intervals per wallet network.
    monitoring: Object.freeze({
      intervalMs: intValue(env.MONITORING_INTERVAL_MS, 'MONITORING_INTERVAL_MS', { min: 60000, max: 86400000, fallback: 300000 }, problems),
      overlapMs: intValue(env.MONITORING_OVERLAP_MS, 'MONITORING_OVERLAP_MS', { min: 0, max: 86400000, fallback: 1800000 }, problems),
      scheduleIntervalMs: intValue(env.MONITORING_SCHEDULE_INTERVAL_MS, 'MONITORING_SCHEDULE_INTERVAL_MS', { min: 10000, max: 3600000, fallback: 60000 }, problems),
      maxPagesPerRun: intValue(env.MONITORING_MAX_PAGES_PER_RUN, 'MONITORING_MAX_PAGES_PER_RUN', { min: 1, max: 50, fallback: 5 }, problems),
    }),
    // AI Security Investigator. No provider is chosen by default. Without a complete
    // provider, model and key the Investigator runs deterministic checks only.
    investigator: Object.freeze({
      provider: oneOf(env.INVESTIGATOR_MODEL_PROVIDER, ['anthropic', 'openai-compatible']),
      model: env.INVESTIGATOR_MODEL ? String(env.INVESTIGATOR_MODEL).slice(0, 100) : null,
      apiKey: env.INVESTIGATOR_API_KEY || null,
      baseUrl: env.INVESTIGATOR_BASE_URL && /^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost)[:/])/.test(env.INVESTIGATOR_BASE_URL) ? env.INVESTIGATOR_BASE_URL : null,
      maxSteps: intValue(env.INVESTIGATOR_MAX_STEPS, 'INVESTIGATOR_MAX_STEPS', { min: 1, max: 10, fallback: 6 }, problems),
      timeoutMs: intValue(env.INVESTIGATOR_TIMEOUT_MS, 'INVESTIGATOR_TIMEOUT_MS', { min: 5000, max: 120000, fallback: 30000 }, problems),
      maxTokens: intValue(env.INVESTIGATOR_MAX_TOKENS, 'INVESTIGATOR_MAX_TOKENS', { min: 500, max: 8000, fallback: 2500 }, problems),
    }),
    security: Object.freeze({
      minIntervalMs: intValue(env.SECURITY_ASSESS_MIN_INTERVAL_MS, 'SECURITY_ASSESS_MIN_INTERVAL_MS', { min: 300000, max: 86400000, fallback: 3600000 }, problems),
      maxTokensPerRun: intValue(env.SECURITY_MAX_TOKENS_PER_RUN, 'SECURITY_MAX_TOKENS_PER_RUN', { min: 1, max: 50, fallback: 15 }, problems),
    }),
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
