import type { Metadata } from "next";
import { SyntheticPortfolioAnalytics } from "@/features/synthetic-portfolio-analytics/synthetic-portfolio-analytics";

export const metadata: Metadata = {
  title: "Synthetic portfolio analytics",
  description: "Test portfolio construction, efficient frontier, concentration, correlation and through-cycle performance with TEI synthetic market observations.",
};

export default function SyntheticPortfolioAnalyticsPage() {
  return <SyntheticPortfolioAnalytics />;
}
