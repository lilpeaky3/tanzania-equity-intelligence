export type NavItem = { href: string; label: string; needsSignIn?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview" },
  { href: "/market-intelligence", label: "Market intelligence", needsSignIn: true },
  { href: "/company-research", label: "Company research", needsSignIn: true },
  { href: "/equity-screener", label: "Equity screener", needsSignIn: true },
  { href: "/valuation-studio", label: "Valuation Studio" },
  { href: "/recommendations", label: "Recommendation Center", needsSignIn: true },
  { href: "/fixed-income", label: "Bond calculation" },
  { href: "/treasury-calculator", label: "Treasury calculator" },
  { href: "/portfolio-studio", label: "Portfolio Studio" },
  { href: "/portfolio-analytics", label: "Portfolio analytics" },
  { href: "/portfolio-risk", label: "Portfolio risk" },
  { href: "/portfolio-returns", label: "Portfolio returns" },
  { href: "/academic-research", label: "Academic research lab" },
  { href: "/issuer-reports", label: "Issuer reports", needsSignIn: true },
];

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
