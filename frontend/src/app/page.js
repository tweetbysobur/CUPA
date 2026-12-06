import { SystemStatus } from "@/components/system-status";
import { NAVIGATION } from "@/lib/navigation";

export default function OverviewPage() {
  const pending = NAVIGATION.filter((item) => !item.available);
  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">Overview</h1>
        <p className="text-sm text-muted">CUPA is in development. No wallet monitoring, scores or findings are live yet.</p>
      </header>

      <section aria-labelledby="status-heading" className="rounded-lg border border-border bg-surface p-5">
        <h2 id="status-heading" className="mb-3 text-sm font-medium">System status</h2>
        <SystemStatus />
      </section>

      <section aria-labelledby="modules-heading" className="rounded-lg border border-border bg-surface p-5">
        <h2 id="modules-heading" className="mb-3 text-sm font-medium">Not built yet</h2>
        <ul className="grid gap-2 text-sm text-muted sm:grid-cols-2">
          {pending.map((item) => (
            <li key={item.label}>{item.label}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
