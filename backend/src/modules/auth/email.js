// Outgoing email. The provider is open decision D-7, so the only provider today
// is `none`: it delivers nothing and says so. A provider is an object with
// `async send({ to, subject, text })` that throws on failure. Message bodies
// contain single-use links; they are never logged.
export class EmailUnavailableError extends Error {}

async function postJson(url, headers, body, fetchImpl, timeoutMs = 15000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: ctl.signal });
    return res;
  } catch {
    throw new EmailDeliveryError('The email provider could not be reached.');
  } finally {
    clearTimeout(timer);
  }
}

export class EmailDeliveryError extends Error {}

// Resend: POST /emails with a bearer key. Postmark: POST /email with a server token.
// Errors carry no response body, so a key or a recipient never reaches a log.
function resendProvider(config, fetchImpl) {
  return {
    configured: true,
    async send({ to, from, subject, text }) {
      const res = await postJson('https://api.resend.com/emails', { authorization: `Bearer ${config.email.apiKey}` }, { from: from ?? config.email.from, to: [to], subject, text }, fetchImpl);
      if (!res.ok) throw new EmailDeliveryError(`The email provider answered HTTP ${res.status}.`);
    },
  };
}

function postmarkProvider(config, fetchImpl) {
  return {
    configured: true,
    async send({ to, from, subject, text }) {
      const res = await postJson('https://api.postmarkapp.com/email', { 'x-postmark-server-token': config.email.apiKey }, { From: from ?? config.email.from, To: to, Subject: subject, TextBody: text, MessageStream: 'outbound' }, fetchImpl);
      if (!res.ok) throw new EmailDeliveryError(`The email provider answered HTTP ${res.status}.`);
      const j = await res.json().catch(() => null);
      if (j && j.ErrorCode && j.ErrorCode !== 0) throw new EmailDeliveryError('The email provider rejected the message.');
    },
  };
}

export function createEmailProvider(config, { fetchImpl = fetch } = {}) {
  if (config.email.provider === 'resend') return resendProvider(config, fetchImpl);
  if (config.email.provider === 'postmark') return postmarkProvider(config, fetchImpl);
  if (config.email.provider === 'none') {
    return {
      configured: false,
      async send() {
        throw new EmailUnavailableError('No email provider is configured (D-7).');
      },
    };
  }
  throw new Error(`Unknown email provider ${config.email.provider}`);
}

export const templates = {
  verification: (appUrl, token) => ({
    subject: 'Verify your CUPA email address',
    text: `Confirm this address to finish creating your CUPA account:\n\n${appUrl}/verify-email#token=${token}\n\nThis link expires in 24 hours. If you did not sign up, ignore this email.`,
  }),
  accountExists: (appUrl) => ({
    subject: 'Someone tried to create a CUPA account with your email',
    text: `This email already has a CUPA account. Sign in at ${appUrl}/sign-in, or reset your password at ${appUrl}/forgot-password.\n\nIf this was not you, no action is needed.`,
  }),
  passwordReset: (appUrl, token) => ({
    subject: 'Reset your CUPA password',
    text: `Use this link to choose a new password:\n\n${appUrl}/reset-password#token=${token}\n\nThis link expires in 30 minutes and works once. Resetting signs you out everywhere. If you did not ask for this, ignore this email.`,
  }),
};
