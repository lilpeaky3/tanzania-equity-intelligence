# Synthetic DSE import benchmark

This benchmark exercises the existing `import_dse_csv` application service with
10,000 deterministic equity-bar rows (40 synthetic instrument codes × 250
dates). It is an isolated parser/application-service performance test, not a
live DSE feed test and not a production database load test.

## Run

From the repository root, with the API requirements installed:

```powershell
py -m pytest apps/api/tests/test_synthetic_market_data_import_benchmark.py -q
```

The test asserts that all 10,000 rows are accepted, with zero quarantined or
duplicate rows. Pytest's test duration is the local ingestion-processing time.
Compare runs on the same machine/runtime when evaluating performance.

## Safety and data contract notes

- The test uses an in-memory store and the explicitly test-only source code
  `TEI_SYNTHETIC_TEST`; it does not use `DSE_OFFICIAL`.
- The source rights state remains `unassessed`. No analytics or publication
  rights are granted.
- The existing equity CSV contract requires `deal_count`. The supplied Excel
  workbook does not contain that field, so the benchmark uses an explicit
  synthetic zero placeholder. It is not an observed DSE deal count.
- The benchmark does not write to Supabase, PostgreSQL, Vercel, or a hosted API.
- This validates parsing, schema/domain validation, duplicate-key handling and
  in-memory batch processing. A separate isolated PostgreSQL staging test is
  required to measure database insert/query performance.
- Never use these observations for live quotes, recommendations, portfolio
  decisions or public market claims.
