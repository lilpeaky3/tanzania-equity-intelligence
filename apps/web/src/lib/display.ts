/** 261900 -> "TSh 261,900" */
export function formatTsh(value: number, decimals = 0): string {
  if (!Number.isFinite(value)) return "Unavailable";
  const amount = Math.abs(value).toLocaleString("en-GB", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${value < 0 ? "-" : ""}TSh ${amount}`;
}

/** Takes a percentage, not a fraction: 59.373806 -> "59.37%" */
export function formatPercent(value: number, decimals = 2): string {
  return Number.isFinite(value) ? `${value.toFixed(decimals)}%` : "Unavailable";
}
