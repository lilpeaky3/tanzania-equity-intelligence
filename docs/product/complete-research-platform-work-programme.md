# TEI Complete Research Platform Work Programme

**Scope:** product, research capability, data governance, quality, and user experience. Hosting and deployment work is deliberately excluded.

**Operating rule:** extend existing domain engines and workspaces; do not recreate them. A capability is complete only when implementation, tests, access controls, provenance, and failure behaviour are demonstrated.

## 1. Existing capabilities to preserve and extend

The repository already contains deterministic, versioned calculation domains and API routes for:

- Equity valuation: CAPM, WACC, DCF, Gordon-growth and multistage DDM, trading comparables, and sensitivity/benchmark work.
- Fixed income: bond pricing, yield to maturity, duration, convexity, DV01, and credit spreads.
- Portfolio and risk: returns, covariance, risk attribution, stress testing, beta/alpha, and Markowitz optimisation.
- Financial analysis: financial-statement metrics, earnings quality, liquidity, FX, and capital budgeting.
- Academic statistics: descriptive statistics, correlation, regression, and related methods.
- Evidence governance: source artifacts, extraction lineage, candidate revisions, validation, maker-checker review, approved-observation selection, audit events, and an approved-observation FCFF DCF bridge.
- Frontend laboratories: equity valuation, cost of capital, liquidity, fixed income, portfolio risk, portfolio returns, financial metrics, academic research, issuer reports, and thesis tracking.
- Personal research sign-in and saved-project revisions (merged in PR #134).

These are foundations, not permission to claim every workflow is production-ready. Continue strengthening their test coverage and integration rather than creating duplicate calculators.

## 2. Workstream A — Research engine completion

1. Bring approved issuer observations into reusable ratio, trend, peer-comparison, and valuation inputs. Every output must retain source, period, currency, unit, scale, reviewer, and revision lineage.
2. Extend valuation scenarios to explicit bear/base/bull assumptions, sensitivity matrices, terminal-value diagnostics, and reconciliation checks.
3. Extend portfolio optimisation with practical constraints (long-only, weight bounds, fully invested, cash allocation, and transaction-cost assumptions) and explicit infeasibility reporting.
4. Expand independent reference benchmarks and edge-case/property tests for all calculation families, including date conventions, missing observations, extreme values, singular covariance matrices, and precision boundaries.
5. Persist complete, reproducible valuation-run snapshots (inputs, methodology version, selected observation revisions, outputs, and fingerprints) in a governed store before presenting them as durable issuer research.

## 3. Workstream B — Evidence and data intelligence

1. Finalise the security master, issuer identity, statement-concept taxonomy, reporting-period rules, currency/unit/scale semantics, and corporate-action model.
2. Build a source registry with publisher, source URL/document identifier, publication date, retrieval timestamp, rights status, permitted use, and retention policy.
3. Add freshness, reconciliation, duplicate, outlier, and cross-statement consistency checks. Quarantine conflicts; never silently overwrite or infer financial facts.
4. Keep captured FY2020–FY2025 issuer facts in their current unapproved state until independent review and rights checks are complete.
5. Implement an extraction-job lifecycle (queued, running, succeeded, failed, needs-review), but do not auto-approve extracted values.
6. Add ingestion adapters only after source-specific access and reuse rights are documented. DSE market history and redistribution remain explicitly rights-gated.

## 4. Workstream C — Research intelligence

1. Build a reusable issuer comparison workspace using approved observations and consistent reporting bases.
2. Add sector and peer analysis with transparent peer-selection criteria and survivorship/coverage warnings.
3. Add macroeconomic research workspaces for BoT, NBS, and other permitted sources, with dated observations and revision history.
4. Add investment screening over approved, sufficiently fresh observations; expose missing coverage rather than ranking incomplete companies as if comparable.
5. Add thesis monitoring that compares dated forecasts with subsequently approved outcomes and records forecast revisions without rewriting history.
6. Add risk registers and scenario narratives linked to quantified assumptions rather than unsupported AI conclusions.

## 5. Workstream D — AI research assistant

1. Make AI assistance retrieval-grounded: answer from approved TEI data and user-provided evidence, with source citations and timestamps.
2. Separate sourced facts, model calculations, analyst assumptions, and generated interpretation in every response.
3. Require the assistant to say when evidence is missing, stale, unapproved, or outside source rights.
4. Prevent AI from creating, approving, or changing governed financial observations or investment decisions.
5. Add prompt-injection isolation for uploaded documents and source content, plus tests for unsupported claims and citation integrity.
6. Keep model-provider credentials server-side and make provider use optional; deterministic calculations must remain available independently.

## 6. Workstream E — Reporting and reproducibility

1. Create a common report model shared by issuer, valuation, portfolio, and academic research workspaces.
2. Export PDF, DOCX, and XLSX with methodology, assumptions, source register, data cut-off, limitations, and reproducibility metadata.
3. Preserve exact calculation inputs and output precision; spreadsheet formulas must be auditable and must not replace the API's authoritative results.
4. Add report templates for equity initiation, results update, valuation note, fixed-income analysis, portfolio review, and academic quantitative research.
5. Add report preview, validation, and accessible print layouts. Never export unapproved or rights-restricted observations as publishable facts.

## 7. Workstream F — User experience and collaboration

1. Replace placeholder search with cross-workspace search over permitted issuers, projects, reports, and saved research.
2. Standardise loading, empty, offline, validation, permission, and retry states across all laboratories.
3. Improve keyboard navigation, screen-reader labels, focus states, contrast, responsive layouts, and chart/table alternatives.
4. Add saved views, filters, watchlists, and clear data-freshness indicators.
5. Add team review queues and role-aware collaboration only after identity, role mapping, and RLS have passed independent security review.
6. Make the provenance and approval state visible beside every material financial output.

## 8. Workstream G — Tanzania-focused coverage

1. Maintain a verified DSE issuer/security reference directory and corporate-action history.
2. Build coverage for listed banks, telecoms, agriculture, manufacturing, consumer goods, and other sectors from permitted primary sources.
3. Add BoT monetary policy, treasury securities, exchange-rate, inflation, and interest-rate series where source rights permit.
4. Add NBS macroeconomic and sector indicators with publication/revision dates and definitions.
5. Use Tanzania-relevant valuation inputs only when the source, observation date, and methodology are documented; never hard-code a supposedly current risk-free rate or equity-risk premium.

## 9. Workstream H — Quality, security, and governance

1. Add end-to-end tests for sign-in, saved-project isolation, issuer evidence intake, revision, validation, review, approved selection, and valuation lineage.
2. Independently review authentication, authorization, RLS, service boundaries, upload validation, malware scanning, retention, and audit immutability.
3. Add dependency and secret scanning, request-size/rate controls, structured redacted logs, correlation IDs, and safe error contracts.
4. Add backup/restore and data-retention procedures, plus documented incident and correction workflows.
5. Add accessibility, performance, and browser/device regression suites.
6. Maintain a traceable decision register for schema, taxonomy, roles, data rights, and retention decisions.

## 10. Hard gates and constraints

- No invented market prices, financial facts, citations, or analyst assumptions.
- No silent data correction, implicit period alignment, or hidden unit conversion.
- No publication or redistribution before source-specific rights approval.
- No production schema, policy, secret, storage, or account mutation as part of ordinary feature work.
- No paid provider, subscription, or data purchase without explicit user instruction.
- No deployment or hosting work in this programme.
- No AI-generated Buy/Hold/Sell conclusion presented as a verified research finding.
- Existing calculation and governance domains remain the source of truth; frontend components must not duplicate financial logic.

## 11. Completion protocol

For each work item:

1. Inspect the existing implementation and tests before editing.
2. Implement in the existing domain boundary and add independent tests.
3. Run the narrow test suite, then the relevant full quality suite.
4. Update the completion register and methodology documentation.
5. Open a focused pull request; merge only when required checks pass.
6. Report exactly what changed, what passed, what remains blocked, and whether anything external was touched.

A work item is not complete because a screen exists or a build succeeds. It is complete when its behaviour, controls, provenance, tests, and limitations are evidenced.
