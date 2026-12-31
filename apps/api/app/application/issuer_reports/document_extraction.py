"""Deterministic first-pass extraction for issuer financial PDFs.

PyMuPDF handles embedded text and table geometry. Pages without usable text
fall back to Tesseract OCR through PyMuPDF's OCR bridge. Extracted candidates
are proposals only: every item remains unapproved in the existing workflow.
"""
from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.domains.governance.issuer_report import IssuerReport

from .models import CandidateInput

EXTRACTOR_NAME = "tei-pymupdf-financial-extractor"
EXTRACTOR_VERSION = "0.1.0"
MIN_TEXT_CHARS = 35
MAX_PDF_PAGES = 500

# Intentionally conservative aliases. Ambiguous labels are not mapped.
CONCEPT_ALIASES: dict[str, tuple[str, ...]] = {
    "REVENUE": ("revenue", "turnover", "total revenue", "gross operating income"),
    "COST_OF_SALES": ("cost of sales", "cost of goods sold", "cost of services"),
    "GROSS_PROFIT": ("gross profit",),
    "OPERATING_PROFIT": ("operating profit", "profit from operations", "operating income"),
    "PROFIT_BEFORE_TAX": ("profit before tax", "profit before taxation"),
    "PROFIT_AFTER_TAX": ("profit after tax", "profit for the year", "net profit", "profit for the period"),
    "TOTAL_ASSETS": ("total assets",),
    "TOTAL_LIABILITIES": ("total liabilities",),
    "TOTAL_EQUITY": ("total equity", "shareholders equity", "shareholder funds", "total shareholders funds"),
    "CASH_AND_CASH_EQUIVALENTS": ("cash and cash equivalents", "cash equivalents", "cash and balances with banks"),
    "TOTAL_BORROWINGS": ("total borrowings", "borrowings", "loans and borrowings", "interest-bearing liabilities"),
    "OPERATING_CASH_FLOW": ("net cash from operating activities", "cash generated from operations", "net cash generated from operating activities"),
    "INVESTING_CASH_FLOW": ("net cash used in investing activities", "net cash from investing activities"),
    "FINANCING_CASH_FLOW": ("net cash from financing activities", "net cash used in financing activities"),
    "EARNINGS_PER_SHARE": ("basic earnings per share", "basic eps", "earnings per share"),
    "DIVIDENDS_PER_SHARE": ("dividend per share", "dividends per share"),
}

STATEMENT_TERMS = re.compile(
    r"statement of (?:profit or loss|comprehensive income|financial position|cash flows|changes in equity)"
    r"|income statement|balance sheet|cash flow statement|notes to the financial statements",
    re.IGNORECASE,
)
NUMBER = re.compile(
    r"^\s*(?:TZS|USD|US\$|KES|UGX|EUR|GBP)?\s*"
    r"(\(?\s*-?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?\s*\)?)"
    r"\s*(?:\*|\(.*?\))?\s*$",
    re.IGNORECASE,
)
YEAR = re.compile(r"\b(20\d{2})\b")


class PDFExtractionError(ValueError):
    """A PDF could not be safely opened or processed."""


@dataclass(frozen=True)
class ExtractionResult:
    candidates: tuple[CandidateInput, ...]
    page_count: int
    financial_pages: tuple[int, ...]
    tables_detected: int
    ocr_pages: tuple[int, ...]
    warnings: tuple[str, ...]
    output_sha256: str


def _normalise_label(value: str) -> str:
    value = unicodedata.normalize("NFKC", value or "").lower()
    value = value.replace("&", " and ")
    value = re.sub(r"[^a-z0-9 ]+", " ", value)
    return " ".join(value.split())


def _concept(label: str) -> str | None:
    normal = _normalise_label(label)
    # Match complete labels or a controlled alias followed by a note marker.
    for code, aliases in CONCEPT_ALIASES.items():
        if normal in aliases:
            return code
    return None


def _decimal(value: str) -> Decimal | None:
    raw = (value or "").strip()
    if raw.lower() in {"", "-", "—", "–", "n/a", "na"}:
        return None
    match = NUMBER.match(raw)
    if not match:
        return None
    candidate = match.group(1).strip().replace(",", "").replace(" ", "")
    negative = candidate.startswith("(") and candidate.endswith(")")
    if negative:
        candidate = candidate[1:-1]
    try:
        result = Decimal(candidate)
    except InvalidOperation:
        return None
    return -result if negative else result


def _period_for_year(report: IssuerReport, year: int) -> tuple[date, date] | None:
    current_year = report.period_end.year
    if year == current_year:
        return report.period_start, report.period_end
    if year == current_year - 1:
        offset = year - current_year
        try:
            return (
                report.period_start.replace(year=report.period_start.year + offset),
                report.period_end.replace(year=report.period_end.year + offset),
            )
        except ValueError:
            return None
    return None


def _currency_in_text(value: str) -> str | None:
    matches = re.findall(r"(?<![A-Z])(TZS|USD|KES|UGX|EUR|GBP)(?![A-Z])|US[$]", value.upper())
    codes = {match or "USD" for match in matches}
    return next(iter(codes)) if len(codes) == 1 else ("MIXED" if codes else None)


