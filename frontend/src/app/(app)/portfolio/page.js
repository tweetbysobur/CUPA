import { Portfolio } from "@/components/portfolio/portfolio";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Portfolio Intelligence · CUPA" };

export default function PortfolioPage() {
  return (
    <>
      <PageHeader title="Portfolio Intelligence" description="Your wallets together: valued holdings, how they are spread and how concentrated they are. Values are informational and come from the data provider. Nothing is stored." />
      <Portfolio />
    </>
  );
}
