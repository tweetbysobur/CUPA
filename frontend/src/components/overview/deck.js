"use client";

import Link from "next/link";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";

// The Overview deck: every feature is a card. A card unfolds in place into a larger view,
// the unfolded view switches between cards with arrows, the keyboard or a swipe, and Escape folds it back.
// Motion is short and serves the state change. MotionConfig reducedMotion="user" in the app shell
// turns the movement off for people who ask for less motion.

export const EASE_OUT = [0.23, 1, 0.32, 1];
const MORPH = { type: "spring", duration: 0.34, bounce: 0 };

// A figure that rolls to its new value. A missing value is a dash, never a zero.
export function Figure({ value, format, className = "" }) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return <span className={className}>-</span>;
  return <NumberFlow value={Number(value)} format={format} className={className} />;
}

// A thin beam that sweeps the top edge while a card is still reading. Hidden for reduced motion.
export function Scan({ active, onBrand = false }) {
  if (!active) return null;
  return (
    <span aria-hidden="true" className="scan pointer-events-none absolute inset-x-0 top-0 h-0.5 overflow-hidden">
      <span className={`scan-beam block h-full w-1/3 ${onBrand ? "scan-beam-on-brand" : ""}`} />
    </span>
  );
}

function UnfoldMark({ className = "" }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`size-4 ${className}`}>
      <path d="M14 4h6v6M20 4l-6.5 6.5M10 20H4v-6M4 20l6.5-6.5" />
    </svg>
  );
}

export function Arrow() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3.5">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

const cardBase = "relative flex min-h-[176px] min-w-0 flex-col overflow-hidden rounded-2xl border p-4";

// A card that unfolds. The whole card is the unfold button; the page link and any controls sit above it.
export function DeckCard({ id, title, icon, href, pageLabel, onUnfold, reading, brand = false, className = "", head, backdrop, foot, children }) {
  return (
    <motion.article
      layoutId={`deck-${id}`}
      transition={MORPH}
      style={{ borderRadius: 16 }}
      aria-labelledby={`deck-${id}-title`}
      className={`${cardBase} ${brand ? "hero-field isolate border-transparent text-on-brand" : "border-border bg-surface transition-colors hover:border-brand/40"} ${className}`}
    >
      <button id={`unfold-${id}`} type="button" onClick={() => onUnfold(id)} className="absolute inset-0 z-0 rounded-2xl" aria-label={`Unfold ${title}`} />
      {backdrop}
      <Scan active={reading} onBrand={brand} />
      <div className="pointer-events-none relative flex min-h-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-2">
          <h2 id={`deck-${id}-title`} className={`flex min-w-0 items-center gap-2 text-[13px] font-medium ${brand ? "text-on-brand" : "text-fg-2"}`}>
            {icon && <Icon name={icon} className={`size-4 ${brand ? "text-on-brand" : "text-brand"}`} />}
            <span className="truncate">{title}</span>
          </h2>
          <div className="flex items-center gap-2">
            {head}
            <UnfoldMark className={brand ? "text-on-brand/80" : "text-fg-3"} />
          </div>
        </div>
        <div className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden">{children}</div>
        {(href || foot) && (
          <div className="mt-3 flex items-end justify-between gap-3">
            {foot && <div className={`min-w-0 text-xs leading-snug ${brand ? "text-on-brand/90" : "text-fg-3"}`}>{foot}</div>}
            {href && <Link href={href} className={`pointer-events-auto relative inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium ${brand ? "text-on-brand hover:text-on-brand/85" : "text-brand-strong hover:text-brand"}`}>
              Open<span className="sr-only"> {pageLabel ?? title}</span> <Arrow />
            </Link>}
          </div>
        )}
      </div>
    </motion.article>
  );
}