def _scale_for_text(value: str) -> str:
    text = value.lower()
    if re.search(r"\b(?:millions?|mn)\b", text):
        return "millions"
    if re.search(r"(?:\bthousands?\b|\b000s\b|'000)", text):
        return "thousands"
    return "units"


def _cell_bbox(cell: object) -> str | None:
    if not isinstance(cell, (tuple, list)) or len(cell) != 4:
        return None
    try:
        return ",".join(f"{float(part):.1f}" for part in cell)
    except (TypeError, ValueError):
        return None


def _candidate(
    *,
    label: str,
    value_text: str,
    report: IssuerReport,
    period: tuple[date, date],
    page_number: int,
    table_number: int,
    row_number: int,
    column_number: int,
    bbox: str | None,
    scale: str,
    ocr_used: bool,
    header_year_matched: bool,
) -> CandidateInput | None:
    concept = _concept(label)
    amount = _decimal(value_text)
    if concept is None or amount is None:
        return None
    score = 0.72
    if _normalise_label(label) in CONCEPT_ALIASES[concept]:
        score += 0.08
    if table_number >= 0:
        score += 0.08
    if header_year_matched:
        score += 0.06
    if bbox:
        score += 0.03
    if ocr_used:
        score -= 0.12
    score = max(0.35, min(0.96, score))
    locator_data = {
        "page": page_number,
        "table": table_number if table_number >= 0 else None,
        "row": row_number,
        "column": column_number,
        "bbox": bbox,
    }
    locator = "pdf-cell:" + json.dumps(locator_data, separators=(",", ":"))
    return CandidateInput(
        concept_code=concept,
        period_start=period[0],
        period_end=period[1],
        value=amount,
        currency_code=report.reporting_currency,
        unit="currency" if concept not in {"EARNINGS_PER_SHARE", "DIVIDENDS_PER_SHARE"} else "per_share",
        scale=scale,
        reported_label=label[:300],
        locator=locator[:500],
        confidence_score=round(score, 4),
    )


