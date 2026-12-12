"use client";

// An on/off switch. A real button with role="switch", so keyboards and screen readers get it for free.
// Colour carries state (brand when on); the knob moves without a bounce, and not at all with reduced motion.
export function Switch({ checked, onChange, disabled = false, label, id }) {
  return (
    <button
      type="button"
      role="switch"
      id={id}
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "bg-brand" : "bg-surface-3"}`}
    >
      <span
        aria-hidden="true"
        className={`absolute left-0.5 size-5 rounded-full bg-surface shadow-[0_1px_2px_rgba(20,27,77,0.25)] transition-transform duration-150 motion-reduce:transition-none ${checked ? "translate-x-4" : "translate-x-0"}`}
      />
    </button>
  );
}
