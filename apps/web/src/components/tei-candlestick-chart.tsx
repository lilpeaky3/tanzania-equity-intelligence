"use client";

import {
  CandlestickSeries,
  createChart,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  type IChartApi,
  type Time,
} from "lightweight-charts";
import { useCallback, useEffect, useRef, useState } from "react";

import { percentChange, placeTooltip, prefersReducedMotion, type OhlcvPoint } from "@/lib/tei-chart-model";
import { formatDisplayDate } from "@/lib/time-series";

import "./tei-line-chart.css";

const UP = "#177c71";
const DOWN = "#b94a48";
const FONT = "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif";

interface Hover { left: number; top: number; width: number; bar: OhlcvPoint }

export function TEICandlestickChart({
  data,
  height = 260,
  ariaLabel,
  valueFormatter = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 }),
  unavailableMessage = "No valid OHLC bars were returned for this range.",
}: {
  data: readonly OhlcvPoint[];
  height?: number;
  ariaLabel: string;
  valueFormatter?: (value: number) => string;
  unavailableMessage?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const programmaticRef = useRef(false);
  const barsRef = useRef<Map<string, OhlcvPoint>>(new Map());
  const [hover, setHover] = useState<Hover | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const hasData = data.length > 0;

  const fit = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    programmaticRef.current = true;
    chart.timeScale().fitContent();
    setZoomed(false);
    window.requestAnimationFrame(() => { programmaticRef.current = false; });
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasData) return;
    barsRef.current = new Map(data.map((bar) => [bar.time, bar]));

    const chart = createChart(container, {
      width: container.clientWidth,
      height,
      layout: { background: { color: "#ffffff" }, textColor: "#6f8184", fontFamily: FONT, fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "#eef2f0" } },
      rightPriceScale: { borderColor: "#e5ebeb", scaleMargins: { top: 0.08, bottom: 0.28 } },
      timeScale: { borderColor: "#e5ebeb", timeVisible: false, rightOffset: 2 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
      kineticScroll: { mouse: false, touch: true },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "#9db9b2", width: 1, style: LineStyle.Dashed, labelBackgroundColor: UP },
        horzLine: { color: "#9db9b2", width: 1, style: LineStyle.Dashed, labelBackgroundColor: UP },
      },
      localization: { priceFormatter: valueFormatter },
    });
    chartRef.current = chart;

    const candles = chart.addSeries(CandlestickSeries, {
      upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN,
      priceLineVisible: false,
    });
    candles.setData(data.map((bar) => ({ time: bar.time as Time, open: bar.open, high: bar.high, low: bar.low, close: bar.close })));

    const volume = chart.addSeries(HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "volume", lastValueVisible: false, priceLineVisible: false });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.78, bottom: 0 } });
    volume.setData(data.map((bar) => ({
      time: bar.time as Time,
      value: bar.volume,
      color: bar.close >= bar.open ? "rgba(23,124,113,.35)" : "rgba(185,74,72,.35)",
    })));

    chart.subscribeCrosshairMove((param) => {
      const bar = typeof param.time === "string" ? barsRef.current.get(param.time) : undefined;
      if (!param.point || !bar) { setHover(null); return; }
      setHover({ left: param.point.x, top: param.point.y, width: container.clientWidth, bar });
    });
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      if (!programmaticRef.current) setZoomed(true);
    });

    fit();
    if (!prefersReducedMotion()) {
      container.classList.remove("tei-chart-reveal");
      void container.offsetWidth;
      container.classList.add("tei-chart-reveal");
    }

    const resizeObserver = new ResizeObserver(() => chart.applyOptions({ width: container.clientWidth }));
    resizeObserver.observe(container);
    return () => {
      resizeObserver.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [data, fit, hasData, height, valueFormatter]);

  if (!hasData) {
    return <div className="tei-chart-unavailable" role="status" style={{ height }}>{unavailableMessage}</div>;
  }

  return (
    <div className="tei-chart-frame">
      <div className="tei-chart-stage" style={{ height }}>
        <div aria-label={ariaLabel} className="tei-line-chart" ref={containerRef} role="img" style={{ height, width: "100%" }} />
        {zoomed ? <button className="tei-chart-reset" onClick={fit} type="button">Reset zoom</button> : null}
        {hover ? (() => {
          const { bar } = hover;
          const change = percentChange(bar.open, bar.close);
          const spot = placeTooltip({ pointX: hover.left, pointY: hover.top, boxWidth: 170, boxHeight: 128, containerWidth: hover.width, containerHeight: height });
          return (
            <div aria-hidden="true" className="tei-chart-tooltip tei-chart-tooltip-ohlc" style={{ left: spot.left, top: spot.top }}>
              <span>{formatDisplayDate(bar.time)}</span>
              <dl>
                <dt>Open</dt><dd>{valueFormatter(bar.open)}</dd>
                <dt>High</dt><dd>{valueFormatter(bar.high)}</dd>
                <dt>Low</dt><dd>{valueFormatter(bar.low)}</dd>
                <dt>Close</dt><dd>{valueFormatter(bar.close)}</dd>
                <dt>Volume</dt><dd>{bar.volume.toLocaleString("en-US")}</dd>
              </dl>
              {change !== null ? <strong style={{ color: change >= 0 ? UP : DOWN }}>{change >= 0 ? "+" : ""}{change.toFixed(2)}%</strong> : null}
            </div>
          );
        })() : null}
      </div>
    </div>
  );
}
