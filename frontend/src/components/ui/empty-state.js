// Shown when there is no data. States the fact, then what makes data appear. No call to action
// is shown unless the action exists.
export function EmptyState({ title, children }) {
  return (
    <div className="py-2">
      <p className="text-sm text-fg">{title}</p>
      {children && <p className="mt-1 text-sm text-fg-2">{children}</p>}
    </div>
  );
}
