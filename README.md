# Tanzania Equity Intelligence (TEI)

An academic financial intelligence platform for Tanzania's capital markets.

TEI combines issuer research, deterministic financial analytics, portfolio and fixed-income tools, and reproducible academic research. Its central design principle is that **financial outputs must be traceable to source data, explicit assumptions, and tested calculation methods**.

## Product scope

- DSE equity market intelligence and issuer profiles
- Financial statement analysis, ratios, peer comparisons, and earnings-quality review
- Equity valuation: DCF, DDM, CAPM, WACC, trading comparables, scenarios, and sensitivities
- Fixed-income pricing, yield, duration, convexity, DV01, and credit-spread analytics
- Portfolio returns, covariance, optimisation, stress testing, and risk measurement
- Academic statistics, research datasets, and reproducible reports
- Evidence intake, validation, review, correction history, and valuation lineage

## Current architecture

TEI is organised as a modular monolith with explicit domain boundaries:

- `apps/web`: Next.js, React, TypeScript, and Tailwind user interface
- `apps/api`: FastAPI application and framework-independent financial/governance domains
- `packages/contracts`: shared TypeScript contracts
- `data/reference`: source-linked reference datasets and captured issuer financial facts
- `docs/`: architecture, roadmap, methodology, governance, deployment, and source documentation
- `apps/api/tests` and feature-level web tests: calculation, domain, and UI-supporting test coverage

The API exposes stateless, versioned calculation endpoints. The web server proxies permitted calculation requests and keeps the service credential server-side. The calculation service uses the `X-TEI-API-Key` header and fails closed when `TEI_API_SHARED_SECRET` is not configured. This is service-to-service protection, not end-user identity or role-based authorization.

See [System Architecture](docs/architecture/overview.md), [Automated Financial PDF Extraction](docs/architecture/automated-financial-pdf-extraction.md), [Development Roadmap](docs/roadmap.md), and the [API guide](apps/api/README.md).

## Development status — 8 December 2026

### Implemented in the repository

- Next.js web application, FastAPI service, shared contracts, and GitHub Actions quality gates.
- Deterministic calculation domains covering equity valuation, fixed income, portfolio/risk, financial-statement analysis, capital budgeting, statistical research, and related methods.
- Versioned calculation API routes with request validation, decimal-safe responses, service authentication, and API tests.
- Authenticated issuer-report API workflow: report registration/listing, private evidence intake, manual extraction-run and candidate recording, immutable revisions, revision-bound validation, maker-checker review, approved-observation retrieval, and append-only audit events.
- Approved-observation FCFF DCF bridge: explicit concept-code mapping, report-period/currency/unit/scale checks, analyst-supplied forecast assumptions, source/reviewer lineage, SHA-256 input/result fingerprints, transactional candidate locking, and valuation audit events. The authenticated issuer workspace exposes the DCF controls.
- Independent formula benchmarks across valuation, fixed income, capital budgeting, portfolio risk and Markowitz efficient-frontier optimisation, benchmark performance, trading comparables, FX, liquidity, financial statements, earnings quality, and academic statistics; the API suite currently passes **640 tests**.
- Durable PostgreSQL workflow adapter and private Supabase evidence-storage adapter, with fail-closed configuration and a `/ready` dependency probe. The dedicated TEI Supabase project is active; its 13 recorded migrations are applied, relevant public tables have RLS enabled, and the private evidence bucket exists. Vercel's public Supabase/API connection settings are configured for production.
- Frontend workspaces for authenticated issuer-report intake/review, portfolio-risk analysis, and investment-thesis tracking.
- Audited issuer financial facts for FY2020–FY2025 covering **9 listed issuers, 54 issuer-year records, and 408 selected facts**: CRDB, NMB, TCC, TBL, DCB, TOL, SWIS, TPCC, and DSE.

### Important limitations

- The issuer-report workflow and approved-observation DCF bridge are implemented and deployed, but the API is not operational: `TEI_DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `TEI_CLAMD_HOST` are still missing, while `TEI_API_SHARED_SECRET` is an empty placeholder in both Vercel projects. Live `/ready` remains HTTP 503. The Supabase Auth project has no user/issuer role assignments or issuer workflow records yet. The DCF bridge records fingerprints and candidate IDs in the audit log; it does not yet persist a full valuation-run record.
- The captured FY2020–FY2025 issuer datasets remain `research_capture_not_approved_for_publication`. They must not be represented as automatically approved public data or used to bypass the review and publication gates.
- Historical DSE prices, volumes, turnover, indices, market capitalisation, and valuation multiples are not included in the issuer-fact coverage. DSE market-data access and usage rights must be cleared before ingestion or redistribution.
- Initial automated PDF extraction is implemented on a feature branch: embedded text and table detection, Tesseract OCR fallback, conservative financial-concept mapping, heuristic confidence scores, and page/table/cell locators. Extracted candidates enter the existing unapproved workflow. Deployment still requires Tesseract and its English language data; OCR availability and extraction coverage require staging verification.
- Identity/role mapping, statement-concept taxonomy, retention, security review, and production operations still require formal review.
- Production deployment readiness, local-device smoke testing, end-to-end workflow testing, and security/operational reviews remain outstanding.

## Next release gates

1. Approve the issuer, reporting-period, statement-concept, identity/role, audit, and correction model.
2. Review the already-applied migrations, RLS, and transaction-level maker-checker enforcement before using governed production records.
3. Configure the missing server-only database/service credentials and malware scanner, then verify the authenticated evidence-to-approved-observation workflow in staging.
4. Confirm source-specific rights, publication timestamps, retention, and redistribution rules before automated ingestion or public display.
5. Complete security, accessibility, performance, backup/recovery, monitoring, and end-to-end release checks.

The Phase 3 workflow contract and persistence plan are design and implementation references, **not authorization to change production schemas, secrets, storage policies, or data**. See [Phase 3 Evidence Workflow Contract](docs/phase-3-evidence-workflow-contract.md), [Phase 3 Persistence/API Plan](docs/phase-3-persistence-api-implementation-plan.md), and the [completion register](docs/status/completion-register.md).

## Non-negotiable principles

1. Never invent, silently infer, or silently overwrite financial observations.
2. Preserve original source documents and raw imported values.
3. Keep raw, reviewed, and calculated data logically distinct.
4. Attach provenance, currency, units, period, and source to financial observations.
5. Use deterministic, independently tested calculation functions.
6. Keep financial logic out of UI components.
7. Require review and an audit trail for material data corrections.
8. Do not expose Supabase service-role credentials or API service secrets in browser code.
9. Version database changes through reviewed migrations; do not apply unapproved production changes.
10. Make assumptions, limitations, data rights, and data freshness visible to users.

## Data sources and rights

The intended primary-source hierarchy includes the Dar es Salaam Stock Exchange (DSE), Bank of Tanzania (BoT), National Bureau of Statistics (NBS), and issuer-published annual and interim reports. Availability, source scope, publication timing, usage rights, redistribution permissions, and update frequency must be assessed before automating ingestion or publishing data. An accessible document is not, by itself, permission to redistribute its contents.

## Security

Never commit credentials, access tokens, service-role keys, private source documents, or production environment files. Use `.env.example` for variable names and descriptions only. End-user authentication and authorization must be enforced server-side before private evidence or governed observations are exposed.

## License

All rights reserved unless a separate license is added by the project owner.
