// Official Solana mark, and the Ethereum diamond in ink for "EVM wallet". Decorative: the label
// beside each mark names the chain.
export function SolanaMark({ className = "size-4" }) {
  return (
    <svg viewBox="0 0 397.7 311.7" className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="sol-mark" x1="360.9" y1="351.5" x2="141.2" y2="-69.3" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#00FFA3" />
          <stop offset="1" stopColor="#DC1FFF" />
        </linearGradient>
      </defs>
      <path fill="url(#sol-mark)" d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7z" />
      <path fill="url(#sol-mark)" d="M64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8z" />
      <path fill="url(#sol-mark)" d="M333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z" />
    </svg>
  );
}

export function EvmMark({ className = "size-4" }) {
  return (
    <svg viewBox="0 0 256 417" className={className} aria-hidden="true" focusable="false">
      <path fill="currentColor" fillOpacity=".6" d="M127.9 0 125.1 9.5v275.7l2.8 2.8 127.9-75.6z" />
      <path fill="currentColor" d="M127.9 0 0 212.4l127.9 75.6V154.2z" />
      <path fill="currentColor" fillOpacity=".6" d="m127.9 312.2-1.6 1.9v98.2l1.6 4.6L256 236.6z" />
      <path fill="currentColor" d="M127.9 416.9V312.2L0 236.6z" />
      <path fill="currentColor" fillOpacity=".2" d="m127.9 288 127.9-75.6-127.9-58.1z" />
      <path fill="currentColor" fillOpacity=".6" d="m0 212.4 127.9 75.6V154.3z" />
    </svg>
  );
}

export const ChainMark = ({ ecosystem, className }) => (ecosystem === "solana" ? <SolanaMark className={className} /> : <EvmMark className={className} />);
