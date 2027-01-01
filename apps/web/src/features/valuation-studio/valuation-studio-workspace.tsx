"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Calculator, History, Scale, ShieldCheck } from "lucide-react";
import { TEILineChart } from "@/components/tei-line-chart";
import { postCalculation, postReproducibleDdm, type CalculationEnvelope, type CalculationPath, type ReproducibleDdmRequest } from "@/lib/calculation-api";
import { EquityValuationWorkspace } from "@/features/equity-valuation/equity-valuation-workspace";
import { ddmRecommendationHandoff, saveRecommendationHandoff, type RecommendationHandoff } from "@/features/recommendations/recommendation-handoff";
import {
  indexedChartTimeLabel,
  irrCashFlowChartData,
  sensitivityChartData,
} from "@/features/valuation-studio/valuation-chart-data";
import type { Time } from "lightweight-charts";
import "./valuation-studio.css";

type Method = "overview" | "dcf" | "ddm" | "relative" | "asset-based" | "irr" | "history" | "sensitivity";

type LastRecord = {
  calculationKey: string;
  methodVersion: string;
  engineVersion: string;
  input: Record<string, unknown>;
  assumptions: Record<string, unknown>;
  result: Record<string, unknown>;
  sourceReferences: unknown[];
  metadata: Record<string, unknown>;
};
type ResearchProjectOption = { id: string; title: string };
type InputField = {
  name: string;
  label: string;
  guidance: string;
  type?: "text" | "number" | "date" | "select" | "textarea";
  inputMode?: "decimal" | "text";
  placeholder?: string;
  required?: boolean;
  pattern?: string;
  options?: Array<{ value: string; label: string }>;
  step?: string;
};

const SAMPLE_SOURCE_NOTE =
  "Illustrative sample inputs only — fictional values, not issuer or DSE data. Replace with verified sources.";

const SAMPLE_VALUES: Record<Exclude<Method, "overview" | "history">, Record<string, string>> = {
  dcf: {},
  ddm: {
    issuer_code: "SAMPLE_CO",
    security_code: "SAMPLE",
    currency: "TZS",
    valuation_date: "2025-12-31",
    model: "gordon",
    dividend: "125",
    dividends: "100,110,120",
    ke: "0.14",
    growth: "0.04",
    sources: SAMPLE_SOURCE_NOTE,
  },
  relative: {
    issuer_code: "SAMPLE_CO",
    security_code: "SAMPLE",
    currency: "TZS",
    valuation_date: "2025-12-31",
    share_price: "5000",
    shares: "100000000",
    net_debt: "25000000000",
    revenue: "120000000000",
    ebitda: "18000000000",
    net_income: "8000000000",
    book_equity: "75000000000",
    peer_multiples: "8,9,10",
    multiple_type: "price_earnings",
    sources: SAMPLE_SOURCE_NOTE,
  },
  "asset-based": {
    issuer_code: "SAMPLE_CO",
    security_code: "SAMPLE",
    currency: "TZS",
    valuation_date: "2025-12-31",
    assets: "150000000000",
    liabilities: "60000000000",
    preferred: "0",
    nci: "2000000000",
    shares: "100000000",
    sources: SAMPLE_SOURCE_NOTE,
  },
  irr: {
    issuer_code: "SAMPLE_CO",
    security_code: "SAMPLE",
    currency: "TZS",
    initial: "1000000",
    flows: "100000,120000,150000",
    dividends: "50000,50000,50000",
    proceeds: "1200000",
    years: "3",
    valuation_date: "2025-12-31",
    discount: "0.12",
    sources: SAMPLE_SOURCE_NOTE,
  },
  sensitivity: {
    issuer_code: "SAMPLE_CO",
    security_code: "SAMPLE",
    currency: "TZS",
    valuation_date: "2025-12-31",
    analysis: "sensitivity",
    model: "ddm",
    dividend: "100",
    dividend_forecast: "100,110,120",
    fcf: "12000000000,13500000000,15000000000",
    cost_values: "0.12,0.14,0.16",
    growth_values: "0.02,0.03,0.04",
    net_debt: "2500000000",
    shares: "100000000",
    other_claims: "0",
    non_operating_assets: "500000000",
    sources: SAMPLE_SOURCE_NOTE,
  },
};

const FIELD_GUIDANCE: Record<string, string> = {
  issuer_code: "Use a short identifier to group this valuation with issuer research.",
  security_code: "Optional identifier for the specific share class or instrument.",
  currency: "Use the same currency for every monetary input in this calculation.",
  valuation_date: "Date the assumptions and financial information apply to.",
  sources: "Record where your figures came from. Sample text is not evidence.",
  dividend: "Next expected dividend per share (D₁), not the last dividend paid.",
  dividends: "Enter forecast dividends or receipts in period order, separated by commas.",
  ke: "Shareholders’ required return as a decimal; 0.14 means 14%.",
  growth: "Dividend growth as a decimal; for Gordon growth it must be below Ke.",
  share_price: "Observed share price from a verified source on the valuation date.",
  shares: "Diluted shares outstanding; use a consistent unit and reporting date.",
  net_debt: "Debt less cash. A negative value represents net cash.",
  revenue: "Revenue for the selected reporting period.",
  ebitda: "Earnings before interest, tax, depreciation and amortisation.",
  net_income: "Profit attributable to ordinary shareholders.",
  book_equity: "Equity attributable to ordinary shareholders.",
  peer_multiples: "Comparable-company multiples in the selected basis, comma-separated.",
  multiple_type: "Choose the financial measure used to derive an implied share value.",
  assets: "Total assets from the relevant financial statements.",
  liabilities: "Total liabilities from the same statement date and scope.",
  preferred: "Preferred claims deducted from ordinary equity; use zero only if verified.",
  nci: "Non-controlling interest deducted from total equity value.",
  initial: "Amount invested at the start; enter a positive amount.",
  flows: "Other expected cash receipts by year, comma-separated; enter zero if none.",
  proceeds: "Expected proceeds when the investment is sold, excluding dividends.",
  years: "How many years the investment is expected to be held.",
  discount: "Rate for NPV as a decimal; 0.12 means 12%.",
  cost_values: "Enter discount rates or cost of equity values as decimals, separated by commas.",
  growth_values: "Enter growth assumptions as decimals. Keep each below its matching cost rate.",
  fcf: "End-year free cash flow forecasts, in order and separated by commas.",
  dividend_forecast: "Explicit annual dividend forecasts for multi-stage DDM.",
  other_claims: "Other senior claims deducted when bridging enterprise to equity value.",
  non_operating_assets: "Non-operating assets added to equity value.",
};

