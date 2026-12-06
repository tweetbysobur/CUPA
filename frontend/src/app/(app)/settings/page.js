import { Suspense } from "react";
import { AccountSettings } from "@/components/settings/account-settings";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Settings · CUPA" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your account and how you sign in." />
      <Suspense>
        <AccountSettings />
      </Suspense>
    </>
  );
}
