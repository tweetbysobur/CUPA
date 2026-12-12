"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/components/session-provider";
import { Sheet } from "@/components/overview/sheet";
import { Icon } from "@/components/ui/icon";
import { Status } from "@/components/ui/status";
import { ResultSummary } from "@/components/ui/result-summary";
import { VerifyEmailNotice } from "@/components/wallets/verify-email-notice";
import { apiGet, apiRequest, errorMessage } from "@/lib/api";
import { answerBlocks, classSummary, conversations, exampleQuestions, failureText, investigatorSummary, isActive, progressText, STATUS_LABEL, STATUS_TONE, TOOL_LABEL, TOOL_STATUS_LABEL, TOOL_STATUS_TONE } from "@/lib/investigator";
import { SEVERITY_LABEL } from "@/lib/security";
import { formatDateTime } from "@/lib/wallets";
import { networkName } from "@/lib/networks";

const POLL_MS = 700;
const SAFETY_LINE = "CUPA never signs or sends anything. Never paste a seed phrase or private key.";

// The line under the question box: small print with a shield, so it never reads like an answer.
function SafetyLine({ className = "" }) {
  return (
    <p className={`flex items-center justify-center gap-1.5 text-[11.5px] text-fg-3 ${className}`}>
      <Icon name="guardian" className="size-3.5 shrink-0" />
      {SAFETY_LINE}
    </p>
  );
}

function Mark({ size = 28 }) {
  // eslint-disable-next-line @next/next/no-img-element -- local brand SVG at a fixed size
  return <img src="/brand/cupa-mark.svg" alt="" width={size} height={size} style={{ width: size, height: size }} className="shrink-0" />;
}

function Runs({ runs }) {
  return runs.map((r, i) => (r.bold ? <strong key={i} className="font-semibold text-fg">{r.text}</strong> : <span key={i}>{r.text}</span>));
}

// The written answer: paragraphs and lists, nothing else.
function Answer({ text }) {
  return (
    <div className="space-y-3 break-words text-[15px] leading-7 text-fg" data-testid="inv-explanation">
      {answerBlocks(text).map((b, i) => {
        if (b.type === "p") return <p key={i}>{b.lines.map((l, n) => <span key={n} className="block"><Runs runs={l} /></span>)}</p>;
        const List = b.type === "ol" ? "ol" : "ul";
        return (
          <List key={i} className={`space-y-1.5 pl-5 ${b.type === "ol" ? "list-decimal" : "list-disc marker:text-brand"}`}>
            {b.items.map((item, n) => <li key={n}><Runs runs={item} /></li>)}
          </List>
        );
      })}
    </div>
  );
}

