// The networks a wallet can be added on, as seeded in the network table (PRD section 6). Solana leads as CUPA's main chain.
// Plain data, no imports, so tests can hold it against the database seed. currency matches the
// seeded native_currency, and explorer is where a scan result links a transaction or address.
export const SUPPORTED_NETWORKS = [
  { id: "solana-mainnet", name: "Solana Mainnet", ecosystem: "solana", currency: "SOL", explorer: { name: "Solscan", url: "https://solscan.io" } },
  { id: "ethereum", name: "Ethereum", ecosystem: "evm", currency: "ETH", explorer: { name: "Etherscan", url: "https://etherscan.io" } },
  { id: "base", name: "Base", ecosystem: "evm", currency: "ETH", explorer: { name: "Basescan", url: "https://basescan.org" } },
  { id: "arbitrum", name: "Arbitrum One", ecosystem: "evm", currency: "ETH", explorer: { name: "Arbiscan", url: "https://arbiscan.io" } },
  { id: "bnb-smart-chain", name: "BNB Smart Chain", ecosystem: "evm", currency: "BNB", explorer: { name: "BscScan", url: "https://bscscan.com" } },
  { id: "polygon", name: "Polygon PoS", ecosystem: "evm", currency: "POL", explorer: { name: "PolygonScan", url: "https://polygonscan.com" } },
  { id: "monad", name: "Monad", ecosystem: "evm", currency: "MON", explorer: { name: "Monadscan", url: "https://monadscan.com" } },
];

// The display name for a network id, such as "Solana Mainnet" for solana-mainnet. Unknown ids show as given.
export const networkName = (id) => SUPPORTED_NETWORKS.find((n) => n.id === id)?.name ?? id;
