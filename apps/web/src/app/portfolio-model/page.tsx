import type { Metadata } from "next";
import { PortfolioModel } from "@/features/portfolio-risk/portfolio-model";

export const metadata: Metadata = {
  title: "Portfolio model",
  description: "Portfolio risk and an efficient frontier from your own weights and returns.",
};

export default function Page() {
  return <PortfolioModel />;
}
