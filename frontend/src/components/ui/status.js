// Status is plain text with a dot. Grey means unavailable or unknown, never "clean".
const TONES = {
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
  info: "bg-info",
  unavailable: "bg-unavailable",
};

export function Status({ tone = "unavailable", children, className = "" }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className={`size-2 shrink-0 rounded-full ${TONES[tone]}`} aria-hidden="true" />
      <span>{children}</span>
    </span>
  );
}
