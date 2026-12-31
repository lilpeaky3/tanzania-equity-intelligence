"use client";

import { useMemo, useState, useSyncExternalStore, type PointerEvent } from "react";
import { SANDBOX_FIRST_DATE, SANDBOX_LAST_DATE, SANDBOX_TICKERS } from "@/features/market-data-sandbox/synthetic-market-constants";
import { sampleLabel, sampleProfile } from "@/features/market-data-sandbox/synthetic-market-names";
import { useLanguage, useText, type Translate } from "@/lib/i18n";
import { backtest, companyCheck, forecast, marketMap, PERIODS, squarify, type CheckArea, type Period } from "./model";
import styles from "./investor-tools.module.css";

const MAX_PICKS = 6;
const DEFAULT_PICKS = SANDBOX_TICKERS.slice(0, 4);
const KEY = "tei-watchlist";
const TEAL = "#008a78", OCHRE = "#c07a1e";

const whole = new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat("en-TZ", { notation: "compact", maximumFractionDigits: 1 });
const tzs = (value: number) => `TZS ${whole.format(value)}`;
const signed = (value: number, places = 1) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value * 100).toFixed(places)}%`;
const shortName = (ticker: string) => sampleProfile(ticker).short;

/** Kiswahili for the fixed labels that come from the calculation model. */
const LABELS: Record<string, string> = {
  "1 day": "Siku 1", "1 week": "Wiki 1", "1 month": "Mwezi 1", "3 months": "Miezi 3",
  Value: "Thamani", Profit: "Faida", Debt: "Deni", Income: "Gawio", Stability: "Utulivu",
  "Price is below fair value": "Bei iko chini ya thamani stahiki", "At least 10% below": "Chini kwa 10% au zaidi", "At least 25% below": "Chini kwa 25% au zaidi",
  "ROE of 8% or more": "ROE ya 8% au zaidi", "ROE of 12% or more": "ROE ya 12% au zaidi", "ROE of 18% or more": "ROE ya 18% au zaidi",
  "Debt to equity of 2 or less": "Deni kwa mtaji 2 au chini", "1 or less": "1 au chini", "0.5 or less": "0.5 au chini",
  "Pays a dividend": "Inalipa gawio", "Yield of 3% or more": "Mapato ya 3% au zaidi", "Yield of 5% or more": "Mapato ya 5% au zaidi",
  "Volatility of 35% or less": "Kuyumba kwa 35% au chini", "Volatility of 25% or less": "Kuyumba kwa 25% au chini", "Worst fall smaller than 20%": "Anguko kubwa chini ya 20%",
};
const label = (t: Translate, english: string) => t(english, LABELS[english] ?? english);
const evidence = (t: Translate, english: string) => t(english, english
  .replace("below simulated fair value", "chini ya thamani stahiki ya mfano").replace("above simulated fair value", "juu ya thamani stahiki ya mfano")
  .replace("Debt to equity", "Deni kwa mtaji").replace("Dividend yield", "Mapato ya gawio").replace("Volatility", "Kuyumba").replace("worst fall", "anguko kubwa"));

/* The watchlist lives in this browser. A blocked or empty store falls back to four sample shares. */
const listeners = new Set<() => void>();
let memory: string | null = null;
function readList(): string {
  if (memory !== null) return memory;
  try { return localStorage.getItem(KEY) ?? DEFAULT_PICKS.join(","); } catch { return DEFAULT_PICKS.join(","); }
}
function writeList(picks: readonly string[]) {
  memory = picks.join(",");
  try { localStorage.setItem(KEY, memory); } catch { /* kept for this visit only */ }
  listeners.forEach((listener) => listener());
}
function useWatchlist() {
  const raw = useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    readList,
    () => DEFAULT_PICKS.join(","),
  );
  return useMemo(() => raw.split(",").filter((ticker) => SANDBOX_TICKERS.includes(ticker)).slice(0, MAX_PICKS), [raw]);
}

/** Grey at no change, teal for gains and red for falls, strongest at the cap. */
function tileColour(change: number, cap: number) {
  const strength = Math.min(1, Math.abs(change) / cap);
  const [from, to] = [[108, 121, 118], change >= 0 ? [0, 108, 92] : [176, 48, 44]];
  return `rgb(${from.map((value, i) => Math.round(value + (to[i] - value) * strength)).join(",")})`;
}

export function InvestorTools() {
  const t = useText();
  const language = useLanguage();
  const picks = useWatchlist();
  const [period, setPeriod] = useState<Period>("1 month");
  const [selected, setSelected] = useState(SANDBOX_TICKERS[0]);
  const [lumpSum, setLumpSum] = useState("1000000");
  const [monthly, setMonthly] = useState("100000");
  const [years, setYears] = useState("10");
  const [assumed, setAssumed] = useState("10");

  const items = useMemo(() => marketMap(period), [period]);
  const cap = { "1 day": 0.03, "1 week": 0.06, "1 month": 0.12, "3 months": 0.2 }[period];
  const areas = useMemo(() => companyCheck(selected), [selected]);
  const money = useMemo(() => ({ lump: Number(lumpSum), month: Number(monthly) }), [lumpSum, monthly]);
  const past = useMemo(() => backtest(picks, money.lump, money.month), [picks, money]);
  const future = useMemo(
    () => forecast(picks, { years: Number(years), lumpSum: money.lump, monthly: money.month, annualReturn: Number(assumed) / 100 }),
    [picks, money, years, assumed],
  );
  const inList = picks.includes(selected);
  const toggle = (ticker: string) => writeList(picks.includes(ticker) ? picks.filter((pick) => pick !== ticker) : [...picks, ticker]);

  return (
    <main className={styles.page} lang={language}>
      <header>
        <h1>{t("Investor tools", "Zana za mwekezaji")}</h1>
        <p>{t("See the whole market at a glance, check a company against clear rules, then test an idea before risking money.", "Ona soko lote kwa mtazamo mmoja, pima kampuni kwa kanuni zilizo wazi, kisha jaribu wazo kabla ya kuhatarisha pesa.")}</p>
        <p className={styles.notice}><strong>{t("Sample data.", "Data za mfano.")}</strong> {t("Prices and company figures are generated for learning. They are not DSE quotes, twelve of the companies are invented, and nothing here is investment advice.", "Bei na takwimu za kampuni zimetengenezwa kwa ajili ya kujifunza. Si bei za DSE, kampuni kumi na mbili ni za kubuni, na hakuna ushauri wa uwekezaji hapa.")}</p>
      </header>

      <section aria-labelledby="map-title">
        <div className={styles.head}>
          <div><h2 id="map-title">{t("Market map", "Ramani ya soko")}</h2><p>{t("A bigger tile means more money traded. Colour shows the price change. Select a tile to check that company.", "Kigae kikubwa kinaonyesha pesa nyingi zaidi zilizouzwa. Rangi inaonyesha mabadiliko ya bei. Chagua kigae kupima kampuni hiyo.")}</p></div>
          <div className={styles.segment} role="group" aria-label={t("Period", "Kipindi")}>
            {(Object.keys(PERIODS) as Period[]).map((name) => <button key={name} type="button" aria-pressed={name === period} onClick={() => setPeriod(name)}>{label(t, name)}</button>)}
          </div>
        </div>
        <MarketMap items={items} cap={cap} selected={selected} onSelect={setSelected} />
        <div className={styles.scale}><span>−{(cap * 100).toFixed(0)}%{t(" or more", " au zaidi")}</span><i style={{ background: `linear-gradient(90deg, ${tileColour(-cap, cap)}, ${tileColour(0, cap)}, ${tileColour(cap, cap)})` }} /><span>+{(cap * 100).toFixed(0)}%{t(" or more", " au zaidi")}</span></div>
        <details className={styles.table}><summary>{t("Show the map as a table", "Onyesha ramani kama jedwali")}</summary>
          <div><table><thead><tr><th>{t("Share", "Hisa")}</th><th>{t("Close, TZS", "Bei ya kufunga, TZS")}</th><th>{t("Change", "Mabadiliko")}, {label(t, period)}</th><th>{t("Average daily turnover, TZS", "Wastani wa mauzo kwa siku, TZS")}</th></tr></thead>
            <tbody>{items.map((item) => <tr key={item.ticker}><td>{sampleLabel(item.ticker)}</td><td>{whole.format(item.close)}</td><td>{signed(item.change)}</td><td>{whole.format(item.size)}</td></tr>)}</tbody></table></div>
        </details>
      </section>

      <section aria-labelledby="check-title">
        <div className={styles.head}>
          <div><h2 id="check-title">{t("Company check", "Pima kampuni")}</h2><p>{t("Fifteen pass-or-fail rules in five areas. Every rule is shown, so you can disagree with it.", "Kanuni kumi na tano katika maeneo matano. Kila kanuni imeonyeshwa, hivyo unaweza kutokubaliana nayo.")}</p></div>
          <div className={styles.pick}>
            <label htmlFor="it-share">{t("Share", "Hisa")}</label>
            <select id="it-share" value={selected} onChange={(event) => setSelected(event.target.value)}>{SANDBOX_TICKERS.map((ticker) => <option key={ticker} value={ticker}>{sampleLabel(ticker)}</option>)}</select>
            <button type="button" onClick={() => toggle(selected)} disabled={!inList && picks.length >= MAX_PICKS}>{inList ? t("Remove from watchlist", "Ondoa kwenye orodha") : t("Add to watchlist", "Weka kwenye orodha")}</button>
          </div>
        </div>
        {areas ? <div className={styles.check}>
          <Radar areas={areas} name={sampleProfile(selected).name} t={t} />
          <ul>{areas.map((area) => <li key={area.name}>
            <div><strong>{label(t, area.name)}</strong><span>{t(`${area.score} of 3`, `${area.score} kati ya 3`)}</span></div><p>{evidence(t, area.checks[0].evidence)}</p>
            <ol>{area.checks.map((check) => <li key={check.label} data-pass={check.passed}><b aria-hidden="true">{check.passed ? "✓" : "✕"}</b><span>{label(t, check.label)}<em>{check.passed ? t(", passed", ", imefaulu") : t(", not passed", ", haijafaulu")}</em></span></li>)}</ol>
          </li>)}</ul>
        </div> : null}
      </section>

      <section aria-labelledby="list-title">
        <div className={styles.head}><div><h2 id="list-title">{t("Your watchlist", "Orodha yako")}</h2><p>{t(`Up to ${MAX_PICKS} shares, saved in this browser. The two tests below use them in equal amounts.`, `Hadi hisa ${MAX_PICKS}, zinahifadhiwa kwenye kivinjari hiki. Majaribio mawili hapa chini yanazitumia kwa viwango sawa.`)}</p></div></div>
        {picks.length ? <ul className={styles.chips}>{picks.map((ticker) => { const item = items.find((entry) => entry.ticker === ticker)!; return <li key={ticker}>
          <button type="button" onClick={() => setSelected(ticker)}><strong>{shortName(ticker)}</strong><span>TZS {whole.format(item.close)}</span><span data-up={item.change >= 0}>{item.change >= 0 ? "▲" : "▼"} {signed(item.change)}</span></button>
          <button type="button" aria-label={t(`Remove ${sampleProfile(ticker).name} from watchlist`, `Ondoa ${sampleProfile(ticker).name} kwenye orodha`)} onClick={() => toggle(ticker)}>✕</button></li>; })}</ul>
          : <p className={styles.empty}>{t("Your watchlist is empty. Choose a share above and press “Add to watchlist”.", "Orodha yako haina kitu. Chagua hisa hapo juu kisha bonyeza “Weka kwenye orodha”.")}</p>}
        <div className={styles.inputs}>
          <Field label={t("Start with, TZS", "Kiasi cha kuanzia, TZS")} value={lumpSum} onChange={setLumpSum} step={100000} />
          <Field label={t("Add each month, TZS", "Ongeza kila mwezi, TZS")} value={monthly} onChange={setMonthly} step={10000} />
          <Field label={t("Years ahead, up to 40", "Miaka ijayo, hadi 40")} value={years} onChange={setYears} step={1} min={1} max={40} />
          <Field label={t("Yearly return you assume, %", "Mapato ya mwaka unayodhani, %")} value={assumed} onChange={setAssumed} step={1} min={-50} max={50} />
        </div>
      </section>

      <div className={styles.pair}>
        <section aria-labelledby="past-title">
          <h2 id="past-title">{t("Backtest", "Jaribio la nyuma")}</h2><p>{t(`What this plan would have done from ${SANDBOX_FIRST_DATE} to ${SANDBOX_LAST_DATE}.`, `Mpango huu ungefanya nini kuanzia ${SANDBOX_FIRST_DATE} hadi ${SANDBOX_LAST_DATE}.`)}</p>
          {past ? <>
            <Figures items={[[t("Paid in", "Ulichoweka"), tzs(past.paidIn.at(-1)!)], [t("Worth at the end", "Thamani mwishoni"), tzs(past.value.at(-1)!)], [t("Gain or loss", "Faida au hasara"), `${past.gain < 0 ? "−" : "+"}${tzs(Math.abs(past.gain))}`], [t("Worst fall on the way", "Anguko kubwa njiani"), signed(past.worstFall)]]} />
            <Lines title={t("Value of the plan compared with holding all 40 shares", "Thamani ya mpango ikilinganishwa na hisa zote 40")} labels={past.dates} series={[{ name: t("Your watchlist", "Orodha yako"), values: past.value, colour: TEAL }, { name: t("All 40 shares", "Hisa zote 40"), values: past.market, colour: OCHRE }]} paidIn={past.paidIn} />
            <p className={styles.small}>{t("Equal amounts, bought and held. No fees, tax or dividends. One generated year proves nothing about the future.", "Viwango sawa, zimenunuliwa na kushikiliwa. Bila ada, kodi wala gawio. Mwaka mmoja wa kutengenezwa hauthibitishi chochote kuhusu siku zijazo.")}</p>
          </> : <p className={styles.empty}>{t("Add at least one share and an amount to run this test.", "Weka angalau hisa moja na kiasi ili kufanya jaribio hili.")}</p>}
        </section>
        <section aria-labelledby="future-title">
          <h2 id="future-title">{t("Forecast", "Makadirio")}</h2><p>{t("1,000 possible futures built from the ups and downs of your watchlist.", "Matokeo 1,000 yanayowezekana, yaliyotokana na kupanda na kushuka kwa orodha yako.")}</p>
          {future ? <>
            <Figures items={[[t("Paid in", "Ulichoweka"), tzs(future.paidIn.at(-1)!)], [t("Middle result", "Matokeo ya kati"), tzs(future.middle.at(-1)!)], [t("Poor result, 1 in 10", "Matokeo mabaya, 1 kati ya 10"), tzs(future.low.at(-1)!)], [t("Chance of ending below what you paid", "Uwezekano wa kupata chini ya ulichoweka"), `${(future.chanceOfLoss * 100).toFixed(0)}%`]]} />
            <Lines title={t("Range of possible values over time", "Upeo wa thamani zinazowezekana kwa muda")} labels={future.months.map((month) => `${t("Year", "Mwaka")} ${(month / 12).toFixed(1)}`)} series={[{ name: t("Middle result", "Matokeo ya kati"), values: future.middle, colour: TEAL }]} band={{ low: future.low, high: future.high, name: t("8 in 10 results", "Matokeo 8 kati ya 10") }} paidIn={future.paidIn} />
            <p className={styles.small}>{t("The yearly return is your assumption, never a prediction. Only the size of the swings comes from the data. Inflation, fees and tax are not included.", "Mapato ya mwaka ni dhana yako, si utabiri. Ukubwa wa kuyumba tu ndio unaotoka kwenye data. Mfumuko wa bei, ada na kodi havijajumuishwa.")}</p>
          </> : <p className={styles.empty}>{t("Add at least one share, an amount, and between 1 and 40 years.", "Weka angalau hisa moja, kiasi, na miaka kati ya 1 na 40.")}</p>}
        </section>
      </div>
    </main>
  );
}

function Field({ label, value, onChange, step, min = 0, max }: { label: string; value: string; onChange: (value: string) => void; step: number; min?: number; max?: number }) {
  return <label>{label}<input type="number" inputMode="decimal" value={value} min={min} max={max} step={step} onChange={(event) => onChange(event.target.value)} /></label>;
}

function Figures({ items }: { items: [string, string][] }) {
  return <dl className={styles.figures}>{items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

function MarketMap({ items, cap, selected, onSelect }: { items: ReturnType<typeof marketMap>; cap: number; selected: string; onSelect: (ticker: string) => void }) {
  const t = useText();
  // One layout for wide screens and one for phones. CSS shows the right one.
  return <>{[[1000, 430, styles.wide], [360, 560, styles.narrow]].map(([width, height, className]) => (
    <div key={String(className)} className={`${styles.map} ${className}`} style={{ aspectRatio: `${width} / ${height}` }}>
      {squarify(items, Number(width), Number(height)).map((tile) => {
        const name = shortName(tile.ticker), text = Math.min(26, (tile.width - 8) / (Math.max(5, name.length) * 0.76), tile.height / 1.5), both = Math.min(text, tile.height / 2.7);
        return <button key={tile.ticker} type="button" aria-pressed={tile.ticker === selected} aria-label={`${sampleLabel(tile.ticker)}, ${signed(tile.change)}, TZS ${whole.format(tile.close)}`} title={`${sampleLabel(tile.ticker)}\n${signed(tile.change)}\n${t("Close", "Bei")} TZS ${whole.format(tile.close)}\n${t("Daily turnover", "Mauzo ya siku")} TZS ${short.format(tile.size)}`} onClick={() => onSelect(tile.ticker)}
          style={{ left: `${(tile.x / Number(width)) * 100}%`, top: `${(tile.y / Number(height)) * 100}%`, width: `${(tile.width / Number(width)) * 100}%`, height: `${(tile.height / Number(height)) * 100}%`, background: tileColour(tile.change, cap), fontSize: both >= 13.5 ? both : text }}>
          {text >= 11 ? <><strong>{name}</strong>{both >= 13.5 ? <span>{signed(tile.change)}</span> : null}</> : null}
        </button>;
      })}
    </div>
  ))}</>;
}

function Radar({ areas, name, t }: { areas: CheckArea[]; name: string; t: Translate }) {
  const point = (i: number, r: number) => { const angle = -Math.PI / 2 + (i / areas.length) * Math.PI * 2; return [150 + Math.cos(angle) * r, 132 + Math.sin(angle) * r]; };
  const ring = (r: number) => areas.map((_, i) => point(i, r).map((value) => value.toFixed(1)).join(",")).join(" ");
  const total = areas.reduce((sum, area) => sum + area.score, 0);
  return <figure className={styles.radar}>
    <svg viewBox="0 0 300 260" role="img" aria-label={`${name}: ${areas.map((area) => `${label(t, area.name)} ${area.score}/3`).join(", ")}`}>
      {[1, 2, 3].map((step) => <polygon key={step} points={ring(step * 30)} fill="none" stroke="#dbe4e1" />)}
      {areas.map((area, i) => { const [x, y] = point(i, 90); return <line key={area.name} x1="150" y1="132" x2={x} y2={y} stroke="#dbe4e1" />; })}
      <polygon points={areas.map((area, i) => point(i, 6 + area.score * 28).map((value) => value.toFixed(1)).join(",")).join(" ")} fill={TEAL} fillOpacity="0.22" stroke={TEAL} strokeWidth="2" strokeLinejoin="round" />
      {areas.map((area, i) => { const [x, y] = point(i, 6 + area.score * 28), [tx, ty] = point(i, 112), centred = Math.abs(tx - 150) < 8 || ty > 200; return <g key={area.name}><circle cx={x} cy={y} r="4.5" fill={TEAL} stroke="#fff" strokeWidth="2" /><text x={tx} y={ty + 4} textAnchor={centred ? "middle" : tx > 150 ? "start" : "end"} dx={centred ? 0 : tx > 150 ? -8 : 8}>{label(t, area.name)}</text></g>; })}
    </svg>
    <figcaption>{t(`${name} passes ${total} of 15 rules`, `${name} imefaulu kanuni ${total} kati ya 15`)}</figcaption>
  </figure>;
}

interface LinesProps {
  title: string;
  labels: readonly string[];
  series: { name: string; values: number[]; colour: string }[];
  band?: { low: number[]; high: number[]; name: string };
  paidIn: number[];
}

function Lines({ title, labels, series, band, paidIn }: LinesProps) {
  const t = useText();
  const [at, setAt] = useState<number | null>(null);
  const W = 520, H = 250, L = 52, R = 10, T = 12, B = 26, last = labels.length - 1;
  const all = [...series.flatMap((line) => line.values), ...paidIn, ...(band ? [...band.low, ...band.high] : [])];
  const top = Math.max(...all), rough = top / 4, unit = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 2.5, 5, 10].map((k) => k * unit).find((k) => k >= rough) ?? rough;
  const ticks = Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step), max = ticks[ticks.length - 1];
  const x = (i: number) => L + (i / last) * (W - L - R), y = (value: number) => T + (1 - value / max) * (H - T - B);
  const path = (values: number[]) => values.map((value, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(value).toFixed(1)}`).join("");
  const move = (event: PointerEvent<SVGSVGElement>) => { const box = event.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(last, Math.round((((event.clientX - box.left) / box.width) * W - L) / (W - L - R) * last)))); };
  const shown = at === null ? last : Math.min(at, last);
  return <figure className={styles.lines}>
    <div className={styles.legend}>
      {series.map((line) => <span key={line.name}><i style={{ background: line.colour }} />{line.name} <b>{short.format(line.values[shown])}</b></span>)}
      {band ? <span><i className={styles.bandKey} />{band.name} <b>{short.format(band.low[shown])} {t("to", "hadi")} {short.format(band.high[shown])}</b></span> : null}
      <span><i className={styles.dash} />{t("Paid in", "Ulichoweka")} <b>{short.format(paidIn[shown])}</b></span>
      <small>{labels[shown]}</small>
    </div>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}. ${t("At the end", "Mwishoni")}: ${series.map((line) => `${line.name} ${tzs(line.values[last])}`).join(", ")}, ${t("paid in", "ulichoweka")} ${tzs(paidIn[last])}.`} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setAt(null)}>
      {ticks.map((tick) => <g key={tick}><line x1={L} x2={W - R} y1={y(tick)} y2={y(tick)} stroke="#e8eeec" /><text x={L - 8} y={y(tick) + 4} textAnchor="end">{short.format(tick)}</text></g>)}
      {[0, Math.round(last / 2), last].map((i, k) => <text key={i} x={x(i)} y={H - 6} textAnchor={["start", "middle", "end"][k] as "start"}>{labels[i]}</text>)}
      {band ? <path d={`${path(band.high)}${band.low.map((_, i) => `L${x(last - i).toFixed(1)} ${y(band.low[last - i]).toFixed(1)}`).join("")}Z`} fill={TEAL} fillOpacity="0.16" /> : null}
      <path d={path(paidIn)} fill="none" stroke="#5f6f6b" strokeWidth="1.5" strokeDasharray="4 4" />
      {[...series].reverse().map((line) => <path key={line.name} d={path(line.values)} fill="none" stroke={line.colour} strokeWidth="2" strokeLinejoin="round" />)}
      {at !== null ? <g><line x1={x(shown)} x2={x(shown)} y1={T} y2={H - B} stroke="#9db0aa" />{series.map((line) => <circle key={line.name} cx={x(shown)} cy={y(line.values[shown])} r="4.5" fill={line.colour} stroke="#fff" strokeWidth="2" />)}</g> : null}
    </svg>
  </figure>;
}
