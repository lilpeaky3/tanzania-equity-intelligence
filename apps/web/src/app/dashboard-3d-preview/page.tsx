"use client";

import { useMemo, useState } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, Globe2,
  Layers3, Maximize2, ShieldCheck, TrendingUp, Wallet,
} from "lucide-react";
import "./dashboard-3d-preview.css";

const instruments = {
  DSEI: { name: "DSE All Share Index", value: "2,184.62", change: "+1.24%", points: "2,146, 2,153, 2,149, 2,166, 2,158, 2,174, 2,169, 2,184" },
  TBL: { name: "Tanzania Breweries", value: "9,850.00", change: "+0.82%", points: "9,710, 9,760, 9,740, 9,790, 9,770, 9,820, 9,800, 9,850" },
  TCC: { name: "Tanzania Cigarette", value: "14,320.00", change: "-0.36%", points: "14,410, 14,390, 14,360, 14,380, 14,350, 14,340, 14,330, 14,320" },
  NMB: { name: "NMB Bank", value: "5,460.00", change: "+1.67%", points: "5,350, 5,370, 5,390, 5,375, 5,420, 5,410, 5,440, 5,460" },
};

type Instrument = keyof typeof instruments;

export default function Dashboard3DPreviewPage() {
  const [instrument, setInstrument] = useState<Instrument>("DSEI");
  const [period, setPeriod] = useState("1M");
  const selected = instruments[instrument];
  const values = useMemo(() => selected.points.split(", ").map(Number), [selected.points]);
  const min = Math.min(...values) * 0.996;
  const max = Math.max(...values) * 1.004;
  const points = values.map((value, index) => `${40 + index * 91},${190 - ((value - min) / (max - min || 1)) * 145}`).join(" ");
  const positive = selected.change.startsWith("+");

  return (
    <main className="d3-preview">
      <div className="d3-preview-topline">
        <div><span className="d3-live-dot" /> TEI VISUAL LAB <span className="d3-top-sep">/</span> DASHBOARD CONCEPT</div>
        <span className="d3-demo-label"><ShieldCheck size={13} /> SYNTHETIC DEMONSTRATION DATA</span>
      </div>

      <section className="d3-hero">
        <div className="d3-hero-copy">
          <div className="d3-kicker"><span /> TANZANIA CAPITAL MARKETS · INTELLIGENCE</div>
          <h1>See the market<br /><em>from every angle.</em></h1>
          <p>A more immersive view of Tanzania’s capital markets. Explore market direction, monitor instruments and connect portfolio insight — all in one workspace.</p>
          <div className="d3-hero-actions">
            <a href="/market-intelligence">Explore market intelligence <ArrowUpRight size={15} /></a>
            <span><span className="d3-status-pulse" /> Preview environment</span>
          </div>
          <div className="d3-hero-foot"><span>01 / MARKET OVERVIEW</span><span>EDUCATION · RESEARCH · ANALYSIS</span></div>
        </div>
        <div className="d3-globe-stage" aria-label="Decorative animated three-dimensional market globe">
          <div className="d3-glow" />
          <div className="d3-orbit d3-orbit-one" /><div className="d3-orbit d3-orbit-two" />
          <div className="d3-globe">
            <div className="d3-globe-grid" />
            <div className="d3-land d3-land-one" /><div className="d3-land d3-land-two" /><div className="d3-land d3-land-three" />
            <div className="d3-globe-shine" />
          </div>
          <div className="d3-globe-node d3-node-one"><span /> DSE · DAR ES SALAAM</div>
          <div className="d3-globe-node d3-node-two"><span /> MARKET NETWORK</div>
          <div className="d3-globe-caption"><Globe2 size={13} /> TANZANIA / EAST AFRICA</div>
        </div>
      </section>

      <section className="d3-metrics" aria-label="Market overview indicators">
        <article className="d3-metric d3-metric-featured"><div className="d3-metric-label"><span>MARKET INDEX</span><BarChart3 size={16} /></div><strong>2,184.62</strong><div className="d3-metric-bottom"><span className="d3-positive"><ArrowUpRight size={13} /> 1.24%</span><small>Illustrative index level</small></div><div className="d3-metric-spark"><svg viewBox="0 0 160 36" preserveAspectRatio="none"><path d="M0 29 C18 25 20 30 38 20 S60 26 78 15 S102 20 120 9 S143 15 160 3" /></svg></div></article>
        <article className="d3-metric"><div className="d3-metric-label"><span>MARKET TURNOVER</span><Layers3 size={16} /></div><strong>TZS 486.2M</strong><div className="d3-metric-bottom"><span className="d3-neutral">Synthetic session</span><small>Illustrative value</small></div></article>
        <article className="d3-metric"><div className="d3-metric-label"><span>TOP GAINER</span><TrendingUp size={16} /></div><strong> NMB </strong><div className="d3-metric-bottom"><span className="d3-positive"><ArrowUpRight size={13} /> 1.67%</span><small>Illustrative movement</small></div></article>
        <article className="d3-metric"><div className="d3-metric-label"><span>TOP DECLINER</span><Activity size={16} /></div><strong>TCC</strong><div className="d3-metric-bottom"><span className="d3-negative"><ArrowDownRight size={13} /> 0.36%</span><small>Illustrative movement</small></div></article>
      </section>

      <section className="d3-market-layout">
        <article className="d3-panel d3-chart-panel">
          <div className="d3-panel-heading"><div><span className="d3-section-kicker">MARKET PULSE / 01</span><h2>Market trend</h2><p>Instrument-level view · demonstration series</p></div><button className="d3-expand" type="button" aria-label="Chart display concept"><Maximize2 size={15} /></button></div>
          <div className="d3-chart-controls">
            <label className="d3-instrument-select"><span>INSTRUMENT</span><select value={instrument} onChange={event => setInstrument(event.target.value as Instrument)}>{Object.entries(instruments).map(([key, item]) => <option key={key} value={key}>{key} · {item.name}</option>)}</select></label>
            <div className="d3-periods" aria-label="Chart period">{["1W", "1M", "3M", "1Y"].map(item => <button type="button" key={item} className={period === item ? "active" : ""} onClick={() => setPeriod(item)}>{item}</button>)}</div>
          </div>
          <div className="d3-chart-summary"><div><strong>{selected.value}</strong><span className={positive ? "d3-positive" : "d3-negative"}>{selected.change} <small>({period})</small></span></div><span className="d3-chart-unit">TZS / INDEX POINTS</span></div>
          <div className="d3-chart-wrap">
            <div className="d3-chart-y"><span>2,200</span><span>2,180</span><span>2,160</span><span>2,140</span><span>2,120</span></div>
            <svg className="d3-line-chart" viewBox="0 0 700 210" role="img" aria-label={`${selected.name} illustrative trend chart`} preserveAspectRatio="none">
              {[25,65,105,145,185].map(y => <line key={y} x1="0" y1={y} x2="680" y2={y} className="d3-grid-line" />)}
              <defs><linearGradient id="d3-area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#38bdf8" stopOpacity=".25" /><stop offset="100%" stopColor="#38bdf8" stopOpacity="0" /></linearGradient></defs>
              <polygon points={`40,190 ${points} 677,190`} fill="url(#d3-area)" />
              <polyline points={points} fill="none" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              <circle cx="677" cy={points.split(" ").at(-1)?.split(",")[1]} r="5" fill="#a5f3fc" stroke="#0c2436" strokeWidth="3" />
            </svg>
          </div>
          <div className="d3-chart-x"><span>START</span><span>WEEK 1</span><span>WEEK 2</span><span>WEEK 3</span><span>END</span></div>
          <div className="d3-chart-note"><ShieldCheck size={14} /> Synthetic demonstration only. Not a live DSE feed or investment signal.</div>
        </article>

        <aside className="d3-panel d3-watch-panel">
          <div className="d3-panel-heading"><div><span className="d3-section-kicker">INSTRUMENT RADAR / 02</span><h2>Market watch</h2><p>Sample instruments</p></div><span className="d3-radar-icon"><Activity size={17} /></span></div>
          <div className="d3-watch-list">
            {Object.entries(instruments).map(([key, item]) => <button type="button" key={key} className={instrument === key ? "d3-watch-row selected" : "d3-watch-row"} onClick={() => setInstrument(key as Instrument)}><span className="d3-watch-symbol">{key}</span><span className="d3-watch-name"><strong>{item.name}</strong><small>Illustrative observation</small></span><span className="d3-watch-value"><strong>{item.value}</strong><small className={item.change.startsWith("+") ? "d3-positive" : "d3-negative"}>{item.change}</small></span></button>)}
          </div>
          <a className="d3-panel-link" href="/market-intelligence">Open market workspace <ArrowUpRight size={14} /></a>
        </aside>
      </section>

      <section className="d3-bottom-grid">
        <article className="d3-bottom-card"><div className="d3-bottom-icon"><Wallet size={17} /></div><div><span>PORTFOLIO STUDIO</span><strong>Understand your portfolio exposure</strong><p>Explore allocation, diversification and risk with the existing TEI portfolio tools.</p><a href="/portfolio-studio">Open portfolio studio <ArrowUpRight size={13} /></a></div><div className="d3-card-orbit" /></article>
        <article className="d3-bottom-card"><div className="d3-bottom-icon"><BarChart3 size={17} /></div><div><span>VALUATION STUDIO</span><strong>Turn assumptions into insight</strong><p>Use transparent valuation methods and keep assumptions visible.</p><a href="/valuation-studio">Open valuation studio <ArrowUpRight size={13} /></a></div><div className="d3-card-orbit d3-card-orbit-two" /></article>
      </section>

      <footer className="d3-preview-footer"><span>TEI · DASHBOARD VISUAL PROTOTYPE</span><span>Visual concept only · Existing dashboard remains unchanged</span><a href="/">Return to current dashboard</a></footer>
    </main>
  );
}
