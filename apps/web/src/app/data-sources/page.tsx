import type { Metadata } from "next";
import { DataSources } from "@/features/data-sources/data-sources";

export const metadata: Metadata = {
  title: "Data sources",
  description: "Where every TEI figure comes from today, how real DSE prices go live, and a check for DSE files.",
};

export default function Page() {
  return <DataSources />;
}
