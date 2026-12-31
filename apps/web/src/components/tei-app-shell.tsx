"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  ClipboardCheck,
  FileText,
  FlaskConical,
  Landmark,
  Menu,
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { setLanguage, useLanguage, useText } from "@/lib/i18n";
import "./tei-app-shell.css";

const navigationGroups = [
  {
    label: "Overview", sw: "Muhtasari",
    items: [
      { label: "Dashboard", sw: "Dashibodi", href: "/", icon: Activity },
    ],
  },
  {
    label: "Markets", sw: "Masoko",
    items: [
      { label: "Market Intelligence Centre", sw: "Kituo cha taarifa za soko", href: "/market-intelligence", icon: ChartNoAxesCombined },
      { label: "DSE Data Sandbox", sw: "Data za majaribio za DSE", href: "/market-data-sandbox", icon: FlaskConical },
      { label: "Investor Tools", sw: "Zana za mwekezaji", href: "/investor-tools", icon: BarChart3 },
      { label: "Stock Screener", sw: "Kichujio cha hisa", href: "/equity-screener", icon: Search },
      { label: "Bond calculation", sw: "Hesabu za hatifungani", href: "/fixed-income", icon: Landmark },
      { label: "Treasury calculator", sw: "Kikokotoo cha dhamana za Serikali", href: "/treasury-calculator", icon: Landmark },
      { label: "Equity liquidity", sw: "Ukwasi wa hisa", href: "/equity-liquidity", icon: Activity },
    ],
  },
  {
    label: "Research", sw: "Utafiti",
    items: [
      { label: "Issuer Reports", sw: "Ripoti za kampuni", href: "/issuer-reports", icon: Building2 },
      { label: "Company Analysis", sw: "Uchambuzi wa kampuni", href: "/company-research", icon: Building2 },
      { label: "Investment Recommendations", sw: "Mapendekezo ya uwekezaji", href: "/recommendations", icon: ChartNoAxesCombined },
      { label: "Research Report Generator", sw: "Tengeneza ripoti ya utafiti", href: "/research-report", icon: FileText },
      { label: "Thesis Ledger", sw: "Daftari la hoja", href: "/thesis-ledger", icon: FileText },
    ],
  },
  {
    label: "Portfolio", sw: "Jalada",
    items: [
      { label: "Portfolio Management", sw: "Usimamizi wa jalada", href: "/portfolio-studio", icon: Wallet },
      { label: "Portfolio Risk", sw: "Hatari ya jalada", href: "/portfolio-risk", icon: Wallet },
      { label: "Portfolio Analytics", sw: "Uchambuzi wa jalada", href: "/portfolio-analytics", icon: BarChart3 },
      { label: "Portfolio Returns", sw: "Mapato ya jalada", href: "/portfolio-returns", icon: Activity },
      { label: "Performance & Risk Metrics", sw: "Vipimo vya matokeo na hatari", href: "/financial-metrics", icon: BarChart3 },
    ],
  },
  {
    label: "Valuation Studio", sw: "Uthamini",
    items: [
      { label: "DCF Valuation", sw: "Uthamini wa DCF", href: "/valuation-studio?method=dcf", icon: Calculator },
      { label: "Dividend Discount Model", sw: "Modeli ya gawio", href: "/valuation-studio?method=ddm", icon: Calculator },
      { label: "Relative Valuation", sw: "Uthamini wa kulinganisha", href: "/valuation-studio?method=relative", icon: BarChart3 },
      { label: "Asset-Based Valuation", sw: "Uthamini wa mali", href: "/valuation-studio?method=asset-based", icon: Landmark },
      { label: "Internal Rate of Return", sw: "Kiwango cha ndani cha mapato", href: "/valuation-studio?method=irr", icon: Activity },
      { label: "Cost of Capital", sw: "Gharama ya mtaji", href: "/cost-of-capital", icon: Calculator },
      { label: "Valuation History", sw: "Historia ya uthamini", href: "/valuation-studio?method=history", icon: FileText },
      { label: "Sensitivity & Scenario", sw: "Hali tofauti", href: "/valuation-studio?method=sensitivity", icon: FlaskConical },
    ],
  },
  {
    label: "Learning", sw: "Kujifunza",
    items: [
      { label: "Learning Centre", sw: "Kituo cha kujifunza", href: "/academic-research", icon: FlaskConical },
      { label: "Evidence and readiness", sw: "Ushahidi na utayari", href: "/evidence", icon: ShieldCheck },
      { label: "Help test TEI", sw: "Saidia kujaribu TEI", href: "/user-test", icon: ClipboardCheck },
    ],
  },
];

