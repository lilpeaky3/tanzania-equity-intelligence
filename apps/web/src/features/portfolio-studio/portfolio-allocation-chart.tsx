"use client";

import { useMemo, useState } from "react";

type AllocationPoint = { name: string; value: number };

const COLORS = ["#087f68", "#2563a6", "#67b8a7", "#80a9d2", "#b7d8cd", "#a7b7c9", "#4f8f82", "#6b86a8"];

function pointOnCircle(cx: number, cy: number, radius: number, angle: number) {
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}

function slicePath(start: number, end: number, outerRadius: number, innerRadius: number) {
  const cx = 200;
  const cy = 112;
  const startOuter = pointOnCircle(cx, cy, outerRadius, start);
  const endOuter = pointOnCircle(cx, cy, outerRadius, end);
  const largeArc = end - start > Math.PI ? 1 : 0;

  if (innerRadius === 0) {
    return `M ${cx} ${cy} L ${startOuter.x} ${startOuter.y} A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${endOuter.x} ${endOuter.y} Z`;
  }

  const endInner = pointOnCircle(cx, cy, innerRadius, end);
  const startInner = pointOnCircle(cx, cy, innerRadius, start);
  return `M ${startOuter.x} ${startOuter.y} A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${endOuter.x} ${endOuter.y} L ${endInner.x} ${endInner.y} A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${startInner.x} ${startInner.y} Z`;
}

export function PortfolioAllocationChart({
  data,
  sourceLabel,
  asOf,
}: {
  data: AllocationPoint[];
  sourceLabel: string;
  asOf: string;
}) {
  const [style, setStyle] = useState<"donut" | "pie">("donut");
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const total = useMemo(() => data.reduce((sum, item) => sum + item.value, 0), [data]);
  const slices = useMemo(() => {
    if (total <= 0) return [];
    let angle = -Math.PI / 2;
    return data.filter(item => item.value > 0).map((item, index) => {
      const next = angle + (item.value / total) * Math.PI * 2;
      const slice = {
        ...item,
        color: COLORS[index % COLORS.length],
        path: slicePath(angle, next, 88, style === "donut" ? 49 : 0),
        percent: (item.value / total) * 100,
      };
      angle = next;
      return slice;
    });
  }, [data, style, total]);

  const selected = slices.find(slice => slice.name === selectedName) ?? null;
  const money = (value: number) => new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(value);

  return (
    <div className="ps-allocation-visual">
      <div className="ps-allocation-visual-head">
        <div>
          <strong>Allocation composition</strong>
          <span>{sourceLabel} · Latest observation: {asOf}</span>
        </div>
        <div className="ps-chart-switch" role="group" aria-label="Allocation chart style">
          <button type="button" aria-pressed={style === "donut"} onClick={() => setStyle("donut")}>Donut</button>
          <button type="button" aria-pressed={style === "pie"} onClick={() => setStyle("pie")}>Pie</button>
        </div>
      </div>
      {slices.length ? (
        <svg className="ps-allocation-chart" viewBox="0 0 400 224" role="group" aria-label={`Interactive portfolio allocation chart using ${sourceLabel}, latest observation ${asOf}`}>
          {slices.length === 1 ? (
            <circle cx="200" cy="112" r="88" fill={slices[0].color} stroke={selectedName === slices[0].name ? "#173d48" : "#ffffff"} strokeWidth={selectedName === slices[0].name ? 5 : 2} role="button" tabIndex={0} aria-label={`Select ${slices[0].name}, ${slices[0].percent.toFixed(1)} percent`} onClick={() => setSelectedName(selectedName === slices[0].name ? null : slices[0].name)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedName(selectedName === slices[0].name ? null : slices[0].name); } }}>
              <title>{slices[0].name}: {slices[0].percent.toFixed(1)}% · {new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(slices[0].value)}</title>
            </circle>
          ) : slices.map((slice, index) => (
            <path key={slice.name + index} d={slice.path} fill={slice.color} stroke={selectedName === slice.name ? "#173d48" : "#ffffff"} strokeWidth={selectedName === slice.name ? 5 : 2} opacity={selectedName && selectedName !== slice.name ? 0.48 : 1} role="button" tabIndex={0} aria-label={`Select ${slice.name}, ${slice.percent.toFixed(1)} percent`} aria-pressed={selectedName === slice.name} onClick={() => setSelectedName(selectedName === slice.name ? null : slice.name)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedName(selectedName === slice.name ? null : slice.name); } }}>
              <title>{slice.name}: {slice.percent.toFixed(1)}% · {new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(slice.value)}</title>
            </path>
          ))}
          {style === "donut" ? (
            <g textAnchor="middle">
              {slices.length === 1 ? <circle cx="200" cy="112" r="49" fill="#ffffff" /> : null}
              <text x="200" y="108" fill="#668087" fontSize="10">{selected ? selected.name : "TOTAL VALUE"}</text>
              <text x="200" y="126" fill="#173d48" fontSize="12" fontWeight="700">{selected ? `${selected.percent.toFixed(1)}%` : `${new Intl.NumberFormat("en-TZ", { notation: "compact", maximumFractionDigits: 1 }).format(total)} TZS`}</text>
            </g>
          ) : null}
        </svg>
      ) : (
        <p className="ps-empty">A complete valued allocation is required before the chart can be displayed. Add permitted prices for current holdings.</p>
      )}
      {slices.length ? <div className="ps-allocation-legend" aria-label="Select an asset to inspect its allocation">{slices.map(slice => <button key={slice.name} type="button" className={selectedName === slice.name ? "ps-allocation-legend-item is-selected" : "ps-allocation-legend-item"} aria-pressed={selectedName === slice.name} onClick={() => setSelectedName(selectedName === slice.name ? null : slice.name)}><i style={{ background: slice.color }} /><span>{slice.name}</span><strong>{slice.percent.toFixed(1)}%</strong><small>{money(slice.value)}</small></button>)}</div> : null}
      <p className="ps-allocation-chart-note">Chart uses the same valued holdings and calculated weights shown below. Source labels describe the recorded valuation inputs; they do not certify an official DSE feed.</p>
    </div>
  );
}