def extract_financial_pdf(content: bytes, report: IssuerReport) -> ExtractionResult:
    """Extract conservative, source-located financial candidates from PDF bytes."""
    try:
        import fitz
    except ImportError as exc:
        raise PDFExtractionError("PDF extraction dependency PyMuPDF is not installed.") from exc

    try:
        document = fitz.open(stream=content, filetype="pdf")
    except Exception as exc:
        raise PDFExtractionError("The evidence file could not be opened as a valid PDF.") from exc

    if document.needs_pass:
        document.close()
        raise PDFExtractionError("Password-protected PDFs are not supported by automated extraction.")
    if document.page_count > MAX_PDF_PAGES:
        document.close()
        raise PDFExtractionError(f"PDF exceeds the {MAX_PDF_PAGES}-page automated extraction limit.")

    candidates: list[CandidateInput] = []
    warnings: list[str] = []
    financial_pages: list[int] = []
    ocr_pages: list[int] = []
    tables_detected = 0
    page_texts: list[str] = []

    try:
        for page_index, page in enumerate(document):
            page_number = page_index + 1
            text = page.get_text("text") or ""
            used_ocr = False
            if len(re.sub(r"\s+", "", text)) < MIN_TEXT_CHARS:
                try:
                    ocr_text_page = page.get_textpage_ocr(language="eng", dpi=200, full=True)
                    text = page.get_text("text", textpage=ocr_text_page) or ""
                    used_ocr = bool(text.strip())
                    if used_ocr:
                        ocr_pages.append(page_number)
                except Exception:
                    warnings.append(
                        f"Page {page_number}: no usable embedded text and OCR was unavailable; page needs manual review."
                    )
            page_texts.append(text)
            if not STATEMENT_TERMS.search(text):
                # Table labels may still identify a statement page without a title.
                if not any(_concept(line.strip()) for line in text.splitlines()):
                    continue
            financial_pages.append(page_number)
            scale = _scale_for_text(text)

            page_candidates: list[CandidateInput] = []
            try:
                found = page.find_tables()
                tables = list(found.tables) if found else []
            except Exception:
                tables = []
                warnings.append(f"Page {page_number}: table structure could not be detected.")

            for table_index, table in enumerate(tables):
                tables_detected += 1
                try:
                    rows = table.extract()
                    row_objects = list(table.rows)
                except Exception:
                    warnings.append(f"Page {page_number}, table {table_index + 1}: table cells could not be read.")
                    continue
                table_text = " ".join(str(cell or "") for row in rows for cell in row)
                table_currency = _currency_in_text(table_text)
                if table_currency not in (None, report.reporting_currency):
                    warnings.append(
                        f"Page {page_number}, table {table_index + 1}: currency {table_currency} "
                        f"does not match report currency {report.reporting_currency}; table skipped."
                    )
                    continue
                header_text = " ".join(str(cell or "") for cell in (rows[0] if rows else []))
                years = [int(year) for year in YEAR.findall(header_text)]
                selected_year = report.period_end.year
                selected_column: int | None = None
                header_year_matched = False
                if years:
                    for column_index, cell in enumerate(rows[0]):
                        match = YEAR.search(str(cell or ""))
                        if match and int(match.group(1)) == selected_year:
                            selected_column = column_index
                            header_year_matched = True
                            break
                    if selected_column is None:
                        prior_year = selected_year - 1
                        for column_index, cell in enumerate(rows[0]):
                            match = YEAR.search(str(cell or ""))
                            if match and int(match.group(1)) == prior_year:
                                selected_column = column_index
                                selected_year = prior_year
                                header_year_matched = True
                                break
                period = _period_for_year(report, selected_year)
                if period is None:
                    continue
                for row_index, row in enumerate(rows[1:], start=1):
                    if not row:
                        continue
                    label = str(row[0] or "").strip()
                    concept = _concept(label)
                    if concept is None:
                        continue
                    if selected_column is not None:
                        columns = [selected_column]
                    else:
                        columns = list(range(1, len(row)))
                    numeric_cells = [
                        (column_index, _decimal(str(row[column_index] or "")))
                        for column_index in columns
                        if column_index is not None and column_index < len(row)
                    ]
                    numeric_cells = [
                        (column_index, parsed)
                        for column_index, parsed in numeric_cells
                        if parsed is not None
                    ]
                    if selected_column is None and len(numeric_cells) > 1:
                        warnings.append(
                            f"Page {page_number}, table {table_index + 1}, row {row_index + 1}: "
                            "multiple numeric columns have no matching year header; row skipped."
                        )
                        continue
                    if not numeric_cells:
                        continue
                    chosen = numeric_cells[0]
                    column_index, _ = chosen
                    bbox = None
                    try:
                        bbox = _cell_bbox(row_objects[row_index].cells[column_index])
                    except (IndexError, AttributeError, TypeError):
                        pass
                    item = _candidate(
                        label=label,
                        value_text=str(row[column_index]),
                        report=report,
                        period=period,
                        page_number=page_number,
                        table_number=table_index + 1,
                        row_number=row_index + 1,
                        column_number=column_index + 1,
                        bbox=bbox,
                        scale=scale,
                        ocr_used=used_ocr,
                        header_year_matched=header_year_matched,
                    )
                    if item is not None:
                        page_candidates.append(item)

            # Text-layout fallback when PyMuPDF did not identify a table.
            if not page_candidates:
                text_years = {int(year) for year in YEAR.findall(text)}
                fallback_year = report.period_end.year
                fallback_year_matched = fallback_year in text_years
                if not fallback_year_matched and fallback_year - 1 in text_years:
                    fallback_year -= 1
                    fallback_year_matched = True
                fallback_period = _period_for_year(report, fallback_year)
                if fallback_period is None:
                    fallback_period = (report.period_start, report.period_end)
                for line_index, line in enumerate(text.splitlines(), start=1):
                    parts = re.split(r"\s{2,}|\t+", line.strip())
                    if len(parts) < 2:
                        continue
                    label = parts[0].strip()
                    if _concept(label) is None:
                        continue
                    numeric_parts = [
                        (column_index, part)
                        for column_index, part in enumerate(parts[1:], start=2)
                        if _decimal(part) is not None
                    ]
                    if len(numeric_parts) != 1:
                        if len(numeric_parts) > 1:
                            warnings.append(
                                f"Page {page_number}, text row {line_index}: multiple numeric "
                                "columns have no reliable cell-year mapping; row skipped."
                            )
                        continue
                    column_index, part = numeric_parts[0]
                    item = _candidate(
                        label=label,
                        value_text=part,
                        report=report,
                        period=fallback_period,
                        page_number=page_number,
                        table_number=-1,
                        row_number=line_index,
                        column_number=column_index,
                        bbox=None,
                        scale=scale,
                        ocr_used=used_ocr,
                        header_year_matched=fallback_year_matched,
                    )
                    if item is not None:
                        page_candidates.append(item)
            candidates.extend(page_candidates)
    finally:
        document.close()

    # Preserve deterministic order and suppress repeated rows emitted by overlapping table detectors.
    unique: dict[tuple[str, date, date, str], CandidateInput] = {}
    for item in candidates:
        unique.setdefault((item.concept_code, item.period_start, item.period_end, item.locator), item)
    candidates = list(unique.values())

    output = {
        "extractor": EXTRACTOR_NAME,
        "version": EXTRACTOR_VERSION,
        "page_count": len(page_texts),
        "financial_pages": financial_pages,
        "ocr_pages": ocr_pages,
        "tables_detected": tables_detected,
        "candidates": [item.model_dump(mode="json") for item in candidates],
        "warnings": warnings,
    }
    digest = hashlib.sha256(
        json.dumps(output, sort_keys=True, separators=(",", ":"), default=str).encode("utf-8")
    ).hexdigest()
    return ExtractionResult(
        candidates=tuple(candidates),
        page_count=len(page_texts),
        financial_pages=tuple(financial_pages),
        tables_detected=tables_detected,
        ocr_pages=tuple(ocr_pages),
        warnings=tuple(warnings),
        output_sha256=digest,
    )
