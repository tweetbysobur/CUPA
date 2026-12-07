import Link from "next/link";
import { SystemHealth } from "@/components/system-health";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";

export const metadata = { title: "Overview · CUPA" };

export default function OverviewPage() {
  return (
    <>
      <PageHeader title="Overview" description="Your security and intelligence workspace." />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SystemHealth />
        <Panel id="security-posture" title="Security Posture">
          <EmptyState title="No posture assessment yet.">
            An assessment needs at least one monitored wallet. Wallet monitoring is not available yet.
          </EmptyState>
        </Panel>
        <Panel id="wallet-monitoring" title="Wallet Monitoring">
          <EmptyState title="Continuous monitoring is not running yet.">
            Add a watch-only wallet in{" "}
            <Link href="/wallets" className="rounded text-fg underline decoration-border underline-offset-4 hover:decoration-fg">
              Wallet Intelligence
            </Link>{" "}
            to view its balances and activity on demand.
          </EmptyState>
        </Panel>
        <Panel id="portfolio-overview" title="Portfolio Overview">
          <EmptyState title="No portfolio data yet.">Balances appear here once a wallet is monitored.</EmptyState>
        </Panel>
        <Panel id="security-activity" title="Recent Security Activity">
          <EmptyState title="No security activity available yet." />
        </Panel>
        <Panel id="network-coverage" title="Network Coverage">
          <EmptyState title="No networks are monitored yet.">Supported networks will be listed here once monitoring runs on them.</EmptyState>
        </Panel>
      </div>
    </>
  );
}
