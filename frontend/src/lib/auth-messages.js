// Messages for the ?error= codes the API's Google callback redirects with.
export const AUTH_ERRORS = {
  google_unavailable: "Google sign-in is not available yet.",
  google_cancelled: "Google sign-in was cancelled.",
  google_failed: "Google sign-in could not be completed. Try again.",
  google_unreachable: "Google could not be reached. Try again.",
  oauth_state: "The Google sign-in session expired or did not match. Start again.",
  account_exists:
    "An account with this email already exists. Sign in with your password, or reset it, then link Google from Settings.",
  identity_in_use: "That Google account is already linked to another CUPA account.",
  already_linked: "This CUPA account already has a Google account linked.",
  link_session: "Your session changed before linking finished. Sign in and try again.",
};

// Only same-site paths are accepted as a post-sign-in destination.
export function safeNext(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\") ? value : "/";
}
