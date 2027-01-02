"use client";

import Link from "next/link";
import { linePath, niceScale, project } from "./chart-model";
import { nearestIndex } from "@/lib/tei-chart-model";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Clock3,
  Copy,
  Info,
  Layers3,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useMemo, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { buildPortfolioAnalytics, holdingsFromTransactions, leadingShares, type SavedTransaction } from "../portfolio-analytics/model";
import {
  formatPercent as formatPercentValue,
  formatTzs as formatTzsValue,
} from "../../lib/format-financial";
import { SerialNumberedInputTable } from "../../components/spreadsheet-import-component";
import { FINANCIAL_CHART_COLOURS, financialChartColour } from "../../lib/financial-chart-colours";

import { runStressTest } from "./api";
import { MARKET_SOURCE, TRADE_DATES, exactWeights, market, shareProfile, sourceName } from "../market-data/market-data";
import { LARGEST_HOLDING, SCENARIO_PRESETS } from "./scenarios";
import type {
  PortfolioRiskDataset,
  ScenarioKind,
  StressScenario,
  StressScenarioResult,
} from "./types";
import { PortfolioRiskValidationWorkbench } from "./portfolio-risk-validation-workbench";

const STORAGE_KEY = "tei.portfolio-risk.scenarios.v1";
const STORAGE_EVENT = "tei-portfolio-risk-storage";
const STORAGE_READ_ERROR = "!tei-portfolio-risk-storage-error";
const RANGE_OPTIONS = ["3M", "6M", "1Y", "ALL"] as const;
const SECTOR_COLOURS = ["#177c71", "#42988a", "#b19a6b", "#7285a1", "#78b4a5", "#b5c2c0", "#8a6d3b"];

/** Weights as percentages with four decimals that add up to exactly 100. */
function percentWeights(holdings: readonly { id: string; weight: number }[]): Record<string, string> {
  const weights = exactWeights(holdings.map((holding) => holding.weight));
  return Object.fromEntries(holdings.map((holding, index) => [holding.id, String(Math.round(weights[index] * 1_000_000) / 10_000)]));
}

/** Sensitivity of the portfolio's daily returns to the All Share Index over the same days. */
function betaToIndex(portfolioReturns: readonly number[], dates: readonly string[]): number | null {
  const levels = market().indices.find((index) => index.code === "DSEI")?.levels;
  if (!levels) return null;
  const at = new Map(TRADE_DATES.map((date, step) => [date, levels[step]]));
  const pairs = portfolioReturns.flatMap((value, step) => {
    const before = at.get(dates[step]), after = at.get(dates[step + 1]);
    return before && after ? [[value, after / before - 1] as const] : [];
  });
  if (pairs.length < 30) return null;
  const mean = (side: 0 | 1) => pairs.reduce((sum, pair) => sum + pair[side], 0) / pairs.length;
  const own = mean(0), index = mean(1);
  const variance = pairs.reduce((sum, [, b]) => sum + (b - index) ** 2, 0);
  return variance > 0 ? pairs.reduce((sum, [a, b]) => sum + (a - own) * (b - index), 0) / variance : null;
}

const SCENARIO_LABELS: Record<ScenarioKind, string> = {
  market_decline: "Market-wide equity decline",
  rates_up: "Interest-rate increase",
  rates_down: "Interest-rate decrease",
  inflation: "Inflation shock",
  currency: "Currency depreciation",
  sector: "Sector-specific shock",
  instrument: "Individual instrument shock",
  combined: "Combined hypothetical shocks",
};

const NAVIGATION = [
  { label: "Overview", href: "/", icon: Activity },
  { label: "Issuer reports", href: "/issuer-reports", icon: Layers3 },
  { label: "Portfolio risk", href: "/portfolio-risk", icon: Wallet },
  { label: "Portfolio analytics", href: "/portfolio-analytics", icon: BarChart3 },
  { label: "Money-weighted return", href: "/portfolio-returns", icon: Activity },
];

function isScenarioKind(value: unknown): value is ScenarioKind {
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(SCENARIO_LABELS, value)
  );
}

function isStressScenario(value: unknown): value is StressScenario {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const scenario = value as Record<string, unknown>;
  const shocks = scenario.assetShockPercent;
  return (
    typeof scenario.id === "string" &&
    typeof scenario.name === "string" &&
    isScenarioKind(scenario.kind) &&
    typeof scenario.assumption === "string" &&
    typeof shocks === "object" &&
    shocks !== null &&
    !Array.isArray(shocks) &&
    Object.values(shocks).every((shock) => typeof shock === "string")
  );
}

function getScenarioSnapshot(): string | null {
  try {
    return typeof window === "undefined"
      ? null
      : window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return STORAGE_READ_ERROR;
  }
}

function getServerScenarioSnapshot(): null {
  return null;
}

function subscribeToScenarioStorage(onChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      onChange();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(STORAGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(STORAGE_EVENT, onChange);
  };
}

