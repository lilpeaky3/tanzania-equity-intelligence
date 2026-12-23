"use client";

import { useEffect, useRef, useState } from "react";
import type { EChartsType } from "echarts";

type AllocationPoint = { name: string; value: number };

export function PortfolioAllocationChart({
  data,
  sourceLabel,
  asOf,
}: {
  data: AllocationPoint[];
  sourceLabel: string;
  asOf: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const [style, setStyle] = useState<"donut" | "pie">("donut");

  useEffect(() => {
    let active = true;
    let observer: ResizeObserver | undefined;

    if (!data.length) return;

    void import("echarts").then(({ init }) => {
      if (!active || !containerRef.current) return;
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const chart = init(containerRef.current, undefined, { renderer: "canvas" });
      chartRef.current = chart;
      chart.setOption({
        animation: !reducedMotion,
        animationDuration: reducedMotion ? 0 : 650,
        color: ["#087f68", "#2563a6", "#67b8a7", "#80a9d2", "#b7d8cd", "#a7b7c9"],
        tooltip: {
          trigger: "item",
          formatter: (params: unknown) => {
            const point = Array.isArray(params) ? params[0] : params;
            if (!point || typeof point !== "object") return "";
            const item = point as { name?: string; value?: unknown; percent?: number };
            const value = Number(item.value);
            return `${item.name ?? "Asset"}<br/>${new Intl.NumberFormat("en-TZ", { style: "currency", currency: "TZS", maximumFractionDigits: 0 }).format(Number.isFinite(value) ? value : 0)}<br/>${(item.percent ?? 0).toFixed(1)}%`;
          },
        },
        series: [{
          name: "Portfolio allocation",
          type: "pie",
          radius: style === "donut" ? ["48%", "76%"] : "76%",
          center: ["50%", "50%"],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: "#ffffff", borderWidth: 3, borderRadius: 5 },
          label: { show: true, color: "#34534b", fontSize: 11, formatter: "{b}  {d}%" },
          labelLine: { length: 12, length2: 9, lineStyle: { color: "#9aada6" } },
          emphasis: { scale: true, scaleSize: 7, itemStyle: { shadowBlur: 16, shadowColor: "#173d4822" } },
          data,
        }],
      });
      observer = new ResizeObserver(() => chart.resize());
      observer.observe(containerRef.current);
    });

    return () => {
      active = false;
      observer?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [data, style]);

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
      {data.length ? (
        <div ref={containerRef} className="ps-allocation-chart" role="img" aria-label={`Portfolio allocation chart using ${sourceLabel}, latest observation ${asOf}`} />
      ) : (
        <p className="ps-empty">A complete valued allocation is required before the chart can be displayed. Add permitted prices for current holdings.</p>
      )}
      <p className="ps-allocation-chart-note">Chart uses the same valued holdings and calculated weights shown below. Source labels describe the recorded valuation inputs; they do not certify an official DSE feed.</p>
    </div>
  );
}