// A card that only leads to its page: the whole card is the link.
export function DoorCard({ title, icon, href, children, className = "" }) {
  return (
    <article className={`${cardBase} group border-border bg-surface transition-colors hover:border-brand/40 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-fg-2">
          <Icon name={icon} className="size-4 text-brand" />
          <span className="truncate">{title}</span>
        </h2>
        <span className="text-fg-3 transition-colors group-hover:text-brand-strong"><Arrow /></span>
      </div>
      <p className="mt-3 flex-1 text-[13px] leading-relaxed text-fg-2">{children}</p>
      <Link href={href} className="mt-3 inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium text-brand-strong after:absolute after:inset-0 after:rounded-2xl hover:text-brand">
        Open<span className="sr-only"> {title}</span> <Arrow />
      </Link>
    </article>
  );
}

function usePointerCoarse() {
  const [coarse, setCoarse] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(pointer: coarse)");
    const t = setTimeout(() => setCoarse(m.matches), 0);
    const on = (e) => setCoarse(e.matches);
    m.addEventListener("change", on);
    return () => {
      clearTimeout(t);
      m.removeEventListener("change", on);
    };
  }, []);
  return coarse;
}

const slide = {
  enter: (d) => ({ x: d * 48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit: (d) => ({ x: d * -48, opacity: 0 }),
};

// The unfolded card. It grows out of the card that opened it and folds back into it.
// `order` is the list of card ids; `cards` maps an id to { title, href, pageLabel, body }.
export function Unfolded({ origin, current, dir, order, cards, onSwitch, onClose }) {
  const headingRef = useRef(null);
  const coarse = usePointerCoarse();
  const index = order.indexOf(current);
  const card = cards[current];

  useEffect(() => {
    headingRef.current?.focus();
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onSwitch(1);
      else if (e.key === "ArrowLeft") onSwitch(-1);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onSwitch]);

  if (!card) return null;

  const iconBtn = "inline-flex size-9 items-center justify-center rounded-lg text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg";

  return (
    <motion.section
      layoutId={`deck-${origin}`}
      transition={MORPH}
      style={{ borderRadius: 16 }}
      role="dialog"
      aria-modal="false"
      aria-labelledby="deck-open-title"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden border border-border bg-surface shadow-[0_24px_64px_-28px_rgba(20,27,77,0.35)] md:absolute md:inset-x-0 md:bottom-auto md:top-0 md:z-20 md:h-full md:max-h-[calc(100dvh-7rem)]"
    >
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18, delay: 0.08 }} className="flex items-center justify-between gap-3 border-b border-border-soft px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <h2 id="deck-open-title" ref={headingRef} tabIndex={-1} className="truncate text-base font-semibold text-fg outline-none">{card.title}</h2>
          <span className="num shrink-0 text-xs text-fg-3" aria-live="polite">{index + 1} of {order.length}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => onSwitch(-1)} className={iconBtn} aria-label="Previous card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4"><path d="M15 6l-6 6 6 6" /></svg>
          </button>
          <button type="button" onClick={() => onSwitch(1)} className={iconBtn} aria-label="Next card">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4"><path d="M9 6l6 6-6 6" /></svg>
          </button>
          {card.href && (
            <Link href={card.href} className="ml-1 hidden min-h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-brand-strong hover:bg-brand-soft sm:inline-flex">
              Open {card.pageLabel ?? card.title} <Arrow />
            </Link>
          )}
          <button type="button" onClick={onClose} className={`${iconBtn} ml-1`} aria-label={`Fold ${card.title}`}>
            <Icon name="close" />
          </button>
        </div>
      </motion.div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.div
            key={current}
            custom={dir}
            variants={slide}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.22, ease: EASE_OUT }}
            drag={coarse ? "x" : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            dragMomentum={false}
            onDragEnd={(_, { offset, velocity }) => {
              if (offset.x < -64 || velocity.x < -480) onSwitch(1);
              else if (offset.x > 64 || velocity.x > 480) onSwitch(-1);
            }}
            className="absolute inset-0 overflow-y-auto px-4 py-4 sm:px-5"
          >
            {card.body}
            {card.href && (
              <div className="mt-4 border-t border-border-soft pt-3 sm:hidden">
                <Link href={card.href} className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-medium text-brand-strong">Open {card.pageLabel ?? card.title} <Arrow /></Link>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      {coarse && <p className="border-t border-border-soft px-4 py-2 text-center text-xs text-fg-3">Swipe to switch cards</p>}
    </motion.section>
  );
}
