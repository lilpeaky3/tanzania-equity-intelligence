/**
 * The one switch for generated sample market data.
 *
 * Set NEXT_PUBLIC_TEI_SAMPLE_DATA=off and redeploy to remove it. Pages that exist only to
 * show samples redirect to Data sources, samples disappear from every other page, and the
 * calculators, reports, portfolios and permitted market data carry on. Remove the setting
 * to bring the samples back. src/config/sample-data.test.ts stops new code from skipping it.
 */
export const SAMPLE_DATA = process.env.NEXT_PUBLIC_TEI_SAMPLE_DATA !== "off";

export const SAMPLE_SOURCE = "TEI_SYNTHETIC_DEMO";

/** Pages that would be empty without sample prices. */
export const SAMPLE_PAGES: readonly string[] = [
  "/investor-tools",
  "/market-data-sandbox",
  "/portfolio-analytics",
  "/portfolio-risk",
  "/user-test",
];

/** Files behind the sample home dashboard. */
export const SAMPLE_FILES: readonly string[] = ["/dashboard-v65-5.html", "/tei-demo-data.js"];

export const pageIsOn = (href: string) => SAMPLE_DATA || !SAMPLE_PAGES.includes(href.split("?")[0]);

/** Drops sample rows that the market database may still return. */
export const withoutSamples = <T extends { source_code?: unknown }>(rows: T[]): T[] =>
  SAMPLE_DATA ? rows : rows.filter((row) => row.source_code !== SAMPLE_SOURCE);
