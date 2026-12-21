"use client";

import { useState, type FormEvent } from "react";
import { Activity, Calculator } from "lucide-react";
import { postCalculation } from "@/lib/calculation-api";
import { ModelValidationPanel, type ModelValidationReport } from "@/components/model-validation-panel";
import {
  getSpreadsheetValue,
  type SpreadsheetRecord,
} from "@/components/spreadsheet-import";
import {
  SerialNumberedInputTable,
  SpreadsheetImport,
} from "@/components/spreadsheet-import-component";
import "./portfolio-risk-validation-workbench.css";
import { defaultTargetReturns, mean, sampleStdDev } from "./chart-model";
import { EfficientFrontierChart, type FrontierAsset } from "./efficient-frontier-chart";
import type { PortfolioRiskDataset } from "./types";

type PortfolioInputRow = {
  assetId: string;
  weight: string;
  returns: string[];
};

type PortfolioRiskResult = {
  expected_period_return: string;
  portfolio_variance: string;
  portfolio_standard_deviation: string;
  asset_weights: string[];
  asset_expected_returns: string[];
  marginal_risk_contributions: string[];
  component_risk_contributions: string[];
  percentage_risk_contributions: string[];
  covariance_matrix: string[][];
  method_version: string;
};

type EfficientFrontierPoint = {
  asset_ids: string[];
  weights: [string, string][];
  expected_return: string;
  target_return: string | null;
  standard_deviation: string;
};

type EfficientFrontierResult = {
  points: EfficientFrontierPoint[];
  method_version: string;
};

function parseSeries(rows: string[][]): string[][] {
  const populatedRows = rows.filter((row) => row.some((value) => value.trim()));
  return populatedRows.map((row) => {
    const values = row.map((value) => value.trim());
    if (values.length < 2 || values.some((value) => !value || !Number.isFinite(Number(value)))) {
      throw new Error("Each asset needs at least two valid decimal returns. Use one asset per row.");
    }
    return values;
  });
}

function format(value: string): string {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString("en-TZ", { maximumFractionDigits: 6 }) : value;
}

function formatPercent(value: string | null): string {
  if (value === null) return "—";
  const n = Number(value);
  return Number.isFinite(n) ? `${(n * 100).toLocaleString("en-TZ", { maximumFractionDigits: 4 })}%` : value;
}

