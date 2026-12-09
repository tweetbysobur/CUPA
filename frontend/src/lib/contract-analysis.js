// Slither contract analysis, as shown on the token page. Plain functions, no React.
export const ANALYSIS_REASON = {
  source_not_verified: "The contract source is not verified on Sourcify, so it was not analysed.",
  source_fetch_failed: "The contract source could not be retrieved. Try again later.",
  source_too_large: "The contract source is too large to analyse.",
  unsupported_language: "Only Solidity contracts can be analysed.",
  slither_not_installed: "The analysis tool is not installed on this CUPA instance.",
  compiler_unavailable: "The compiler version this contract needs could not be installed.",
  compiler_version_unsupported: "The compiler version of this contract is not supported.",
  compile_failed: "The contract source did not compile, so it was not analysed.",
  analysis_timeout: "The analysis took too long and was stopped.",
  analysis_timed_out: "The analysis did not finish. Request it again.",
  analysis_error: "The analysis failed. Request it again.",
  slither_output_invalid: "The analysis tool returned an unreadable result.",
  source_path_invalid: "The contract source has an invalid file path.",
};

export const ANALYSIS_STATUS_LABEL = { queued: "Queued", running: "Running", completed: "Completed", unavailable: "Unavailable", failed: "Failed" };
export const ANALYSIS_STATUS_TONE = { queued: "neutral", running: "neutral", completed: "success", unavailable: "unavailable", failed: "danger" };

export const isActive = (a) => a?.status === "queued" || a?.status === "running";

export function analysisReason(a) {
  return a?.reason ? ANALYSIS_REASON[a.reason] ?? "The contract was not analysed." : null;
}

// A completed run with no findings never reads as "safe".
export function analysisHeadline(a) {
  if (!a) return "Not requested.";
  if (a.status === "completed") return a.findings.length ? `${a.findings.length} potential risk${a.findings.length === 1 ? "" : "s"} found by static analysis.` : "No Slither detector fired. This does not mean the contract is safe.";
  if (isActive(a)) return "Analysis in progress.";
  return analysisReason(a) ?? "The contract was not analysed.";
}
