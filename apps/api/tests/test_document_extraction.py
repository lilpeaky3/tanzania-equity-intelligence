from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.application.issuer_reports.document_extraction import (
    _concept, _currency_in_text, _decimal, _normalise_label, _period_for_year, _scale_for_text,
)


def test_financial_concept_mapping_is_conservative():
    assert _concept("Revenue") == "REVENUE"
    assert _concept("Profit for the year") == "PROFIT_AFTER_TAX"
    assert _concept("Other operating expenses") is None
    assert _concept("Cash and cash equivalents") == "CASH_AND_CASH_EQUIVALENTS"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("1,234,567.89", "1234567.89"),
        ("(1,234.50)", "-1234.50"),
        ("—", None),
        ("-", None),
        ("TZS 2,000", "2000"),
        ("not-a-number", None),
    ],
)
def test_decimal_parser(raw, expected):
    value = _decimal(raw)
    assert (str(value) if value is not None else None) == expected


def test_period_alignment_only_accepts_report_and_prior_year():
    report = SimpleNamespace(
        period_start=date(2025, 7, 1),
        period_end=date(2026, 6, 30),
    )
    assert _period_for_year(report, 2026) == (date(2025, 7, 1), date(2026, 6, 30))
    assert _period_for_year(report, 2025) == (date(2024, 7, 1), date(2025, 6, 30))
    assert _period_for_year(report, 2024) is None


def test_scale_detection():
    assert _scale_for_text("Amounts in TZS millions") == "millions"
    assert _scale_for_text("TZS '000") == "thousands"
    assert _scale_for_text("TZS") == "units"


def test_label_normalisation():
    assert _normalise_label("Profit & Loss") == "profit and loss"



def test_currency_detection_flags_mixed_currency_tables():
    assert _currency_in_text("Amounts in TZS thousands") == "TZS"
    assert _currency_in_text("USD 1,000") == "USD"
    assert _currency_in_text("TZS and USD") == "MIXED"
    assert _currency_in_text("Amounts in thousands") is None


def test_prior_period_shift_preserves_full_fiscal_year():
    report = SimpleNamespace(
        period_start=date(2025, 7, 1),
        period_end=date(2026, 6, 30),
    )
    assert _period_for_year(report, 2025) == (date(2024, 7, 1), date(2025, 6, 30))



def test_pdf_text_layout_extracts_financial_candidate():
    fitz = pytest.importorskip("fitz")
    from app.application.issuer_reports.document_extraction import extract_financial_pdf

    document = fitz.open()
    page = document.new_page()
    page.insert_text((72, 72), "Statement of profit or loss")
    page.insert_text((72, 105), "Revenue        1,234.50")
    payload = document.tobytes()
    document.close()
    report = SimpleNamespace(
        period_start=date(2025, 1, 1),
        period_end=date(2025, 12, 31),
        reporting_currency="TZS",
    )

    result = extract_financial_pdf(payload, report)

    assert result.page_count == 1
    assert result.financial_pages == (1,)
    assert any(
        item.concept_code == "REVENUE" and item.value == Decimal("1234.50")
        for item in result.candidates
    )
