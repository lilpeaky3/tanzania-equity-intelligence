import type { Metadata } from "next";
import { SAMPLE_DATA } from "@/config/sample-data";
import { HomeWithoutSamples } from "@/features/data-sources/home-without-samples";

export const metadata: Metadata = {
  title: "Dashboard | Tanzania Equity Intelligence",
  description: "Tanzania Equity Intelligence — evidence-led capital markets research and portfolio workspace.",
};

export default function HomePage() {
  if (!SAMPLE_DATA) return <HomeWithoutSamples />;
  return <iframe title="Tanzania Equity Intelligence dashboard" src="/dashboard-v65-5.html" style={{ display: "block", width: "100%", height: "100dvh", border: 0 }} />;
}
