import type { Metadata } from "next";
import { TreasuryCalculator } from "../../features/treasury/treasury-calculator";

export const metadata: Metadata = {
  title: "Treasury calculator",
  description:
    "Work out the cost, payments and yield of Tanzanian Treasury bonds and bills.",
};

export default function TreasuryCalculatorPage() {
  return <TreasuryCalculator />;
}