function parseSavedScenarios(snapshot: string | null): {
  scenarios: StressScenario[];
  error: string | null;
} {
  if (snapshot === null) {
    return { scenarios: [], error: null };
  }
  if (snapshot === STORAGE_READ_ERROR) {
    return { scenarios: [], error: "This browser does not allow access to local storage." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(snapshot);
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    return { scenarios: [], error: "Saved scenarios contain invalid JSON." };
  }

  if (!Array.isArray(parsed) || !parsed.every(isStressScenario)) {
    return { scenarios: [], error: "Saved scenarios have an invalid format." };
  }
  return { scenarios: parsed, error: null };
}

function mergeSavedScenarios(savedScenarios: readonly StressScenario[]): StressScenario[] {
  const byId = new Map(savedScenarios.map((scenario) => [scenario.id, scenario]));
  const mergedPresets = SCENARIO_PRESETS.map(
    (scenario) => byId.get(scenario.id) ?? scenario,
  );
  const presetIds = new Set(SCENARIO_PRESETS.map((scenario) => scenario.id));
  return [
    ...mergedPresets,
    ...savedScenarios.filter((scenario) => !presetIds.has(scenario.id)),
  ];
}

function publishScenarioStorageChange(): void {
  window.dispatchEvent(new Event(STORAGE_EVENT));
}

function formatCurrency(value: number): string {
  return formatTzsValue(value);
}

function formatPercent(value: number, digits = 1): string {
  return formatPercentValue(value, digits);
}

function observationSeries(dataset: PortfolioRiskDataset) {
  let value = 100;
  let peak = 100;
  const points = [{ period: 0, value, drawdown: 0 }];
  dataset.portfolioReturns.forEach((periodReturn, index) => {
    value *= 1 + periodReturn;
    peak = Math.max(peak, value);
    points.push({
      period: index + 1,
      value,
      drawdown: peak === 0 ? 0 : ((value / peak) - 1) * 100,
    });
  });
  return points;
}

function observationDrawdownSummary(points: ReturnType<typeof observationSeries>) {
  const troughIndex = points.reduce(
    (lowestIndex, point, index) =>
      point.drawdown < points[lowestIndex].drawdown ? index : lowestIndex,
    0,
  );
  if (troughIndex === 0) {
    return {
      peak: "No drawdown",
      trough: "—",
      recovery: "No drawdown observed",
      maximumDrawdown: "0.00%",
    };
  }
  const priorPeak = points
    .slice(0, troughIndex)
    .reduce((peak, point) => point.value > peak.value ? point : peak, points[0]);
  const recoveryIndex = points.findIndex(
    (point, index) => index > troughIndex && point.value >= priorPeak.value,
  );
  return {
    peak: `Observation ${priorPeak.period}`,
    trough: `Observation ${points[troughIndex].period}`,
    recovery: recoveryIndex < 0
      ? "Not recovered in supplied observations"
      : `Observation ${points[recoveryIndex].period}`,
    maximumDrawdown: `${points[troughIndex].drawdown.toFixed(2)}%`,
  };
}

function observationRangeLength(range: (typeof RANGE_OPTIONS)[number], count: number) {
  if (range === "ALL") return count;
  if (range === "3M") return 3;
  if (range === "6M") return 6;
  return 12;
}

function ObservationChart({
  points,
  kind,
}: {
  points: ReturnType<typeof observationSeries>;
  kind: "performance" | "drawdown";
}) {
  const W = 760;
  const H = 260;
  const M = { left: 58, right: 16, top: 14, bottom: 40 };
  const values = points.map((point) => kind === "performance" ? point.value : point.drawdown);
  const lo = Math.min(...values, kind === "drawdown" ? 0 : Infinity);
  const hi = Math.max(...values, kind === "drawdown" ? 0 : -Infinity);
  const yScale = niceScale(lo, kind === "drawdown" ? 0 : hi, 5);
  const last = Math.max(points.length - 1, 1);
  const px = (index: number) => M.left + (index / last) * (W - M.left - M.right);
  const py = (value: number) => project(value, yScale, H - M.bottom, M.top);
  const coordinates = values.map((value, index) => ({ x: px(index), y: py(value) }));
  const path = linePath(coordinates);
  const segmentPaths = coordinates.slice(1).map((point, index) =>
    linePath([coordinates[index], point]),
  );
  const baselineY = kind === "drawdown" ? py(0) : H - M.bottom;
  const area = `${path} L ${px(points.length - 1).toFixed(2)} ${baselineY} L ${px(0).toFixed(2)} ${baselineY} Z`;
  const xTickCount = Math.min(points.length, 6);
  const xTicks = Array.from({ length: xTickCount }, (_, i) =>
    Math.round((i / Math.max(xTickCount - 1, 1)) * (points.length - 1)),
  ).filter((index, i, all) => all.indexOf(index) === i);
  const showDots = points.length <= 24;
  const format = (value: number) => kind === "performance" ? value.toFixed(1) : `${value.toFixed(1)}%`;
  const description = kind === "performance"
    ? "Normalized portfolio index calculated by compounding the supplied weighted period returns, starting at 100."
    : "Portfolio drawdown calculated from compounded supplied weighted period returns; no calendar dates were provided.";
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const onMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || points.length === 0) return;
    const x = ((event.clientX - box.left) / box.width) * W;
    setHoverIndex(nearestIndex(coordinates.map((point) => point.x), x));
  };
  const hovered = hoverIndex !== null && hoverIndex < points.length ? hoverIndex : null;
  const dotClass = kind === "drawdown" ? "risk-drawdown-point" : "risk-observation-point";

  return (
    <svg
      aria-label={kind === "performance"
        ? "Portfolio performance index from supplied return observations"
        : "Portfolio drawdown from supplied return observations"}
      className={`risk-chart ${kind === "drawdown" ? "risk-drawdown-chart" : ""}`}
      role="img"
      viewBox={`0 0 ${W} ${H}`}
      onPointerLeave={() => setHoverIndex(null)}
      onPointerMove={onMove}
    >
      <title>{kind === "performance" ? "Portfolio index from supplied returns" : "Drawdown from supplied returns"}</title>
      <desc>{description}</desc>
      {yScale.ticks.map((tick) => (
        <g key={tick}>
          <line className="risk-chart-grid" x1={M.left} x2={W - M.right} y1={py(tick)} y2={py(tick)} />
          <text className="risk-chart-axis" textAnchor="end" x={M.left - 8} y={py(tick) + 3}>{format(tick)}</text>
        </g>
      ))}
      {kind === "performance" && yScale.min <= 100 && yScale.max >= 100 && (
        <line className="risk-chart-baseline" x1={M.left} x2={W - M.right} y1={py(100)} y2={py(100)} />
      )}
      <path className={kind === "drawdown" ? "risk-drawdown-area" : "risk-chart-area"} d={area} />
      {kind === "drawdown" ? (
        <path className="risk-drawdown-line risk-chart-draw" d={path} />
      ) : (
        segmentPaths.map((segmentPath, index) => (
          <path
            className="risk-chart-draw"
            d={segmentPath}
            fill="none"
            key={index}
            stroke={financialChartColour(values[index + 1], values[index], "movement")}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.5"
          />
        ))
      )}
      {showDots && coordinates.map((point, index) => (
        <circle
          className={dotClass}
          cx={point.x}
          cy={point.y}
          fill={kind === "drawdown"
            ? FINANCIAL_CHART_COLOURS.negative
            : index === 0
              ? FINANCIAL_CHART_COLOURS.neutral
              : financialChartColour(values[index], values[index - 1], "movement")}
          key={points[index].period}
          r="3"
          style={{
            stroke: kind === "drawdown"
              ? FINANCIAL_CHART_COLOURS.negative
              : index === 0
                ? FINANCIAL_CHART_COLOURS.neutral
                : financialChartColour(values[index], values[index - 1], "movement"),
          }}
        >
          <title>{`Observation ${points[index].period}: ${kind === "performance"
            ? `index ${points[index].value.toFixed(2)}`
            : `drawdown ${points[index].drawdown.toFixed(2)}%`}`}</title>
        </circle>
      ))}
      {xTicks.map((index) => (
        <text className="risk-chart-axis" key={index} textAnchor="middle" x={px(index)} y={H - M.bottom + 16}>
          {points[index].period}
        </text>
      ))}
      <text className="risk-chart-axis-title" textAnchor="middle" x={(M.left + W - M.right) / 2} y={H - 6}>
        Observation number
      </text>
      {hovered !== null ? (() => {
        const point = coordinates[hovered];
        const boxW = 150;
        const boxX = point.x + 12 + boxW > W - M.right ? point.x - 12 - boxW : point.x + 12;
        const boxY = Math.min(Math.max(point.y - 40, M.top), H - M.bottom - 44);
        return (
          <g aria-hidden="true" className="risk-chart-hover" pointerEvents="none">
            <line className="risk-chart-crosshair" x1={point.x} x2={point.x} y1={M.top} y2={H - M.bottom} />
            <circle className="risk-chart-hover-dot" cx={point.x} cy={point.y} r="5" />
            <rect className="risk-chart-tip" height="40" rx="6" width={boxW} x={boxX} y={boxY} />
            <text className="risk-chart-tip-label" x={boxX + 10} y={boxY + 16}>{`Observation ${points[hovered].period}`}</text>
            <text className="risk-chart-tip-value" x={boxX + 10} y={boxY + 32}>
              {kind === "performance" ? `Index ${points[hovered].value.toFixed(2)}` : `Drawdown ${points[hovered].drawdown.toFixed(2)}%`}
            </text>
          </g>
        );
      })() : null}
    </svg>
  );
}

