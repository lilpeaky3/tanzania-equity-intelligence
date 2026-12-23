/**
 * Shared visual tokens for TEI financial charts.
 *
 * Keep these values presentation-only: chart data, calculations, provenance,
 * and financial model outputs must remain owned by their existing modules.
 */
export const TEI_CHART_THEME = {
  colors: {
    canvas: "#ffffff",
    ink: "#17313d",
    muted: "#53666d",
    grid: "#e8edf0",
    gridSubtle: "#f0f3f5",
    border: "#dfe6ea",
    teal: "#177c71",
    tealDark: "#0e5d58",
    tealFillTop: "rgba(20, 125, 117, 0.22)",
    tealFillBottom: "rgba(20, 125, 117, 0.015)",
    navy: "#243f4a",
    crosshair: "#81949c",
    positive: "#23845e",
    negative: "#c44747",
    neutral: "#8a9693",
    white: "#ffffff",
  },
  typography: {
    fontFamily: "Inter, Segoe UI, sans-serif",
    fontSize: 11,
  },
  sizing: {
    defaultHeight: 260,
    compactHeight: 190,
    toolbarRadius: 7,
  },
  motion: {
    interactionMs: 160,
    chartEntranceMs: 420,
  },
} as const;

export type TEIChartPalette = typeof TEI_CHART_THEME.colors;
