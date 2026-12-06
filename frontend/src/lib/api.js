// Central client for the CUPA API on the same origin.
// The API answers with { success, data, requestId } or { success: false, error, requestId }.
// Every call resolves (never throws) to one of:
//   { kind: "ok", status, data, requestId }
//   { kind: "http_error", status, data, error, requestId }  the API answered with a non-2xx status
//   { kind: "timeout" }                                      no answer within timeoutMs
//   { kind: "network" }                                      the request could not be made
//   { kind: "aborted" }                                      the caller cancelled
// The session lives in an HttpOnly cookie the browser sends automatically.
// The CSRF token is held in memory only, never in localStorage.
export const DEFAULT_TIMEOUT_MS = 8000;

export async function apiRequest(method, path, { body, csrfToken, timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (csrfToken) headers["X-CSRF-Token"] = csrfToken;

  try {
    const res = await fetch(`/api${path}`, {
      method,
      signal: controller.signal,
      cache: "no-store",
      credentials: "same-origin",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 204) return { kind: "ok", status: 204, data: null, requestId: null };
    const json = await res.json().catch(() => null);
    const base = { status: res.status, data: json?.data ?? null, requestId: json?.requestId ?? null };
    if (res.ok && json?.success === true) return { kind: "ok", ...base };
    return { kind: "http_error", ...base, error: json?.error ?? null };
  } catch {
    if (timedOut) return { kind: "timeout" };
    if (signal?.aborted) return { kind: "aborted" };
    return { kind: "network" };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export const apiGet = (path, options) => apiRequest("GET", path, options);

// One readable message for any failed result.
export function errorMessage(result, fallback = "Something went wrong. Try again.") {
  if (result.kind === "timeout") return "CUPA did not answer in time. Try again.";
  if (result.kind === "network") return "CUPA could not be reached. Check your connection and try again.";
  if (result.status === 429) return "Too many attempts. Wait a few minutes and try again.";
  return result.error?.message ?? fallback;
}