function PerformanceChart({
  range,
  onRangeChange,
  series,
}: {
  range: (typeof RANGE_OPTIONS)[number];
  onRangeChange: (range: (typeof RANGE_OPTIONS)[number]) => void;
  series: ReturnType<typeof observationSeries>;
}) {
  return (
    <figure className="risk-chart-figure">
      <div className="risk-chart-controls" role="group" aria-label="Performance observation range">
        <span>Observation window</span>
        <div className="risk-range-switch">
          {RANGE_OPTIONS.map((option) => (
            <button
              aria-pressed={range === option}
              className={range === option ? "selected" : ""}
              key={option}
              onClick={() => onRangeChange(option)}
              type="button"
            >
              {option === "ALL" ? option : `${observationRangeLength(option, series.length - 1)} obs.`}
            </button>
          ))}
        </div>
      </div>
      <ObservationChart kind="performance" points={series.slice(-observationRangeLength(range, series.length - 1) - 1)} />
      <figcaption className="risk-chart-caption">
        Compounded weighted simple returns · weights reapplied each observation · normalized start = 100
      </figcaption>
    </figure>
  );
}

function DrawdownChart({
  range,
  series,
}: {
  range: (typeof RANGE_OPTIONS)[number];
  series: ReturnType<typeof observationSeries>;
}) {
  return (
    <figure className="risk-chart-figure risk-drawdown-figure">
      <ObservationChart kind="drawdown" points={series.slice(-observationRangeLength(range, series.length - 1) - 1)} />
      <figcaption className="risk-chart-caption">
        Decline from the previous compounded peak
      </figcaption>
    </figure>
  );
}

function MetricCard({
  label,
  value,
  detail,
  description,
  tone = "neutral",
}: {
  label: string;
  value: string;
  detail: string;
  description: string;
  tone?: "neutral" | "positive" | "negative";
}) {
  return (
    <article className="risk-metric-card">
      <div className="risk-metric-label">
        <span>{label}</span>
        <span className="risk-help" title={description} aria-label={description}>
          <Info size={14} />
        </span>
      </div>
      <strong className={`risk-metric-value ${tone}`}>{value}</strong>
      <span className="risk-metric-detail">{detail}</span>
    </article>
  );
}

const STUDIO_STORAGE_KEY = "tei.portfolio-studio.v1";

