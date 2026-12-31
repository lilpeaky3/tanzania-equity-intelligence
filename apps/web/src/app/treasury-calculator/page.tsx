import type { Metadata } from "next";
import { TreasuryCalculator } from "../../features/treasury/treasury-calculator";

export const metadata: Metadata = {
  title: "Treasury calculator | TEI",
  description:
    "Work out the cost, payments and yield of Tanzanian Treasury bonds and bills.",
};

export default function TreasuryCalculatorPage() {
  return (
    <main style={{ maxWidth: 1080, margin: "0 auto", padding: "1.5rem 1rem" }}>
      <h1>Treasury calculator</h1>
      <TreasuryCalculator />
    </main>
  );
}