function Items({ title, items, tone }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="text-[12px] font-semibold text-fg">{title}</h4>
      <ul className="mt-1 space-y-1.5">
        {items.map((i, n) => (
          <li key={`${i.source}-${n}`} className="text-[13px] text-fg-2" data-testid="inv-item">
            <Status tone={tone}>
              {i.title}
              {i.severity ? `, ${SEVERITY_LABEL[i.severity] ?? i.severity}` : ""}
              {i.networkId ? ` (${networkName(i.networkId)})` : ""}
            </Status>
            {i.reason && <p className="ml-4 text-fg-3">Reason: {String(i.reason).replaceAll("_", " ")}</p>}
            {i.uncertaintyNote && <p className="ml-4 text-fg-3">{i.uncertaintyNote}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Evidence that code built from the checks, and the checks themselves. Folded under each answer.
function Details({ inv, openByDefault, label = null }) {
  const [open, setOpen] = useState(openByDefault);
  const s = classSummary(inv.report);
  const calls = inv.toolCalls ?? [];
  if (!s && !calls.length) return null;
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-left text-[12.5px] font-medium text-brand-strong hover:border-brand/40 hover:bg-brand-soft">
        <Icon name="chevron" className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
        {label ?? (s ? `Evidence: ${s.confirmed}, ${s.potential}, ${s.unavailable}` : "What was checked")}
      </button>
      {open && (
        <div className="mt-2 space-y-3 rounded-xl border border-border-soft bg-surface-2 p-3.5" data-testid="inv-evidence">
          {s && (
            <>
              <p className="text-[12px] leading-relaxed text-fg-3">Built by CUPA from the checks below, not by the written answer.{s.note ? ` ${s.note}` : ""}</p>
              <Items title="Confirmed findings" items={inv.report.confirmed} tone="danger" />
              <Items title="Potential risks" items={inv.report.potential} tone="warning" />
              <Items title="Unavailable checks" items={inv.report.unavailable} tone="unavailable" />
              {inv.report.scores.length > 0 && (
                <div>
                  <h4 className="text-[12px] font-semibold text-fg">Risk scores</h4>
                  <ul className="mt-1 space-y-1 text-[13px] text-fg-2">
                    {inv.report.scores.map((x, n) => (
                      <li key={`${x.source}-${x.networkId}-${n}`} className="break-words">
                        {x.walletAddress ? <><span className="font-mono text-[12px]">{x.walletAddress}</span> on </> : null}
                        {networkName(x.networkId)}: {x.atLeast ? "at least " : ""}
                        <span className="tabular-nums">{x.score}</span> ({String(x.category).replaceAll("_", " ")})
                        {x.supersededByActiveVersion ? ", older scoring version" : ""}
                        {x.provisional ? ", provisional" : ""}
                        {x.calculatedAt ? `, calculated ${formatDateTime(x.calculatedAt)}` : ""}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          {calls.length > 0 && (
            <div>
              <h4 className="text-[12px] font-semibold text-fg">Checks run</h4>
              <ol className="mt-1 space-y-1">
                {calls.map((c) => (
                  <li key={c.seq} className="flex flex-wrap items-center justify-between gap-2 text-[13px]" data-testid="inv-call">
                    <span className="text-fg-2">{c.seq}. {TOOL_LABEL[c.tool] ?? c.tool}{c.error ? `. ${c.error}` : ""}</span>
                    <Status tone={TOOL_STATUS_TONE[c.status]}>{TOOL_STATUS_LABEL[c.status]}</Status>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Turn({ inv, onRetry, busy }) {
  const active = isActive(inv);
  const verdict = investigatorSummary(inv);
  return (
    <div className="space-y-4" data-testid="inv-turn">
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-brand-soft px-4 py-2.5 text-[15px] text-fg">{inv.question}</p>
      </div>
      <div className="flex gap-3">
        <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-surface">
          <Mark size={20} />
        </span>
        <div className="min-w-0 flex-1 pt-1">
          {inv.explanation ? <Answer text={inv.explanation} /> : null}
          {active && (
            <p role="status" className={`inline-flex items-center gap-2 text-[14px] text-fg-2 ${inv.explanation ? "mt-3" : ""}`} data-testid="inv-progress">
              <span className="inline-flex gap-1" aria-hidden="true">
                <span className="size-1.5 rounded-full bg-brand motion-safe:animate-pulse" />
                <span className="size-1.5 rounded-full bg-info motion-safe:animate-pulse [animation-delay:150ms]" />
                <span className="size-1.5 rounded-full bg-brand motion-safe:animate-pulse [animation-delay:300ms]" />
              </span>
              {progressText(inv)}
            </p>
          )}
          {inv.status === "completed" && !inv.explanation && <p className="text-[15px] text-fg-2">There is no written answer. The evidence CUPA collected is below.</p>}
          {inv.status === "failed" && (
            <div className="space-y-2">
              <p className="text-[15px] text-danger" data-testid="inv-failure">{failureText(inv)}</p>
              <button type="button" disabled={busy} onClick={() => onRetry(inv)} className="inline-flex min-h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-[13px] text-fg hover:bg-surface-2 disabled:opacity-60">
                <Icon name="refresh" className="size-3.5" />
                Ask again
              </button>
            </div>
          )}
          {inv.guardNotes.map((n) => <p key={n.code} className="mt-2 text-[12px] text-fg-3" data-testid="inv-note">{n.text}</p>)}
          {verdict && (
            <div className="mt-4 rounded-2xl border border-border bg-surface p-4 sm:p-5" data-testid="inv-verdict">
              <ResultSummary summary={verdict} />
            </div>
          )}
          {!active && <Details inv={inv} openByDefault={inv.status === "completed" && !inv.explanation && !verdict} label={verdict ? "How CUPA got this result" : null} />}
          {inv.status === "completed" && inv.explanation && <p className="mt-3 text-[11.5px] text-fg-3">Written by {inv.modelName ?? "the configured model"} from CUPA&apos;s evidence. It is not a source of facts.</p>}
        </div>
      </div>
    </div>
  );
}

function Composer({ value, onChange, onSend, disabled, autoFocus, focusTick = 0 }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [value]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);
  // An example question was picked: focus the box with the caret at the end, ready to finish it.
  useEffect(() => {
    const el = ref.current;
    if (!focusTick || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusTick]);
  const ready = value.trim().length >= 3 && !disabled;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSend();
      }}
      className="rounded-2xl border border-border bg-surface p-2 shadow-[0_1px_2px_rgba(14,17,32,0.04),0_8px_24px_-12px_rgba(81,88,220,0.18)] focus-within:border-brand/50"
    >
      <label htmlFor="inv-question" className="sr-only">Ask CUPA</label>
      <div className="flex items-end gap-2">
        <textarea
          id="inv-question"
          ref={ref}
          rows={1}
          maxLength={2000}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (ready) onSend();
            }
          }}
          placeholder="Ask about your wallets, a token, a contract or a transaction"
          className="max-h-[200px] min-h-10 flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] text-fg outline-none placeholder:text-fg-3"
        />
        <button type="submit" disabled={!ready} className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-on-brand transition-colors hover:bg-brand-strong disabled:bg-surface-3 disabled:text-fg-3">
          <Icon name="send" className="size-5" />
          <span className="sr-only">Send</span>
        </button>
      </div>
    </form>
  );
}

// Fetches the PDF so an error can be shown here instead of downloading an error page.
async function downloadPdf(id) {
  try {
    const res = await fetch(`/api/v1/investigations/${encodeURIComponent(id)}/report.pdf`, { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      if (res.status === 429) return "Too many downloads. Wait a few minutes and try again.";
      return json?.error?.message ?? "The report could not be made. Try again.";
    }
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "cupa-investigation.pdf";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return null;
  } catch {
    return "CUPA could not be reached. Check your connection and try again.";
  }
}

const headerButton = "inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-fg-2 hover:bg-surface-2 hover:text-fg disabled:opacity-50";

export function Investigator() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [question, setQuestion] = useState("");
  const [thread, setThread] = useState([]);
  const [history, setHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [retryTick, setRetryTick] = useState(0);
  const [walletCount, setWalletCount] = useState(null);
  const [focusTick, setFocusTick] = useState(0);
  const latest = useRef(0);
  const endRef = useRef(null);

  const loadHistory = useCallback(async () => {
    const r = await apiGet("/v1/investigations");
    if (r.kind === "ok") {
      setHistory(r.data.items);
      setHistoryError(null);
    } else setHistoryError(errorMessage(r, "Past chats could not be loaded."));
  }, []);

  useEffect(() => {
    if (verified) queueMicrotask(loadHistory);
  }, [verified, loadHistory]);

  // How many wallets the account has, so the empty state can say what to do first.
  useEffect(() => {
    if (!verified) return undefined;
    let stop = false;
    (async () => {
      const r = await apiGet("/v1/wallets?limit=100");
      if (!stop && r.kind === "ok") setWalletCount(r.data.items.length);
    })();
    return () => {
      stop = true;
    };
  }, [verified]);

  const last = thread[thread.length - 1] ?? null;
  const running = isActive(last);

  // While an answer is being written, read it often so finished sentences show as they arrive.
  useEffect(() => {
    if (!last || !isActive(last)) return undefined;
    let stop = false;
    const id = last.id;
    const t = setTimeout(async () => {
      const r = await apiGet(`/v1/investigations/${encodeURIComponent(id)}`);
      if (stop) return;
      if (r.kind === "ok") {
        setThread((th) => th.map((x) => (x.id === id ? r.data : x)));
        if (!isActive(r.data)) loadHistory();
      } else setRetryTick((n) => n + 1);
    }, POLL_MS);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [last, loadHistory, retryTick]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [thread.length, last?.explanation, last?.status]);

  if (!session.user) return null;
  if (!verified) return <VerifyEmailNotice />;

  async function send(text, parentId) {
    setSending(true);
    setError(null);
    const r = await apiRequest("POST", "/v1/investigations", { body: { question: text, ...(parentId ? { parentInvestigationId: parentId } : {}) }, csrfToken: session.csrfToken });
    setSending(false);
    if (r.kind === "ok") {
      setThread((th) => [...th, { ...r.data, toolCalls: [] }]);
      return true;
    }
    setError(errorMessage(r, "The question could not be sent."));
    return false;
  }

  async function ask() {
    const q = question.trim();
    if (q.length < 3 || running || sending) return;
    if (await send(q, last?.id ?? null)) setQuestion("");
  }

  async function openConversation(id) {
    setHistoryOpen(false);
    setError(null);
    const n = ++latest.current;
    const chain = [];
    let next = id;
    while (next && chain.length < 20) {
      const r = await apiGet(`/v1/investigations/${encodeURIComponent(next)}`);
      if (n !== latest.current) return;
      if (r.kind !== "ok") {
        setError(errorMessage(r, "That chat could not be loaded."));
        return;
      }
      chain.unshift(r.data);
      next = r.data.parentInvestigationId;
    }
    setThread(chain);
  }

  function newChat() {
    latest.current += 1;
    setThread([]);
    setQuestion("");
    setError(null);
  }

  async function download() {
    if (!last) return;
    setDownloading(true);
    setError(await downloadPdf(last.id));
    setDownloading(false);
  }

  const empty = thread.length === 0;
  const chats = conversations(history);

  return (
    <div className="relative flex h-[calc(100dvh-6.5rem)] min-h-[540px] flex-col overflow-hidden rounded-[20px] border border-border bg-surface md:h-full" data-fill data-testid="inv-chat">
      {/* The periwinkle and sky blue blend behind the mark. Fainter once a chat has started. */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-500 ${empty ? "opacity-100" : "opacity-35"}`}
        style={{ background: "radial-gradient(60% 50% at 38% 36%, rgba(90,98,230,0.20), transparent 70%), radial-gradient(55% 45% at 64% 48%, rgba(40,168,255,0.18), transparent 70%)" }}
      />

      <header className="relative flex h-14 shrink-0 items-center justify-between gap-2 px-3 sm:px-4">
        <h1 className="truncate pl-1 font-display text-[15px] font-semibold text-fg">AI Investigator</h1>
        <div className="flex items-center gap-1">
          {!empty && (
            <button
              type="button"
              onClick={download}
              disabled={downloading || running}
              title={running ? "The PDF report is ready to download once this answer is finished" : "Download this conversation as a PDF report"}
              className={headerButton}
              data-testid="inv-download"
            >
              <Icon name="download" />
              <span>{downloading ? "Preparing PDF" : running ? "PDF after the answer" : "Download PDF"}</span>
            </button>
          )}
          <button type="button" onClick={() => setHistoryOpen(true)} className={headerButton}>
            <Icon name="history" />
            <span className="hidden sm:inline">Past chats</span>
            <span className="sr-only sm:hidden">Past chats</span>
          </button>
          {!empty && (
            <button type="button" onClick={newChat} className={headerButton}>
              <Icon name="plus" />
              <span className="hidden sm:inline">New chat</span>
              <span className="sr-only sm:hidden">New chat</span>
            </button>
          )}
        </div>
      </header>

      {empty ? (
        <div className="relative flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-10">
          <span className="inline-flex size-[104px] items-center justify-center rounded-full bg-surface/85 shadow-[0_12px_40px_-12px_rgba(81,88,220,0.45)] ring-1 ring-white">
            <Mark size={64} />
          </span>
          <h2 className="mt-6 text-center font-display text-[24px] font-semibold tracking-tight text-fg sm:text-[26px]">What should CUPA look into?</h2>
          {walletCount === 0 ? (
            <p className="mt-2.5 max-w-[520px] text-center text-[14.5px] leading-6 text-fg-2" data-testid="inv-no-wallets">
              You have no wallets in CUPA yet, so it can only check a token, contract or transaction you paste.{" "}
              <Link href="/wallets" className="font-medium text-brand-strong underline-offset-4 hover:underline">Add a wallet</Link> to ask about your own.
            </p>
          ) : (
            <p className="mt-2.5 max-w-[520px] text-center text-[14.5px] leading-6 text-fg-2">CUPA reads your wallets, findings, risk scores, balances and recent activity, then answers from that record.</p>
          )}
          <div className="mt-8 w-full max-w-[680px]">
            <Composer value={question} onChange={setQuestion} onSend={ask} disabled={sending} autoFocus focusTick={focusTick} />
            <SafetyLine className="mt-3" />
            {error && <p role="alert" className="mt-2 text-center text-[13px] text-danger" data-testid="inv-error">{error}</p>}
            {walletCount !== null && (
              <ul className="mt-6 divide-y divide-border-soft overflow-hidden rounded-2xl border border-border bg-surface/90" data-testid="inv-examples">
                {exampleQuestions(walletCount).map((x) => (
                  <li key={x.label}>
                    <button
                      type="button"
                      onClick={() => {
                        setQuestion(x.fill);
                        setFocusTick((n) => n + 1);
                      }}
                      className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-[14px] text-fg-2 hover:bg-surface-2 hover:text-fg"
                    >
                      <span>{x.label}</span>
                      <Icon name="chevron" className="size-3.5 shrink-0 text-fg-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="relative flex-1 overflow-y-auto px-4 sm:px-6">
            <div className="mx-auto max-w-[720px] space-y-8 py-4">
              {thread.map((inv) => (
                <Turn key={inv.id} inv={inv} busy={sending || running} onRetry={(x) => send(x.question, x.id)} />
              ))}
              <div ref={endRef} />
            </div>
          </div>
          <div className="relative shrink-0 px-4 pb-4 sm:px-6">
            <div className="mx-auto max-w-[720px]">
              {error && <p role="alert" className="mb-2 text-[13px] text-danger" data-testid="inv-error">{error}</p>}
              <Composer value={question} onChange={setQuestion} onSend={ask} disabled={sending || running} />
              <SafetyLine className="mt-2.5" />
            </div>
          </div>
        </>
      )}

      <Sheet open={historyOpen} title="Past chats" description="Your last 30 questions, grouped by chat." onClose={() => setHistoryOpen(false)}>
        {historyError && <p role="alert" className="py-3 text-sm text-danger">{historyError}</p>}
        {!historyError && chats.length === 0 && <p className="py-3 text-sm text-fg-2">No chats yet.</p>}
        <ul className="divide-y divide-border-soft">
          {chats.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => openConversation(c.id)} className="flex w-full flex-col gap-1 rounded-lg px-2 py-3 text-left hover:bg-surface-2" data-testid="inv-history-item">
                <span className="line-clamp-2 text-[14px] text-fg">{c.title}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-fg-3">
                  <span>{formatDateTime(c.at)}</span>
                  <span>{c.count === 1 ? "1 question" : `${c.count} questions`}</span>
                  {c.status !== "completed" && <Status tone={STATUS_TONE[c.status]}>{STATUS_LABEL[c.status]}</Status>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}
