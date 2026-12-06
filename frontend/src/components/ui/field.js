// Labelled input with an error message tied to it for assistive technology.
export function Field({ id, label, error, hint, className = "", ...props }) {
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm text-fg">
        {label}
      </label>
      <input
        id={id}
        name={id}
        aria-invalid={error ? "true" : undefined}
        aria-describedby={describedBy}
        className={`block min-h-10 w-full rounded-md border bg-surface-2 px-3 text-sm text-fg placeholder:text-fg-3 ${error ? "border-danger" : "border-border"}`}
        {...props}
      />
      {hint && !error && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-fg-2">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

// Form-level message. Errors are announced immediately.
export function FormMessage({ tone = "danger", children }) {
  if (!children) return null;
  const color = { danger: "border-danger/40 text-danger", success: "border-success/40 text-success", info: "border-border text-fg-2" }[tone];
  return (
    <div role={tone === "danger" ? "alert" : "status"} className={`rounded-md border bg-surface-2 px-3 py-2.5 text-sm ${color}`}>
      {children}
    </div>
  );
}
