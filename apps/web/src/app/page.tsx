import type { Metadata } from "next";

import { DashboardWorkspace } from "@/features/dashboard/dashboard-workspace";

export const metadata: Metadata = {
  title: "Dashboard | Tanzania Equity Intelligence",
  description: "A synthetic market overview and entry point to Tanzania Equity Intelligence workspaces.",
};

export default function HomePage() {
  return <DashboardWorkspace />;
}
