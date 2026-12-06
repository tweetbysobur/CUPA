"use client";

import { useEffect, useState } from "react";

// Reads the API's readiness endpoint on the same origin. Shows only what the API returned.
const STATES = {
  checking: { label: "Checking", tone: "text-muted", dot: "bg-muted" },
  ready: { label: "API and database reachable", tone: "text-ok", dot: "bg-ok" },
  degraded: { label: "API reachable, database unavailable", tone: "text-warn", dot: "bg-warn" },
  unreachable: { label: "API unreachable", tone: "text-danger", dot: "bg-danger" },
};

export function SystemStatus() {
  const [state, setState] = useState("checking");
  const [checkedAt, setCheckedAt] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/health/ready", { signal: controller.signal, cache: "no-store" })
      .then((res) => setState(res.ok ? "ready" : res.status === 503 ? "degraded" : "unreachable"))
      .catch((err) => {
        if (err.name !== "AbortError") setState("unreachable");
      })
      .finally(() => setCheckedAt(new Date()));
    return () => controller.abort();
  }, []);

  const s = STATES[state];
  return (
    <div role="status" aria-live="polite" className="flex items-center gap-3">
      <span className={`size-2 rounded-full ${s.dot}`} aria-hidden="true" />
      <span className={`text-sm ${s.tone}`}>{s.label}</span>
      {checkedAt && <span className="font-mono text-xs text-muted">{checkedAt.toLocaleTimeString()}</span>}
    </div>
  );
}
