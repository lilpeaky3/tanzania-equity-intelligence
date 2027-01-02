"use client";

import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { FINANCIAL_CHART_COLOURS, financialChartColour } from "@/lib/financial-chart-colours";
import { nearestIndex } from "@/lib/tei-chart-model";
import { linePath, niceScale, project } from "./chart-model";
import type { PortfolioRiskDataset } from "./types";

export const RANGE_OPTIONS = ["3M", "6M", "1Y", "ALL"] as const;
export type Range = (typeof RANGE_OPTIONS)[number];

export function observationSeries(dataset: PortfolioRiskDataset) {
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

export function observationDrawdownSummary(points: ReturnType<typeof observationSeries>) {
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

/** Observations in a range. Market prices are daily, with about 21 sessions in a month. Typed returns count one by one. */
function observationRangeLength(range: Range, count: number, perMonth: number) {
  return range === "ALL" ? count : Math.min(count, { "3M": 3, "6M": 6, "1Y": 12 }[range] * perMonth);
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

export function PerformanceChart({
  range,
  onRangeChange,
  series,
  perMonth,
}: {
  range: Range;
  onRangeChange: (range: Range) => void;
  series: ReturnType<typeof observationSeries>;
  /** 21 for daily market prices, 1 when each observation is counted by itself. */
  perMonth: number;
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
              {option === "ALL" || perMonth > 1 ? option : `${observationRangeLength(option, series.length - 1, perMonth)} obs.`}
            </button>
          ))}
        </div>
      </div>
      <ObservationChart kind="performance" points={series.slice(-observationRangeLength(range, series.length - 1, perMonth) - 1)} />
      <figcaption className="risk-chart-caption">
        Compounded weighted simple returns · weights reapplied each observation · normalized start = 100
      </figcaption>
    </figure>
  );
}

export function DrawdownChart({
  range,
  series,
  perMonth,
}: {
  range: Range;
  series: ReturnType<typeof observationSeries>;
  /** 21 for daily market prices, 1 when each observation is counted by itself. */
  perMonth: number;
}) {
  return (
    <figure className="risk-chart-figure risk-drawdown-figure">
      <ObservationChart kind="drawdown" points={series.slice(-observationRangeLength(range, series.length - 1, perMonth) - 1)} />
      <figcaption className="risk-chart-caption">
        Decline from the previous compounded peak
      </figcaption>
    </figure>
  );
}

