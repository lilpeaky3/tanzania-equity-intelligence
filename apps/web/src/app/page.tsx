import type { Metadata } from "next";
import { Suspense } from "react";
import { HomeFrame } from "@/components/home-frame";

export const metadata: Metadata = {
  title: "Dashboard | Tanzania Equity Intelligence",
  description: "Tanzania Equity Intelligence — evidence-led capital markets research and portfolio workspace.",
};

export default function HomePage() {
  return <Suspense fallback={null}><HomeFrame /></Suspense>;
}
