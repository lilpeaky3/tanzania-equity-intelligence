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
  Search,
  ShieldCheck,
  Wallet,
  X,
} from "lucide-react";
import { KEEP_ALIVE_INTERVAL_MS, isIdle, shouldKeepAlive } from "@/lib/idle-timeout";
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

export function TeiAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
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


  // Sign out after ten minutes without activity; while the user is active, renew the server session.
  const signedIn = Boolean(user);
  useEffect(() => {
    if (!signedIn) return;
    let lastActivity = Date.now();
    let lastPing = Date.now();
    const markActive = () => { lastActivity = Date.now(); };
    const events: Array<keyof WindowEventMap> = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "click"];
    events.forEach(name => window.addEventListener(name, markActive, { passive: true }));
    const timer = window.setInterval(async () => {
      const now = Date.now();
      if (isIdle(now, lastActivity)) {
        window.clearInterval(timer);
        try { await fetch("/api/research-auth/logout", { method: "POST" }); } catch { /* the cookie also expires by itself */ }
        setUser(null);
        window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: null }));
        router.push("/login?reason=idle");
        return;
      }
      if (shouldKeepAlive(now, lastPing, lastActivity)) {
        lastPing = now;
        try {
          const response = await fetch("/api/research-auth/session", { cache: "no-store" });
          if (response.status === 401) { setUser(null); window.dispatchEvent(new CustomEvent("tei-auth-change", { detail: null })); }
        } catch { /* try again on the next tick */ }
      }
    }, Math.min(15_000, KEEP_ALIVE_INTERVAL_MS));
    return () => {
      window.clearInterval(timer);
      events.forEach(name => window.removeEventListener(name, markActive));
    };
  }, [signedIn, router]);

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
  const current = navigation.find(isActive);

  return (
    <div className="tei-app-shell">
      {mobileOpen ? (
        <button
          className="tei-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      <aside className={mobileOpen ? "tei-sidebar tei-sidebar-open" : "tei-sidebar"}>
        <Link className="tei-brand" href="/" aria-label="TEI home" onClick={() => setMobileOpen(false)}>
          <span className="tei-brand-mark" aria-hidden="true"><img src="/tei-logo.webp" alt="" width={40} height={40} /></span>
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
          <a className="tei-chart-credit" href="https://www.tradingview.com/" rel="noopener noreferrer" target="_blank">Charts: TradingView Lightweight Charts™</a>
        </div>
      </aside>

      <section className="tei-main">
        <header className="tei-topbar">
          <button
            className="tei-mobile-toggle"
            aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(value => !value)}
          >
            {mobileOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
          <div className="tei-breadcrumb">
            <span>Workspace</span><b>/</b><strong>{current?.label ?? "Workspace"}</strong>
          </div>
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
