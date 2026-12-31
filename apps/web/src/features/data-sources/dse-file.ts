/**
 * Checks a price file against the rules TEI's importer applies, before anything is uploaded.
 * apps/api/tests/test_dse_file_check_contract.py runs the shared cases through the importer
 * itself, so the two cannot drift apart.
 */
import { parseCsv } from "@/components/spreadsheet-import";
import cases from "./dse-file-cases.json";

export type FileKind = "equity_daily_bar" | "index_daily_level";
export const COLUMNS: Record<FileKind, readonly string[]> = cases.columns;

export interface FileCheck {
  rows: number;
  good: number;
  repeated: number;
  missing: string[];
  extra: string[];
  problems: { row: number; problem: string }[];
  from?: string;
  to?: string;
  codes: number;
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const amount = (text: string) => (NUMBER.test(text) ? Number(text) : NaN);

function realDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function problemIn(kind: FileKind, row: Record<string, string>): string | null {
  if (!realDate(row.trade_date)) return `trade_date “${row.trade_date}” is not a date written as YYYY-MM-DD`;
  const code = kind === "equity_daily_bar" ? "instrument_code" : "index_code";
  if (kind === "equity_daily_bar" && !row[code]) return `${code} is empty`;
  if (row[code].length > 32) return `${code} is longer than 32 characters`;
  const numbers = kind === "equity_daily_bar"
    ? ["open_price", "high_price", "low_price", "close_price", "volume", "turnover"]
    : ["close_level"];
  for (const name of numbers) {
    if (!(amount(row[name]) >= 0)) return `${name} “${row[name]}” is not a plain number of zero or more, without commas`;
  }
  if (kind === "equity_daily_bar") {
    const [open, high, low, close] = numbers.map((name) => amount(row[name]));
    if (high < Math.max(open, close, low)) return "high_price is below another price of the day";
    if (low > Math.min(open, close, high)) return "low_price is above another price of the day";
    if (!/^\+?\d+$/.test(row.deal_count)) return `deal_count “${row.deal_count}” is not a whole number`;
  }
  if (!/^[A-Za-z]{3}$/.test(row.currency_code)) return `currency_code “${row.currency_code}” is not three letters, such as TZS`;
  if (!row.source_record_reference) return "source_record_reference is empty";
  if (row.source_record_reference.length > 300) return "source_record_reference is longer than 300 characters";
  return null;
}

export function checkFile(kind: FileKind, text: string): FileCheck {
  const [header = [], ...lines] = parseCsv(text.replace(/^\uFEFF/, ""));
  const result: FileCheck = {
    rows: lines.length, good: 0, repeated: 0, problems: [], codes: 0,
    missing: COLUMNS[kind].filter((name) => !header.includes(name)),
    extra: header.filter((name) => !COLUMNS[kind].includes(name)),
  };
  if (result.missing.length) return result;
  const seen = new Set<string>(), codes = new Set<string>(), dates: string[] = [];
  lines.forEach((cells, index) => {
    const row = Object.fromEntries(header.map((name, column) => [name, (cells[column] ?? "").trim()]));
    const problem = problemIn(kind, row);
    if (problem) { result.problems.push({ row: index + 2, problem }); return; }
    const code = kind === "equity_daily_bar" ? row.instrument_code : row.index_code || "MARKET";
    const key = `${code}|${row.trade_date}`;
    if (seen.has(key)) { result.repeated += 1; return; }
    seen.add(key); codes.add(code); dates.push(row.trade_date);
    result.good += 1;
  });
  dates.sort();
  return { ...result, codes: codes.size, from: dates[0], to: dates.at(-1) };
}
