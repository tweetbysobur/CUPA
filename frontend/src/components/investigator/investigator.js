"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Status } from "@/components/ui/status";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest, errorMessage } from "@/lib/api";
import { classSummary, EXAMPLES, explanationLabel, failureText, isActive, STATUS_LABEL, STATUS_TONE, TOOL_LABEL, TOOL_STATUS_LABEL, TOOL_STATUS_TONE } from "@/lib/investigator";
import { SEVERITY_LABEL } from "@/lib/security";
import { formatDateTime } from "@/lib/wallets";

function Items({ title, items, empty, tone }) {
  return (
    <div>
      <h3 className="text-sm font-medium text-fg">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-1 text-sm text-fg-3">{empty}</p>
      ) : (
        <ul className="mt-1 divide-y divide-border">
          {items.map((i, n) => (
            <li key={`${i.source}-${n}`} className="py-2 text-sm" data-testid="inv-item">
              <Status tone={tone}>
                {i.title}
                {i.severity ? `, ${SEVERITY_LABEL[i.severity] ?? i.severity}` : ""}
              </Status>
              {i.reason && <p className="mt-0.5 text-fg-2">Reason: {String(i.reason).replaceAll("_", " ")}</p>}
              {i.uncertaintyNote && <p className="mt-0.5 text-fg-3">{i.uncertaintyNote}</p>}
              <p className="mt-0.5 text-xs text-fg-3">
                Evidence: {i.source}
                {i.networkId ? `, ${i.networkId}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Investigator() {
  const session = useSession();
  const verified = session.user?.emailVerified === true;
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState([]);
  const [current, setCurrent] = useState(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const latest = useRef(0);

  const loadHistory = useCallback(async () => {
    const r = await apiGet("/v1/investigations");
    if (r.kind === "ok") {
      setHistory(r.data.items);
      setLoadError(null);
    } else setLoadError(errorMessage(r, "History could not be loaded."));
  }, []);

  const open = useCallback(async (id) => {
    const n = ++latest.current;
    const r = await apiGet(`/v1/investigations/${encodeURIComponent(id)}`);
    if (n !== latest.current) return;
    if (r.kind === "ok") setCurrent(r.data);
    else setError(errorMessage(r, "The investigation could not be loaded."));
  }, []);

  useEffect(() => {
    if (verified) queueMicrotask(loadHistory);
  }, [verified, loadHistory]);

  // Poll while the worker runs it.
  useEffect(() => {
    if (!current || !isActive(current)) return undefined;
    const t = setInterval(async () => {
      await open(current.id);
      loadHistory();
    }, 3000);
    return () => clearInterval(t);
  }, [current, open, loadHistory]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  async function submit(e, parentId = null) {
    e?.preventDefault?.();
    const q = question.trim();
    if (q.length < 3) {
      setError("Ask a question of at least 3 characters.");
      return;
    }
    setPending(true);
    setError(null);
    const r = await apiRequest("POST", "/v1/investigations", { body: { question: q, ...(parentId ? { parentInvestigationId: parentId } : {}) }, csrfToken: session.csrfToken });
    setPending(false);
    if (r.kind === "ok") {
      setQuestion("");
      setCurrent(r.data);
      loadHistory();
    } else setError(errorMessage(r, "The question could not be sent."));
  }

  const summary = current ? classSummary(current.report) : null;
  return (
    <div className="space-y-4">
      <Panel id="inv-form" title="Ask a security question" description="CUPA runs its deterministic checks and reports what it found. It never signs or sends anything. Do not paste private keys or seed phrases.">
        <form onSubmit={submit} className="space-y-3">
          <label htmlFor="inv-question" className="block text-sm text-fg">Question</label>
          <textarea id="inv-question" value={question} onChange={(e) => setQuestion(e.target.value)} rows={3} maxLength={2000} className="block w-full rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-fg" placeholder="Name the wallet, token or contract and its network." />
          <ul className="space-y-1 text-xs text-fg-3">
            {EXAMPLES.map((x) => (
              <li key={x}>
                <button type="button" className="text-left underline" onClick={() => setQuestion(x)}>{x}</button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={pending}>{pending ? "Sending" : "Investigate"}</Button>
            {current && (
              <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(null, current.id)}>Ask as a follow-up</Button>
            )}
          </div>
        </form>
        {error && <p id="inv-error" role="alert" className="mt-3 text-sm text-danger">{error}</p>}
      </Panel>

      {current && (
        <>
          <Panel id="inv-result" title="Investigation" description={current.question}>
            <p data-testid="inv-status"><Status tone={STATUS_TONE[current.status]}>{STATUS_LABEL[current.status]}</Status></p>
            {isActive(current) && <p role="status" className="mt-2 text-sm text-fg-2">CUPA is collecting evidence. This page updates on its own.</p>}
            {current.status === "failed" && <p className="mt-2 text-sm text-danger">{failureText(current)}</p>}
            {current.guardNotes.map((n) => (
              <p key={n.code} className="mt-2 text-sm text-fg-2" data-testid="inv-note">{n.text}</p>
            ))}
          </Panel>

          {current.status === "completed" && current.report && (
            <>
              <Panel id="inv-findings" title="Evidence" description="Built by CUPA from tool results. The model did not write this part.">
                <p className="mb-3 text-sm text-fg-2" data-testid="inv-summary">
                  {summary.confirmed}, {summary.potential}, {summary.unavailable}.
                  {summary.note ? ` ${summary.note}` : ""}
                </p>
                <div className="space-y-4">
                  <Items title="Confirmed findings" items={current.report.confirmed} empty="None confirmed." tone="danger" />
                  <Items title="Potential risks" items={current.report.potential} empty="None reported." tone="warning" />
                  <Items title="Unavailable checks" items={current.report.unavailable} empty="None." tone="unavailable" />
                  {current.report.scores.length > 0 && (
                    <div>
                      <h3 className="text-sm font-medium text-fg">Risk scores</h3>
                      <ul className="mt-1 text-sm text-fg-2">
                        {current.report.scores.map((s) => (
                          <li key={`${s.source}-${s.networkId}`}>{s.networkId}: {s.atLeast ? "at least " : ""}{s.score} ({s.category}){s.supersededByActiveVersion ? ", older scoring version, run a new check" : ""}{s.provisional ? ", provisional" : ""}{s.state === "no_indicators_partial" || s.state === "no_indicators_unknown_coverage" ? ", coverage incomplete, not proof of no risk" : ""}. Calculated by the deterministic scoring{s.scoringVersion ? ` (${s.scoringVersion})` : ""}.</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </Panel>
              <Panel id="inv-explanation" title="Explanation" description={explanationLabel(current)}>
                {current.explanation ? <p className="whitespace-pre-wrap text-sm text-fg" data-testid="inv-explanation">{current.explanation}</p> : <p className="text-sm text-fg-2">None.</p>}
              </Panel>
            </>
          )}

          {current.toolCalls?.length > 0 && (
            <Panel id="inv-trace" title="What was checked" description="Every tool call, in order. Nothing outside this list contributed evidence.">
              <ol className="divide-y divide-border">
                {current.toolCalls.map((c) => (
                  <li key={c.seq} className="py-2 text-sm" data-testid="inv-call">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-fg">{c.seq}. {TOOL_LABEL[c.tool] ?? c.tool}</span>
                      <Status tone={TOOL_STATUS_TONE[c.status]}>{TOOL_STATUS_LABEL[c.status]}</Status>
                    </div>
                    <p className="mt-0.5 break-all font-mono text-xs text-fg-3">{JSON.stringify(c.input)}</p>
                    {c.error && <p className="mt-0.5 text-fg-2">{c.error}</p>}
                  </li>
                ))}
              </ol>
            </Panel>
          )}
        </>
      )}

      <Panel id="inv-history" title="History">
        {loadError && <p role="alert" className="text-sm text-danger">{loadError}</p>}
        {history.length === 0 && !loadError ? (
          <p className="text-sm text-fg-2">No investigations yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-testid="inv-history-item">
                <button type="button" className="min-w-0 flex-1 truncate text-left text-fg underline" onClick={() => open(h.id)}>{h.question}</button>
                <span className="text-xs text-fg-3">{formatDateTime(h.createdAt)}</span>
                <Status tone={STATUS_TONE[h.status]}>{STATUS_LABEL[h.status]}</Status>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
