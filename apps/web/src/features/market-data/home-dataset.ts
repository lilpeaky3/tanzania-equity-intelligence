/** The part of the market feed that the home dashboard (public/dashboard-v65-5.html) shows. */
import type { Bar, MarketFeed } from "./market-data";

const RANGES = { "1M": 21, "3M": 63, "6M": 126, "1Y": 249 } as const;
const SESSIONS = 250;
/** Shown first, and used where a page works with a handful of shares. */
const LEADERS = ["CRDB", "NMB", "TBL", "TPCC", "VODA", "TCC"];
const round = (value: number, places = 2) => Math.round(value * 10 ** places) / 10 ** places;
const mean = (values: readonly number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const close = (bar: Bar) => bar[3];
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** A session without a trade has one price all day. A listing younger than the window starts flat. */
function window(bars: readonly Bar[]): Bar[] {
  const kept = bars.slice(-SESSIONS), [first] = kept;
  return [...Array.from({ length: SESSIONS - kept.length }, (): Bar => [first[0], first[0], first[0], first[0], 0, 0, 0]), ...kept];
}

export function homeDataset(feed: MarketFeed) {
  const dates = feed.dates.slice(-SESSIONS);
  const yearAgo = `${Number(feed.asOf.slice(0, 4)) - 1}${feed.asOf.slice(4)}`;
  const paid = new Map<string, number>();
  for (const { code, exDate, amount } of feed.dividends) if (exDate > yearAgo) paid.set(code, (paid.get(code) ?? 0) + amount);

  const all = feed.shares.map((share) => {
    const bars = window(share.bars), last = close(bars[SESSIONS - 1]), before = close(bars[SESSIONS - 2]);
    return {
      share, bars, last,
      change: round((last / before - 1) * 100),
      traded: bars[SESSIONS - 1][4] > 0,
      yieldPct: round(((paid.get(share.code) ?? 0) / last) * 100, 1),
    };
  });
  const order = (code: string) => { const at = LEADERS.indexOf(code); return at < 0 ? LEADERS.length : at; };
  const dsei = (feed.indices.find((index) => index.code === "DSEI")?.levels ?? []).filter((level): level is number => level !== null);
  const level = [...Array.from({ length: Math.max(0, SESSIONS - dsei.length) }, () => dsei[0] ?? 0), ...dsei.slice(-SESSIONS)];
  const end = SESSIONS - 1;
  const payers = all.filter((item) => item.yieldPct > 0);

  return {
    source: feed.source,
    asOf: feed.asOf,
    dates,
    leaders: LEADERS.filter((code) => all.some((item) => item.share.code === code)),
    counters: [...all].sort((a, b) => order(a.share.code) - order(b.share.code)).map(({ share, bars, last, change, yieldPct }) => ({
      ticker: share.code, name: share.name, sector: share.sector, price: last, chg: change, yieldPct,
      pe: share.company && share.company.eps > 0 ? round(last / share.company.eps, 1) : null,
      roe: share.company?.roePct ?? null,
      de: share.company?.debtToEquity ?? null,
      history: bars.map((bar) => bar.slice(0, 5)),
    })),
    index: {
      chg: round((level[end] / level[end - 1] - 1) * 100),
      levels: level,
      ranges: Object.fromEntries(Object.entries(RANGES).map(([name, span]) => [
        name, Array.from({ length: 9 }, (_, step) => level[end - span + Math.round((span * step) / 8)]),
      ])),
    },
    breadth: {
      adv: all.filter((item) => item.change > 0).length,
      dec: all.filter((item) => item.change < 0).length,
      unch: all.filter((item) => item.change === 0).length,
    },
    sessions: [4, 3, 2, 1, 0].map((back) => ({
      label: day.format(new Date(`${dates[dates.length - 1 - back]}T00:00:00Z`)),
      turnover: round(all.reduce((sum, item) => sum + item.bars[end - back][5], 0) / 1e9, 1), // TZS billions
      move: round((level[end - back] / level[end - back - 1] - 1) * 100),
    })),
    averageYield: round(mean(payers.map((item) => item.yieldPct))),
    payers: payers.length,
    sectors: [...new Set(feed.shares.map((share) => share.sector))].map((name) => {
      const members = all.filter((item) => item.share.sector === name);
      const roe = members.flatMap((item) => item.share.company ? [item.share.company.roePct] : []);
      return {
        name, count: members.length,
        ret: round(mean(members.map((item) => item.last / close(item.bars[end - 30]) - 1)) * 100, 1),
        roe: roe.length ? round(mean(roe), 1) : null,
        yieldPct: round(mean(members.map((item) => item.yieldPct)), 1),
      };
    }),
    bonds: feed.curve.filter(([tenor]) => tenor >= 5 && tenor !== 7).map(([tenor, yieldPct]) => ({
      tenor, ytm: yieldPct,
      // The newest bond of that tenor is the one quoted.
      coupon: feed.bonds.filter((bond) => bond.kind === "treasury" && bond.tenor === tenor).sort((a, b) => b.issued.localeCompare(a.issued))[0]?.coupon ?? null,
    })),
  };
}

