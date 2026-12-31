from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.domains.governance.evidence import SourceRightsStatus
from app.domains.market_data import (
    EquityDailyBar,
    MarketDataInputError,
    MarketDataSource,
    PriceAdjustmentBasis,
    validate_bar_for_analytics,
    validate_source_for_analytics,
)
from app.domains.market_data.models import MarketDataSourceType

D = Decimal
NOW = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)


def make_source(**overrides):
    values = {
        "source_code": "DSE_OFFICIAL",
        "display_name": "Dar es Salaam Stock Exchange",
        "source_type": MarketDataSourceType.EXCHANGE,
        "rights_status": SourceRightsStatus.PERMITTED,
        "terms_version": "education-agreement-v1",
        "terms_url": "https://example.org/terms",
        "rights_reviewed_at": NOW,
        "agreement_reference": "TEST-AGREEMENT",
        "rights_approved_by": "test reviewer",
        "rights_expires_at": datetime(2099, 1, 1, tzinfo=timezone.utc),
        "permitted_uses": ("academic_research", "internal_analysis"),
    }
    values.update(overrides)
    return MarketDataSource(**values)


def make_bar(source_id, **overrides):
    values = {
        "instrument_code": "TBL",
        "trade_date": date(2026, 12, 4),
        "open_price": D("1000"),
        "high_price": D("1100"),
        "low_price": D("950"),
        "close_price": D("1050"),
        "volume": D("2500"),
        "turnover": D("2625000"),
        "deal_count": 12,
        "currency_code": "TZS",
        "source_id": source_id,
        "source_record_reference": "daily-report/2026-12-04/TBL",
        "source_published_at": NOW,
        "captured_at": NOW,
    }
    values.update(overrides)
    return EquityDailyBar(**values)


def test_valid_reported_daily_bar_preserves_source_values():
    source = make_source()
    bar = make_bar(source.id)

    assert bar.close_price == D("1050")
    assert bar.volume == D("2500")
    assert bar.adjustment_basis is PriceAdjustmentBasis.REPORTED_UNADJUSTED


@pytest.mark.parametrize(
    "changes",
    [
        {"high_price": D("900")},
        {"low_price": D("1200")},
        {"volume": D("-1")},
        {"turnover": D("NaN")},
        {"close_price": D("Infinity")},
        {"deal_count": -1},
        {"currency_code": "TZ"},
        {"captured_at": datetime(2026, 12, 7, 12, 0)},
    ],
)
def test_invalid_daily_bar_values_are_rejected(changes):
    source = make_source()
    with pytest.raises(ValidationError):
        make_bar(source.id, **changes)


def test_adjusted_prices_require_documented_method():
    source = make_source()
    with pytest.raises(ValidationError, match="adjustment_method"):
        make_bar(source.id, adjustment_basis=PriceAdjustmentBasis.ADJUSTED)

    adjusted = make_bar(
        source.id,
        adjustment_basis=PriceAdjustmentBasis.ADJUSTED,
        adjustment_method="Split and dividend adjustment; methodology v1",
    )
    assert adjusted.adjustment_method.startswith("Split")


def test_permitted_source_requires_review_terms_and_use_scope():
    with pytest.raises(ValidationError, match="rights_reviewed_at"):
        make_source(rights_reviewed_at=None)
    with pytest.raises(ValidationError, match="terms_version"):
        make_source(terms_version=None)
    with pytest.raises(ValidationError, match="permitted use"):
        make_source(permitted_uses=())


def test_analytics_gate_requires_source_permission_and_exact_link():
    source = make_source()
    bar = make_bar(source.id)

    validate_bar_for_analytics(bar, source, use_case="academic_research")

    with pytest.raises(MarketDataInputError, match="does not include"):
        validate_bar_for_analytics(bar, source, use_case="commercial_distribution")
    with pytest.raises(MarketDataInputError, match="different registered source"):
        validate_bar_for_analytics(bar, make_source(), use_case="academic_research")


@pytest.mark.parametrize(
    "status",
    [
        SourceRightsStatus.UNASSESSED,
        SourceRightsStatus.RESTRICTED,
        SourceRightsStatus.PROHIBITED,
    ],
)
def test_unapproved_or_restricted_sources_cannot_enter_analytics(status):
    source = make_source(rights_status=status, rights_reviewed_at=None,
                         terms_version=None, permitted_uses=())
    bar = make_bar(source.id)

    with pytest.raises(MarketDataInputError, match="must be assessed and permitted"):
        validate_bar_for_analytics(bar, source, use_case="academic_research")


def test_blank_use_case_is_rejected():
    source = make_source()
    bar = make_bar(source.id)
    with pytest.raises(MarketDataInputError, match="explicit"):
        validate_bar_for_analytics(bar, source, use_case=" ")


def test_exchange_data_cannot_be_permitted_without_a_dated_agreement():
    for field in ("agreement_reference", "rights_approved_by", "rights_expires_at"):
        with pytest.raises(ValidationError, match="agreement_reference"):
            make_source(**{field: None})


def test_expired_permission_blocks_analytics():
    source = make_source(rights_expires_at=datetime(2020, 1, 1, tzinfo=timezone.utc))
    with pytest.raises(MarketDataInputError, match="expired"):
        validate_source_for_analytics(source, use_case=source.permitted_uses[0])