function ValuationInputTable({ fields }: { fields: InputField[] }) {
  return (
    <div className="valuation-input-table-scroll">
      <table className="valuation-input-table">
        <caption>Enter valuation assumptions and review the guidance for each field.</caption>
        <thead><tr><th scope="col">No.</th><th scope="col">Input</th><th scope="col">Your value</th><th scope="col">Guidance</th></tr></thead>
        <tbody>
          {fields.map((field, index) => {
            const id = `valuation-input-${field.name}`;
            const guidance = field.guidance || FIELD_GUIDANCE[field.name] || "Use a reviewed figure and keep its source on record.";
            const shared = {
              id,
              name: field.name,
              required: field.required,
              "aria-describedby": `${id}-guidance`,
            };
            return (
              <tr key={field.name}>
                <th scope="row">{index + 1}</th>
                <td><label htmlFor={id}>{field.label}</label></td>
                <td>
                  {field.type === "select" ? (
                    <select {...shared}>
                      {field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  ) : field.type === "textarea" ? (
                    <textarea {...shared} placeholder={field.placeholder} rows={2} />
                  ) : (
                    <input
                      {...shared}
                      type={field.type ?? "number"}
                      inputMode={field.inputMode ?? (field.type === "number" ? "decimal" : undefined)}
                      placeholder={field.placeholder}
                      step={field.step ?? (field.type === undefined || field.type === "number" ? "any" : undefined)}
                      pattern={field.pattern}
                    />
                  )}
                </td>
                <td id={`${id}-guidance`}>{guidance}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function fillSampleData(form: HTMLFormElement | null, values: Record<string, string>) {
  if (!form) return;
  for (const [name, value] of Object.entries(values)) {
    const field = form.elements.namedItem(name);
    if (
      field instanceof HTMLInputElement ||
      field instanceof HTMLSelectElement ||
      field instanceof HTMLTextAreaElement
    ) {
      field.value = value;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatResult(value: unknown): string {
  if (typeof value === "string") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 6 }).format(numeric) : value;
  }
  if (typeof value === "number") return new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 6 }).format(value);
  if (value === null) return "Undefined";
  return JSON.stringify(value);
}

function resultEntries(value: unknown, parent = ""): Array<{ label: string; value: unknown }> {
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      resultEntries(item, `${parent} ${index + 1}`),
    ).slice(0, 40);
  }
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([key, item]) =>
      resultEntries(item, parent ? `${parent} · ${key}` : key),
    ).slice(0, 40);
  }
  return [{ label: parent, value }];
}

function resultStatus(method: Method): { badge: string; tone: string } {
  switch (method) {
    case "ddm":
      return {
        badge: "Model estimate",
        tone: "calculated",
      };
    case "relative":
      return {
        badge: "Comparison output",
        tone: "calculated",
      };
    case "asset-based":
      return {
        badge: "Net-asset estimate",
        tone: "calculated",
      };
    case "irr":
      return {
        badge: "Investment return",
        tone: "caution",
      };
    case "sensitivity":
      return {
        badge: "Scenario analysis",
        tone: "caution",
      };
    default:
      return {
        badge: "Calculated",
        tone: "calculated",
      };
  }
}

function parseNumericList(value: FormDataEntryValue | null, label: string): string[] {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return [];
  const values = raw.split(",");
  if (values.some(item => !item.trim() || !Number.isFinite(Number(item.trim())))) {
    throw new Error(`${label} must contain only comma-separated finite numbers.`);
  }
  return values.map(item => item.trim());
}

function sourceReferencesFrom(data: FormData): string[] {
  return String(data.get("sources") ?? "")
    .split(/\n|,/)
    .map(value => value.trim())
    .filter(Boolean);
}

function recordFromCalculation<TInput extends object>(
  envelope: { calculated_at?: string; methodology_version: string; result: unknown },
  calculationKey: string,
  input: TInput,
  assumptions: Record<string, unknown>,
  sourceReferences: string[],
  metadata: Record<string, unknown>,
): LastRecord {
  if (!envelope.calculated_at || !Number.isFinite(Date.parse(envelope.calculated_at))) {
    throw new Error("The calculation response did not include a valid calculation timestamp.");
  }
  const result = Array.isArray(envelope.result)
    ? { scenarios: envelope.result }
    : isRecord(envelope.result)
      ? envelope.result
      : null;
  if (!result) {
    throw new Error("The calculation response did not include a structured result.");
  }
  if (!isRecord(input)) {
    throw new Error("The valuation inputs must be a structured object.");
  }
  return {
    calculationKey,
    methodVersion: envelope.methodology_version,
    engineVersion: "tei-valuation-studio",
    input,
    assumptions,
    result,
    sourceReferences,
    metadata: { ...metadata, calculated_at: envelope.calculated_at },
  };
}

export function ValuationStudioWorkspace() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const ddmForm = useRef<HTMLFormElement>(null);
  const relativeForm = useRef<HTMLFormElement>(null);
  const assetForm = useRef<HTMLFormElement>(null);
  const irrForm = useRef<HTMLFormElement>(null);
  const sensitivityForm = useRef<HTMLFormElement>(null);
  const requestedMethod = searchParams.get("method");
  const method: Method = requestedMethod && ["dcf", "ddm", "relative", "asset-based", "irr", "history", "sensitivity"].includes(requestedMethod)
    ? requestedMethod as Method
    : "overview";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [resultCurrency, setResultCurrency] = useState("");
  const [sensitivityRowIndex, setSensitivityRowIndex] = useState(0);
  const [lastRecord, setLastRecord] = useState<LastRecord | null>(null);
  const [projectId, setProjectId] = useState("");
  const [history, setHistory] = useState<Array<Record<string, unknown>>>([]);
  const [projects, setProjects] = useState<ResearchProjectOption[]>([]);
  const [historyIssuer, setHistoryIssuer] = useState("");
  const [pendingHandoff, setPendingHandoff] = useState<RecommendationHandoff | null>(null);
  const [sampleLoaded, setSampleLoaded] = useState<Method | null>(null);
  const sampleActionsReady = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const irrTimelineChart = useMemo(
    () => isRecord(result) ? irrCashFlowChartData(result.cash_flow_timeline) : [],
    [result],
  );
  const sensitivityGrid = useMemo(() => sensitivityChartData(result), [result]);
  const chartValueFormatter = useMemo(
    () => (value: number) => `${resultCurrency} ${new Intl.NumberFormat("en-TZ", { maximumFractionDigits: 2 }).format(value)}`,
    [resultCurrency],
  );
  const sensitivityTimeFormatter = useMemo(
    () => (time: Time) => indexedChartTimeLabel(
      time,
      sensitivityGrid?.rateLabels ?? [],
      sensitivityGrid?.rateAxisLabel ?? "Rate",
    ),
    [sensitivityGrid],
  );

  useEffect(() => {
    if (method !== "history") return;
    let active = true;
    fetch("/api/research-projects", { cache: "no-store" })
      .then(async response => {
        const payload = await response.json() as { projects?: Array<{ id: string; title: string }>; detail?: string };
        if (!response.ok) throw new Error(payload.detail || "Could not load research projects.");
        return payload.projects ?? [];
      })
      .then(available => {
        if (!active) return;
        setProjects(available);
        setProjectId(current => current || available[0]?.id || "");
      })
      .catch(cause => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load research projects.");
      });
    return () => { active = false; };
  }, [method]);

  function remember(record: LastRecord) {
    setLastRecord(record);
  }

  function selectMethod(next: Method) {
    router.replace(next === "overview" ? "/valuation-studio" : `/valuation-studio?method=${next}`, { scroll: false });
    if (next !== "ddm") setPendingHandoff(null);
    setSampleLoaded(null);
  }

  function loadStudioSample(next: Exclude<Method, "overview" | "history" | "dcf">) {
    const formByMethod = {
      ddm: ddmForm.current,
      relative: relativeForm.current,
      "asset-based": assetForm.current,
      irr: irrForm.current,
      sensitivity: sensitivityForm.current,
    };
    fillSampleData(formByMethod[next], SAMPLE_VALUES[next]);
    setError("");
    setResult(null);
    setResultCurrency("");
    setPendingHandoff(null);
    setSampleLoaded(next);
  }

  async function run<TRequest extends object, TResult>(
    path: CalculationPath,
    input: TRequest,
    displayCurrency = "",
  ) {
    setBusy(true);
    setError("");
    setResult(null);
    setResultCurrency(displayCurrency);
    setPendingHandoff(null);
    try {
      const envelope: CalculationEnvelope<TResult> = await postCalculation(path, input);
      setResult(envelope.result);
      return envelope;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The valuation could not be completed.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function loadHistory(event?: FormEvent) {
    event?.preventDefault();
    if (!projectId.trim()) {
      setError("Select a research project to load valuation history.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/research-calculation-runs?projectId=${encodeURIComponent(projectId.trim())}`, { cache: "no-store" });
      const payload = await response.json() as { runs?: Array<Record<string, unknown>>; detail?: string };
      if (!response.ok) throw new Error(payload.detail || "Could not load valuation history.");
      setHistory(payload.runs ?? []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load valuation history.");
    } finally {
      setBusy(false);
    }
  }

  async function saveRecord() {
    if (!lastRecord) {
      setError("Calculate a valuation before saving it.");
      return;
    }
    if (!projectId.trim()) {
      setError("Select a research project before saving.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/research-calculation-runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: projectId.trim(), ...lastRecord }),
      });
      const payload = await response.json() as { detail?: string };
      if (!response.ok) throw new Error(payload.detail || "Could not save the valuation.");
      await loadHistory();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the valuation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDDM(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const model = String(data.get("model"));
    const issuerCode = String(data.get("issuer_code") || "").trim().toUpperCase();
    const securityCode = String(data.get("security_code") || "").trim().toUpperCase();
    const currencyCode = String(data.get("currency") || "");
    const valuationDate = String(data.get("valuation_date") || "");
    const sourceReferences = sourceReferencesFrom(data);
    if (!/^[A-Z0-9._-]{1,32}$/.test(issuerCode)) {
      setError("Enter a valid issuer code before calculating this valuation.");
      return;
    }
    if (securityCode && !/^[A-Z0-9._-]{1,32}$/.test(securityCode)) {
      setError("Security code must contain only letters, numbers, dots, underscores or hyphens.");
      return;
    }
    if (!sourceReferences.length) {
      setError("Add at least one source reference for the dividend and assumption inputs.");
      return;
    }

    try {
      setBusy(true);
      setError("");
      setResult(null);
      setPendingHandoff(null);
      let valuationInput: ReproducibleDdmRequest;
      if (model === "gordon") {
        const dividend = String(data.get("dividend") || "").trim();
        if (!dividend) throw new Error("Enter the next dividend per share.");
        valuationInput = {
          model: "gordon_growth",
          next_dividend_per_share: dividend,
          cost_of_equity: String(data.get("ke")),
          perpetual_growth_rate: String(data.get("growth")),
          valuation_date: valuationDate,
          currency_code: currencyCode,
          source_references: sourceReferences,
          issuer_code: issuerCode,
          ...(securityCode ? { security_code: securityCode } : {}),
        };
      } else {
        const dividends = parseNumericList(data.get("dividends"), "Forecast dividends");
        if (!dividends.length) throw new Error("Enter at least one explicit forecast dividend.");
        valuationInput = {
          model: "multistage",
          forecast_dividends_per_share: dividends,
          cost_of_equity: String(data.get("ke")),
          terminal_growth_rate: String(data.get("growth")),
          valuation_date: valuationDate,
          currency_code: currencyCode,
          source_references: sourceReferences,
          issuer_code: issuerCode,
          ...(securityCode ? { security_code: securityCode } : {}),
        };
      }
      const envelope = await postReproducibleDdm<{ value_per_share: string }>(valuationInput);
      setResult(envelope.result);
      setPendingHandoff(ddmRecommendationHandoff(envelope, issuerCode, securityCode || undefined));
      remember(recordFromCalculation(
        envelope,
        model === "gordon" ? "ddm-gordon-growth" : "ddm-multistage",
        valuationInput,
        { valuation_model: model, valuation_date: valuationDate },
        sourceReferences,
        {
          issuer_code: issuerCode,
          security_code: securityCode || null,
          currency_code: currencyCode,
          valuation_date: valuationDate,
          provenance: envelope.provenance,
        },
      ));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The DDM valuation could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRelative(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const issuerCode = String(data.get("issuer_code") || "").trim().toUpperCase();
    const securityCode = String(data.get("security_code") || "").trim().toUpperCase();
    const currencyCode = String(data.get("currency") || "");
    const valuationDate = String(data.get("valuation_date") || "");
    const sourceReferences = sourceReferencesFrom(data);
    const input = {
      share_price: String(data.get("share_price")),
      diluted_shares: String(data.get("shares")),
      net_debt: String(data.get("net_debt")),
      revenue: String(data.get("revenue")),
      ebitda: String(data.get("ebitda")),
      net_income: String(data.get("net_income")),
      book_equity: String(data.get("book_equity")),
    };
    if (!/^[A-Z0-9._-]{1,32}$/.test(issuerCode) || !valuationDate || !sourceReferences.length) {
      setError("Enter an issuer code, valuation date and source references before calculating.");
      return;
    }
    try {
      setBusy(true);
      setError("");
      setResult(null);
      const multiples = await postCalculation("equity/trading-multiples", input);
      const results: Record<string, unknown> = { trading_multiples: multiples.result };
      let completedAt = multiples.calculated_at;
      const peerMultiples = parseNumericList(data.get("peer_multiples"), "Peer multiples");
      if (peerMultiples.length) {
        const peers = await postCalculation("equity/peer-multiple", {
          peer_multiples: peerMultiples,
        });
        results.peer_multiple_summary = peers.result;
        const multipleType = String(data.get("multiple_type"));
        const metricByMultiple: Record<string, string> = {
          price_earnings: input.net_income,
          price_book: input.book_equity,
          price_sales: input.revenue,
        };
        const metric = metricByMultiple[multipleType];
        if (!metric) throw new Error("Choose P/E, P/B or P/S before calculating implied share value.");
        const implied = await postCalculation("equity/implied-share-price", {
          selected_multiple: (peers.result as { median: string }).median,
          target_financial_metric: metric,
          diluted_shares: input.diluted_shares,
        });
        results.implied_share_price = implied.result;
        completedAt = implied.calculated_at ?? peers.calculated_at ?? completedAt;
      }
      setResult(results);
      const savedInput = {
        ...input,
        issuer_code: issuerCode,
        security_code: securityCode || null,
        valuation_date: valuationDate,
        currency_code: currencyCode,
        source_references: sourceReferences,
        peer_multiples: peerMultiples,
        multiple_type: String(data.get("multiple_type")),
      };
      remember(recordFromCalculation(
        { methodology_version: multiples.methodology_version, calculated_at: completedAt, result: results },
        "relative-trading-multiples",
        savedInput,
        { valuation_model: "trading_multiples" },
        sourceReferences,
        {
          issuer_code: issuerCode,
          security_code: securityCode || null,
          currency_code: currencyCode,
          valuation_date: valuationDate,
        },
      ));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The relative valuation could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAsset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const issuerCode = String(data.get("issuer_code") || "").trim().toUpperCase();
    const securityCode = String(data.get("security_code") || "").trim().toUpperCase();
    const currencyCode = String(data.get("currency") || "");
    const valuationDate = String(data.get("valuation_date") || "");
    const sourceReferences = sourceReferencesFrom(data);
    const input = {
      total_assets: String(data.get("assets")),
      total_liabilities: String(data.get("liabilities")),
      preferred_claims: String(data.get("preferred")),
      non_controlling_interest: String(data.get("nci")),
      diluted_shares: String(data.get("shares")),
    };
    if (!/^[A-Z0-9._-]{1,32}$/.test(issuerCode) || !valuationDate || !sourceReferences.length) {
      setError("Enter an issuer code, valuation date and source references before calculating.");
      return;
    }
    const savedInput = {
      ...input,
      issuer_code: issuerCode,
      security_code: securityCode || null,
      valuation_date: valuationDate,
      currency_code: currencyCode,
      source_references: sourceReferences,
    };
    const envelope = await run("equity/asset-based", input);
    if (envelope) remember(recordFromCalculation(
      envelope,
      "asset-based-net-asset-value",
      savedInput,
      { valuation_model: "asset_based", methodology: "total assets less liabilities, preferred claims and non-controlling interest" },
      sourceReferences,
      {
        issuer_code: issuerCode,
        security_code: securityCode || null,
        currency_code: currencyCode,
        valuation_date: valuationDate,
      },
    ));
  }

  async function handleIRR(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const issuerCode = String(data.get("issuer_code") || "").trim().toUpperCase();
    const securityCode = String(data.get("security_code") || "").trim().toUpperCase();
    const currencyCode = String(data.get("currency") || "");
    const initial = Number(data.get("initial"));
    let future: string[];
    let dividends: string[];
    try {
      future = parseNumericList(data.get("flows"), "Future cash flows");
      dividends = parseNumericList(data.get("dividends"), "Dividend payments");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Cash flows must be valid finite amounts.");
      return;
    }
    const proceeds = Number(data.get("proceeds"));
    const years = Number(data.get("years"));
    const valuationDate = String(data.get("valuation_date"));
    const sourceReferences = sourceReferencesFrom(data);
    if (!/^[A-Z0-9._-]{1,32}$/.test(issuerCode) ||
      !Number.isFinite(initial) || initial <= 0 ||
      !Number.isFinite(proceeds) || proceeds < 0 ||
      !Number.isInteger(years) || years < 1 ||
      !sourceReferences.length) {
      setError("Enter a positive initial investment and holding period, and non-negative selling proceeds.");
      return;
    }
    if (future.length > years || dividends.length > years) {
      setError("Enter no more than one cash flow and dividend amount per holding year.");
      return;
    }
    if ([...future, ...dividends, String(proceeds)].some(value => Number(value) < 0)) {
      setError("Future cash flows, dividends and selling proceeds must be non-negative investor receipts.");
      return;
    }
    const base = new Date(`${valuationDate}T00:00:00Z`);
    if (!Number.isFinite(base.getTime())) {
      setError("Enter a valid valuation date.");
      return;
    }
    const cashFlows: Array<{ flow_date: string; amount: string }> = [{ flow_date: valuationDate, amount: String(-initial) }];
    for (let period = 1; period <= years; period += 1) {
      const date = new Date(base);
      date.setUTCFullYear(date.getUTCFullYear() + period);
      const operatingFlow = future[period - 1] ?? 0;
      const dividend = dividends[period - 1] ?? 0;
      let amount = operatingFlow + dividend;
      if (period === years) amount += proceeds;
      cashFlows.push({ flow_date: date.toISOString().slice(0, 10), amount: String(amount) });
    }
    setBusy(true);
    setError("");
    setResult(null);
    setResultCurrency("");
    try {
      const envelope = await postCalculation("portfolio/xirr", { cash_flows: cashFlows });
      const periodicCashFlows = [-initial, ...cashFlows.slice(1).map(item => Number(item.amount))];
      const npv = await postCalculation("capital-budgeting/npv", {
        cash_flows: periodicCashFlows.map(String),
        discount_rate: String(data.get("discount")),
      });
      const combinedResult = {
        annualized_xirr: (envelope.result as { annualized_xirr: string }).annualized_xirr,
        since_inception_return: (envelope.result as { since_inception_return: string }).since_inception_return,
        elapsed_days: (envelope.result as { elapsed_days: number }).elapsed_days,
        npv: npv.result,
        cash_flow_timeline: cashFlows,
        interpretation: "Investment return; not intrinsic value.",
      };
      setResult(combinedResult);
      setResultCurrency(currencyCode);
      remember(recordFromCalculation(
        {
          methodology_version: envelope.methodology_version,
          calculated_at: npv.calculated_at ?? envelope.calculated_at,
          result: combinedResult,
        },
        "valuation-irr-xirr",
        {
          issuer_code: issuerCode,
          security_code: securityCode || null,
          currency_code: currencyCode,
          initial_investment: String(initial),
          future_cash_flows: future,
          dividend_payments: dividends,
          expected_selling_proceeds: String(proceeds),
          holding_period_years: years,
          valuation_date: valuationDate,
          discount_rate: String(data.get("discount")),
          source_references: sourceReferences,
        },
        { model: "xirr", irr_kind: "not_intrinsic_value" },
        sourceReferences,
        {
          issuer_code: issuerCode,
          security_code: securityCode || null,
          currency_code: currencyCode,
          valuation_date: valuationDate,
          calculation_timestamps: {
            xirr: envelope.calculated_at,
            npv: npv.calculated_at,
          },
        },
      ));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "IRR and NPV could not be calculated.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSensitivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const model = String(data.get("model"));
    const analysis = String(data.get("analysis"));
    const issuerCode = String(data.get("issuer_code") || "").trim().toUpperCase();
    const securityCode = String(data.get("security_code") || "").trim().toUpperCase();
    const currencyCode = String(data.get("currency") || "");
    const valuationDate = String(data.get("valuation_date") || "");
    const sourceReferences = sourceReferencesFrom(data);
    if (!["ddm", "multistage-ddm", "dcf"].includes(model) || !["sensitivity", "scenarios"].includes(analysis)) {
      setError("Choose a supported valuation model and analysis type.");
      return;
    }
    let costValues: string[];
    let growthValues: string[];
    try {
      costValues = parseNumericList(data.get("cost_values"), "Cost/rate values");
      growthValues = parseNumericList(data.get("growth_values"), "Growth values");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Enter valid analysis axes.");
      return;
    }
    if (costValues.length < 2 || growthValues.length < 2) {
      setError("Enter at least two values on each sensitivity axis.");
      return;
    }
    if (!/^[A-Z0-9._-]{1,32}$/.test(issuerCode) || !valuationDate || !sourceReferences.length) {
      setError("Enter an issuer code, valuation date and source references before running the analysis.");
      return;
    }
    const metadata = {
      issuer_code: issuerCode,
      security_code: securityCode || null,
      currency_code: currencyCode,
      valuation_date: valuationDate,
      analysis_type: analysis,
    };
    if (model === "ddm" || model === "multistage-ddm") {
      const multistage = model === "multistage-ddm";
      let dividendForecast: string[] = [];
      const dividend = String(data.get("dividend") || "").trim();
      try {
        if (multistage) {
          dividendForecast = parseNumericList(data.get("dividend_forecast"), "Explicit forecast dividends");
        }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Enter valid forecast dividends.");
        return;
      }
      if (multistage ? !dividendForecast.length : !dividend) {
        setError(multistage ? "Enter explicit forecast dividends for multi-stage DDM analysis." : "Enter the next dividend per share for DDM analysis.");
        return;
      }
      if (analysis === "scenarios") {
        if (costValues.length !== growthValues.length) {
          setError("Scenario cost-of-equity and growth values must have the same number of entries.");
          return;
        }
        const scenarios = costValues.map((cost, index) => ({
            name: `Scenario ${index + 1}`,
            ...(multistage
              ? { forecast_dividends_per_share: dividendForecast }
              : { next_dividend_per_share: dividend }),
            cost_of_equity: cost,
            ...(multistage
              ? { terminal_growth_rate: growthValues[index] }
              : { perpetual_growth_rate: growthValues[index] }),
          }));
        const path = multistage ? "ddm/multistage/scenarios" : "ddm/gordon-growth/scenarios";
        const envelope = await run(path, { scenarios }, currencyCode);
        if (envelope) remember(recordFromCalculation(
          envelope,
          multistage ? "ddm-multistage-scenarios" : "ddm-gordon-growth-scenarios",
          {
            ...metadata,
            ...(multistage
              ? { forecast_dividends_per_share: dividendForecast }
              : { next_dividend_per_share: dividend }),
            scenarios,
            source_references: sourceReferences,
          },
          { analysis_type: "scenarios", model: multistage ? "multistage" : "gordon_growth" },
          sourceReferences,
          metadata,
        ));
      } else {
        const input = {
          ...(multistage
            ? { forecast_dividends_per_share: dividendForecast }
            : { next_dividend_per_share: dividend }),
          cost_of_equity_values: costValues,
          growth_rates: growthValues,
        };
        const path = multistage ? "ddm/multistage/sensitivity" : "ddm/gordon-growth/sensitivity";
        const envelope = await run(path, input, currencyCode);
        if (envelope) remember(recordFromCalculation(
          envelope,
          multistage ? "ddm-multistage-sensitivity" : "ddm-gordon-growth-sensitivity",
          { ...metadata, ...input, source_references: sourceReferences },
          { analysis_type: "sensitivity", model: multistage ? "multistage" : "gordon_growth" },
          sourceReferences,
          metadata,
        ));
      }
    } else {
      let forecast: string[];
      try {
        forecast = parseNumericList(data.get("fcf"), "Forecast free cash flows");
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "Enter valid DCF cash flows.");
        return;
      }
      if (!forecast.length) {
        setError("Enter explicit forecast free cash flows.");
        return;
      }
      const dcfInputs = {
        net_debt: String(data.get("net_debt") ?? "").trim(),
        diluted_shares: String(data.get("shares") ?? "").trim(),
        other_claims: String(data.get("other_claims") ?? "").trim(),
        non_operating_assets: String(data.get("non_operating_assets") ?? "").trim(),
      };
      if (Object.values(dcfInputs).some(value => !value || !Number.isFinite(Number(value)))) {
        setError("Enter net debt, diluted shares, other claims and non-operating assets for DCF analysis. Use 0 only when verified or explicitly assumed.");
        return;
      }
      if (analysis === "scenarios") {
        if (costValues.length !== growthValues.length) {
          setError("Scenario WACC and growth values must have the same number of entries.");
          return;
        }
        const scenarios = costValues.map((wacc, index) => ({
            name: `Scenario ${index + 1}`,
            forecast_free_cash_flows: forecast,
            wacc,
            terminal_growth_rate: growthValues[index],
            ...dcfInputs,
          }));
        const envelope = await run("dcf/scenarios", {
          scenarios,
        }, currencyCode);
        if (envelope) remember(recordFromCalculation(
          envelope,
          "dcf-scenarios",
          { ...metadata, scenarios, source_references: sourceReferences },
          { analysis_type: "scenarios", model: "fcff_dcf" },
          sourceReferences,
          metadata,
        ));
      } else {
        const input = {
          forecast_free_cash_flows: forecast,
          wacc_values: costValues,
          terminal_growth_rates: growthValues,
          ...dcfInputs,
        };
        const envelope = await run("dcf/sensitivity", input, currencyCode);
        if (envelope) remember(recordFromCalculation(
          envelope,
          "dcf-sensitivity",
          { ...metadata, ...input, source_references: sourceReferences },
          { analysis_type: "sensitivity", model: "fcff_dcf" },
          sourceReferences,
          metadata,
        ));
      }
    }
  }

  function handoffToRecommendation(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (!pendingHandoff) {
      event.preventDefault();
      setError("Calculate a DDM valuation before opening the recommendation handoff.");
      return;
    }
    try {
      saveRecommendationHandoff(pendingHandoff);
    } catch {
      event.preventDefault();
      setError("Could not pass the DDM output to this browser session. Check browser storage permissions and try again.");
    }
  }

  const methods = useMemo(() => [
    ["overview", "Studio"],
    ["dcf", "DCF"],
    ["ddm", "DDM"],
    ["relative", "Relative"],
    ["asset-based", "Asset-Based"],
    ["irr", "IRR"],
    ["sensitivity", "Sensitivity"],
    ["history", "History"],
  ] as const, []);
  const historyIssuers = useMemo(() => [...new Set(history.flatMap(run => {
    const metadata = run.metadata;
    return isRecord(metadata) && typeof metadata.issuer_code === "string"
      ? [metadata.issuer_code]
      : [];
  }))].sort(), [history]);
  const visibleHistory = history.filter(run => {
    const metadata = run.metadata;
    return !historyIssuer || (isRecord(metadata) && metadata.issuer_code === historyIssuer);
  });
  const selectedSensitivityIndex = sensitivityGrid
    ? Math.min(sensitivityRowIndex, sensitivityGrid.rows.length - 1)
    : 0;
  const selectedSensitivityRow = sensitivityGrid?.rows[selectedSensitivityIndex];

  return (
    <main className="valuation-studio">
      <header className="valuation-studio-heading">
        <div><div className="valuation-studio-eyebrow"><ShieldCheck size={14} /> INTEGRATED VALUATION LABORATORY</div><h1>Valuation <em>Studio.</em></h1><p>Use TEI calculation engines with transparent assumptions and evidence.</p></div>
      </header>
      <nav className="valuation-studio-tabs" aria-label="Valuation methods">
        {methods.map(([key, label]) => <button key={key} type="button" className={method === key ? "active" : ""} onClick={() => selectMethod(key)}>{label}</button>)}
      </nav>
      {error ? <div className="valuation-studio-error" role="alert">{error}</div> : null}

      {method === "overview" ? (
        <section className="valuation-method-grid">
          <button type="button" onClick={() => selectMethod("dcf")}><Calculator size={22} /><strong>DCF Valuation</strong><span>Open the existing reproducible FCFF DCF workspace</span></button>
          <button type="button" onClick={() => selectMethod("ddm")}><Calculator size={22} /><strong>Dividend Discount Model</strong><span>Gordon growth and explicit dividend schedules</span></button>
          <button type="button" onClick={() => selectMethod("relative")}><Scale size={22} /><strong>Relative Valuation</strong><span>P/E, P/B, P/S and comparable multiples</span></button>
          <button type="button" onClick={() => selectMethod("asset-based")}><ShieldCheck size={22} /><strong>Asset-Based Valuation</strong><span>Transparent NAV-style equity value</span></button>
          <button type="button" onClick={() => selectMethod("irr")}><Calculator size={22} /><strong>IRR &amp; NPV</strong><span>Investment cash-flow timeline and XIRR</span></button>
          <button type="button" onClick={() => selectMethod("history")}><History size={22} /><strong>Valuation History</strong><span>Immutable, owner-scoped research snapshots</span></button>
        </section>
      ) : null}

      {method === "dcf" ? <EquityValuationWorkspace embedded onCalculation={(envelope, input) => {
        setPendingHandoff(null);
        remember(recordFromCalculation(
          envelope,
          "dcf-fcff",
          input,
          { valuation_model: "fcff_dcf" },
          input.source_references ?? [],
          {
            issuer_code: input.issuer_code ?? null,
            security_code: input.security_code ?? null,
            currency_code: input.currency_code,
            valuation_date: input.valuation_date,
            provenance: envelope.provenance,
          },
        ));
      }} /> : null}

      {method === "ddm" ? <form className="valuation-studio-form" onSubmit={handleDDM} ref={ddmForm} onInput={() => setSampleLoaded(null)}>
        <div className="valuation-studio-form-heading">
          <div><h2>Dividend Discount Model</h2><p>Enter one assumption per row. Rates use decimals: 0.14 means 14%.</p></div>
          <button type="button" className="valuation-sample-button" disabled={!sampleActionsReady} onClick={() => loadStudioSample("ddm")}>Use sample values</button>
        </div>
        <ValuationInputTable fields={[
          { name: "issuer_code", label: "Issuer code", type: "text", placeholder: "e.g. TBL", guidance: FIELD_GUIDANCE.issuer_code, required: true, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "security_code", label: "Security code (optional)", type: "text", placeholder: "Security identifier", guidance: FIELD_GUIDANCE.security_code, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "currency", label: "Currency", type: "text", placeholder: "TZS", guidance: FIELD_GUIDANCE.currency, required: true, pattern: "[A-Z]{3}" },
          { name: "valuation_date", label: "Valuation date", type: "date", guidance: FIELD_GUIDANCE.valuation_date, required: true },
          { name: "model", label: "Dividend model", type: "select", guidance: "Choose Gordon growth for a stable long-run rate, or multistage for explicit yearly forecasts.", options: [{ value: "gordon", label: "Gordon growth" }, { value: "multistage", label: "Explicit / multistage" }] },
          { name: "dividend", label: "Next dividend per share", guidance: FIELD_GUIDANCE.dividend, placeholder: "e.g. 125" },
          { name: "dividends", label: "Explicit dividends", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.dividends, placeholder: "e.g. 100,110,120" },
          { name: "ke", label: "Cost of equity (Ke)", guidance: FIELD_GUIDANCE.ke, placeholder: "e.g. 0.14", required: true },
          { name: "growth", label: "Dividend growth rate", guidance: FIELD_GUIDANCE.growth, placeholder: "e.g. 0.04", required: true },
          { name: "sources", label: "Input source references", type: "textarea", guidance: FIELD_GUIDANCE.sources, placeholder: "Source document, page, or approved observation; one per line", required: true },
        ]} />
        {sampleLoaded === "ddm" ? <p className="valuation-sample-notice" role="status">{SAMPLE_SOURCE_NOTE}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Calculating…" : "Calculate DDM"}</button>
      </form> : null}

      {method === "relative" ? <form className="valuation-studio-form" onSubmit={handleRelative} ref={relativeForm} onInput={() => setSampleLoaded(null)}>
        <div className="valuation-studio-form-heading">
          <div><h2>Relative Valuation</h2><p>Enter financial figures in one currency and reporting period; ratios are not investment recommendations.</p></div>
          <button type="button" className="valuation-sample-button" disabled={!sampleActionsReady} onClick={() => loadStudioSample("relative")}>Use sample values</button>
        </div>
        <ValuationInputTable fields={[
          { name: "issuer_code", label: "Issuer code", type: "text", placeholder: "e.g. TBL", guidance: FIELD_GUIDANCE.issuer_code, required: true, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "security_code", label: "Security code (optional)", type: "text", placeholder: "Security identifier", guidance: FIELD_GUIDANCE.security_code, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "currency", label: "Currency", type: "text", placeholder: "TZS", guidance: FIELD_GUIDANCE.currency, required: true, pattern: "[A-Z]{3}" },
          { name: "valuation_date", label: "Valuation date", type: "date", guidance: FIELD_GUIDANCE.valuation_date, required: true },
          { name: "share_price", label: "Share price", guidance: FIELD_GUIDANCE.share_price, required: true },
          { name: "shares", label: "Diluted shares", guidance: FIELD_GUIDANCE.shares, required: true },
          { name: "net_debt", label: "Net debt", guidance: FIELD_GUIDANCE.net_debt, required: true },
          { name: "revenue", label: "Revenue", guidance: FIELD_GUIDANCE.revenue, required: true },
          { name: "ebitda", label: "EBITDA", guidance: FIELD_GUIDANCE.ebitda, required: true },
          { name: "net_income", label: "Net income", guidance: FIELD_GUIDANCE.net_income, required: true },
          { name: "book_equity", label: "Book equity", guidance: FIELD_GUIDANCE.book_equity, required: true },
          { name: "peer_multiples", label: "Comparable peer multiples (optional)", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.peer_multiples, placeholder: "e.g. 8,9,10" },
          { name: "multiple_type", label: "Peer multiple basis", type: "select", guidance: FIELD_GUIDANCE.multiple_type, options: [{ value: "price_earnings", label: "P/E" }, { value: "price_book", label: "P/B" }, { value: "price_sales", label: "P/S" }] },
          { name: "sources", label: "Input source references", type: "textarea", guidance: FIELD_GUIDANCE.sources, placeholder: "Price and financial statement source references; one per line", required: true },
        ]} />
        {sampleLoaded === "relative" ? <p className="valuation-sample-notice" role="status">{SAMPLE_SOURCE_NOTE}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Calculating…" : "Calculate multiples"}</button>
      </form> : null}

      {method === "asset-based" ? <form className="valuation-studio-form" onSubmit={handleAsset} ref={assetForm} onInput={() => setSampleLoaded(null)}>
        <div className="valuation-studio-form-heading">
          <div><h2>Asset-Based Valuation</h2><p>Use total asset and liability figures from the same statement scope and date.</p></div>
          <button type="button" className="valuation-sample-button" disabled={!sampleActionsReady} onClick={() => loadStudioSample("asset-based")}>Use sample values</button>
        </div>
        <ValuationInputTable fields={[
          { name: "issuer_code", label: "Issuer code", type: "text", placeholder: "e.g. TBL", guidance: FIELD_GUIDANCE.issuer_code, required: true, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "security_code", label: "Security code (optional)", type: "text", placeholder: "Security identifier", guidance: FIELD_GUIDANCE.security_code, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "currency", label: "Currency", type: "text", placeholder: "TZS", guidance: FIELD_GUIDANCE.currency, required: true, pattern: "[A-Z]{3}" },
          { name: "valuation_date", label: "Valuation date", type: "date", guidance: FIELD_GUIDANCE.valuation_date, required: true },
          { name: "assets", label: "Total assets", guidance: FIELD_GUIDANCE.assets, required: true },
          { name: "liabilities", label: "Total liabilities", guidance: FIELD_GUIDANCE.liabilities, required: true },
          { name: "preferred", label: "Preferred claims", guidance: FIELD_GUIDANCE.preferred, required: true },
          { name: "nci", label: "Non-controlling interest", guidance: FIELD_GUIDANCE.nci, required: true },
          { name: "shares", label: "Diluted shares", guidance: FIELD_GUIDANCE.shares, required: true },
          { name: "sources", label: "Input source references", type: "textarea", guidance: FIELD_GUIDANCE.sources, placeholder: "Statement source, reporting period and page/record references", required: true },
        ]} />
        {sampleLoaded === "asset-based" ? <p className="valuation-sample-notice" role="status">{SAMPLE_SOURCE_NOTE}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Calculating…" : "Calculate NAV"}</button>
      </form> : null}

      {method === "irr" ? <form className="valuation-studio-form" onSubmit={handleIRR} ref={irrForm} onInput={() => setSampleLoaded(null)}>
        <div className="valuation-studio-form-heading">
          <div><h2>Internal Rate of Return</h2><p>Enter expected annual receipts. IRR describes investment return; it is not intrinsic value.</p></div>
          <button type="button" className="valuation-sample-button" disabled={!sampleActionsReady} onClick={() => loadStudioSample("irr")}>Use sample values</button>
        </div>
        <ValuationInputTable fields={[
          { name: "issuer_code", label: "Issuer code", type: "text", placeholder: "e.g. TBL", guidance: FIELD_GUIDANCE.issuer_code, required: true, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "security_code", label: "Security code (optional)", type: "text", placeholder: "Security identifier", guidance: FIELD_GUIDANCE.security_code, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "currency", label: "Currency", type: "text", placeholder: "TZS", guidance: FIELD_GUIDANCE.currency, required: true, pattern: "[A-Z]{3}" },
          { name: "initial", label: "Initial investment", guidance: FIELD_GUIDANCE.initial, required: true },
          { name: "flows", label: "Future cash flows", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.flows, placeholder: "e.g. 100000,120000,150000" },
          { name: "dividends", label: "Dividend payments", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.dividends, placeholder: "e.g. 50000,50000,50000" },
          { name: "proceeds", label: "Expected selling proceeds", guidance: FIELD_GUIDANCE.proceeds, required: true },
          { name: "years", label: "Holding period (years)", type: "number", guidance: FIELD_GUIDANCE.years, required: true },
          { name: "valuation_date", label: "Valuation date", type: "date", guidance: FIELD_GUIDANCE.valuation_date, required: true },
          { name: "discount", label: "NPV discount rate", guidance: FIELD_GUIDANCE.discount, placeholder: "e.g. 0.12", required: true },
          { name: "sources", label: "Cash-flow and assumption sources", type: "textarea", guidance: FIELD_GUIDANCE.sources, placeholder: "Source references or analyst-supplied scenario assumptions", required: true },
        ]} />
        {sampleLoaded === "irr" ? <p className="valuation-sample-notice" role="status">{SAMPLE_SOURCE_NOTE}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Calculating…" : "Calculate IRR & NPV"}</button>
      </form> : null}

      {method === "sensitivity" ? <form className="valuation-studio-form" onSubmit={handleSensitivity} ref={sensitivityForm} onInput={() => setSampleLoaded(null)}>
        <div className="valuation-studio-form-heading">
          <div><h2>Sensitivity &amp; Scenario Analysis</h2><p>Enter paired assumption values. For example, 0.12 means 12%.</p></div>
          <button type="button" className="valuation-sample-button" disabled={!sampleActionsReady} onClick={() => loadStudioSample("sensitivity")}>Use sample values</button>
        </div>
        <ValuationInputTable fields={[
          { name: "issuer_code", label: "Issuer code", type: "text", placeholder: "e.g. TBL", guidance: FIELD_GUIDANCE.issuer_code, required: true, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "security_code", label: "Security code (optional)", type: "text", placeholder: "Security identifier", guidance: FIELD_GUIDANCE.security_code, pattern: "[A-Z0-9._-]{1,32}" },
          { name: "currency", label: "Currency", type: "text", placeholder: "TZS", guidance: FIELD_GUIDANCE.currency, required: true, pattern: "[A-Z]{3}" },
          { name: "valuation_date", label: "Valuation date", type: "date", guidance: FIELD_GUIDANCE.valuation_date, required: true },
          { name: "analysis", label: "Analysis type", type: "select", guidance: "A sensitivity grid varies two input axes; scenarios pair rates row by row.", options: [{ value: "sensitivity", label: "Sensitivity grid" }, { value: "scenarios", label: "Named scenarios" }] },
          { name: "model", label: "Valuation model", type: "select", guidance: "Choose the same model assumptions used in your valuation.", options: [{ value: "ddm", label: "Gordon DDM" }, { value: "multistage-ddm", label: "Multi-stage DDM" }, { value: "dcf", label: "DCF" }] },
          { name: "dividend", label: "Next dividend per share (Gordon DDM)", guidance: FIELD_GUIDANCE.dividend, placeholder: "e.g. 100" },
          { name: "dividend_forecast", label: "Explicit dividends (multi-stage)", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.dividend_forecast, placeholder: "e.g. 100,110,120" },
          { name: "fcf", label: "Forecast free cash flows (DCF)", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.fcf, placeholder: "e.g. 12000000000,13500000000" },
          { name: "cost_values", label: "Cost / discount rate values", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.cost_values, placeholder: "e.g. 0.12,0.14,0.16", required: true },
          { name: "growth_values", label: "Growth rate values", type: "text", inputMode: "decimal", guidance: FIELD_GUIDANCE.growth_values, placeholder: "e.g. 0.02,0.03,0.04", required: true },
          { name: "net_debt", label: "Net debt (DCF)", guidance: FIELD_GUIDANCE.net_debt, placeholder: "e.g. 2500000000" },
          { name: "shares", label: "Diluted shares (DCF)", guidance: FIELD_GUIDANCE.shares, placeholder: "e.g. 100000000" },
          { name: "other_claims", label: "Other claims (DCF)", guidance: FIELD_GUIDANCE.other_claims, placeholder: "Use 0 only if verified or explicitly assumed" },
          { name: "non_operating_assets", label: "Non-operating assets (DCF)", guidance: FIELD_GUIDANCE.non_operating_assets, placeholder: "Use 0 only if verified or explicitly assumed" },
          { name: "sources", label: "Input source references", type: "textarea", guidance: FIELD_GUIDANCE.sources, placeholder: "Approved observation IDs or source document/page references", required: true },
        ]} />
        {sampleLoaded === "sensitivity" ? <p className="valuation-sample-notice" role="status">{SAMPLE_SOURCE_NOTE}</p> : null}
        <button type="submit" disabled={busy}>{busy ? "Calculating…" : "Run analysis"}</button>
      </form> : null}

      {method === "history" ? <section className="valuation-history">
        <h2>Valuation History</h2>
        <form onSubmit={loadHistory}>
          <label>Research project
          <select value={projectId} onChange={event => {
            setProjectId(event.target.value);
            setHistory([]);
            setHistoryIssuer("");
          }} required>
              <option value="">Select a research project</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.title}</option>)}
            </select>
          </label>
          <button type="submit" disabled={busy || !projectId}>Load history</button>
          <button type="button" onClick={saveRecord} disabled={busy || !lastRecord || !projectId}>Save last valuation</button>
        </form>
        {!projects.length ? <p>No saved research projects are available. <Link href="/academic-research">Create or open a research project</Link> to store history.</p> : null}
        {history.length ? <>
          <label className="valuation-history-filter">Compare methods for issuer
            <select value={historyIssuer} onChange={event => setHistoryIssuer(event.target.value)}>
              <option value="">All issuers</option>
              {historyIssuers.map(issuer => <option key={issuer} value={issuer}>{issuer}</option>)}
            </select>
          </label>
          <div className="valuation-history-list">{visibleHistory.map(run => {
            const key = String(run.calculation_key ?? "valuation");
            const metadata = isRecord(run.metadata) ? run.metadata : {};
            const payload = isRecord(run.result_payload) ? run.result_payload : {};
            const nestedImplied = isRecord(payload.implied_share_price) ? payload.implied_share_price : {};
            const multiples = isRecord(payload.trading_multiples) ? payload.trading_multiples : {};
            const valuePerShare = payload.value_per_share ?? payload.net_asset_value_per_share ?? nestedImplied.implied_share_price;
            const irr = payload.annualized_xirr;
            const valueLabel = valuePerShare !== undefined
              ? `Per-share output: ${formatResult(valuePerShare)} ${String(metadata.currency_code ?? "")}`
              : irr !== undefined
                ? `Annualized XIRR: ${formatResult(irr)} · not intrinsic value`
                : Object.keys(multiples).length
                  ? `P/E ${formatResult(multiples.price_earnings)} · P/B ${formatResult(multiples.price_book)} · P/S ${formatResult(multiples.price_sales)}`
                  : "No single per-share output";
            return <article key={String(run.id)}>
              <header><strong>{key}</strong><span>{String(metadata.issuer_code ?? "Issuer not captured")} · {String(metadata.security_code ?? "Security not specified")}</span></header>
              <p>{valueLabel}</p>
              <small>Method {String(run.method_version ?? "")} · calculated {String(metadata.calculated_at ?? run.created_at ?? "")} · saved {String(run.created_at ?? "")} · {isRecord(run.verification) && run.verification.status === "server_verified" ? "result confirmed by TEI when saved" : "as submitted, not confirmed by TEI"}</small>
              <details><summary>Inputs and evidence</summary><pre>{JSON.stringify({ input: run.input_payload, sources: run.source_references, metadata }, null, 2)}</pre></details>
              <code>Input fingerprint {String(run.input_sha256 ?? "").slice(0, 16)} · result {String(run.result_sha256 ?? "").slice(0, 16)}</code>
            </article>;
          })}</div>
        </> : <p>No valuation snapshots loaded.</p>}
      </section> : null}

      {result !== null ? <section className="valuation-studio-result" aria-live="polite">
        <div className="valuation-studio-result-heading">
          <div><span className="valuation-studio-overline">YOUR CALCULATION</span><h2>Results</h2></div>
          <span className={`valuation-result-badge ${resultStatus(method).tone}`}>{resultStatus(method).badge}</span>
        </div>
        {method === "ddm" && pendingHandoff ? <p className="valuation-studio-handoff">
          DDM is intrinsic-value evidence, not an investment recommendation. <Link href="/recommendations" onClick={handoffToRecommendation}>Continue to Recommendations</Link>
        </p> : null}
        {method === "irr" && isRecord(result) ? (
          <article className="valuation-chart-card valuation-studio-chart">
            <h3>Investor cash-flow timeline</h3>
            <p>Amounts in {resultCurrency || "the input currency"}: the initial investment is negative; annual operating flows, dividends and final sale proceeds are positive receipts.</p>
            <TEILineChart
              data={irrTimelineChart}
              ariaLabel={`Investor cash-flow timeline in ${resultCurrency || "the input currency"}; negative values are investment outflows and positive values are receipts`}
              colorMode="value"
              valueFormatter={chartValueFormatter}
              unavailableMessage="No valid dated cash-flow timeline was returned."
            />
          </article>
        ) : null}
        {method === "sensitivity" ? sensitivityGrid && selectedSensitivityRow ? (
          <article className="valuation-chart-card valuation-studio-chart">
            <h3>Per-share value sensitivity</h3>
            <p>Modelled value per share in {resultCurrency || "the input currency"}. Each point uses a supplied {sensitivityGrid.rateAxisLabel} value; points follow input order and are equally spaced.</p>
            <label className="valuation-studio-sensitivity-control" htmlFor="valuation-sensitivity-growth">
              Growth assumption
              <select
                id="valuation-sensitivity-growth"
                value={selectedSensitivityIndex}
                onChange={event => setSensitivityRowIndex(Number(event.target.value))}
              >
                {sensitivityGrid.rows.map((row, index) => (
                  <option key={`${row.growthLabel}-${index}`} value={index}>{row.growthLabel}</option>
                ))}
              </select>
            </label>
            <TEILineChart
              data={selectedSensitivityRow.points}
              ariaLabel={`Per-share valuation by ${sensitivityGrid.rateAxisLabel} at ${selectedSensitivityRow.growthLabel} growth, in ${resultCurrency || "the input currency"}`}
              colorMode="value"
              valueFormatter={chartValueFormatter}
              timeFormatter={sensitivityTimeFormatter}
              unavailableMessage="No values are available for this sensitivity row."
            />
          </article>
        ) : (
          <div className="valuation-studio-chart-empty" role="status">
            <strong>No sensitivity line chart for this result</strong>
            <p>The response does not contain a complete two-axis sensitivity matrix. Named scenarios are discrete paired assumptions, so they remain numeric outputs rather than being presented as a continuous trend.</p>
          </div>
        ) : null}
        <dl>{resultEntries(result).map(({ label, value }, index) => {
          const undefinedValue = value === null ||
            (typeof value === "string" && /^(undefined|null|not available)$/i.test(value.trim()));
          return (
            <div className={undefinedValue ? "valuation-result-entry unavailable" : "valuation-result-entry"} key={`${label}-${index}`}>
              <dt>{label.replaceAll("_", " ").replace(/^\w/, character => character.toUpperCase())}</dt>
              <dd>{formatResult(value)}</dd>
            </div>
          );
        })}</dl>
        {sampleLoaded === method ? <p className="valuation-sample-notice" role="note">This calculation used illustrative sample inputs. Replace them with verified company data before relying on the output.</p> : null}
      </section> : null}
    </main>
  );
}
