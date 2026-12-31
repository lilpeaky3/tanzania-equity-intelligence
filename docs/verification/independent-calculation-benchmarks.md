# Independent calculation verification register

This register distinguishes independent numerical checks from ordinary
example-based unit tests. The production calculation engines remain
Decimal-based; where possible, benchmark tests use hand expansion, a closed
form or a numerically different method.

## Outside libraries and published results

`apps/api/validation` compares TEI with QuantLib, statsmodels, SciPy, CVXPY,
pyxirr, NumPy and numpy-financial on seeded random inputs. The "Independent
evidence" workflow runs it on every change and weekly.
`apps/api/tests/test_bank_of_tanzania_auctions.py` checks the Treasury engine
against published Bank of Tanzania auctions. The current results are shown on
the `/evidence` page, from `apps/web/src/features/evidence/model-validation.json`.

## Existing independent benchmark coverage

| Engine | Independent verification |
|---|---|
| Bond pricing and risk | Central first- and second-price derivatives for modified duration and convexity; cash-flow scale invariance |
| Portfolio covariance | Hand-calculated sample covariance and correlation; explicit date-intersection checks |
| Efficient frontier | Closed-form identity-covariance solutions at global minimum variance and target-return endpoints |
| Portfolio risk | Hand-expanded quadratic form, sample variance and volatility annualisation |
| CAPM / WACC | Hand-calculated CAPM cost of equity, market-value weights and after-tax debt cost |
| Thin-trading beta | Known synthetic lag/current/lead coefficients recovered by Dimson aggregation |
| Money-weighted returns | This increment adds closed-form irregular-period, leap-year day-count and independent float/bisection checks |

## New XIRR benchmark controls

- A two-flow irregular-period result is compared with the closed-form
  ((FV / |PV|)^{365 / days} - 1).
- A multi-contribution irregular schedule is checked against an independent
  float NPV bisection implementation, rather than the production Decimal
  solver.
- A leap-year interval confirms the documented actual-days / 365 basis and
  distinguishes elapsed days from the annualisation denominator.
- Tests also reconcile the two-flow since-inception return with the known
  terminal gain.

## Boundaries and remaining verification

These tests do not validate source data, market-data licensing, accounting
classification or assumptions supplied by analysts. They are deterministic
numerical cross-checks only. Further verification should prioritise
cross-engine API serialization, extreme-but-valid numerical ranges, and
independent statement-to-valuation reconciliation. A successful test suite
does not replace production security, RLS, backup/restore or operational
recovery testing.
