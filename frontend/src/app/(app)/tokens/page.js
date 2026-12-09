import { Suspense } from "react";
import { TokenIntel } from "@/components/tokens/token-intel";
import { PageHeader } from "@/components/ui/page-header";

export const metadata = { title: "Token and Contract Intelligence · CUPA" };

export default function TokensPage() {
  return (
    <>
      <PageHeader title="Token and Contract Intelligence" description="Look up one token or contract before you interact with it. CUPA combines what GoPlus reports with what it reads from the chain, and says which is which." />
      <Suspense>
        <TokenIntel />
      </Suspense>
    </>
  );
}
