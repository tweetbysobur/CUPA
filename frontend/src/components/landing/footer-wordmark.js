"use client";

import { useEffect, useRef } from "react";

const LETTERS = ["C", "U", "P", "A"];

// The last thing on the page: the CUPA wordmark across the full width of the footer sheet, cut by its bottom edge.
// When it scrolls into view the letters rise out of that edge one after another, then the brand scan line reads
// across them once. Its resting style is the final state: the letters only hide once the script has run, the
// user allows motion and the wordmark is still below the fold, so without JavaScript or with reduced motion it
// is simply there. The visible "CUPA" name is the logo link above, so this is decorative.
export function FooterWordmark() {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return;

    el.dataset.state = "armed";
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          el.dataset.state = "in";
          io.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} aria-hidden="true" className="ft-mark relative select-none px-4 pt-8 sm:px-8 sm:pt-12">
      <p className="ft-word font-display font-semibold">
        {LETTERS.map((l, i) => (
          <span key={l} className="ft-cell">
            <span className="ft-letter" style={{ "--i": i }}>
              {l}
            </span>
          </span>
        ))}
      </p>
      <span className="ft-scan" />
    </div>
  );
}
