import type { Metadata } from "next";
import { Evidence } from "@/features/evidence/evidence";

export const metadata: Metadata = {
  title: "Evidence and readiness",
  description: "How TEI's models were checked, how they compare with real Bank of Tanzania auctions, and what is still missing.",
};

export default function Page() {
  return <Evidence />;
}