export function PortfolioRiskValidationWorkbench({
  onPortfolioCalculated,
}: {
  onPortfolioCalculated: (dataset: PortfolioRiskDataset | null) => void;
}) {
  const [inputRows, setInputRows] = useState<PortfolioInputRow[]>([]);
  const [targetReturnRows, setTargetReturnRows] = useState<string[]>([]);
  const [result, setResult] = useState<PortfolioRiskResult | null>(null);
  const [report, setReport] = useState<ModelValidationReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [frontier, setFrontier] = useState<EfficientFrontierResult | null>(null);
  const [frontierError, setFrontierError] = useState("");
  const [frontierLoading, setFrontierLoading] = useState(false);
  const [frontierAssets, setFrontierAssets] = useState<FrontierAsset[]>([]);
  const [autoTargets, setAutoTargets] = useState(false);
  const inputObservationCount = inputRows.reduce(
    (maximum, row) => Math.max(maximum, row.returns.length),
    0,
  );
  const inputPreviewRows = inputRows.map((row) => [row.assetId, row.weight, ...row.returns]);

  function updatePortfolioCell(rowIndex: number, columnIndex: number, value: string) {
    onPortfolioCalculated(null);
    setResult(null);
    setReport(null);
    setError("");
    setFrontier(null);
    setFrontierError("");
    setInputRows((current) => {
      const next = current.map((row) => ({ ...row, returns: [...row.returns] }));
      while (next.length <= rowIndex) next.push({ assetId: "", weight: "", returns: [] });
      if (columnIndex === 0) {
        next[rowIndex].assetId = value;
      } else if (columnIndex === 1) {
        next[rowIndex].weight = value;
      } else {
        while (next[rowIndex].returns.length <= columnIndex - 2) {
          next[rowIndex].returns.push("");
        }
        next[rowIndex].returns[columnIndex - 2] = value;
      }
      return next;
    });
  }

  function updateTargetReturn(rowIndex: number, value: string) {
    setFrontier(null);
    setFrontierError("");
    setTargetReturnRows((current) => {
      const next = [...current];
      while (next.length <= rowIndex) next.push("");
      next[rowIndex] = value;
      return next;
    });
  }

  function importPortfolioReturns(records: SpreadsheetRecord[]) {
    const returnColumns = Object.keys(records[0] ?? {})
      .filter((key) => /^(return|period)_?\d+$/.test(key))
      .sort((left, right) => {
        const leftIndex = Number(left.match(/\d+$/)?.[0] ?? 0);
        const rightIndex = Number(right.match(/\d+$/)?.[0] ?? 0);
        return leftIndex - rightIndex;
      });
    if (returnColumns.length < 2) {
      throw new Error("Include at least two return columns, named return_1, return_2, and so on.");
    }
    const parsed = records.map((record, index) => {
      const assetId = getSpreadsheetValue(record, ["asset_id", "asset", "symbol"]);
      const weight = getSpreadsheetValue(record, ["weight", "portfolio_weight"]);
      const returns = returnColumns.map((column) => record[column] ?? "");
      if (!assetId || !weight.trim() || returns.some((value) => !value || !Number.isFinite(Number(value)))) {
        throw new Error(`Row ${index + 1} needs an asset_id, weight, and valid return values.`);
      }
      if (!Number.isFinite(Number(weight))) {
        throw new Error(`Row ${index + 1} has an invalid decimal portfolio weight.`);
      }
      return { assetId, weight, returns };
    });
    if (new Set(parsed.map((row) => row.assetId)).size !== parsed.length) {
      throw new Error("Asset identifiers must be unique.");
    }
    if (new Set(parsed.map((row) => row.returns.length)).size !== 1) {
      throw new Error("Each asset must have the same number of return observations.");
    }
    setInputRows(parsed.map((row) => ({
      assetId: row.assetId,
      weight: row.weight,
      returns: row.returns,
    })));
    onPortfolioCalculated(null);
    setResult(null);
    setReport(null);
    setFrontier(null);
    setFrontierError("");
    setError("");
  }

  async function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setResult(null);
    setReport(null);
    onPortfolioCalculated(null);
    try {
      const populatedRows = inputRows.filter((row) =>
        row.assetId.trim() || row.weight.trim() || row.returns.some((value) => value.trim()),
      );
      const assetReturns = parseSeries(populatedRows.map((row) => row.returns));
      const weights = populatedRows.map((row) => row.weight.trim());
      if (weights.length !== assetReturns.length || weights.some((value) => !value || !Number.isFinite(Number(value)))) {
        throw new Error("Enter one decimal weight for each asset row.");
      }
      setLoading(true);
      const response = await postCalculation<
        { asset_returns: string[][]; weights: string[] },
        PortfolioRiskResult
      >("portfolio/risk", { asset_returns: assetReturns, weights });
      setResult(response.result);
      setReport(response.validation_report ?? null);
      const calculatedWeights = response.result.asset_weights.map(Number);
      const assetReturnsAsNumbers = assetReturns.map((series) => series.map(Number));
      const periodCount = assetReturnsAsNumbers[0]?.length ?? 0;
      const portfolioReturns = Array.from({ length: periodCount }, (_, periodIndex) =>
        assetReturnsAsNumbers.reduce(
          (total, returns, assetIndex) =>
            total + calculatedWeights[assetIndex] * returns[periodIndex],
          0,
        ),
      );
      onPortfolioCalculated({ portfolioReturns });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Portfolio risk calculation failed.");
    } finally {
      setLoading(false);
    }
  }

  async function calculateFrontier(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFrontierError("");
    setFrontier(null);
    try {
      const populatedRows = inputRows.filter((row) =>
        row.assetId.trim() || row.weight.trim() || row.returns.some((value) => value.trim()),
      );
      const assetReturns = parseSeries(populatedRows.map((row) => row.returns));
      const enteredIds = populatedRows.map((row) => row.assetId.trim());
      const hasAnyAssetId = enteredIds.some(Boolean);
      if (hasAnyAssetId && enteredIds.some((assetId) => !assetId)) {
        throw new Error("Enter an asset identifier for every row or leave all identifiers blank.");
      }
      const assetIds = enteredIds.length
        ? (hasAnyAssetId ? enteredIds : [])
        : assetReturns.map((_, index) => `asset_${index + 1}`);
      const resolvedAssetIds = assetIds.length
        ? assetIds
        : assetReturns.map((_, index) => `asset_${index + 1}`);
      if (resolvedAssetIds.length !== assetReturns.length || new Set(resolvedAssetIds).size !== resolvedAssetIds.length) {
        throw new Error("Enter one unique asset identifier for each return row.");
      }
      const assetStats = assetReturns.map((series, index) => {
        const numbers = series.map(Number);
        return { id: resolvedAssetIds[index], volatility: sampleStdDev(numbers), expectedReturn: mean(numbers) };
      });
      const typedTargets = targetReturnRows
        .map((value) => value.trim())
        .filter(Boolean);
      const useAuto = typedTargets.length === 0;
      const targetReturns = useAuto
        ? defaultTargetReturns(assetStats.map((asset) => asset.expectedReturn)).map(String)
        : typedTargets;
      if (useAuto && targetReturns.length < 2) {
        throw new Error("The assets have identical mean returns, so no frontier range can be generated. Enter two target returns manually.");
      }
      if (targetReturns.length < 2 || targetReturns.some((value) => !Number.isFinite(Number(value)))) {
        throw new Error("Enter at least two valid target returns as decimal fractions.");
      }
      setFrontierLoading(true);
      const response = await postCalculation<
        { asset_ids: string[]; asset_returns: string[][]; target_returns: string[] },
        EfficientFrontierResult
      >("portfolio/efficient-frontier", {
        asset_ids: resolvedAssetIds,
        asset_returns: assetReturns,
        target_returns: targetReturns,
      });
      setFrontierAssets(assetStats);
      setAutoTargets(useAuto);
      setFrontier(response.result);
    } catch (cause) {
      setFrontierError(cause instanceof Error ? cause.message : "Efficient frontier calculation failed.");
    } finally {
      setFrontierLoading(false);
    }
  }

  return (
    <section className="portfolio-validation-workbench" aria-labelledby="portfolio-validation-title">
      <header className="pvw-heading">
        <div className="pvw-icon"><Activity size={18} /></div>
        <div>
          <span>QUANTITATIVE PORTFOLIO MODEL</span>
          <h2 id="portfolio-validation-title">Portfolio risk validation</h2>
          <p>Enter each asset, its decimal portfolio weight, and aligned periodic simple returns together in one row-based table.</p>
        </div>
      </header>
      <SpreadsheetImport
        title="Import aligned portfolio return series"
        instructions="CSV or XLSX columns: asset_id, weight, return_1, return_2, and further return_N columns. Returns and weights are decimals."
        onImport={importPortfolioReturns}
      />
      <p className="pvw-return-basis-note">Return-basis safeguard: this calculator uses the return observations you provide. It does not add dividends, splits, rights issues or other corporate actions. Use verified total-return-adjusted observations before interpreting results as investor total returns.</p>
      <form className="pvw-form" onSubmit={calculate}>
        <label className="pvw-input-table-field">
          <span>Assets, weights and return observations</span>
          <SerialNumberedInputTable
            label="Portfolio asset weights and return observations"
            headers={[
              "Asset ID",
              "Weight (decimal)",
              ...Array.from({ length: Math.max(4, inputObservationCount) }, (_, index) => `Return ${index + 1}`),
            ]}
            columnTypes={["text", "number", ...Array.from({ length: Math.max(4, inputObservationCount) }, () => "number" as const)]}
            rows={inputPreviewRows}
            allowAdditionalColumns
            onCellChange={updatePortfolioCell}
          />
          <small>One holding per row. Each row needs a weight and at least two aligned return observations. Paste a complete Excel range directly into the table.</small>
        </label>
        <button type="submit" disabled={loading}>
          <Calculator size={16} /> {loading ? "Calculating…" : "Calculate and validate"}
        </button>
      </form>
      {error && <p className="pvw-error" role="alert">{error}</p>}
      {result && (
        <div className="pvw-results" aria-live="polite">
          <div className="pvw-metrics">
            <article><span>Expected period return</span><strong>{format(result.expected_period_return)}</strong></article>
            <article><span>Portfolio variance</span><strong>{format(result.portfolio_variance)}</strong></article>
            <article><span>Portfolio volatility</span><strong>{format(result.portfolio_standard_deviation)}</strong></article>
          </div>
          <ModelValidationPanel report={report} />
        </div>
      )}
      <section className="pvw-frontier" aria-labelledby="pvw-frontier-title">
        <h3 id="pvw-frontier-title">Markowitz efficient frontier</h3>
        <p>Uses arithmetic means and sample covariance from the aligned returns above. Short selling and unrestricted leverage are permitted; no market data is fetched.</p>
        <form className="pvw-frontier-form" onSubmit={calculateFrontier}>
          <label>
            <span>Target period returns (decimal fractions)</span>
            <SerialNumberedInputTable
              label="Target period returns"
              headers={["Target return (decimal)"]}
              columnTypes={["number"]}
              rows={targetReturnRows.map((value) => [value])}
              onCellChange={(rowIndex, _columnIndex, value) => updateTargetReturn(rowIndex, value)}
            />
            <small>Leave blank to generate eight targets spanning your assets&apos; mean returns, or enter at least two distinct feasible targets, one per row. Asset IDs are entered with each asset above; leave all blank to use generated IDs.</small>
          </label>
          <button type="submit" disabled={frontierLoading}>
            <Activity size={16} /> {frontierLoading ? "Calculating…" : "Calculate efficient frontier"}
          </button>
        </form>
        {frontierError && <p className="pvw-error" role="alert">{frontierError}</p>}
        {frontier && (
          <div className="pvw-frontier-results" aria-live="polite">
            <EfficientFrontierChart
              assets={frontierAssets}
              points={frontier.points.map((point) => ({
                volatility: Number(point.standard_deviation),
                expectedReturn: Number(point.expected_return),
              }))}
            />
            {autoTargets && <small>Targets were generated automatically from the asset mean returns.</small>}
            <div className="pvw-table-scroll">
              <table>
                <caption>Minimum-variance portfolios for the supplied target returns</caption>
                <thead>
                  <tr>
                    <th scope="col">S/N</th>
                    <th scope="col">Target return</th>
                    <th scope="col">Achieved return</th>
                    <th scope="col">Period volatility</th>
                    {frontier.points[0]?.asset_ids.map((assetId) => <th scope="col" key={assetId}>{assetId} weight</th>)}
                  </tr>
                </thead>
                <tbody>
                  {frontier.points.map((point, index) => (
                    <tr key={`${point.target_return}-${point.expected_return}`}>
                      <th scope="row">{index + 1}</th>
                      <td>{formatPercent(point.target_return)}</td>
                      <td>{formatPercent(point.expected_return)}</td>
                      <td>{formatPercent(point.standard_deviation)}</td>
                      {point.weights.map(([assetId, weight]) => <td key={assetId}>{formatPercent(weight)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <small>Methodology version {frontier.method_version}. Weight percentages may be negative or exceed 100% because short selling and leverage are unconstrained.</small>
          </div>
        )}
      </section>
    </section>
  );
}
