"""Immutable normalized market-data records.

These models describe captured source observations. They do not retrieve,
adjust, infer, or approve market data by themselves.
"""

from datetime import date, datetime
from decimal import Decimal
from enum import StrEnum
from typing import Annotated
from uuid import UUID, uuid4

from pydantic import Field, HttpUrl, field_validator, model_validator

from app.domains.governance.evidence import SourceRightsStatus
from app.domains.governance.models import EvidenceModel


class MarketDataSourceType(StrEnum):
    EXCHANGE = "exchange"
    CENTRAL_BANK = "central_bank"
    ISSUER = "issuer"
    LICENSED_VENDOR = "licensed_vendor"
    MANUAL_RESEARCH = "manual_research"


class PriceAdjustmentBasis(StrEnum):
    REPORTED_UNADJUSTED = "reported_unadjusted"
    ADJUSTED = "adjusted"


class MarketDataSource(EvidenceModel):
    """A source registration with explicit rights and permitted-use scope."""

    id: UUID = Field(default_factory=uuid4)
    source_code: Annotated[str, Field(pattern=r"^[A-Z][A-Z0-9_.-]{1,39}$")]
    display_name: Annotated[str, Field(min_length=2, max_length=200)]
    source_type: MarketDataSourceType
    rights_status: SourceRightsStatus = SourceRightsStatus.UNASSESSED
    terms_version: Annotated[str | None, Field(max_length=100)] = None
    terms_url: HttpUrl | None = None
    rights_reviewed_at: datetime | None = None
    permitted_uses: tuple[Annotated[str, Field(min_length=2, max_length=80)], ...] = ()
    rights_review_notes: Annotated[str | None, Field(max_length=2000)] = None
    agreement_reference: Annotated[str | None, Field(min_length=3, max_length=200)] = None
    rights_approved_by: Annotated[str | None, Field(min_length=2, max_length=200)] = None
    rights_expires_at: datetime | None = None

    @field_validator("rights_reviewed_at", "rights_expires_at")
    @classmethod
    def rights_review_timestamp_must_be_aware(
        cls, value: datetime | None
    ) -> datetime | None:
        if value is not None and (value.tzinfo is None or value.utcoffset() is None):
            raise ValueError("rights review and expiry times must include a timezone")
        return value

    @model_validator(mode="after")
    def permitted_source_requires_scope(self) -> "MarketDataSource":
        if self.rights_status is SourceRightsStatus.PERMITTED:
            if self.rights_reviewed_at is None:
                raise ValueError("permitted source requires rights_reviewed_at")
            if not self.terms_version:
                raise ValueError("permitted source requires a recorded terms_version")
            if not self.permitted_uses:
                raise ValueError("permitted source requires at least one permitted use")
            if self.source_type in (MarketDataSourceType.EXCHANGE, MarketDataSourceType.LICENSED_VENDOR) and not (
                self.agreement_reference and self.rights_approved_by and self.rights_expires_at
            ):
                raise ValueError(
                    "permitted exchange or vendor source requires agreement_reference, "
                    "rights_approved_by, and rights_expires_at"
                )
        return self


class EquityDailyBar(EvidenceModel):
    """One source-reported daily OHLCV observation for an equity instrument."""

    id: UUID = Field(default_factory=uuid4)
    instrument_code: Annotated[str, Field(min_length=1, max_length=32)]
    trade_date: date
    open_price: Decimal
    high_price: Decimal
    low_price: Decimal
    close_price: Decimal
    volume: Decimal
    turnover: Decimal
    deal_count: Annotated[int, Field(ge=0)]
    currency_code: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    source_id: UUID
    source_record_reference: Annotated[str, Field(min_length=1, max_length=300)]
    source_published_at: datetime | None = None
    captured_at: datetime
    adjustment_basis: PriceAdjustmentBasis = PriceAdjustmentBasis.REPORTED_UNADJUSTED
    adjustment_method: Annotated[str | None, Field(max_length=300)] = None

    @field_validator(
        "open_price", "high_price", "low_price", "close_price", "volume", "turnover"
    )
    @classmethod
    def numeric_fields_must_be_finite_and_non_negative(
        cls, value: Decimal
    ) -> Decimal:
        if not value.is_finite() or value < 0:
            raise ValueError("market-data numeric values must be finite and non-negative")
        return value

    @field_validator("captured_at", "source_published_at")
    @classmethod
    def timestamps_must_be_aware(cls, value: datetime | None) -> datetime | None:
        if value is not None and (value.tzinfo is None or value.utcoffset() is None):
            raise ValueError("market-data timestamps must include a timezone")
        return value

    @model_validator(mode="after")
    def validate_price_range_and_adjustment(self) -> "EquityDailyBar":
        if self.high_price < max(self.open_price, self.close_price, self.low_price):
            raise ValueError("high_price must be at least open, close, and low")
        if self.low_price > min(self.open_price, self.close_price, self.high_price):
            raise ValueError("low_price must not exceed open, close, or high")
        if self.adjustment_basis is PriceAdjustmentBasis.ADJUSTED:
            if not self.adjustment_method:
                raise ValueError("adjusted prices require a documented adjustment_method")
        elif self.adjustment_method is not None:
            raise ValueError("adjustment_method is only valid for adjusted prices")
        return self
