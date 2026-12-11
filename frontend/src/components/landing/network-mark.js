import { NETWORK_MARKS } from "@/components/landing/network-marks";

// A network's mark in the current text colour. Decorative: the network's name is always written beside it.
export function NetworkMark({ id, className = "size-6" }) {
  const paths = NETWORK_MARKS[id];
  if (!paths) return null;
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      {paths.map((p, i) => (
        <path key={i} d={p.d} fillRule={p.evenodd ? "evenodd" : undefined} clipRule={p.evenodd ? "evenodd" : undefined} />
      ))}
    </svg>
  );
}
