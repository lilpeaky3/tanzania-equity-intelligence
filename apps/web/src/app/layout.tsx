import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { TeiAppShell } from "@/components/tei-app-shell";
import "./globals.css";
import "../features/issuer-reports/issuer-reports.css";
import "../features/portfolio-risk/portfolio-risk.css";
import "../features/thesis-ledger/thesis-ledger.css";
import "../features/academic-research/academic-research.css";
import "../features/auth/auth-workspace.css";

export const metadata: Metadata = {
  title: {
    default: "Tanzania Equity Intelligence",
    template: "%s | TEI",
  },
  description:
    "An evidence-first academic financial intelligence platform for Tanzania's capital markets.",
  icons: { icon: "/icon.svg", shortcut: "/icon.svg", apple: "/icon.svg" },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <Suspense fallback={<div className="tei-app-shell"><section className="tei-main">{children}</section></div>}>
          <TeiAppShell>{children}</TeiAppShell>
        </Suspense>
      </body>
    </html>
  );
}