function getStudioSnapshot(): string | null {
  try {
    return window.localStorage.getItem(STUDIO_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getServerStudioSnapshot(): null {
  return null;
}

function subscribeToStudioStorage(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STUDIO_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}

function parseStudioTransactions(raw: string | null): { savedTransactions: SavedTransaction[]; savedPortfolioName: string } {
  const empty = { savedTransactions: [] as SavedTransaction[], savedPortfolioName: "Main portfolio" };
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as { transactions?: unknown };
    if (!Array.isArray(parsed.transactions)) return empty;
    const rows = parsed.transactions.filter((item): item is SavedTransaction => typeof item === "object" && item !== null);
    const names = [...new Set(rows.map((row) => typeof row.portfolio === "string" ? row.portfolio : "").filter(Boolean))].sort();
    return {
      savedTransactions: rows,
      savedPortfolioName: names.length ? (names.includes("Main portfolio") ? "Main portfolio" : names[0]) : "Main portfolio",
    };
  } catch {
    return empty;
  }
}

export function PortfolioRiskWorkspace() {
  const [range, setRange] = useState<(typeof RANGE_OPTIONS)[number]>("1Y");
  // Saved Portfolio Studio transactions are read from localStorage as an external store,
  // so the page reflects them without setting state inside an effect.
  const studioText = useSyncExternalStore(subscribeToStudioStorage, getStudioSnapshot, getServerStudioSnapshot);
  const { savedTransactions, savedPortfolioName } = useMemo(() => parseStudioTransactions(studioText), [studioText]);
  const savedHoldings = useMemo(
    () => holdingsFromTransactions(savedTransactions, savedPortfolioName),
    [savedTransactions, savedPortfolioName],
  );
  const holdingsInput = useMemo(() => savedHoldings.length >= 2 ? savedHoldings : leadingShares(), [savedHoldings]);
  const analytics = useMemo(
    () => buildPortfolioAnalytics(holdingsInput, 1800, 0.05) ?? buildPortfolioAnalytics(leadingShares(), 1800, 0.05)!,
    [holdingsInput],
  );
  const activeHoldings = useMemo(() => analytics.holdings.map((holding) => ({
    id: holding.ticker,
    name: shareProfile(holding.ticker).name,
    symbol: holding.ticker,
    sector: shareProfile(holding.ticker).sector,
    assetClass: "equity" as const,
    weight: holding.weight,
    marketValueTzs: holding.marketValue,
    riskContributionPercent: analytics.holdings.length
      ? Math.abs(holding.weight * analytics.volatility) /
        Math.max(1e-12, analytics.holdings.reduce((sum, item) => sum + Math.abs(item.weight * analytics.volatility), 0)) * 100
      : 0,
  })), [analytics]);
  const activePortfolio = useMemo(() => {
    const marketValueTzs = analytics.holdings.reduce((sum, item) => sum + item.marketValue, 0);
    const averagePairwiseCorrelation = analytics.correlations.reduce((sum, row, rowIndex) =>
      sum + row.reduce((inner, value, columnIndex) => inner + (columnIndex > rowIndex ? value : 0), 0), 0) /
      Math.max(1, analytics.holdings.length * (analytics.holdings.length - 1) / 2);
    const drawdown = observationDrawdownSummary(analytics.indexedPerformance.map((point, index) => ({
      period: index, value: point.value, drawdown: point.drawdown * 100,
    })));
    return {
      name: savedHoldings.length >= 2 ? savedPortfolioName : "Six largest shares, equal weights",
      marketValueTzs,
      investedCapitalTzs: marketValueTzs / Math.max(0.000001, (analytics.indexedPerformance.at(-1)?.value ?? 100) / 100),
      totalReturnPercent: (analytics.indexedPerformance.at(-1)?.value ?? 100) - 100,
      dailyReturnPercent: (analytics.portfolioReturns.at(-1) ?? 0) * 100,
      annualisedVolatilityPercent: analytics.volatility * 100,
      maximumDrawdownPercent: analytics.maxDrawdown * 100,
      sharpeRatio: analytics.sharpe,
      holdingCount: analytics.holdings.length,
      topThreeConcentrationPercent: analytics.topThree * 100,
      averagePairwiseCorrelation,
      drawdownPeak: drawdown.peak,
      drawdownTrough: drawdown.trough,
      recovery: drawdown.recovery,
      beta: betaToIndex(analytics.portfolioReturns, analytics.dates),
    };
  }, [analytics, savedHoldings.length, savedPortfolioName]);
  const activeSectorExposures = useMemo(() => {
    const weights = new Map<string, number>();
    for (const holding of activeHoldings) weights.set(holding.sector, (weights.get(holding.sector) ?? 0) + holding.weight * 100);
    return [...weights].sort((a, b) => b[1] - a[1]).map(([sector, weightPercent], index) => ({ sector, weightPercent, color: SECTOR_COLOURS[index % SECTOR_COLOURS.length] }));
  }, [activeHoldings]);
  const activeCorrelationMatrix = analytics.correlations;
  const [portfolioDataset, setPortfolioDataset] = useState<PortfolioRiskDataset | null>(null);
  const [chartSource, setChartSource] = useState<"market" | "user">("market");
  const showsUserReturns = chartSource === "user" && portfolioDataset !== null;
  const selectedChartSeries = useMemo(
    () => observationSeries(showsUserReturns ? portfolioDataset! : { portfolioReturns: analytics.portfolioReturns }),
    [showsUserReturns, portfolioDataset, analytics],
  );
  const storedScenarioText = useSyncExternalStore(
    subscribeToScenarioStorage,
    getScenarioSnapshot,
    getServerScenarioSnapshot,
  );
  const storedScenarioState = useMemo(
    () => parseSavedScenarios(storedScenarioText),
    [storedScenarioText],
  );
  const [scenarioOverride, setScenarioOverride] = useState<StressScenario[] | null>(null);
  const [activeScenarioId, setActiveScenarioId] = useState(SCENARIO_PRESETS[0].id);
  const [portfolioWeights, setPortfolioWeights] = useState<Record<string, string>>(
    () => percentWeights(activeHoldings),
  );
  const [comparisonIds, setComparisonIds] = useState<string[]>([SCENARIO_PRESETS[0].id]);
  const [scenarioResults, setScenarioResults] = useState<
    Record<string, StressScenarioResult>
  >({});
  // When the holdings change, reset the weights and stale results (adjusting state during render, not in an effect).
  const [weightsSource, setWeightsSource] = useState(activeHoldings);
  if (weightsSource !== activeHoldings) {
    setWeightsSource(activeHoldings);
    setPortfolioWeights(percentWeights(activeHoldings));
    setScenarioResults({});
  }
  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);
  const [storageWriteError, setStorageWriteError] = useState<string | null>(null);
  const scenarios = (scenarioOverride ?? mergeSavedScenarios(storedScenarioState.scenarios)).map((scenario) => ({
    ...scenario,
    assetShockPercent: Object.fromEntries(activeHoldings.map((holding, index) => {
      const shocks = scenario.assetShockPercent;
      const isLargest = activeHoldings.every((other) => other.weight <= holding.weight) && activeHoldings.findIndex((other) => other.weight === holding.weight) === index;
      return [holding.id, shocks[holding.id] ?? (isLargest ? shocks[LARGEST_HOLDING] : undefined) ?? shocks[holding.sector] ?? "0"];
    })),
  }));
  const savedScenarioIds = storedScenarioState.scenarios.map((scenario) => scenario.id);
  const storageError = storageWriteError ?? storedScenarioState.error;

  const activeScenario =
    scenarios.find((scenario) => scenario.id === activeScenarioId) ?? scenarios[0];
  const activeResult = scenarioResults[activeScenario.id];
  const selectedComparisonScenarios = useMemo(
    () => scenarios.filter((scenario) => comparisonIds.includes(scenario.id)),
    [comparisonIds, scenarios],
  );
  const selectedDrawdownSummary = useMemo(() => observationDrawdownSummary(selectedChartSeries), [selectedChartSeries]);

  function updateScenarioList(
    update: (current: StressScenario[]) => StressScenario[],
  ): void {
    setScenarioOverride((current) =>
      update(current ?? mergeSavedScenarios(storedScenarioState.scenarios)),
    );
  }

  function updateActiveScenario(update: Partial<StressScenario>) {
    updateScenarioList((current) =>
      current.map((scenario) =>
        scenario.id === activeScenario.id ? { ...scenario, ...update } : scenario,
      ),
    );
    setScenarioResults((current) => {
      const next = { ...current };
      delete next[activeScenario.id];
      return next;
    });
    setRunError(null);
    setStorageMessage(null);
  }

  function createScenario() {
    const id = `custom-${Date.now()}`;
    const nextScenario: StressScenario = {
      id,
      name: "New hypothetical scenario",
      kind: "combined",
      assumption: "Describe the hypothetical macro or market conditions and their source.",
      assetShockPercent: Object.fromEntries(activeHoldings.map((holding) => [holding.id, "0"])),
    };
    updateScenarioList((current) => [...current, nextScenario]);
    setActiveScenarioId(id);
    setRunError(null);
    setStorageMessage(null);
  }

  function duplicateScenario() {
    const id = `copy-${Date.now()}`;
    const duplicate: StressScenario = {
      ...activeScenario,
      id,
      name: `${activeScenario.name} · copy`,
      assetShockPercent: { ...activeScenario.assetShockPercent },
    };
    updateScenarioList((current) => [...current, duplicate]);
    setActiveScenarioId(id);
    setRunError(null);
    setStorageMessage(null);
  }

  function saveScenario() {
    const nextSavedIds = [...new Set([...savedScenarioIds, activeScenario.id])];
    const scenariosToSave = scenarios.filter((scenario) =>
      nextSavedIds.includes(scenario.id),
    );
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(scenariosToSave));
      setStorageWriteError(null);
      setStorageMessage("Scenario saved in this browser.");
      publishScenarioStorageChange();
    } catch (error) {
      console.error("[portfolio risk] local scenario could not be saved", error);
      setStorageWriteError("This browser could not save the scenario. It remains available for this session.");
      setStorageMessage(null);
    }
  }

  async function runScenario() {
    const assetShocks: Record<string, number> = {};
    const weights: Record<string, number> = {};
    let totalWeightPercent = 0;
    for (const holding of activeHoldings) {
      const rawWeight = portfolioWeights[holding.id] ?? "";
      const weightPercent = Number(rawWeight);
      if (!rawWeight.trim() || !Number.isFinite(weightPercent)) {
        setRunError(`Enter a valid portfolio weight for ${holding.name}.`);
        return;
      }
      totalWeightPercent += weightPercent;
      weights[holding.id] = weightPercent / 100;

      const rawValue = activeScenario.assetShockPercent[holding.id];
      const percentage = Number(rawValue);
      if (
        rawValue === undefined ||
        rawValue.trim() === "" ||
        !Number.isFinite(percentage) ||
        percentage < -100 ||
        percentage > 100
      ) {
        setRunError(
          `Enter a valid simple-return shock from -100% to +100% for ${holding.name}.`,
        );
        return;
      }
      assetShocks[holding.id] = percentage / 100;
    }
    if (Math.abs(totalWeightPercent - 100) > 1e-8) {
      setRunError(`Portfolio weights must total 100%. Current total: ${totalWeightPercent.toLocaleString("en-TZ", { maximumFractionDigits: 6 })}%.`);
      return;
    }

    setIsRunning(true);
    setRunError(null);
    try {
      const result = await runStressTest({
        scenarioId: activeScenario.id,
        scenarioName: activeScenario.name,
        assumptionNotes: activeScenario.assumption,
        portfolioValueTzs: activePortfolio.marketValueTzs,
        weights,
        assetShocks,
      });
      const scenarioResult: StressScenarioResult = {
        scenarioId: activeScenario.id,
        ...result,
        source: "engine",
      };
      setScenarioResults((current) => ({
        ...current,
        [activeScenario.id]: scenarioResult,
      }));
      setRunError(null);
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "The scenario could not be calculated.";
      console.error("[portfolio risk] stress test failed", error);
      setRunError(detail);
    } finally {
      setIsRunning(false);
    }
  }

  function toggleComparison(scenarioId: string, checked: boolean) {
    setComparisonIds((current) =>
      checked
        ? [...new Set([...current, scenarioId])]
        : current.filter((id) => id !== scenarioId),
    );
  }

  return (
    <main className="app-shell" id="overview">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="TEI home">
          <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
          <span className="brand-copy">
            <strong>TEI</strong>
            <small>TANZANIA EQUITY INTELLIGENCE</small>
          </span>
        </Link>

        <div className="workspace-switcher">
          <div className="workspace-icon"><Layers3 size={17} /></div>
          <div>
            <strong>Research workspace</strong>
            <span>Academic edition</span>
          </div>
          <Layers3 size={15} className="muted-icon" />
        </div>

        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          {NAVIGATION.map((item) => {
            const Icon = item.icon;
            const active = item.href === "/portfolio-risk";
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={active ? "nav-item active" : "nav-item"}
                href={item.href}
                key={item.href}
                title={item.label}
              >
                <Icon size={17} strokeWidth={1.8} />
                <span>{item.label}</span>
                {active ? <span className="active-dot" /> : null}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="integrity-mini">
            <div className="integrity-icon"><ShieldCheck size={17} /></div>
            <div>
              <strong>Evidence first</strong>
              <span>Traceable research data</span>
            </div>
          </div>
          <div className="sidebar-foot">
            <span>TEI FOUNDATION</span>
            <span>v0.1.0</span>
          </div>
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="crumb-separator">/</span>
            <strong>Portfolio risk</strong>
          </div>
          <div className="topbar-actions">
            <div className="avatar" aria-label="Guest workspace">G</div>
          </div>
        </header>

        <div className="content risk-content">
          <section className="risk-page-heading">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> PORTFOLIO &amp; RISK LAB</div>
              <h1>Portfolio risk <em>workspace.</em></h1>
              <p className="welcome-copy">
                Explore portfolio exposures, drawdowns and transparent hypothetical shocks.
              </p>
            </div>
            <div className="risk-asof">
              <span>PORTFOLIO</span>
              <strong>{activePortfolio.name}</strong>
              <small>Prices of {analytics.dates.at(-1)} · TZS</small>
            </div>
          </section>

          <PortfolioRiskValidationWorkbench
            onPortfolioCalculated={(dataset) => {
              setPortfolioDataset(dataset);
              setChartSource(dataset ? "user" : "market");
            }}
          />

          <section aria-labelledby="portfolio-overview-title" className="risk-section" id="portfolio-overview">
            <div className="risk-section-heading">
              <div>
                <span className="eyebrow">01 · PORTFOLIO OVERVIEW</span>
                <h2 id="portfolio-overview-title">At a glance</h2>
              </div>
              <span className="risk-source-chip">Source: {sourceName(MARKET_SOURCE)}</span>
            </div>

            <div className="risk-value-card">
              <div>
                <span className="risk-overline">PORTFOLIO VALUE</span>
                <strong>{formatCurrency(activePortfolio.marketValueTzs)}</strong>
                <span className="risk-value-sub">Value at the start {formatCurrency(activePortfolio.investedCapitalTzs)}</span>
              </div>
              <div className="risk-value-return">
                <span>Total return</span>
                <strong><ArrowUpRight size={17} /> {formatPercent(activePortfolio.totalReturnPercent)}</strong>
                <small>{analytics.portfolioReturns.length} sessions</small>
              </div>
              <div className="risk-value-composition">
                <div className="risk-overline">CAPITAL ALLOCATION</div>
                <div
                  aria-label="Portfolio allocation by sector"
                  className="risk-allocation-bar"
                  role="img"
                >
                  {activeSectorExposures.map((item) => (
                    <span key={item.sector} style={{ width: `${item.weightPercent}%`, backgroundColor: item.color }} />
                  ))}
                </div>
                <div className="risk-allocation-legend">
                  {activeSectorExposures.map((item) => (
                    <span key={item.sector}><i style={{ backgroundColor: item.color }} /> {item.sector} {item.weightPercent.toFixed(1)}%</span>
                  ))}
                </div>
              </div>
            </div>

            <div className="risk-metric-grid">
              <MetricCard
                description="Cumulative change in the portfolio over the sessions shown, without dividends."
                detail={`${analytics.portfolioReturns.length} sessions`}
                label="Total return"
                tone="positive"
                value={formatPercent(activePortfolio.totalReturnPercent)}
              />
              <MetricCard
                description="Weighted return of the portfolio on the latest session."
                detail="Latest session"
                label="Daily return"
                tone="positive"
                value={formatPercent(activePortfolio.dailyReturnPercent, 2)}
              />
              <MetricCard
                description="Standard deviation of the daily portfolio returns, on a 252-day year."
                detail="From daily returns"
                label="Annualised volatility"
                value={formatPercent(activePortfolio.annualisedVolatilityPercent)}
              />
              <MetricCard
                description="Largest peak-to-trough decline over the sessions shown."
                detail="Peak-to-trough"
                label="Maximum drawdown"
                tone="negative"
                value={formatPercent(activePortfolio.maximumDrawdownPercent)}
              />
              <MetricCard
                description="Annual return above a 5% risk-free assumption, divided by volatility. Change the rate in Portfolio analytics."
                detail="Assumes 5% risk-free"
                label="Sharpe ratio"
                value={activePortfolio.sharpeRatio.toFixed(2)}
              />
              <MetricCard
                description="Sensitivity of the daily portfolio return to the DSE All Share Index over the same sessions."
                detail="Against the All Share Index"
                label="Beta"
                value={activePortfolio.beta === null ? "—" : activePortfolio.beta.toFixed(2)}
              />
            </div>
            <p className="risk-overview-insight">
              <Info size={15} />
              Value, return, volatility and drawdown are calculated from each share’s closing prices. Save at least two listed shares in Portfolio Management to see your own portfolio here.
            </p>
          </section>

          <section aria-labelledby="risk-decomposition-title" className="risk-section" id="composition">
            <div className="risk-section-heading">
              <div>
                <span className="eyebrow">02 · RISK DECOMPOSITION</span>
                <h2 id="risk-decomposition-title">Understand the exposures</h2>
                <p>Allocation describes value; risk contribution describes each holding’s share of total portfolio volatility.</p>
              </div>
              <span className="risk-source-chip">{activePortfolio.holdingCount} holdings</span>
            </div>

            <div className="risk-two-column">
              <article className="risk-panel">
                <div className="risk-panel-heading">
                  <div>
                    <h3>Sector exposure</h3>
                    <p>Portfolio value by sector</p>
                  </div>
                  <Layers3 size={17} />
                </div>
                <div className="risk-sector-list">
                  {activeSectorExposures.map((sector) => (
                    <div className="risk-sector-row" key={sector.sector}>
                      <div className="risk-sector-label">
                        <span><i style={{ backgroundColor: sector.color }} />{sector.sector}</span>
                        <strong>{sector.weightPercent.toFixed(1)}%</strong>
                      </div>
                      <div className="risk-progress-track">
                        <span style={{ width: `${sector.weightPercent}%`, backgroundColor: sector.color }} />
                      </div>
                    </div>
                  ))}
                </div>
              </article>

              <article className="risk-panel">
                <div className="risk-panel-heading">
                  <div>
                    <h3>Diversification indicators</h3>
                    <p>Quick concentration checks</p>
                  </div>
                  <Activity size={17} />
                </div>
                <div className="risk-diversification-grid">
                  <div><strong>{activePortfolio.holdingCount}</strong><span>Positions</span></div>
                  <div><strong>{(Math.max(...activeHoldings.map((holding) => holding.weight)) * 100).toFixed(1)}%</strong><span>Largest holding</span></div>
                  <div><strong>{activePortfolio.topThreeConcentrationPercent.toFixed(1)}%</strong><span>Top 3 by value</span></div>
                  <div><strong>{activePortfolio.averagePairwiseCorrelation.toFixed(2)}</strong><span>Avg. pairwise correlation</span></div>
                </div>
                <p className="risk-insight">
                  <Info size={14} />
                  Lower pairwise correlation can improve diversification, but does not remove loss risk.
                </p>
              </article>
            </div>

            <article className="risk-panel risk-holdings-panel">
              <div className="risk-panel-heading">
                <div>
                  <h3>Instrument concentration &amp; weight contribution</h3>
                  <p>Holdings and a contribution proxy based on weight; not marginal volatility attribution.</p>
                </div>
                <BarChart3 size={17} />
              </div>
              <div className="risk-table-scroll">
                <table className="risk-table">
                  <caption className="sr-only">Portfolio holdings and risk contributions</caption>
                  <thead>
                    <tr>
                      <th scope="col">Instrument</th>
                      <th scope="col">Sector / class</th>
                      <th scope="col">Weight</th>
                      <th scope="col">Market value</th>
                      <th scope="col">Weight contribution proxy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeHoldings.map((holding) => (
                      <tr key={holding.id}>
                        <th scope="row">
                          <span className="risk-instrument-name">{holding.name}</span>
                          <span className="risk-instrument-symbol">{holding.symbol}</span>
                        </th>
                        <td>{holding.sector}</td>
                        <td>{(holding.weight * 100).toFixed(1)}%</td>
                        <td>{formatCurrency(holding.marketValueTzs)}</td>
                        <td>
                          <div className="risk-contribution-cell">
                            <span>{holding.riskContributionPercent.toFixed(1)}%</span>
                            <div className="risk-progress-track">
                              <span style={{ width: `${holding.riskContributionPercent}%` }} />
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>

            <article className="risk-panel risk-correlation-panel">
              <div className="risk-panel-heading">
                <div>
                  <h3>Correlation matrix</h3>
                  <p>Pairwise correlations calculated from aligned daily returns</p>
                </div>
                <div className="risk-correlation-legend"><i /> lower <i className="high" /> higher</div>
              </div>
              <div className="risk-correlation-scroll">
                <table className="risk-correlation-table">
                  <caption className="sr-only">Holding return correlation matrix</caption>
                  <thead>
                    <tr>
                      <th scope="col">Asset</th>
                      {activeHoldings.map((holding) => <th scope="col" key={holding.id}>{holding.symbol.split(" ")[0]}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {activeHoldings.map((holding, rowIndex) => (
                      <tr key={holding.id}>
                        <th scope="row">{holding.symbol.split(" ")[0]}</th>
                        {activeCorrelationMatrix[rowIndex].map((correlation, columnIndex) => (
                          <td
                            aria-label={`${holding.name} and ${activeHoldings[columnIndex].name}: correlation ${correlation.toFixed(2)}`}
                            key={activeHoldings[columnIndex].id}
                            style={{
                              backgroundColor: `rgba(36, 126, 112, ${0.08 + Math.abs(correlation) * 0.3})`,
                            }}
                          >
                            {correlation.toFixed(2)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          </section>

          <section aria-labelledby="drawdown-title" className="risk-section" id="performance">
            <div className="risk-section-heading">
              <div>
                <span className="eyebrow">03 · DRAWDOWN ANALYSIS</span>
                <h2 id="drawdown-title">Performance through the cycle</h2>
                <p>
                  {showsUserReturns
                    ? "These charts use the returns and weights you supplied. The other panels use market prices."
                    : "The portfolio as an index starting at 100, and how far it fell from each peak."}
                </p>
              </div>
              <div className="risk-chart-source" role="group" aria-label="Portfolio chart data source">
                <button
                  aria-pressed={!showsUserReturns}
                  onClick={() => setChartSource("market")}
                  type="button"
                >
                  Market prices
                </button>
                <button
                  aria-pressed={showsUserReturns}
                  disabled={!portfolioDataset}
                  onClick={() => setChartSource("user")}
                  type="button"
                >
                  Your calculated returns
                </button>
              </div>
            </div>

            <div className="risk-performance-grid">
              <article className="risk-panel risk-performance-panel">
                <div className="risk-panel-heading">
                  <div>
                    <h3>Portfolio performance</h3>
                    <p>
                      Cumulative weighted returns, normalized to 100
                    </p>
                  </div>
                  <TrendingUpIcon />
                </div>
                <PerformanceChart
                  series={selectedChartSeries}
                  range={range}
                  onRangeChange={setRange}
                />
              </article>

              <article className="risk-panel risk-drawdown-panel">
                <div className="risk-panel-heading">
                  <div>
                    <h3>Drawdown profile</h3>
                    <p>Distance below the preceding peak</p>
                  </div>
                  <ArrowDownRight size={17} />
                </div>
                <DrawdownChart series={selectedChartSeries} range={range} />
                <div className="risk-peak-summary">
                  <div><span>Maximum drawdown</span><strong>{selectedDrawdownSummary.maximumDrawdown}</strong></div>
                  <div><span>Peak</span><strong>{selectedDrawdownSummary.peak}</strong></div>
                  <div><span>Trough</span><strong>{selectedDrawdownSummary.trough}</strong></div>
                  <div><span>Recovery</span><strong>{selectedDrawdownSummary.recovery}</strong></div>
                </div>
              </article>
            </div>
          </section>

          <section aria-labelledby="stress-title" className="risk-section" id="stress">
            <div className="risk-section-heading">
              <div>
                <span className="eyebrow">04 · STRESS-TESTING LABORATORY</span>
                <h2 id="stress-title">Build a hypothetical scenario</h2>
                <p>Choose an economic narrative, document assumptions, and enter direct per-holding return shocks.</p>
              </div>
              <span className="risk-hypothetical-badge"><ShieldCheck size={14} /> HYPOTHETICAL · NOT HISTORICAL</span>
            </div>

            <div className="risk-stress-grid">
              <article className="risk-panel risk-scenario-editor">
                <div className="risk-panel-heading risk-editor-heading">
                  <div>
                    <h3>Scenario assumptions</h3>
                    <p>Saved scenarios stay in this browser only</p>
                  </div>
                  <div className="risk-scenario-actions">
                    <button className="risk-icon-button" onClick={createScenario} title="Create scenario" type="button">
                      <Plus size={16} /><span>New</span>
                    </button>
                    <button className="risk-icon-button" onClick={duplicateScenario} title="Duplicate scenario" type="button">
                      <Copy size={15} /><span>Duplicate</span>
                    </button>
                    <button className="risk-icon-button" onClick={saveScenario} title="Save scenario locally" type="button">
                      <Save size={15} /><span>Save</span>
                    </button>
                  </div>
                </div>

                <div className="risk-form-grid">
                  <label className="risk-field">
                    <span>Scenario</span>
                    <select
                      onChange={(event) => {
                        setActiveScenarioId(event.target.value);
                        setRunError(null);
                        setStorageMessage(null);
                      }}
                      value={activeScenario.id}
                    >
                      {scenarios.map((scenario) => (
                        <option key={scenario.id} value={scenario.id}>
                          {scenario.name}{savedScenarioIds.includes(scenario.id) ? " · saved" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="risk-field">
                    <span>Scenario category</span>
                    <select
                      onChange={(event) =>
                        updateActiveScenario({ kind: event.target.value as ScenarioKind })
                      }
                      value={activeScenario.kind}
                    >
                      {Object.entries(SCENARIO_LABELS).map(([kind, label]) => (
                        <option key={kind} value={kind}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="risk-field risk-field-wide">
                    <span>Scenario name</span>
                    <input
                      maxLength={70}
                      onChange={(event) => updateActiveScenario({ name: event.target.value })}
                      value={activeScenario.name}
                    />
                  </label>
                  <label className="risk-field risk-field-wide">
                    <span>Assumptions &amp; source notes</span>
                    <textarea
                      maxLength={500}
                      onChange={(event) => updateActiveScenario({ assumption: event.target.value })}
                      rows={3}
                      value={activeScenario.assumption}
                    />
                  </label>
                </div>

                <div className="risk-shock-heading">
                  <div>
                    <h4>Portfolio weights &amp; holding impacts</h4>
                    <p>All six weights are editable · total must equal 100% · shocks -100% to +100%</p>
                  </div>
                  <span>{activeHoldings.reduce((total, holding) => total + (Number(portfolioWeights[holding.id]) || 0), 0).toLocaleString("en-TZ", { maximumFractionDigits: 4 })}% total</span>
                </div>
                <SerialNumberedInputTable
                  label="Editable portfolio weights and scenario shocks"
                  headers={["Holding", "Portfolio weight (%)", "Return shock (%)"]}
                  columnTypes={["text", "number", "number"]}
                  readOnlyColumns={[0]}
                  rows={activeHoldings.map((holding) => [
                    `${holding.name} · ${holding.symbol} · ${holding.sector}`,
                    portfolioWeights[holding.id] ?? "",
                    activeScenario.assetShockPercent[holding.id] ?? "",
                  ])}
                  onCellChange={(rowIndex, columnIndex, value) => {
                    const holding = activeHoldings[rowIndex];
                    if (!holding) return;
                    if (columnIndex === 1) {
                      setPortfolioWeights((current) => ({ ...current, [holding.id]: value }));
                    } else if (columnIndex === 2) {
                      updateActiveScenario({
                        assetShockPercent: {
                          ...activeScenario.assetShockPercent,
                          [holding.id]: value,
                        },
                      });
                    }
                  }}
                />
                <p className="risk-scenario-limitation">
                  Scenario runs use the weights in this table. The panels above use the portfolio’s own weights.
                </p>

                <div className="risk-scenario-limitation">
                  <Info size={15} />
                  <p>
                    The category and narrative do not infer security sensitivities. Enter your own price-return estimates; this one-period estimate does not model duration, FX exposure, rebalancing, liquidity or second-order effects.
                  </p>
                </div>
                <div className="risk-run-row">
                  <button
                    className="risk-run-button"
                    disabled={isRunning}
                    onClick={runScenario}
                    type="button"
                  >
                    <Play size={15} fill="currentColor" />
                    {isRunning ? "Calculating…" : "Run scenario"}
                  </button>
                  {storageMessage ? <span className="risk-success-message" role="status">{storageMessage}</span> : null}
                  {storageError ? <span className="risk-error-message" role="status">{storageError}</span> : null}
                </div>
                {runError ? <p className="risk-error-message" role="alert">{runError}</p> : null}
              </article>

              <article className="risk-panel risk-scenario-output">
                <div className="risk-panel-heading">
                  <div>
                    <h3>Results</h3>
                    <p>{SCENARIO_LABELS[activeScenario.kind]}</p>
                  </div>
                  <BarChart3 size={17} />
                </div>
                {activeResult ? (
                  <>
                    <div className="risk-output-source">
                      <span className="engine" />
                      {`TEI engine · method ${activeResult.methodVersion}`}
                    </div>
                    <div className="risk-outcome-value">
                      <span>ESTIMATED STRESSED VALUE</span>
                      <strong>{formatCurrency(activeResult.stressedValueTzs)}</strong>
                    </div>
                    <div className="risk-outcome-stats">
                      <div>
                        <span>Initial value</span>
                        <strong>{formatCurrency(activeResult.initialValueTzs)}</strong>
                      </div>
                      <div>
                        <span>Absolute change</span>
                        <strong className={activeResult.absoluteChangeTzs <= 0 ? "negative" : "positive"}>
                          {activeResult.absoluteChangeTzs > 0 ? "+" : ""}
                          {formatCurrency(activeResult.absoluteChangeTzs)}
                        </strong>
                      </div>
                      <div>
                        <span>Portfolio impact</span>
                        <strong className={activeResult.impactPercent <= 0 ? "negative" : "positive"}>
                          {formatPercent(activeResult.impactPercent, 2)}
                        </strong>
                      </div>
                    </div>
                    <div className="risk-contribution-heading">
                      <h4>Asset-level contributions</h4>
                      <span>TZS impact</span>
                    </div>
                    <div className="risk-output-contributions">
                      {activeResult.assetContributions.map((contribution) => {
                        const holding = activeHoldings.find((item) => item.id === contribution.assetId);
                        if (!holding) {
                          return null;
                        }
                        return (
                          <div className="risk-output-contribution" key={contribution.assetId}>
                            <span>{holding.name}</span>
                            <strong className={contribution.estimatedImpactTzs <= 0 ? "negative" : "positive"}>
                              {contribution.estimatedImpactTzs > 0 ? "+" : ""}
                              {formatCurrency(contribution.estimatedImpactTzs)}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <div className="risk-empty-result">
                    <div><Clock3 size={18} /></div>
                    <strong>No result for these assumptions yet</strong>
                    <p>Run the scenario to send its explicit per-asset shocks to the TEI API.</p>
                  </div>
                )}
              </article>
            </div>
          </section>

          <section aria-labelledby="comparison-title" className="risk-section" id="comparison">
            <div className="risk-section-heading">
              <div>
                <span className="eyebrow">05 · RISK COMPARISON</span>
                <h2 id="comparison-title">Portfolio against scenarios</h2>
                <p>Compare value impact for the current portfolio and any scenario with a result.</p>
              </div>
              <span className="risk-source-chip">No scenario is a forecast</span>
            </div>

            <article className="risk-panel risk-comparison-panel">
              <div className="risk-comparison-select">
                <div>
                  <h3>Scenarios to compare</h3>
                  <p>Select any number of scenario runs</p>
                </div>
                <div className="risk-comparison-checks">
                  {scenarios.map((scenario) => (
                    <label key={scenario.id}>
                      <input
                        checked={comparisonIds.includes(scenario.id)}
                        onChange={(event) => toggleComparison(scenario.id, event.target.checked)}
                        type="checkbox"
                      />
                      <span>{scenario.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="risk-table-scroll">
                <table className="risk-table risk-comparison-table">
                  <caption className="sr-only">Portfolio and selected hypothetical stress scenarios</caption>
                  <thead>
                    <tr>
                      <th scope="col">Portfolio / scenario</th>
                      <th scope="col">Estimated value</th>
                      <th scope="col">Change vs current</th>
                      <th scope="col">Impact</th>
                      <th scope="col">Result status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="risk-baseline-row">
                      <th scope="row">
                        <span className="risk-instrument-name">Current portfolio</span>
                        <span className="risk-instrument-symbol">Before any shock</span>
                      </th>
                      <td>{formatCurrency(activePortfolio.marketValueTzs)}</td>
                      <td>—</td>
                      <td>0.00%</td>
                      <td><span className="risk-result-tag baseline">Baseline</span></td>
                    </tr>
                    {selectedComparisonScenarios.map((scenario) => {
                      const result = scenarioResults[scenario.id];
                      return (
                        <tr key={scenario.id}>
                          <th scope="row">
                            <span className="risk-instrument-name">{scenario.name}</span>
                            <span className="risk-instrument-symbol">{SCENARIO_LABELS[scenario.kind]}</span>
                          </th>
                          <td>{result ? formatCurrency(result.stressedValueTzs) : "—"}</td>
                          <td className={result && result.absoluteChangeTzs < 0 ? "negative" : ""}>
                            {result
                              ? `${result.absoluteChangeTzs > 0 ? "+" : ""}${formatCurrency(result.absoluteChangeTzs)}`
                              : "Run to compare"}
                          </td>
                          <td className={result && result.impactPercent < 0 ? "negative" : ""}>
                            {result ? formatPercent(result.impactPercent, 2) : "—"}
                          </td>
                          <td>
                            {result ? (
                              <span className={`risk-result-tag ${result.source}`}>
                                Engine result
                              </span>
                            ) : (
                              <span className="risk-result-pending">No result</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="risk-comparison-footnote">
                Stressed values use the same initial portfolio value and explicit one-period holding shocks. Historical performance, volatility and Sharpe ratio are not recomputed by a scenario run.
              </p>
            </article>
          </section>

          <section aria-labelledby="method-notes-title" className="risk-method-notes">
            <div className="risk-method-icon"><Info size={17} /></div>
            <div>
              <h2 id="method-notes-title">Assumptions, provenance &amp; limitations</h2>
              <p>
                Holdings, weights, exposure, performance, drawdown and correlation are calculated from the same closing prices. The scenario laboratory applies the shocks you enter to those holdings.{" "}
                Scenarios are hypothetical, user-editable one-period simple-return shocks, not historical crisis reconstructions or forecasts. Scenario results are a weighted application of the specified asset shocks to the portfolio value. A complete analysis also needs dated, reviewed prices, verified weights, aligned returns, a documented benchmark and explicit currency and instrument assumptions.
              </p>
              <p>
                Scenario names and notes are stored only in this browser when saved. No portfolio holdings are uploaded to an external provider.
              </p>
            </div>
          </section>

          <footer className="page-footer risk-footer">
            <span>© 2026 Tanzania Equity Intelligence</span>
            <span><ShieldCheck size={13} /> Transparent methods · Traceable data · Tested calculations</span>
            <Link href="/">Back to overview <ArrowUpRight size={13} /></Link>
          </footer>
        </div>
      </section>
    </main>
  );
}

function TrendingUpIcon() {
  return <ArrowUpRight size={17} aria-hidden="true" />;
}
