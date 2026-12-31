# Automated financial PDF extraction

## Scope

The initial extractor is a deterministic first pass for issuer annual and interim report PDFs. It is deliberately conservative: it extracts only a controlled set of financial statement labels and numeric cells that can be mapped without guessing.

The extractor is not a replacement for source review, a financial-statement taxonomy governance process, or the maker-checker workflow.

## Processing stages

1. Verify the private evidence object against the registered SHA-256.
2. Extract embedded page text with PyMuPDF.
3. Attempt OCR on pages with fewer than the configured minimum amount of embedded text.
4. Identify statement and notes pages using known statement headings and mapped financial labels.
5. Detect tables and inspect row/cell content and geometry; use a text-layout fallback when a page has no detected table.
6. Parse numeric values with `Decimal`, detect report/comparative years, retain the report currency, and identify the page's scale.
7. Map exact, controlled label aliases to existing concept codes.
8. Attach a page/table/row/column/cell-bounding-box locator and a heuristic confidence score.
9. Record candidates as unapproved records in the existing issuer workflow.

## Confidence semantics

The score is a heuristic from 0 to 1. It rewards an exact controlled label match, table extraction, cell geometry and an explicit matching year header; OCR use reduces the score. It is not statistically calibrated and must not be described as a probability. It never grants approval, bypasses validation, or changes reviewer permissions.

## Source references

A locator has the form `pdf-cell:{...}` and includes a 1-based page number, table number where detected, row and column indices, and cell bounding box where PyMuPDF exposes it. Text-layout fallback locators retain page, row and column but may not have a bounding box. The original PDF remains the authoritative source artifact.

## Currency, period and scale safeguards

- The registered report supplies the issuer, reporting period and reporting currency.
- The extractor only assigns the report period or a prior-year period when a year header explicitly matches one of those periods.
- A table with an explicit currency that conflicts with the report currency is skipped and reported as a warning.
- Scale is detected from page text (millions, thousands, or units); it is not converted into another scale.
- Unmapped labels and unparseable values are not coerced to zero and are not silently assigned a concept.
- The initial alias list is intentionally incomplete. Expand it only with reviewed examples and regression fixtures.

## OCR runtime

Python dependency: PyMuPDF, installed through `apps/api/requirements.txt`.

The OCR fallback requires the Tesseract executable and English language data in the API runtime. On Debian/Ubuntu-based images, the operator can install:

```sh
apt-get update
apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-eng
```

If Tesseract is unavailable, embedded-text extraction continues, but scanned pages are returned as warnings for manual review. A deployment should verify OCR readiness explicitly; the Python package alone does not install the Tesseract binary.

## API

After evidence is registered:

```http
POST /api/v1/issuer-reports/{report_id}/evidence/{evidence_artifact_id}/extract
Authorization: Bearer <Supabase access token>
```

Only an issuer-scoped analyst can initiate extraction. The endpoint returns the extraction run, unapproved candidates, page/table/OCR counts, and warnings. The API does not return private object keys or make candidates available to financial calculations.

## Database change

Migration `20261218000100_tei_extraction_confidence.sql` adds a nullable, bounded confidence column to observation candidates. It is additive and must be reviewed and applied through the normal database migration process. It has not been applied to hosted production as part of this code change.

## Known limitations and next steps

- The first version supports a limited list of statement concepts and common table layouts; it is not a general IFRS parser.
- Comparative-period extraction is limited to explicit current/prior-year headers.
- OCR is English-only in this implementation and requires Tesseract in the deployed runtime.
- OCR confidence calibration, full extracted-text/table artifact retention, note-level disclosure parsing, more issuer-specific layouts, and regression fixtures from rights-cleared sample reports remain outstanding.
- Processing is synchronous. A durable asynchronous job queue, retry policy, progress state, and operator monitoring are not yet implemented.
- All extracted observations require human validation and independent final review before approved-observation queries or calculations can use them.