const navigation = navigationGroups.flatMap(group => group.items);

/** Pages whose own text is available in Kiswahili. The menu is translated everywhere. */
const TRANSLATED = ["/investor-tools", "/treasury-calculator", "/user-test"];

export function TeiAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const language = useLanguage();
  const t = useText();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [user, setUser] = useState<{ id: string; email: string | null; displayName: string | null } | null>(null);
  const [accountError, setAccountError] = useState("");

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setMobileOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  useEffect(() => {
    let active = true;
    const loadSession = () => {
      fetch("/api/research-auth/session", { cache: "no-store" })
        .then(async response => {
          if (!active) return;
          if (!response.ok) {
            setUser(null);
            return;
          }
          const payload = await response.json() as { user?: typeof user };
          if (active) setUser(payload.user ?? null);
        })
        .catch(() => { if (active) setUser(null); });
    };
    const onAuthChange = (event: Event) => {
      const detail = (event as CustomEvent<typeof user>).detail;
      setUser(detail ?? null);
    };
    loadSession();
    window.addEventListener("tei-auth-change", onAuthChange);
    return () => {
      active = false;
      window.removeEventListener("tei-auth-change", onAuthChange);
    };
  }, []);

  async function signOut() {
    setAccountError("");
    try {
      const response = await fetch("/api/research-auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Could not sign out. Try again.");
      setUser(null);
      window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: null }));
      router.push("/");
    } catch (cause) {
      setAccountError(cause instanceof Error ? cause.message : "Could not sign out.");
    }
  }

  const matches = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return navigation;
    return navigation.filter(item =>
      item.label.toLowerCase().includes(normalized) || item.sw.toLowerCase().includes(normalized),
    );
  }, [query]);

  const isActive = (item: (typeof navigation)[number]) => {
    const [route, query] = item.href.split("?");
    const routeMatches = route === "/" ? pathname === "/" : pathname.startsWith(route);
    if (!routeMatches) return false;
    const expectedMethod = query ? new URLSearchParams(query).get("method") : null;
    return expectedMethod
      ? searchParams.get("method") === expectedMethod
      : !searchParams.has("method");
  };
  const current = navigation.find(isActive);

  // V65.3 owns the home-screen navigation and visual shell.
  if (pathname === "/") return <>{children}</>;

  return (
    <div className="tei-app-shell">
      {mobileOpen ? (
        <button
          className="tei-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside className={`tei-sidebar${mobileOpen ? " tei-sidebar-open" : ""}${sidebarCollapsed ? " tei-sidebar-collapsed" : ""}`} aria-label="TEI workspace sidebar" lang={language}>
        <Link className="tei-brand" href="/" aria-label="TEI home" onClick={() => setMobileOpen(false)}>
          <svg className="tei-brand-mark" viewBox="0 0 38 38" aria-hidden="true">
            <rect width="38" height="38" rx="9" fill="#DEC48A" />
            <path d="M5 29l7-8 3 2.5 5.5-11h5L33 29z" fill="#10231F" fillOpacity=".16" />
            <path d="M5 29l7-8 3 2.5 5.5-11h5L33 29" fill="none" stroke="#10231F" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          </svg>
          <span><strong>TEI</strong><small>Tanzania Equity Intelligence</small></span>
        </Link>

        <nav id="tei-primary-navigation" className="tei-nav" aria-label="Main navigation">
          {navigationGroups.map(group => (
            <div className="tei-nav-group" key={group.label}>
              <span className="tei-nav-label">{t(group.label, group.sw)}</span>
              {group.items.map(item => {
                const Icon = item.icon;
                const active = isActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-label={t(item.label, item.sw)}
                    title={t(item.label, item.sw)}
                    className={active ? "tei-nav-item tei-nav-active" : "tei-nav-item"}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{t(item.label, item.sw)}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="tei-sidebar-footer">
          <strong>{t("Student research prototype", "Mfumo wa majaribio wa mwanafunzi")}</strong>
          <span>{t("For learning, not investment advice. Sample figures are labelled on each page.", "Kwa kujifunza, si ushauri wa uwekezaji. Takwimu za mfano zimetajwa kwenye kila ukurasa.")}</span>
        </div>
      </aside>

      <section className={sidebarCollapsed ? "tei-main tei-main-collapsed" : "tei-main"}>
        <header className="tei-topbar">
          <button
            className="tei-sidebar-toggle"
            aria-label={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
            aria-expanded={!sidebarCollapsed}
            aria-controls="tei-primary-navigation"
            onClick={() => setSidebarCollapsed(value => !value)}
            title={sidebarCollapsed ? "Expand navigation" : "Collapse navigation"}
          >
            <Menu size={19} />
          </button>
          <button
            className="tei-mobile-toggle"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            aria-controls="tei-primary-navigation"
            onClick={() => setMobileOpen(value => !value)}
          >
            {mobileOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
          <div className="tei-breadcrumb">
            <span>{t("Workspace", "Ukurasa")}</span><b>/</b><strong>{current ? t(current.label, current.sw) : t("Workspace", "Ukurasa")}</strong>
          </div>
          <div className="tei-topbar-actions">
            <button className="tei-language" type="button" lang={language === "sw" ? "en" : "sw"} onClick={() => setLanguage(language === "sw" ? "en" : "sw")}>
              {language === "sw" ? "English" : "Kiswahili"}
            </button>
            <details className="tei-search-disclosure">
              <summary className="tei-search-toggle" aria-label={t("Search workspaces", "Tafuta kurasa")}>
                <Search size={18} />
              </summary>
              <div className="tei-search-panel" role="search">
                <label htmlFor="tei-workspace-search">{t("Find a workspace", "Tafuta ukurasa")}</label>
                <input
                  id="tei-workspace-search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder={t("Type a name", "Andika jina")}
                />
                <div className="tei-search-results">
                  {matches.length ? matches.map(item => (
                    <Link key={item.href} href={item.href}>
                      {t(item.label, item.sw)}
                    </Link>
                  )) : <span>{t("No matching workspace.", "Hakuna ukurasa unaolingana.")}</span>}
                </div>
              </div>
            </details>
            {user ? (
              <details className="tei-account-disclosure">
                <summary className="tei-avatar" aria-label="Open account menu">
                  {(user.displayName?.[0] ?? user.email?.[0] ?? "U").toUpperCase()}
                </summary>
                <div className="tei-account-menu">
                  <strong>{user.displayName || user.email || "Signed in"}</strong>
                  <Link href="/account">{t("Account profile", "Akaunti yangu")}</Link>
                  <Link href="/academic-research">{t("Saved research", "Utafiti uliohifadhiwa")}</Link>
                  <button type="button" onClick={signOut}>{t("Sign out", "Toka")}</button>
                  {accountError ? <span role="alert">{accountError}</span> : null}
                </div>
              </details>
            ) : (
              <Link className="tei-sign-in" href="/login">{t("Sign in", "Ingia")}</Link>
            )}
          </div>
        </header>

        {language === "sw" && !TRANSLATED.includes(pathname) ? (
          <p className="tei-language-note" lang="sw">Menyu iko kwa Kiswahili. Maelezo ya ukurasa huu bado yako kwa Kiingereza.</p>
        ) : null}
        <div className="tei-content">{children}</div>
      </section>
    </div>
  );
}
