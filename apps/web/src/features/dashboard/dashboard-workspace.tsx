"use client";

import Link from "next/link";
import {
  Activity,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  Building2,
  ChartNoAxesCombined,
  FlaskConical,
  GraduationCap,
  Landmark,
  ShieldCheck,
  Wallet,
} from "lucide-react";

import { TEILineChart } from "@/components/tei-line-chart";
import { buildSyntheticDashboardSnapshot } from "./synthetic-dashboard-data";

import "./dashboard-workspace.css";

const snapshot = buildSyntheticDashboardSnapshot();
const number = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 });
const price = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 });
const money = (value: number) => `TZS ${number.format(value)}`;
const percent = (value: number) => `${value >= 0 ? "+" : ""}${(value * 100).toFixed(2)}%`;
const dateLabel = (value: string) => new Intl.DateTimeFormat("en-GB", {
  day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(`${value}T00:00:00Z`));

const workspaces = [
  { title: "Market Intelligence", description: "Explore market coverage, price history and source availability.", href: "/market-intelligence", icon: ChartNoAxesCombined, label: "MARKETS" },
  { title: "DSE Data Sandbox", description: "Inspect deterministic sample instruments and historical observations.", href: "/market-data-sandbox", icon: FlaskConical, label: "SIMULATION" },
  { title: "Portfolio Studio", description: "Build a portfolio and test valuation inputs.", href: "/portfolio-studio", icon: Wallet, label: "PORTFOLIO" },
  { title: "Portfolio Analytics", description: "Study diversification, correlation and simulated risk.", href: "/portfolio-analytics", icon: BarChart3, label: "ANALYTICS" },
  { title: "Company Analysis", description: "Review issuer statements, financial facts and peer context.", href: "/company-research", icon: Building2, label: "RESEARCH" },
  { title: "Learning Centre", description: "Explore finance concepts and reproducible academic work.", href: "/academic-research", icon: GraduationCap, label: "LEARNING" },
];

export function DashboardWorkspace() {
  const topMovers = snapshot.movers.slice(0, 5);
  const bottomMovers = snapshot.movers.slice(-5).reverse();

  return (
    <main className="tei-market-dashboard">
      <div className="tei-dashboard-content">
        <section className="tei-dashboard-hero">
          <div className="tei-dashboard-hero-copy">
            <span className="tei-dashboard-eyebrow"><i /> TANZANIA CAPITAL MARKETS · INTELLIGENCE WORKSPACE</span>
            <h1>Tanzania Equity <em>Intelligence</em></h1>
            <p>One clear view of market activity, portfolio context and financial research — built around evidence, not guesswork.</p>
            <div className="tei-dashboard-hero-actions">
              <Link href="/market-intelligence" className="tei-dashboard-primary">Explore market intelligence <ArrowRight size={16} /></Link>
              <Link href="/market-data-sandbox" className="tei-dashboard-secondary">Open data sandbox <ArrowUpRight size={15} /></Link>
            </div>
          </div>
          <div className="tei-dashboard-hero-mark" aria-hidden="true">
            <div className="tei-dashboard-mark-bars"><i /><i /><i /><i /></div>
            <span>TEI</span>
            <small>ANALYZE · UNDERSTAND · INVEST</small>
          </div>
        </section>

        <section className="tei-dashboard-data-ribbon" aria-label="Data status">
          <span className="tei-dashboard-live-dot" />
          <strong className="tei-dashboard-synthetic-label">SYNTHETIC DATA · NOT LIVE DSE</strong>
          <span>{snapshot.instrumentCount} generated instruments</span>
          <span>{snapshot.tradingDays} simulated trading days</span>
          <i />
          <span>{dateLabel(snapshot.firstDate)} – {dateLabel(snapshot.lastDate)}</span>
          <Link href="/market-data-sandbox">View methodology <ArrowUpRight size={13} /></Link>
        </section>

        <section className="tei-dashboard-metrics" aria-label="Synthetic market summary">
          <article className="tei-dashboard-metric">
            <div className="tei-dashboard-metric-icon"><ChartNoAxesCombined size={21} /></div>
            <div><span>Equal-weight sample index</span><strong>{price.format(snapshot.compositeValue)}</strong><small className={snapshot.compositeChangePct >= 0 ? "is-positive" : "is-negative"}>{percent(snapshot.compositeChangePct)} <span>vs previous session</span></small></div>
          </article>
          <article className="tei-dashboard-metric">
            <div className="tei-dashboard-metric-icon is-gold"><Landmark size={21} /></div>
            <div><span>Sample turnover</span><strong>{money(snapshot.turnover)}</strong><small>Latest simulated session</small></div>
          </article>
          <article className="tei-dashboard-metric">
            <div className="tei-dashboard-metric-icon"><Activity size={21} /></div>
            <div><span>Sample volume</span><strong>{number.format(snapshot.volume)}</strong><small>Units across sample instruments</small></div>
          </article>
          <article className="tei-dashboard-metric">
            <div className="tei-dashboard-metric-icon"><Building2 size={21} /></div>
            <div><span>Test instruments</span><strong>{number.format(snapshot.instrumentCount)}</strong><small>{number.format(snapshot.observationCount)} generated observations</small></div>
          </article>
        </section>

        <section className="tei-dashboard-market-grid">
          <article className="tei-dashboard-panel tei-dashboard-chart-panel">
            <div className="tei-dashboard-panel-heading">
              <div><span className="tei-dashboard-section-kicker">MARKET PERFORMANCE</span><h2>Sample market trend</h2><p>Equal-weighted index, rebased to 100 at the start of the sample period.</p></div>
              <span className="tei-dashboard-period">250D · DAILY</span>
            </div>
            <div className="tei-dashboard-chart">
              <TEILineChart
                ariaLabel="Equal-weighted synthetic sample market index over 250 trading days"
                data={snapshot.chart}
                height={270}
                lineColor="#147d75"
                valueFormatter={(value) => price.format(value)}
              />
            </div>
            <div className="tei-dashboard-chart-foot"><span>Sample start <strong>{dateLabel(snapshot.firstDate)}</strong></span><span>Latest observation <strong>{dateLabel(snapshot.lastDate)}</strong></span></div>
          </article>

          <article className="tei-dashboard-panel tei-dashboard-movers-panel">
            <div className="tei-dashboard-panel-heading">
              <div><span className="tei-dashboard-section-kicker">SESSION ACTIVITY</span><h2>Sample movers</h2><p>Top and bottom simulated movers · scrolling sample session.</p></div>
              <Link href="/market-data-sandbox">All instruments <ArrowUpRight size={13} /></Link>
            </div>
            <div className="tei-dashboard-movers-labels"><span>Instrument</span><span>Close (TZS)</span><span>Change</span></div>
            <div className="tei-dashboard-movers-divider">TOP GAINERS · SAMPLE SESSION</div>
            <div className="tei-dashboard-movers-viewport" aria-label="Scrolling top five sample gainers">
              <div className="tei-dashboard-movers-belt">
                {[0, 1].map((copy) => (
                  <div className="tei-dashboard-movers-list" key={copy} aria-hidden={copy === 1}>
                    {topMovers.map((mover) => (
                      <div className="tei-dashboard-mover" key={mover.ticker}>
                        <strong>{mover.ticker}</strong>
                        <span>{price.format(mover.close)}</span>
                        <span className={mover.changePct >= 0 ? "is-positive" : "is-negative"}>{mover.changePct >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{percent(mover.changePct)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <div className="tei-dashboard-movers-divider">TOP DECLINERS · SAME SAMPLE SESSION</div>
            <div className="tei-dashboard-movers-viewport" aria-label="Scrolling bottom five sample decliners">
              <div className="tei-dashboard-movers-belt is-reversed">
                {[0, 1].map((copy) => (
                  <div className="tei-dashboard-movers-list is-losers" key={copy} aria-hidden={copy === 1}>
                    {bottomMovers.map((mover) => (
                      <div className="tei-dashboard-mover" key={mover.ticker}>
                        <strong>{mover.ticker}</strong>
                        <span>{price.format(mover.close)}</span>
                        <span className={mover.changePct >= 0 ? "is-positive" : "is-negative"}>{mover.changePct >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{percent(mover.changePct)}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </article>
        </section>

        <section className="tei-dashboard-feature-ticker" aria-label="Explore TEI features">
          <div className="tei-dashboard-feature-ticker-heading">
            <span className="tei-dashboard-section-kicker">TEI FEATURE BELT</span>
            <strong>Explore what you can do</strong>
          </div>
          <div className="tei-dashboard-feature-track">
            <div className="tei-dashboard-feature-belt">
            <div className="tei-dashboard-feature-items">
              {[
                ["Market Intelligence", "/market-intelligence"],
                ["Portfolio Risk", "/portfolio-risk"],
                ["Buy / Hold / Sell Signals", "/recommendations"],
                ["Equity Valuation", "/equity-valuation"],
                ["Fixed Income", "/fixed-income"],
                ["Equity Screener", "/equity-screener"],
                ["Issuer Reports", "/issuer-reports"],
                ["Learning Centre", "/academic-research"],
              ].map(([label, href]) => (
                <Link href={href} className="tei-dashboard-feature-pill" key={href}>
                  <span aria-hidden="true">↗</span>{label}
                </Link>
              ))}
            </div>
            <div className="tei-dashboard-feature-items" aria-hidden="true">
              {[
                ["Market Intelligence", "/market-intelligence"],
                ["Portfolio Risk", "/portfolio-risk"],
                ["Buy / Hold / Sell Signals", "/recommendations"],
                ["Equity Valuation", "/equity-valuation"],
                ["Fixed Income", "/fixed-income"],
                ["Equity Screener", "/equity-screener"],
                ["Issuer Reports", "/issuer-reports"],
                ["Learning Centre", "/academic-research"],
              ].map(([label, href]) => (
                <span className="tei-dashboard-feature-pill" key={href}>
                  <span aria-hidden="true">↗</span>{label}
                </span>
              ))}
            </div>
            </div>
          </div>
        </section>

        <section className="tei-dashboard-workspaces">
          <div className="tei-dashboard-section-heading"><div><span className="tei-dashboard-section-kicker">YOUR TEI WORKSPACE</span><h2>Explore the platform</h2><p>Move from market observation to analysis, portfolio work and research.</p></div><span>CONNECTED WORKSPACES</span></div>
          <div className="tei-dashboard-workspace-grid">
            {workspaces.map(({ title, description, href, icon: Icon, label }) => (
              <Link href={href} className="tei-dashboard-workspace-card" key={href}>
                <div className="tei-dashboard-workspace-top"><span><Icon size={18} /></span><small>{label}</small></div>
                <strong>{title}</strong><p>{description}</p>
                <span className="tei-dashboard-workspace-link">Open workspace <ArrowUpRight size={14} /></span>
              </Link>
            ))}
          </div>
        </section>

        <section className="tei-dashboard-integrity">
          <div><ShieldCheck size={19} /><span><strong>Simulation data is clearly separated from official market information</strong><small>Source: {snapshot.sourceCode}. These generated observations are for interface testing and financial-model exploration only — not DSE quotes, issuer disclosures, market-capitalisation figures or investment signals. They will be replaced by licensed, rights-cleared market data when the production feed is connected.</small></span></div>
          <Link href="/market-data-sandbox">Read data methodology <ArrowRight size={14} /></Link>
        </section>

        <footer className="tei-dashboard-footer"><span>© 2026 Tanzania Equity Intelligence</span><span><BookOpen size={13} /> Evidence-led · Transparent · Tanzania-focused</span><Link href="/issuer-reports">Issuer research <ArrowUpRight size={13} /></Link></footer>
      </div>
    </main>
  );
}
