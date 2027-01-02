# TEI market engine (`TEI_MARKET_ENGINE`)

The engine supplies a complete exchange day to every part of TEI until DSE data is licensed. Its figures are modelled. They are **not DSE quotes**, and each record says so through its source code.

## What it sends

| Series | Contents |
|---|---|
| Shares | 28 listed shares: open, high, low, close, volume, turnover, deals |
| Funds | 3 exchange-traded funds |
| Bonds | 15 Treasury bonds and 15 corporate, green, sukuk, infrastructure and subnational bonds: price, yield, face value, turnover, deals |
| Indices | DSEI, TSI, IA, BI, CS |
| Market summary | Total and domestic market value, turnover, volume, deals |
| Others | Market value of each share, dividends with their dates |

Company figures (earnings, ROE, debt, fair value) travel in the feed for engine data only. They are never shown beside DSE prices.

## How the figures are made

`apps/api/app/domains/market_engine/reference.py` holds rounded price levels published for three dates, shares in issue, bond terms and holidays. `engine.py` moves prices between those levels with one market factor and a factor for each share. It follows DSE's rules:

- daily limits of 15%, 5% or 2%, by company size
- price steps of TZS 5 below 1,000 and TZS 10 from there
- a volume-weighted closing price, unchanged when fewer than 100 shares trade
- no session on weekends and public holidays

The same date always gives the same figures, and a new day never changes an old one.

## The evening delivery

Vercel Cron calls `/api/market-data/ingestion/scheduled` at 18:30 in Dar es Salaam, Monday to Friday. Until `CRON_SECRET` is set for the DSE feed, this call can only store finished engine sessions. It takes no input and a repeat adds nothing. The API runs `deliver()`, which turns every missing session into CSV files and passes them through the same importer DSE files use. A missed evening is caught up the next time. Running it twice adds nothing.

## How pages read it

`GET /api/v1/service/market-feed` returns one feed. The website publishes it at `/market-feed.json`, `MarketGate` loads it before a page that needs it, and the home dashboard reads its part from `/tei-market-data.js`. Without an API (local work, tests and previews) the website uses `apps/web/src/data/market-snapshot.json`. Refresh that file with:

    PYTHONPATH=apps/api python scripts/market-snapshot.py 2026-12-31

## Switching to DSE

Nothing is switched by hand. The feed changes to `DSE_OFFICIAL` once its rights are permitted for `display` and at least 30 sessions are stored. Engine rows are then left out of every view, so the two are never mixed. See the [go-live checklist](../operations/dse-go-live-checklist.md).

## Tests

- `apps/api/tests/test_market_engine.py`: exchange rules, repeatability and market-wide levels.
- `apps/api/tests/test_market_engine_delivery_postgres.py`: the delivery on a real database, and the change to DSE.
- `apps/web/src/features/market-data/`: the feed as the website reads it, and the change to DSE.
- `apps/api/tests/test_web_market_export_contract.py` and `test_web_recommendation_contract.py`: files written by the website, read by the API. Refresh them with `npx vitest run -u` in `apps/web`.
