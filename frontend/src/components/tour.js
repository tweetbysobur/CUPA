"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MotionConfig, motion, useReducedMotion } from "motion/react";
import { useSession } from "@/components/session-provider";
import { TOUR_EVENT, TOUR_STEPS, clampStep, hasSeenTour, markTourSeen } from "@/lib/tour";

const PAD = 6;
const CARD_W = 320;
const GAP = 14;
const EDGE = 12;

// The visible element for a step. The mobile drawer repeats the sidebar markup, so skip hidden copies.
function findTarget(name) {
  if (!name) return null;
  for (const el of document.querySelectorAll(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return r;
  }
  return null;
}

function place(rect, cardH) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!rect || vw < 768) return null;
  const left = Math.min(rect.right + PAD + GAP, vw - CARD_W - EDGE);
  const top = Math.min(Math.max(rect.top + rect.height / 2 - cardH / 2, EDGE), vh - cardH - EDGE);
  return { left, top };
}

export function TourLauncher() {
  const session = useSession();
  const verified = session.user?.verified === true;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!verified) return;
    const t = setTimeout(() => {
      if (!hasSeenTour(window.localStorage)) setOpen(true);
    }, 900);
    return () => clearTimeout(t);
  }, [verified]);

  useEffect(() => {
    const start = () => setOpen(true);
    window.addEventListener(TOUR_EVENT, start);
    return () => window.removeEventListener(TOUR_EVENT, start);
  }, []);

  const close = useCallback(() => {
    markTourSeen(window.localStorage);
    setOpen(false);
  }, []);

  return open ? <Tour onClose={close} /> : null;
}

function Tour({ onClose }) {
  const reduce = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState(null);
  const [pos, setPos] = useState(null);
  const cardRef = useRef(null);
  const nextRef = useRef(null);
  const returnTo = useRef(null);
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;

  const go = useCallback((n) => setIndex(clampStep(n)), []);

  useEffect(() => {
    returnTo.current = document.activeElement;
    return () => returnTo.current?.focus?.();
  }, []);

  // Measure the target for this step, and again on resize.
  useLayoutEffect(() => {
    const measure = () => {
      const el = step.target ? document.querySelector(`[data-tour="${step.target}"]`) : null;
      el?.scrollIntoView?.({ block: "nearest" });
      const r = findTarget(step.target);
      setRect(r);
      setPos(place(r, cardRef.current?.offsetHeight ?? 200));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [step]);

  useEffect(() => {
    nextRef.current?.focus();
  }, [index]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") return onClose();
      if (e.key === "ArrowRight") return last ? onClose() : go(index + 1);
      if (e.key === "ArrowLeft") return go(index - 1);
      if (e.key !== "Tab") return;
      const nodes = cardRef.current?.querySelectorAll("button:not([disabled])");
      if (!nodes?.length) return;
      const first = nodes[0];
      const end = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        end.focus();
      } else if (!e.shiftKey && document.activeElement === end) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [index, last, go, onClose]);

  const ease = reduce ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] };
  const centred = !pos;

  return (
    <MotionConfig reducedMotion="user">
      <div className="fixed inset-0 z-[70]" data-testid="tour">
        {/* Clicks outside the card do nothing, so a stray tap cannot lose your place. */}
        <div aria-hidden="true" className="absolute inset-0" />
        {rect && !centred ? (
          <motion.div
            aria-hidden="true"
            initial={false}
            animate={{ top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2 }}
            transition={ease}
            className="pointer-events-none absolute rounded-xl ring-2 ring-brand shadow-[0_0_0_9999px_rgba(20,27,77,0.5)]"
          />
        ) : (
          <div aria-hidden="true" className="absolute inset-0 bg-[rgba(20,27,77,0.5)]" />
        )}
        <div className={centred ? "absolute inset-0 flex items-center justify-center p-4" : "contents"}>
          <motion.div
            ref={cardRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="tour-title"
            aria-describedby="tour-body"
            initial={false}
            animate={centred ? { opacity: 1 } : { opacity: 1, top: pos.top, left: pos.left }}
            transition={ease}
            style={centred ? undefined : { position: "absolute", width: CARD_W }}
            className="w-full max-w-[340px] rounded-2xl border border-border bg-surface p-5 shadow-[0_24px_64px_-24px_rgba(20,27,77,0.4)]"
          >
            <p className="text-xs tabular-nums text-fg-3">
              Step {index + 1} of {TOUR_STEPS.length}
            </p>
            <h2 id="tour-title" className="mt-1.5 text-base font-semibold text-fg">
              {step.title}
            </h2>
            <p id="tour-body" className="mt-1.5 text-sm leading-relaxed text-fg-2">
              {step.body}
            </p>
            <div className="mt-4 flex items-center gap-1" role="presentation" aria-hidden="true">
              {TOUR_STEPS.map((s, i) => (
                <span key={s.id} className={`h-1 flex-1 rounded-full ${i <= index ? "bg-brand" : "bg-border"}`} />
              ))}
            </div>
            <div className="mt-4 flex items-center justify-between gap-2">
              <button type="button" onClick={onClose} className="min-h-9 rounded-md px-2 text-sm text-fg-3 transition-colors hover:text-fg">
                {last ? "Close" : "Skip tour"}
              </button>
              <div className="flex gap-2">
                {index > 0 && (
                  <button type="button" onClick={() => go(index - 1)} className="min-h-9 rounded-md border border-border bg-surface-2 px-3 text-sm text-fg transition-colors hover:bg-surface-3">
                    Back
                  </button>
                )}
                <button
                  ref={nextRef}
                  type="button"
                  onClick={() => (last ? onClose() : go(index + 1))}
                  className="min-h-9 rounded-md bg-accent px-3 text-sm font-medium text-on-brand transition-colors hover:bg-brand-strong"
                >
                  {last ? "Finish" : index === 0 ? "Start" : "Next"}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      </div>
    </MotionConfig>
  );
}

export function startTour() {
  window.dispatchEvent(new Event(TOUR_EVENT));
}
