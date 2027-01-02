"use client";

import { useSearchParams } from "next/navigation";
import { places } from "./navigation";

/** The dashboard, opened at the section named in /?view=name. */
export function HomeFrame() {
  const asked = useSearchParams().get("view");
  const view = places.find(({ page }) => page.view && page.view === asked)?.page.view ?? "overview";
  return <iframe key={view} title="Tanzania Equity Intelligence dashboard" src={`/dashboard-v65-5.html#${view}`} style={{ display: "block", width: "100%", height: "100dvh", border: 0 }} />;
}
