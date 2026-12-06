import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { RequireSession } from "@/components/require-session";

export default function AppLayout({ children }) {
  return (
    <Suspense>
      <RequireSession>
        <AppShell>{children}</AppShell>
      </RequireSession>
    </Suspense>
  );
}
