"use client";

import { AreaSeries, LineSeries, createChart, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  aggregateMonthly,
  filterByRange,
  formatDisplayDate,
  normalizeCalendarSeries,
  spanInDays,
  TIME_RANGES,
  type Granularity,
  type TimeRange,
} from "@/lib/time-series";

import "./tei-line-chart.css";

export interface TEILineChartPoint {
  time: Time;
  value: number;
}

interface TEILineChartProps {
  data: readonly TEILineChartPoint[];
  height?: number;
  ariaLabel: string;
  lineColor?: string;
  valueFormatter?: (value: number) => string;
  timeFormatter?: (time: Time) => string;
  unavailableMessage?: string;
  /**
   * "auto" (default) shows range and daily/monthly controls only for real,
   * densely dated series (ISO YYYY-MM-DD times). Index-based series such as
   * forecast years never get them. "off" always hides them.
   */
  controls?: "auto" | "off";
}

const MIN_POINTS_FOR_CONTROLS = 10;
const MIN_SPAN_DAYS_FOR_CONTROLS = 45;

export function TEILineChart({
  data,
  height = 230,
  ariaLabel,
  lineColor = "#177c71",
  valueFormatter,
  timeFormatter,
  unavailableMessage = "Chart data unavailable",
  controls = "auto",
}: TEILineChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);
  const trendLineRef = useRef<ISeriesApi<"Line"> | null>(null);
  const [range, setRange] = useState<TimeRange>("ALL");
  const [granularity, setGranularity] = useState<Granularity>("daily");

  // Calendar series are sorted and de-duplicated: the chart library throws on
  // unsorted or repeated times, and API bars are not guaranteed to be ordered.
  const calendar = useMemo(() => normalizeCalendarSeries(data), [data]);
  const showControls =
    controls === "auto" &&
    calendar !== null &&
    calendar.length >= MIN_POINTS_FOR_CONTROLS &&
    spanInDays(calendar) >= MIN_SPAN_DAYS_FOR_CONTROLS;
  // A one-month window holds a single monthly point, so monthly starts at 3M.
  const effectiveRange: TimeRange = granularity === "monthly" && range === "1M" ? "3M" : range;

  const visible = useMemo<readonly TEILineChartPoint[]>(() => {
    if (!calendar) return data;
    if (!showControls) return calendar;
    const base = granularity === "monthly" ? aggregateMonthly(calendar) : calendar;
    return filterByRange(base, effectiveRange);
  }, [calendar, data, effectiveRange, granularity, showControls]);

  const hasData = data.length > 0;

  // Create the chart. `hasData` is a dependency so a chart mounted with an
  // empty series is still built once data arrives.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height,
      layout: {
        background: { color: "#ffffff" },
        textColor: "#6f8184",
        fontFamily: "Cascadia Code, Consolas, monospace",
        fontSize: 10,
        // The licence-required TradingView credit is shown as text in the
        // application shell and the NOTICE file instead of a logo on each chart.
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "#eef2f0" },
        horzLines: { color: "#eef2f0" },
      },
      rightPriceScale: {
        borderColor: "#e5ebeb",
      },
      timeScale: {
        borderColor: "#e5ebeb",
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 2,
      },
      crosshair: {
        vertLine: { color: "#9db9b2", labelBackgroundColor: "#177c71" },
        horzLine: { color: "#9db9b2", labelBackgroundColor: "#177c71" },
      },
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: "rgba(0, 0, 0, 0)",
      lineVisible: false,
      lineWidth: 2,
      topColor: "rgba(23, 124, 113, 0.16)",
      bottomColor: "rgba(23, 124, 113, 0.02)",
      crosshairMarkerRadius: 4,
      priceLineVisible: false,
      lastValueVisible: true,
    });
    const trendLine = chart.addSeries(LineSeries, {
      color: lineColor,
      lineWidth: 2,
      crosshairMarkerRadius: 4,
      priceLineVisible: false,
      lastValueVisible: true,
    });
    chartRef.current = chart;
    seriesRef.current = series;
    trendLineRef.current = trendLine;

    const resizeObserver = new ResizeObserver(() => {
      chart.applyOptions({ width: container.clientWidth });
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      trendLineRef.current = null;
    };
  }, [hasData, height, lineColor]);

  // Formatters are applied in place so a parent passing a new inline function
  // never tears the chart down (which would leave it blank).
  useEffect(() => {
    chartRef.current?.applyOptions({
      localization: {
        ...(valueFormatter ? { priceFormatter: valueFormatter } : {}),
        ...(timeFormatter ? { timeFormatter } : {}),
      },
      timeScale: timeFormatter
        ? { tickMarkFormatter: (time: Time) => timeFormatter(time) }
        : {},
    });
  }, [hasData, height, lineColor, timeFormatter, valueFormatter]);

  useEffect(() => {
    if (!seriesRef.current || !trendLineRef.current || !chartRef.current) return;
    seriesRef.current.setData(visible.map((point) => ({ time: point.time, value: point.value })));
    trendLineRef.current.setData(visible.map((point, index) => {
      const previous = visible[index - 1];
      const next = visible[index + 1];
      const comparison = previous ?? next;
      const direction = comparison ? point.value - comparison.value : 0;
      return {
        time: point.time,
        value: point.value,
        color: direction > 0 ? "#23845e" : direction < 0 ? "#c44747" : "#8a9693",
      };
    }));
    chartRef.current.timeScale().fitContent();
  }, [hasData, height, lineColor, visible]);

  if (!hasData) {
    return (
      <div className="tei-chart-unavailable" style={{ height }} role="status">
        {unavailableMessage}
      </div>
    );
  }

  const first = visible[0]?.time;
  const last = visible[visible.length - 1]?.time;

  return (
    <div className="tei-chart-frame">
      {showControls ? (
        <div className="tei-chart-toolbar">
          <div className="tei-chart-segment" role="group" aria-label="Chart range">
            {TIME_RANGES.map((option) => (
              <button
                aria-pressed={effectiveRange === option}
                disabled={granularity === "monthly" && option === "1M"}
                key={option}
                onClick={() => setRange(option)}
                type="button"
              >
                {option === "ALL" ? "All" : option}
              </button>
            ))}
          </div>
          <div className="tei-chart-segment" role="group" aria-label="Chart interval">
            {(["daily", "monthly"] as const).map((option) => (
              <button
                aria-pressed={granularity === option}
                key={option}
                onClick={() => setGranularity(option)}
                type="button"
              >
                {option === "daily" ? "Daily" : "Monthly"}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div
        ref={containerRef}
        aria-label={ariaLabel}
        className="tei-line-chart"
        role="img"
        style={{ height, width: "100%" }}
      />
      {showControls && typeof first === "string" && typeof last === "string" ? (
        <p aria-live="polite" className="tei-chart-status" role="status">
          {visible.length} {granularity === "monthly" ? "monthly observations (last of each month)" : "daily observations"}
          {" · "}
          {formatDisplayDate(first)} – {formatDisplayDate(last)}
        </p>
      ) : null}
    </div>
  );
}
