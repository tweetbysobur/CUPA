// The networks a wallet can be added on, as seeded in the network table (PRD section 6). Solana leads as CUPA's main chain.
// Plain data, no imports, so tests can hold it against the database seed.
export const SUPPORTED_NETWORKS = [
  { id: "solana-mainnet", name: "Solana Mainnet", ecosystem: "solana" },
  { id: "ethereum", name: "Ethereum", ecosystem: "evm" },
  { id: "base", name: "Base", ecosystem: "evm" },
  { id: "arbitrum", name: "Arbitrum One", ecosystem: "evm" },
  { id: "bnb-smart-chain", name: "BNB Smart Chain", ecosystem: "evm" },
  { id: "polygon", name: "Polygon PoS", ecosystem: "evm" },
];
