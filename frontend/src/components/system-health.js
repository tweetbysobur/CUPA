"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { checkReadiness, checkWorker } from "@/lib/health";

const OVERALL = {
  checking: { tone: "unavailable", label: "Checking" },
  operational: { tone: "success", label: "Operational" },
  degraded: { tone: "warning", label: "Degraded" },
  unavailable: { tone: "danger", label: "Unavailable" },
};
const API = {
  reachable: { tone: "success", label: "Reachable" },
  unreachable: { tone: "danger", label: "Unreachable" },
};
const DATABASE = {
  up: { tone: "success", label: "Connected" },
  unavailable: { tone: "warning", label: "Unavailable" },
  unknown: { tone: "unavailable", label: "Unknown" },
};

const WORKER = {
  running: { tone: "success", label: "Running" },
  behind: { tone: "warning", label: "Behind" },
  stalled: { tone: "danger", label: "Stalled" },
  unconfirmed: { tone: "unavailable", label: "Not confirmed" },
  unknown: { tone: "unavailable", label: "Unknown" },
};

function Row({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5 text-sm">
      <dt className="text-fg-2">{label}</dt>
      <dd className="text-right text-fg">{children}</dd>
    </div>
  );
}

export function SystemHealth({ embedded = false } = {}) {
  const [result, setResult] = useState(null);
  const [checking, setChecking] = useState(true);
  const [worker, setWorker] = useState(null);
  const inflight = useRef(null);

  // Each check aborts the one before it. Results arrive in a promise callback.
  const start = useCallback(() => {
    inflight.current?.abort();
    const controller = new AbortController();
    inflight.current = controller;
    checkWorker({ signal: controller.signal }).then((w) => !controller.signal.aborted && setWorker(w));
    checkReadiness({ signal: controller.signal }).then((next) => {
      if (!next) return;
      setResult(next);
      setChecking(false);
    });
  }, []);

  useEffect(() => {
    start();
    return () => inflight.current?.abort();
  }, [start]);

  const refresh = () => {
    setChecking(true);
    start();
  };

  const overall = OVERALL[checking && !result ? "checking" : result.overall];
  const placeholder = <span className="text-fg-3">-</span>;

  const action = (
    <Button onClick={refresh} disabled={checking}>
      <Icon name="refresh" />
      {checking ? "Checking" : "Refresh"}
    </Button>
  );
  const body = (
    <>
      <div role="status" aria-live="polite" className="mb-2 text-base font-medium">
        <Status tone={overall.tone}>{overall.label}</Status>
      </div>
      <dl className="divide-y divide-border">
        <Row label="API">{result ? <Status tone={API[result.api].tone}>{API[result.api].label}</Status> : placeholder}</Row>
        <Row label="Database">
          {result ? (
            <Status tone={DATABASE[result.database].tone}>
              {DATABASE[result.database].label}
              {result.latencyMs != null && <span className="ml-2 font-mono text-xs text-fg-2 tabular-nums">{result.latencyMs} ms</span>}
            </Status>
          ) : placeholder}
        </Row>
        <Row label="Background worker">
          {worker ? (
            <Status tone={WORKER[worker.status]?.tone ?? "unavailable"}>
              {WORKER[worker.status]?.label ?? "Unknown"}
              {worker.lastRunAgeSeconds != null && <span className="ml-2 font-mono text-xs text-fg-2 tabular-nums">{worker.lastRunAgeSeconds}s ago</span>}
            </Status>
          ) : placeholder}
        </Row>
        <Row label="Last checked">
          {result ? (
            <time dateTime={result.checkedAt.toISOString()} className="font-mono text-xs tabular-nums">
              {result.checkedAt.toLocaleTimeString()}
            </time>
          ) : placeholder}
        </Row>
      </dl>
      {result?.overall === "unavailable" && (
        <p className="mt-3 text-sm text-fg-2">
          {result.reason === "timeout" ? "The API did not answer in time." : "The API could not be reached."} Other checks cannot run until it is back.
        </p>
      )}
      {result?.overall === "degraded" && <p className="mt-3 text-sm text-fg-2">The API is up but cannot reach its database. Data-backed features will not work until it recovers.</p>}
    </>
  );
  if (embedded) {
    return (
      <div>
        <div className="mb-3 flex items-start justify-between gap-4">
          <p className="text-sm text-fg-2">Live readiness of the CUPA API and database.</p>
          {action}
        </div>
        {body}
      </div>
    );
  }
  return (
    <Panel id="system-health" title="System Health" description="Live readiness of the CUPA API and database." action={action}>
      {body}
    </Panel>
  );
}
