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
  FileText,
  FlaskConical,
  Landmark,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import "./tei-app-shell.css";

const navigationGroups = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", href: "/", icon: Activity },
    ],
  },
  {
    label: "Markets",
    items: [
      { label: "Market Intelligence Centre", href: "/market-intelligence", icon: ChartNoAxesCombined },
      { label: "DSE Data Sandbox", href: "/market-data-sandbox", icon: FlaskConical },
      { label: "Stock Screener", href: "/equity-screener", icon: Search },
      { label: "Bond calculation", href: "/fixed-income", icon: Landmark },
    ],
  },
  {
    label: "Research",
    items: [
      { label: "Issuer Reports", href: "/issuer-reports", icon: Building2 },
      { label: "Company Analysis", href: "/company-research", icon: Building2 },
      { label: "Investment Recommendations", href: "/recommendations", icon: ChartNoAxesCombined },
    ],
  },
  {
    label: "Portfolio",
    items: [
      { label: "Portfolio Management", href: "/portfolio-studio", icon: Wallet },
      { label: "Portfolio Risk", href: "/portfolio-risk", icon: Wallet },
    ],
  },
  {
    label: "Valuation Studio",
    items: [
      { label: "DCF Valuation", href: "/valuation-studio?method=dcf", icon: Calculator },
      { label: "Dividend Discount Model", href: "/valuation-studio?method=ddm", icon: Calculator },
      { label: "Relative Valuation", href: "/valuation-studio?method=relative", icon: BarChart3 },
      { label: "Asset-Based Valuation", href: "/valuation-studio?method=asset-based", icon: Landmark },
      { label: "Internal Rate of Return", href: "/valuation-studio?method=irr", icon: Activity },
      { label: "Valuation History", href: "/valuation-studio?method=history", icon: FileText },
      { label: "Sensitivity & Scenario", href: "/valuation-studio?method=sensitivity", icon: FlaskConical },
    ],
  },
  {
    label: "Learning",
    items: [
      { label: "Learning Centre", href: "/academic-research", icon: FlaskConical },
    ],
  },
];

const navigation = navigationGroups.flatMap(group => group.items);

/** Matches the 820px breakpoint where the sidebar becomes a slide-over drawer. */
function isNarrowScreen() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches;
}

export function TeiAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [desktopNavHidden, setDesktopNavHidden] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [query, setQuery] = useState("");
  const [user, setUser] = useState<{ id: string; email: string | null; displayName: string | null } | null>(null);
  const [accountError, setAccountError] = useState("");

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
        .catch(() => { if (active) setUser(null); })
        .finally(() => { if (active) setSessionChecked(true); });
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
      item.label.toLowerCase().includes(normalized),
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

  // Keep the public landing dashboard full-screen until a user signs in.
  if (pathname === "/" && (!sessionChecked || !user)) return <>{children}</>;

  return (
    <div className={desktopNavHidden ? "tei-app-shell tei-app-shell-nav-hidden" : "tei-app-shell"}>
      {mobileOpen ? (
        <button
          className="tei-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside className={mobileOpen ? "tei-sidebar tei-sidebar-open" : "tei-sidebar"}>
        <Link className="tei-brand" href="/" aria-label="TEI home" onClick={() => setMobileOpen(false)}>
          <svg className="tei-brand-mark" viewBox="0 0 48 48" role="img" aria-label="TEI rising market logo">
            <path d="M5 39h38" fill="none" stroke="#dbeafe" strokeWidth="2.5" strokeLinecap="round" />
            <path d="M9 36V26h7v10z" fill="#3b82f6" />
            <path d="M21 36V19h7v17z" fill="#2563eb" />
            <path d="M33 36V12h7v24z" fill="#16a34a" />
            <path d="m6 22 13-8 9 3L41 5" fill="none" stroke="#22c55e" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
            <path d="m32 5 9 0-1 9" fill="none" stroke="#22c55e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span><strong>TEI</strong><small>TANZANIA EQUITY INTELLIGENCE</small></span>
        </Link>

        <div className="tei-workspace">
          <span className="tei-workspace-icon"><Landmark size={17} /></span>
          <span><strong>Research workspace</strong><small>Academic edition</small></span>
        </div>

        <nav className="tei-nav" aria-label="Main navigation">
          {navigationGroups.map(group => (
            <div className="tei-nav-group" key={group.label}>
              <span className="tei-nav-label">{group.label}</span>
              {group.items.map(item => {
                const Icon = item.icon;
                const active = isActive(item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={active ? "tei-nav-item tei-nav-active" : "tei-nav-item"}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{item.label}</span>
                    {active ? <i aria-hidden="true" /> : null}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="tei-sidebar-footer">
          <div><ShieldCheck size={17} /><span><strong>Evidence first</strong><small>Traceable research data</small></span></div>
          <footer><span>TEI FOUNDATION</span><span>v0.1.0 · DEVELOPMENT</span></footer>
          
        </div>
      </aside>

      <section className="tei-main">
        <header className="tei-topbar">
          <button
            type="button"
            className="tei-nav-toggle"
            aria-label={isNarrowScreen() ? (mobileOpen ? "Close navigation" : "Open navigation") : (desktopNavHidden ? "Expand navigation" : "Minimize navigation")}
            title={isNarrowScreen() ? (mobileOpen ? "Close navigation" : "Open navigation") : (desktopNavHidden ? "Expand navigation" : "Minimize navigation")}
            aria-expanded={isNarrowScreen() ? mobileOpen : !desktopNavHidden}
            onClick={() => (isNarrowScreen() ? setMobileOpen(value => !value) : setDesktopNavHidden(value => !value))}
          >
            {isNarrowScreen() ? <Menu size={19} /> : desktopNavHidden ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span>{isNarrowScreen() ? (mobileOpen ? "Close menu" : "Menu") : (desktopNavHidden ? "Show navigation" : "Hide navigation")}</span>
          </button>
          <div className="tei-topbar-actions">
            <span className="tei-environment"><i /> DEVELOPMENT</span>
            <details className="tei-search-disclosure">
              <summary className="tei-search-toggle" aria-label="Search workspaces">
                <Search size={18} />
              </summary>
              <div className="tei-search-panel" role="search">
                <label htmlFor="tei-workspace-search">Find a workspace</label>
                <input
                  id="tei-workspace-search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Search modules"
                />
                <div className="tei-search-results">
                  {matches.length ? matches.map(item => (
                    <Link key={item.href} href={item.href}>
                      {item.label}
                    </Link>
                  )) : <span>No matching workspace.</span>}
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
                  <Link href="/account">Account profile</Link>
                  <Link href="/academic-research">Saved research</Link>
                  <button type="button" onClick={signOut}>Sign out</button>
                  {accountError ? <span role="alert">{accountError}</span> : null}
                </div>
              </details>
            ) : (
              <Link className="tei-avatar" href="/login" aria-label="Sign in to TEI">G</Link>
            )}
          </div>
        </header>

        <div className="tei-content">{children}</div>
      </section>
    </div>
  );
}
