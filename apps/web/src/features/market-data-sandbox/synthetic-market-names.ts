import { SANDBOX_TICKERS } from "./synthetic-market-constants";

/**
 * Display names and sectors for the sample instruments. The first 28 are names of
 * DSE issuers, shown so examples are recognisable; their figures are generated.
 * The last 12 are invented companies and must always be shown as samples.
 */
const PROFILES: readonly (readonly [string, string])[] = [
  ["NMB Bank", "Banking"], ["CRDB Bank", "Banking"], ["Tanzania Breweries", "Consumer"], ["Vodacom Tanzania", "Telecom"],
  ["Dar es Salaam Stock Exchange", "Financial services"], ["DCB Commercial Bank", "Banking"], ["East African Breweries", "Consumer"], ["Jubilee Holdings", "Financial services"],
  ["Kenya Airways", "Services"], ["KCB Group", "Banking"], ["Maendeleo Bank", "Banking"], ["National Investments Company", "Financial services"],
  ["Nation Media Group", "Services"], ["Precision Air", "Services"], ["Swissport Tanzania", "Services"], ["Tanga Cement", "Industrial"],
  ["TOL Gases", "Industrial"], ["Tatepa", "Consumer"], ["Swala Oil and Gas", "Energy"], ["Uchumi Supermarkets", "Consumer"],
  ["Mkombozi Commercial Bank", "Banking"], ["Mwalimu Commercial Bank", "Banking"], ["Yetu Microfinance", "Banking"], ["Mucoba Bank", "Banking"],
  ["Afriprise Investment", "Financial services"], ["Jatu", "Consumer"], ["Tanzania Cigarette", "Consumer"], ["Twiga Cement", "Industrial"],
  ["Tausi Bank", "Banking"], ["Pembezoni Bank", "Banking"], ["Zumaridi Savings Bank", "Banking"], ["Ndizi Beverages", "Consumer"],
  ["Viungo Foods", "Consumer"], ["Kokoto Cement", "Industrial"], ["Nondo Steel", "Industrial"], ["Mninga Timber", "Industrial"],
  ["Mawimbi Telecom", "Telecom"], ["Upepo Power", "Energy"], ["Mwavuli Insurance", "Financial services"], ["Safiri Logistics", "Services"],
];

const FIRST_INVENTED = 28;

export interface SampleProfile { ticker: string; name: string; sector: string; invented: boolean; short: string }

export const SAMPLE_PROFILES: readonly SampleProfile[] = SANDBOX_TICKERS.map((ticker, index) => {
  const [name, sector] = PROFILES[index];
  const invented = index >= FIRST_INVENTED;
  return { ticker, name, sector, invented, short: invented ? name.split(" ")[0] : ticker.replace(/-SIM$/, "") };
});

const BY_TICKER = new Map(SAMPLE_PROFILES.map((profile) => [profile.ticker, profile]));

export function sampleProfile(ticker: string): SampleProfile {
  return BY_TICKER.get(ticker) ?? { ticker, name: ticker, sector: "Unknown", invented: true, short: ticker };
}

/** For example "NMB Bank (NMB-SIM)", or "Mninga Timber (TEI-SIM-36, invented)". */
export function sampleLabel(ticker: string): string {
  const { name, invented } = sampleProfile(ticker);
  return `${name} (${ticker}${invented ? ", invented" : ""})`;
}
