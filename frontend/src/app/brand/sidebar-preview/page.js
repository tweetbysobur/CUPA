"use client";

// Temporary design check for the grouped sidebar, with an example account. Removed right after the check.
import { AppShell } from "@/components/app-shell";

export default function SidebarPreview() {
  return (
    <AppShell previewUser={{ name: "Example user", email: "example@cupa.app" }}>
      <p className="text-[13px] text-fg-2">Example page for a sidebar layout check.</p>
    </AppShell>
  );
}
