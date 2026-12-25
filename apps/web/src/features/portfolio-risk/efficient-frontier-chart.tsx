"use client";

import { useState, type PointerEvent as ReactPointerEvent } from "react";
import { linePath, niceScale, project, splitFrontier, type FrontierPlotPoint } from "./chart-model";
import { financialChartColour } from "../../lib/financial-chart-colours";

export type FrontierAsset = { id: string; volatility: number; expectedReturn: number };

const W = 760;
const H = 360;
const M = { left: 64, right: 24, top: 20, bottom: 52 };

const pct = (value: number) => `${(value * 100).toFixed(2)}%`;

export function EfficientFrontierChart({
  points,
  assets,
}: {
  points: readonly FrontierPlotPoint[];
  assets: readonly FrontierAsset[];
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  if (points.length < 2) return null;
  const xs = [...points.map((p) => p.volatility), ...assets.map((a) => a.volatility)];
  const ys = [...points.map((p) => p.expectedReturn), ...assets.map((a) => a.expectedReturn)];
  const xScale = niceScale(Math.min(...xs), Math.max(...xs), 6);
  const yScale = niceScale(Math.min(...ys), Math.max(...ys), 6);
  const px = (v: number) => project(v, xScale, M.left, W - M.right);
  const py = (v: number) => project(v, yScale, H - M.bottom, M.top);
  const split = splitFrontier(points);
  const toXY = (list: readonly FrontierPlotPoint[]) =>
    list.map((p) => ({ x: px(p.volatility), y: py(p.expectedReturn) }));
  const mv = split.minVariance;
  const onMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width) return;
    const x = ((event.clientX - box.left) / box.width) * W;
    const y = ((event.clientY - box.top) / box.height) * H;
    let best = -1;
    let bestDistance = 40 * 40;
    points.forEach((p, index) => {
      const d = (px(p.volatility) - x) ** 2 + (py(p.expectedReturn) - y) ** 2;
      if (d < bestDistance) { bestDistance = d; best = index; }
    });
    setHovered(best >= 0 ? best : null);
  };
  const active = hovered !== null && hovered < points.length ? points[hovered] : null;

  return (
    <figure className="pvw-frontier-figure">
      <svg
        aria-label="Efficient frontier: expected return against volatility"
        className="pvw-frontier-chart"
        role="img"
        viewBox={`0 0 ${W} ${H}`}
        onPointerLeave={() => setHovered(null)}
        onPointerMove={onMove}
      >
        <title>Efficient frontier</title>
        <desc>
          Minimum-variance portfolios plotted by period volatility (horizontal) and expected
          period return (vertical). The solid line is the efficient branch; the dashed line is
          the inefficient branch below the minimum-variance portfolio.
        </desc>
        {yScale.ticks.map((tick) => (
          <g key={`y${tick}`}>
            <line className="pvw-grid" x1={M.left} x2={W - M.right} y1={py(tick)} y2={py(tick)} />
            <text className="pvw-axis" textAnchor="end" x={M.left - 8} y={py(tick) + 3}>{pct(tick)}</text>
          </g>
        ))}
        {xScale.ticks.map((tick) => (
          <g key={`x${tick}`}>
            <line className="pvw-grid" x1={px(tick)} x2={px(tick)} y1={M.top} y2={H - M.bottom} />
            <text className="pvw-axis" textAnchor="middle" x={px(tick)} y={H - M.bottom + 16}>{pct(tick)}</text>
          </g>
        ))}
        <line className="pvw-axis-line" x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} />
        <line className="pvw-axis-line" x1={M.left} x2={M.left} y1={M.top} y2={H - M.bottom} />
        <text className="pvw-axis-title" textAnchor="middle" x={(M.left + W - M.right) / 2} y={H - 8}>
          Period volatility (standard deviation)
        </text>
        <text
          className="pvw-axis-title"
          textAnchor="middle"
          transform={`translate(14 ${(M.top + H - M.bottom) / 2}) rotate(-90)`}
        >
          Expected period return
        </text>
        <path className="pvw-frontier-inefficient" d={linePath(toXY(split.inefficient))} />
        <path className="pvw-frontier-efficient" d={linePath(toXY(split.efficient))} />
        {points.map((p) => (
          <circle
            className="pvw-frontier-dot"
            cx={px(p.volatility)}
            cy={py(p.expectedReturn)}
            key={`${p.volatility}-${p.expectedReturn}`}
            r="3.5"
          >
            <title>{`Return ${pct(p.expectedReturn)}, volatility ${pct(p.volatility)}`}</title>
          </circle>
        ))}
        {assets.map((a) => (
          <g key={a.id}>
            <rect
              className="pvw-asset-marker"
              fill={financialChartColour(a.expectedReturn, 0, "value")}
              height="9"
              style={{ fill: financialChartColour(a.expectedReturn, 0, "value") }}
              width="9"
              x={px(a.volatility) - 4.5}
              y={py(a.expectedReturn) - 4.5}
            >
              <title>{`${a.id}: return ${pct(a.expectedReturn)}, volatility ${pct(a.volatility)}`}</title>
            </rect>
            <text className="pvw-asset-label" x={px(a.volatility) + 9} y={py(a.expectedReturn) + 3}>{a.id}</text>
          </g>
        ))}
        {mv && (
          <g>
            <circle className="pvw-minvar" cx={px(mv.volatility)} cy={py(mv.expectedReturn)} r="6" />
            <text className="pvw-minvar-label" textAnchor="end" x={px(mv.volatility) - 10} y={py(mv.expectedReturn) + 4}>
              Minimum variance
            </text>
          </g>
        )}
        {active ? (() => {
          const ax = px(active.volatility);
          const ay = py(active.expectedReturn);
          const boxX = ax + 14 + 170 > W - M.right ? ax - 14 - 170 : ax + 14;
          const boxY = Math.min(Math.max(ay - 48, M.top), H - M.bottom - 46);
          return (
            <g aria-hidden="true" pointerEvents="none">
              <line className="pvw-crosshair" x1={ax} x2={ax} y1={M.top} y2={H - M.bottom} />
              <line className="pvw-crosshair" x1={M.left} x2={W - M.right} y1={ay} y2={ay} />
              <circle className="pvw-hover-dot" cx={ax} cy={ay} r="6" />
              <rect className="pvw-tip" height="42" rx="6" width="170" x={boxX} y={boxY} />
              <text className="pvw-tip-label" x={boxX + 10} y={boxY + 17}>{`Return ${pct(active.expectedReturn)}`}</text>
              <text className="pvw-tip-label" x={boxX + 10} y={boxY + 33}>{`Volatility ${pct(active.volatility)}`}</text>
            </g>
          );
        })() : null}
      </svg>
      <figcaption className="pvw-legend">
        <span><i className="pvw-key pvw-key-line" /> Efficient frontier</span>
        <span><i className="pvw-key pvw-key-dash" /> Inefficient branch</span>
        <span><i className="pvw-key pvw-key-asset" /> Individual assets</span>
        <span><i className="pvw-key pvw-key-min" /> Minimum variance</span>
      </figcaption>
    </figure>
  );
}
