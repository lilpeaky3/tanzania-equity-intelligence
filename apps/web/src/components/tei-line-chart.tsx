"use client";

import { CrosshairMode, createChart, LineSeries, LineStyle, type IChartApi, type ISeriesApi, type Time } from "lightweight-charts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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
import {
  FINANCIAL_CHART_COLOURS,
  finiteChartValue,
  financialChartColour,
  type FinancialChartColourMode,
} from "@/lib/financial-chart-colours";

import { placeTooltip, prefersReducedMotion } from "@/lib/tei-chart-model";

import "./tei-line-chart.css";

export interface TEILineChartPoint {
  time: Time;
  value: number;
}

interface TEILineChartProps {
  data: readonly TEILineChartPoint[];
  height?: number;
  ariaLabel: string;
  valueFormatter?: (value: number) => string;
  timeFormatter?: (time: Time) => string;
  unavailableMessage?: string;
  colorMode?: FinancialChartColourMode;
  /**
   * "auto" (default) shows range and daily/monthly controls only for real,
   * densely dated series (ISO YYYY-MM-DD times). Index-based series such as
   * forecast years never get them. "off" always hides them.
   */
  controls?: "auto" | "off";
}

const MIN_POINTS_FOR_CONTROLS = 10;
const MIN_SPAN_DAYS_FOR_CONTROLS = 45;
const CHART_FONT = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";

interface HoverState { left: number; top: number; width: number; time: Time; value: number }

export function TEILineChart({
  data,
  height = 230,
  ariaLabel,
  valueFormatter,
  timeFormatter,
  unavailableMessage = "Chart data unavailable",
  controls = "auto",
  colorMode = "movement",
}: TEILineChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<Array<ISeriesApi<"Line">>>([]);
  const programmaticRef = useRef(false);
  const valueByTimeRef = useRef<Map<string, number>>(new Map());
  const [hover, setHover] = useState<HoverState | null>(null);
  const [zoomed, setZoomed] = useState(false);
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

  const validVisible = useMemo(
    () =>
      visible.filter(
        (point) =>
          finiteChartValue(point.value) !== null &&
          (typeof point.time === "string" || typeof point.time === "number"),
      ),
    [visible],
  );
  const hasData = validVisible.length > 0;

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
        fontFamily: CHART_FONT,
        fontSize: 11,
        // The licence-required TradingView credit is shown as text in the
        // application shell and the NOTICE file instead of a logo on each chart.
        attributionLogo: false,
      },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: "#eef2f0" },
      },
      rightPriceScale: {
        borderColor: "#e5ebeb",
        scaleMargins: { top: 0.12, bottom: 0.08 },
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
      kineticScroll: { mouse: false, touch: true },
      timeScale: {
        borderColor: "#e5ebeb",
        timeVisible: false,
        secondsVisible: false,
        rightOffset: 2,
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#9db9b2", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#177c71" },
        horzLine: { color: "#9db9b2", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#177c71" },
      },
    });

    seriesRef.current = [];
    chartRef.current = chart;

    chart.subscribeCrosshairMove((param) => {
      const value = param.time === undefined ? undefined : valueByTimeRef.current.get(String(param.time));
      if (!param.point || param.time === undefined || value === undefined) {
        setHover(null);
        return;
      }
      setHover({ left: param.point.x, top: param.point.y, width: container.clientWidth, time: param.time, value });
    });
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      if (!programmaticRef.current) setZoomed(true);
    });

    const resizeObserver = new ResizeObserver(() => {
      chart.applyOptions({ width: container.clientWidth });
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = [];
    };
  }, [hasData, height]);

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
  }, [hasData, height, timeFormatter, valueFormatter]);

  const fit = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    programmaticRef.current = true;
    chart.timeScale().fitContent();
    setZoomed(false);
    window.requestAnimationFrame(() => { programmaticRef.current = false; });
  }, []);

  useEffect(() => {
    valueByTimeRef.current = new Map(validVisible.map((point) => [String(point.time), point.value]));
    if (!chartRef.current) return;
    seriesRef.current.forEach((series) => chartRef.current?.removeSeries(series));
    seriesRef.current = [];

    if (validVisible.length === 0) return;

    if (validVisible.length === 1) {
      const point = validVisible[0];
      const series = chartRef.current.addSeries(LineSeries, {
        color: FINANCIAL_CHART_COLOURS.neutral,
        lineWidth: 2,
        crosshairMarkerRadius: 4,
        priceLineVisible: false,
        lastValueVisible: true,
      });
      series.setData([{ time: point.time, value: point.value }]);
      seriesRef.current = [series];
    } else {
      for (let index = 1; index < validVisible.length; index += 1) {
        const previous = validVisible[index - 1];
        const current = validVisible[index];
        const series = chartRef.current.addSeries(LineSeries, {
          color: financialChartColour(current.value, previous.value, colorMode),
          lineWidth: 2,
          crosshairMarkerRadius: 4,
          priceLineVisible: false,
          lastValueVisible: index === validVisible.length - 1,
        });
        series.setData([
          { time: previous.time, value: previous.value },
          { time: current.time, value: current.value },
        ]);
        seriesRef.current.push(series);
      }
    }
    fit();
    // Left-to-right reveal each time the data or range changes; skipped for reduced motion.
    const container = containerRef.current;
    if (container && !prefersReducedMotion()) {
      container.classList.remove("tei-chart-reveal");
      void container.offsetWidth;
      container.classList.add("tei-chart-reveal");
    }
  }, [colorMode, fit, validVisible]);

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
      <div className="tei-chart-stage" style={{ height }}>
        <div
          ref={containerRef}
          aria-label={ariaLabel}
          className="tei-line-chart"
          role="img"
          style={{ height, width: "100%" }}
        />
        {zoomed ? (
          <button className="tei-chart-reset" onClick={fit} type="button">Reset zoom</button>
        ) : null}
        {hover ? (() => {
          const spot = placeTooltip({
            pointX: hover.left,
            pointY: hover.top,
            boxWidth: 150,
            boxHeight: 52,
            containerWidth: hover.width,
            containerHeight: height,
          });
          const label = timeFormatter
            ? timeFormatter(hover.time)
            : typeof hover.time === "string" ? formatDisplayDate(hover.time) : String(hover.time);
          const value = valueFormatter ? valueFormatter(hover.value) : hover.value.toLocaleString("en-US", { maximumFractionDigits: 4 });
          return (
            <div aria-hidden="true" className="tei-chart-tooltip" style={{ left: spot.left, top: spot.top }}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          );
        })() : null}
      </div>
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
