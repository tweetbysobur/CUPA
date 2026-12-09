import { apiGet } from "./api";

// Maps GET /api/health/ready to what the System Health panel shows.
// overall:  "operational" API answered 200 and the database check is up
//           "degraded"    API answered, database check is not up
//           "unavailable" no usable answer from the API
// api:      "reachable" | "unreachable"
// database: "up" | "unavailable" | "unknown" (unknown when the API did not answer)
// GET /api/health/worker. "running" needs a finished scheduler job in the last 5 minutes.
// Anything else is shown as it is: unconfirmed, stalled, behind or unknown. Never as running.
export async function checkWorker({ signal } = {}) {
  const res = await apiGet("/health/worker", { signal });
  if (res.kind !== "ok") return { status: "unknown", lastRunAgeSeconds: null, overdueJobs: null };
  return res.data;
}

export async function checkReadiness({ signal } = {}) {
  const res = await apiGet("/health/ready", { signal });
  if (res.kind === "aborted") return null;
  const checkedAt = new Date();

  if (res.kind === "timeout" || res.kind === "network") {
    return { overall: "unavailable", api: "unreachable", database: "unknown", latencyMs: null, reason: res.kind, checkedAt };
  }

  const db = res.data?.checks?.database;
  const database = db?.status === "up" ? "up" : db ? "unavailable" : "unknown";
  // A 5xx without the readiness payload means the route itself failed (for example a proxy error).
  if (!db && res.kind === "http_error") {
    return { overall: "unavailable", api: "unreachable", database, latencyMs: null, reason: `http_${res.status}`, checkedAt };
  }
  const overall = res.kind === "ok" && database === "up" ? "operational" : "degraded";
  return { overall, api: "reachable", database, latencyMs: db?.latencyMs ?? null, reason: null, checkedAt };
}
