// Display rules for a simulation result. Plain functions, testable with node --test.
import { formatSupply } from "./token-intel.js";

const short = (a) => (typeof a === "string" && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a ?? "unknown");

// One asset change as a sentence. Raw amounts are shown with the provider's decimals, or raw when unknown.
export function changeText(c) {
  const amount = c.assetType === "ERC721" || c.assetType === "SPECIAL_NFT" ? `NFT ${c.tokenId ?? ""}`.trim() : c.rawAmount === null ? "an unknown amount" : formatSupply(c.rawAmount, c.decimals) ?? c.rawAmount;
  const unit = c.assetType === "NATIVE" ? "native coin" : c.symbol ?? short(c.contractAddress);
  if (c.changeType === "APPROVE") return `Allows ${short(c.to)} to spend ${amount} ${unit} from ${short(c.from)}`;
  return `Moves ${amount} ${unit} from ${short(c.from)} to ${short(c.to)}`;
}

export function simulationHeadline(sim) {
  if (!sim) return null;
  return sim.success ? "The simulation ran without an error" : "The simulation failed";
}

const REASON = {
  unsupported_network: "The provider cannot simulate on this network.",
  unsupported_capability: "No provider simulates on this network.",
  provider_timeout: "The provider did not answer in time.",
  rate_limited: "The provider is rate limiting requests. Try again in a minute.",
  invalid_response: "The provider returned data CUPA could not verify.",
};

export function simulationUnavailableText(u, solana) {
  if (u.reason === "missing_data" && !solana) return "Enter your wallet address to simulate this transaction.";
  return `Not run. ${REASON[u.reason] ?? "The provider could not simulate it."}`;
}
