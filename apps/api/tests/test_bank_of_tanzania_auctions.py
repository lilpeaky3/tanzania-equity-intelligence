"""TEI's Treasury engine against results published by the Bank of Tanzania."""
import json
from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest

from app.domains.fixed_income.treasury_securities import (
    PriceType,
    analyze_treasury_bill,
    analyze_treasury_bond,
)

# The web calculator offers the same auctions as examples, so both read one file.
AUCTIONS = json.loads((Path(__file__).parents[2] / "web/src/features/treasury/bot-auctions.json").read_text())


@pytest.mark.parametrize("bill", AUCTIONS["bills"], ids=lambda bill: f"{bill['days']}-day")
def test_bill_yield_equals_the_published_yield_to_four_decimals(bill):
    result = analyze_treasury_bill(face_value=Decimal(100), price_per_100=Decimal(bill["price"]), days_to_maturity=bill["days"])
    assert round(result.gross_annual_yield * 100, 4) == Decimal(bill["yield"]) == Decimal(bill["tei_yield"])


@pytest.mark.parametrize("bond", AUCTIONS["bonds"], ids=lambda bond: f"{bond['number']}-{bond['auction']}")
def test_bond_yield_is_within_half_a_basis_point_of_the_published_yield(bond):
    # The Bank averages the yields of many bids, so an exact match from the average price is not expected.
    result = analyze_treasury_bond(
        settlement_date=date.fromisoformat(bond["settlement"]), maturity_date=date.fromisoformat(bond["maturity"]),
        annual_coupon_rate=Decimal(bond["coupon"]), face_value=Decimal(100),
        price_per_100=Decimal(bond["price"]), price_type=PriceType.CLEAN,
    )
    assert abs(result.nominal_yield * 100 - Decimal(bond["yield"])) < Decimal("0.005")
    assert round(result.nominal_yield * 100, 4) == Decimal(bond["tei_yield"])
    if "accrued" in bond:
        assert round(result.accrued_interest_per_100, 4) == Decimal(bond["accrued"])
