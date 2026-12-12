"use client";

// A small tab strip for two or three views of one list. The selected tab is a white pill on the grey track.
export function Segmented({ label, value, options, onChange }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-surface-2 p-0.5">
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onChange(o.value)}
            className={`min-h-8 rounded-md px-3 text-[13px] transition-colors ${selected ? "bg-surface font-medium text-fg shadow-[0_1px_2px_rgba(20,27,77,0.12)]" : "text-fg-2 hover:text-fg"}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
