"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Menu, Search, X } from "lucide-react";
import { setLanguage, useLanguage, useText } from "@/lib/i18n";
import { navigationGroups, placeOf, places } from "./navigation";
import { PriceBelt } from "./price-belt";
import "./tei-app-shell.css";

/** Pages whose own text is available in Kiswahili. The menu is translated everywhere. */
const TRANSLATED = ["/investor-tools", "/treasury-calculator", "/user-test"];

export function TeiAppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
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
    if (!normalized) return places;
    return places.filter(({ page, entry }) => [page.label, page.sw, entry.label, entry.sw].some((name) => name.toLowerCase().includes(normalized)));
  }, [query]);

  const here = placeOf(pathname);

  // The dashboard brings its own menu.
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
          {navigationGroups.map((group) => (
            <div className="tei-nav-group" key={group.label} role="group" aria-label={`${t(group.label, group.sw)}: ${t(group.note, group.noteSw)}`}>
              <p className="tei-nav-label" aria-hidden="true"><strong>{t(group.label, group.sw)}</strong><span>{t(group.note, group.noteSw)}</span></p>
              {group.entries.map((entry) => {
                const Icon = entry.icon;
                const active = here?.entry === entry;
                return (
                  <Link
                    key={entry.label}
                    href={entry.pages[0].href}
                    aria-label={t(entry.label, entry.sw)}
                    title={t(entry.label, entry.sw)}
                    className={active ? "tei-nav-item tei-nav-active" : "tei-nav-item"}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    <span>{t(entry.label, entry.sw)}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="tei-sidebar-footer">
          <strong>{t("Student research prototype", "Mfumo wa majaribio wa mwanafunzi")}</strong>
          <span>{t("For learning, not investment advice.", "Kwa kujifunza, si ushauri wa uwekezaji.")}</span>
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
            <span>{here ? t(here.group.label, here.group.sw) : t("Workspace", "Ukurasa")}</span><b>/</b><strong>{here ? t(here.entry.label, here.entry.sw) : t("Workspace", "Ukurasa")}</strong>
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
                  {matches.length ? matches.map(({ page, entry }) => (
                    <Link key={page.href} href={page.href}>
                      {t(page.label, page.sw)}{page.label === entry.label ? null : <small>{t(entry.label, entry.sw)}</small>}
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

        {here && here.entry.pages.length > 1 ? (
          <nav className="tei-tabs" aria-label={t(`Pages in ${here.entry.label}`, `Kurasa za ${here.entry.sw}`)}>
            {here.entry.pages.map((page) => (
              <Link key={page.href} href={page.href} aria-current={page === here.page ? "page" : undefined}>{t(page.label, page.sw)}</Link>
            ))}
          </nav>
        ) : null}
        {here?.group.market ? <PriceBelt /> : null}

        {language === "sw" && !TRANSLATED.includes(pathname) ? (
          <p className="tei-language-note" lang="sw">Menyu iko kwa Kiswahili. Maelezo ya ukurasa huu bado yako kwa Kiingereza.</p>
        ) : null}
        <div className="tei-content">{children}</div>
      </section>
    </div>
  );
}
