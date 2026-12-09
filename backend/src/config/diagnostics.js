// Startup diagnostics. Names what is configured, what is missing and what is set but unusable.
// It reads variable names and the shape of values only. It never returns or logs a key, token or full URL.

const present = (env, name) => typeof env[name] === 'string' && env[name].trim() !== '';
const entry = (component, status, detail, extra = {}) => ({ component, status, detail, ...extra });

function investigator(config, env) {
  const names = ['INVESTIGATOR_MODEL_PROVIDER', 'INVESTIGATOR_MODEL', 'INVESTIGATOR_API_KEY'];
  const provider = env.INVESTIGATOR_MODEL_PROVIDER;
  const needsBase = provider === 'openai-compatible';
  const required = needsBase ? [...names, 'INVESTIGATOR_BASE_URL'] : names;
  const anySet = [...names, 'INVESTIGATOR_BASE_URL'].some((n) => present(env, n));
  if (!anySet) return entry('investigator', 'disabled', 'No model configured. The Investigator answers with deterministic checks only.', { missing: required });
  const missing = required.filter((n) => !present(env, n));
  const invalid = [];
  if (present(env, 'INVESTIGATOR_MODEL_PROVIDER') && !['anthropic', 'openai-compatible'].includes(provider)) invalid.push('INVESTIGATOR_MODEL_PROVIDER (use anthropic or openai-compatible)');
  if (present(env, 'INVESTIGATOR_BASE_URL') && !config.investigator.baseUrl) invalid.push('INVESTIGATOR_BASE_URL (must be https)');
  if (missing.length || invalid.length) {
    return entry('investigator', 'misconfigured', 'The model is not usable, so the Investigator runs deterministic checks only.', { missing, invalid });
  }
  const warnings = [];
  if (/:free$/i.test(config.investigator.model ?? '')) warnings.push('INVESTIGATOR_MODEL is a free variant. Free variants are rate-limited and can change.');
  let host = null;
  try { host = config.investigator.baseUrl ? new URL(config.investigator.baseUrl).hostname : null; } catch { host = null; }
  return entry('investigator', 'ready', 'Model configured.', { provider: config.investigator.provider, model: config.investigator.model, host, timeoutMs: config.investigator.timeoutMs, maxSteps: config.investigator.maxSteps, warnings });
}

function email(config, env) {
  if (config.email.provider === 'none') return entry('email', 'disabled', 'EMAIL_PROVIDER is none. No email is sent.');
  return entry('email', 'ready', 'Email provider configured.', { provider: config.email.provider });
}

function telegram(config, env, role) {
  const wanted = role === 'worker' ? [['TELEGRAM_BOT_TOKEN', config.telegram.botToken]] : [['TELEGRAM_BOT_USERNAME', config.telegram.botUsername], ['TELEGRAM_WEBHOOK_SECRET', config.telegram.webhookSecret]];
  const missing = wanted.filter(([n]) => !present(env, n)).map(([n]) => n);
  const invalid = wanted.filter(([n, v]) => present(env, n) && !v).map(([n]) => `${n} (wrong format)`);
  const anySet = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET'].some((n) => present(env, n));
  if (!anySet) return entry('telegram', 'disabled', 'No Telegram variables set. Telegram notifications are off.');
  if (missing.length || invalid.length) return entry('telegram', 'misconfigured', 'Telegram is only partly configured.', { missing, invalid });
  return entry('telegram', 'ready', 'Telegram configured.');
}

function provider(name, configured, detailOff, envNames = []) {
  return configured ? entry(name, 'ready', 'Configured.') : entry(name, 'disabled', detailOff, { missing: envNames });
}

export function startupDiagnostics(config, env = process.env, { role = 'api' } = {}) {
  const items = [
    provider('coingecko', Boolean(config.coingecko), 'No key. Balances, prices and market data are unavailable.', ['COINGECKO_API_KEY']),
    provider('alchemy', Boolean(config.alchemy), 'No key. Native transfers, Solana RPC and transaction simulation are unavailable.', ['ALCHEMY_API_KEY']),
    entry('goplus', 'ready', config.goplus ? 'Authenticated, higher rate limit.' : 'Anonymous, lower rate limit.'),
    email(config, env),
    telegram(config, env, role),
  ];
  if (role === 'worker') items.push(investigator(config, env));
  return items;
}

// One structured log line per component. warn for anything the operator should fix, info otherwise.
export function logStartupDiagnostics(logger, items) {
  for (const i of items) {
    const level = i.status === 'misconfigured' ? 'warn' : 'info';
    logger[level]({ module: 'startup', ...i }, `${i.component}: ${i.status}`);
  }
}
