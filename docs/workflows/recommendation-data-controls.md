# Recommendation Center data controls

The recommendation engine scores whatever it is given. It receives one `issuer_code` and
free-text source references, so it **cannot** tell whether the valuation, price, trend and
liquidity describe the same company, are in the same currency, or are real. Those checks run
in the web app, in `apps/web/src/features/recommendations/recommendation-integrity.ts`,
before anything is sent. The engine's own rules (formats, signs, "observed at ≤ as-of",
grouping) still apply afterwards.

## Evidence carries its subject

Every handoff block records what it was measured for: valuation (`valuationIssuerCode`,
`valuationSecurityCode`), price/trend/liquidity (`…InstrumentCode`), quality and dividends
(`…IssuerCode`). Valuation and price have **separate** currencies
(`valuationCurrencyCode`, `priceCurrencyCode`); a later handoff can no longer overwrite the
currency of an earlier one.

## What blocks scoring

| Control | Rule |
|---|---|
| Valuation issuer | A DCF/DDM must be for the selected issuer. A security code only extends the match when the valuation is already for that issuer. |
| Market subject | Price, trend and liquidity must be measured for the issuer or its valuation security code. |
| Unlabelled inputs | Market inputs with no recorded instrument need an explicit confirmation, which is reset whenever new evidence arrives. |
| Currency | Valuation and price must be in the same currency. |
| Timing | Nothing may be dated after the as-of time. |
| Synthetic vs real | All-synthetic is a labelled **simulation**; synthetic mixed with real evidence is blocked, in either direction. Provenance comes from the source text (`TEI_SYNTHETIC_DEMO`), never from an instrument's name. |
| Sample values | Anything derived from the calculators' illustrative sample inputs (issuer `SAMPLE_CO`, or a source note saying "Illustrative sample inputs only") is blocked. |
| Other issuer | Evidence prepared for a different issuer is blocked. |

Stale evidence (price/trend/liquidity > 30 days, valuation > 180 days, quality/dividends
> 450 days before the as-of time) is **flagged, not blocked**.

## Issuer changes and restored drafts

Switching the issuer clears evidence prepared for the previous one, and a restored draft is
cleared when a valuation for a different issuer arrives. The center never scores one
company with another's inputs.

## Data lineage

The form shows a lineage table (subject, check, observed time, source for each category).
Each result keeps a snapshot of it, and results built entirely from synthetic data carry a
**SIMULATION** banner.

## Using synthetic data

In the DSE Data Sandbox, **Open in Recommendation center** sends one package for the chosen
instrument: price and 90-day trend from its history, liquidity from the real
`equity/liquidity` calculation on its sessions, and simulated fair value, ROE, debt-to-equity
and dividend yield (`syntheticFundamentals`). It is offered without a filed report, shown as
"Synthetic simulation instrument", and run through the same engine as real data.

Contracts: `apps/api/tests/fixtures/synthetic_demo_recommendation_requests.json` holds the
requests the web app builds; `test_synthetic_demo_recommendation_contract.py` posts them to
the real endpoint. Regenerate after an intentional change with
`TEI_UPDATE_FIXTURES=1 npx vitest run synthetic-recommendation` (from `apps/web`).

## The Calculate button always responds

`prepareSubmission` (`recommendation-submission.ts`) is the single place that decides whether
the form can be sent. It returns **every** problem at once: data-control blocks, a DCF/DDM that
arrived without a market price, a half-completed category, a missing as-of time or issuer.

- The form uses `noValidate`, so no field can silently swallow a click with a browser bubble
  that may be off-screen. Our checks give specific messages instead.
- Problems appear directly above the button and take focus; the button stays enabled whenever
  an issuer is selected, and when it is not, the text beside it says why.
- API validation errors (`detail: [{ loc, msg }]`) are shown as `field: message`, never as raw JSON.
- After a successful calculation the page scrolls to the result and a live region announces
  it ("Recommendation calculated for CRDB: BUY, score 82 out of 100.").
- An empty form is still allowed, so the engine can answer INSUFFICIENT DATA.
- **Clear all inputs** resets the form and its saved copy for this browser tab.
