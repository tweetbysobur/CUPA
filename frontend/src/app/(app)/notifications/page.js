import { Suspense } from "react";
import { NotificationCentre } from "@/components/notifications/notification-centre";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Notifications · CUPA" };

export default function NotificationsPage() {
  return (
    <>
      <PageHeader title="Notifications" description="Alerts when a check opens, escalates or resolves a finding on one of your wallets." />
      <Suspense>
        <NotificationCentre />
      </Suspense>
    </>
  );
}
