# TEI synthetic demonstration dataset (`TEI_SYNTHETIC_DEMO`)

Synthetic, deterministic, **not DSE data**. It exists so charts, filters, exports,
imports and portfolio/risk workflows can be exercised without a licensed feed. It
must never be presented as exchange-reported or used as evidence of market activity.

## What it contains

40 instruments (`SYNTH01`–`SYNTH40`) × 250 weekday trading days = 10,000 daily bars,
2026-01-05 to 2026-12-18, in TZS. Public holidays are not modelled.

- One shared calendar, so every instrument is aligned for return analysis.
- A common market factor, per-instrument sensitivity and idiosyncratic noise, mild
  volatility clustering, a ±10% daily move cap, and opens that continue from the
  previous close. Typical results: annualised volatility ~15–37%, average pairwise
  return correlation ~0.15.
- Whole-number prices with valid OHLC (`high ≥ open, close, low`; `low ≤ open, close`).

## Single source of truth

`apps/web/src/features/market-data-sandbox/synthetic-market-data.ts` is the only
generator (dates, tickers and the window live in `synthetic-market-constants.ts`,
which the Market Intelligence, Company Research and Portfolio Studio workspaces
import for their stored-data queries). The API benchmark in
`apps/api/tests/test_synthetic_market_data_import_benchmark.py` is a separate
throughput test with its own fixture and is not this dataset.

## Contract between web and API

`apps/api/tests/fixtures/synthetic_demo_market_sample.csv` is a slice of the real
export. A Vitest test asserts the generator still produces it, and
`apps/api/tests/test_synthetic_demo_web_contract.py` imports it through the real
`import_dse_csv` service and requires zero quarantined rows. After an intentional
generator change, regenerate with:

    TEI_UPDATE_FIXTURES=1 npx vitest run synthetic-market-data

## Loading it into the stored market-data tables

1. Open **DSE Data Sandbox**, set the explorer to *All instruments*, clear the search,
   and choose **Export filtered CSV** (10,000 rows).
2. In **Market Intelligence**, import it with source `TEI_SYNTHETIC_DEMO` and series
   `equity_daily_bar`.

Rows previously imported from the earlier sandbox (2025 dates) can stay: the
workspaces now query only the current window, and the uniqueness key
`(source, instrument, date)` means the two sets never collide.

## Using it for risk analysis

In the sandbox, choose a basket size and **Export returns CSV**, then import it in
**Portfolio risk → Portfolio risk validation → Import aligned portfolio return
series**. The file has `asset_id, weight, return_1 … return_249` with equal weights
that sum to exactly 1.

## Using it in the Recommendation center

Simulated fundamentals (fair value, ROE, debt-to-equity, dividend yield) are generated per
instrument by `syntheticFundamentals` and are not issuer figures. Through the real engine
all 40 instruments score at 100% evidence coverage, with a spread of outcomes (BUY, HOLD and
SELL). See `docs/workflows/recommendation-data-controls.md`.
