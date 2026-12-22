export interface MarketSource {
  source_code: string;
  display_name: string;
  rights_status?: string;
  permitted_uses?: string[];
  [key: string]: unknown;
}
export interface MarketCoverage {
  source_code?: string;
  series_type?: string;
  series_code?: string;
  first_trade_date?: string;
  last_trade_date?: string;
  observation_count?: number;
  [key: string]: unknown;
}
export interface MarketBar {
  trade_date: string;
  currency_code?: string;
  source_code?: string;
  source_record_reference?: string;
  captured_at?: string;
  open_price?: string | number | null;
  high_price?: string | number | null;
  low_price?: string | number | null;
  close_price?: string | number | null;
  volume?: string | number | null;
  turnover?: string | number | null;
  [key: string]: unknown;
}
export interface MarketAccess { roles: string[]; can_read_market_data: boolean; can_manage_market_data: boolean }
export interface MarketUser { id: string; email?: string | null }
export type MarketSeriesType =
  | "equity_daily_bar"
  | "index_daily_level"
  | "equity_market_cap"
  | "market_daily_summary";
export interface MarketImportResult {
  batch: {
    id: string;
    filename: string;
    content_sha256: string;
    accepted_count: number;
    quarantined_count: number;
    duplicate_count: number;
    status: string;
  };
  accepted: unknown[];
  quarantined: Array<{
    row_number: number;
    raw_record: Record<string, string>;
    errors: string[];
  }>;
  duplicates: number;
}
export interface MarketQuote {
  instrument_code: string;
  quoted_at?: string;
  trade_date?: string;
  open_price?: string | number | null;
  high_price?: string | number | null;
  low_price?: string | number | null;
  close_price?: string | number | null;
  previous_close?: string | number | null;
  last_price?: string | number | null;
  percentage_change?: string | number | null;
  volume?: string | number | null;
  turnover?: string | number | null;
  deal_count?: number | null;
  currency_code?: string;
  source_code?: string;
  source_record_reference?: string;
  captured_at?: string;
  data_kind?: "delayed" | "latest_available" | "real_time";
}
export interface MarketOverview {
  summary: Record<string, unknown> | null;
  indices: Array<Record<string, unknown>>;
  breadth: Array<Record<string, unknown>>;
}
export interface IngestionRun {
  id: string;
  source_code: string;
  mode: string;
  status: string;
  started_at: string;
  completed_at?: string | null;
  instrument_code?: string | null;
  accepted_count: number;
  duplicate_count: number;
  conflict_count: number;
  failure_reason?: string | null;
  [key: string]: unknown;
}
async function errorMessage(response: Response) {
  const status = response.status;
  if (status === 401) return "Your TEI session has expired. Sign in again to continue.";
  if (status === 403) return "Your account does not have permission to access this market-data feature.";
  if (status === 404) return "The requested market-data service or record is unavailable.";
  if (status === 409) return "This import conflicts with an existing recorded batch.";
  if (status === 422) return "The request could not be processed. Check the selected instrument, dates and file.";
  if (status === 429) return "The market-data service is receiving too many requests. Please wait and try again.";
  if (status >= 500) return `The market-data service is temporarily unavailable (HTTP ${status}). Your request was not completed. Please try again later.`;
  return `The market-data request could not be completed (HTTP ${status}).`;
}
async function marketGet<T>(path: string): Promise<T> {
  const response = await fetch(`/api/market-data${path}`, {
    cache: "no-store",
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.json() as Promise<T>;
}
async function marketPost<T>(path: string, body: BodyInit, contentType: string): Promise<T> {
  const response = await fetch(`/api/market-data${path}`, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body,
    cache: "no-store",
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return response.json() as Promise<T>;
}
export const marketApi = {
  access: () => marketGet<MarketAccess>("/access"),
  sources: () => marketGet<{ sources: MarketSource[] }>("/sources"),
  coverage: () => marketGet<{ coverage: MarketCoverage[]; analytics_rule: string }>("/coverage"),
  overview: () => marketGet<MarketOverview>("/overview"),
  quotes: () => marketGet<{ quotes: MarketQuote[]; count: number; data_kind_rule: string }>("/quotes"),
  indexLevels: (index: string, start: string, end: string) =>
    marketGet<{ records: MarketBar[]; count: number }>(
      `/index-daily-levels?index_code=${encodeURIComponent(index)}&start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}&limit=500`,
    ),
  ingestionStatus: () =>
    marketGet<{ runs: IngestionRun[] }>("/ingestion/status"),
  bars: (instrument: string, start: string, end: string) =>
    marketGet<{ records: MarketBar[]; count: number; rights_filter: string }>(
      `/equity-daily-bars?instrument_code=${encodeURIComponent(instrument)}&start_date=${encodeURIComponent(start)}&end_date=${encodeURIComponent(end)}&limit=500`,
    ),
  importCsv: (sourceCode: string, seriesType: MarketSeriesType, file: File) =>
    marketPost<MarketImportResult>(
      `/imports/csv?source_code=${encodeURIComponent(sourceCode)}&series_type=${encodeURIComponent(seriesType)}&filename=${encodeURIComponent(file.name)}`,
      file,
      "text/csv",
    ),
};
