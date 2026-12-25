import type { Metadata } from "next";



export const metadata: Metadata = {
  title: "Dashboard | Tanzania Equity Intelligence",
  description: "Tanzania Equity Intelligence — evidence-led capital markets research and portfolio workspace.",
};

export default function HomePage() {
  return <iframe title="Tanzania Equity Intelligence dashboard" src="/dashboard-v65-3.html" style={{ display: "block", width: "100%", height: "100dvh", border: 0 }} />;
}
