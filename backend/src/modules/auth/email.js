// Outgoing email. The provider is open decision D-7, so the only provider today
// is `none`: it delivers nothing and says so. A provider is an object with
// `async send({ to, subject, text })` that throws on failure. Message bodies
// contain single-use links; they are never logged.
export class EmailUnavailableError extends Error {}

export function createEmailProvider(config) {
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
