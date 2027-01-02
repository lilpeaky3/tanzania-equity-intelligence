"""Deterministic CSV intake for exchange daily market observations.

Imports preserve source-reported values and provenance. Invalid rows are
quarantined; no synthetic values, adjustments, or provider fallback occur.
"""
from __future__ import annotations

import csv
import hashlib
import io
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import StrEnum
from typing import Protocol
from uuid import UUID, uuid4

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.domains.market_data.models import EquityDailyBar, MarketDataSource


class MarketSeriesType(StrEnum):
    EQUITY_DAILY_BAR = "equity_daily_bar"
    INDEX_DAILY_LEVEL = "index_daily_level"
    EQUITY_MARKET_CAP = "equity_market_cap"
    MARKET_DAILY_SUMMARY = "market_daily_summary"
    BOND_DAILY_TRADE = "bond_daily_trade"


class IndexDailyLevel(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    id: UUID = Field(default_factory=uuid4)
    index_code: str = Field(min_length=1, max_length=32)
    trade_date: date
    close_level: Decimal
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_id: UUID
    source_record_reference: str = Field(min_length=1, max_length=300)
    captured_at: datetime

    @field_validator("close_level")
    @classmethod
    def validate_level(cls, value):
        if not value.is_finite() or value < 0:
            raise ValueError("index level must be finite and non-negative")
        return value

    @field_validator("captured_at")
    @classmethod
    def aware_capture_time(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at must include a timezone")
        return value



class EquityMarketCapSnapshot(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    id: UUID = Field(default_factory=uuid4)
    instrument_code: str = Field(min_length=1, max_length=32)
    trade_date: date
    market_cap: Decimal
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_id: UUID
    source_record_reference: str = Field(min_length=1, max_length=300)
    captured_at: datetime

    @field_validator("market_cap")
    @classmethod
    def finite_non_negative_cap(cls, value):
        if not value.is_finite() or value < 0:
            raise ValueError("market_cap must be finite and non-negative")
        return value

    @field_validator("captured_at")
    @classmethod
    def aware_cap_capture(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at must include a timezone")
        return value


class MarketDailySummary(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    id: UUID = Field(default_factory=uuid4)
    trade_date: date
    total_market_cap: Decimal
    domestic_market_cap: Decimal
    equity_turnover: Decimal
    equity_volume: Decimal
    equity_deal_count: int = Field(ge=0)
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_id: UUID
    source_record_reference: str = Field(min_length=1, max_length=300)
    captured_at: datetime

    @field_validator("total_market_cap", "domestic_market_cap", "equity_turnover", "equity_volume")
    @classmethod
    def finite_non_negative_metrics(cls, value):
        if not value.is_finite() or value < 0:
            raise ValueError("market summary values must be finite and non-negative")
        return value

    @field_validator("captured_at")
    @classmethod
    def aware_summary_capture(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at must include a timezone")
        return value


class BondDailyTrade(BaseModel):
    """One bond's trading in one session. Price is clean, as a percentage of face value."""
    model_config = ConfigDict(frozen=True, extra="forbid")
    id: UUID = Field(default_factory=uuid4)
    bond_code: str = Field(min_length=1, max_length=32)
    trade_date: date
    clean_price: Decimal = Field(gt=0, le=400, allow_inf_nan=False)
    yield_percent: Decimal = Field(ge=-5, le=100, allow_inf_nan=False)
    face_value: Decimal = Field(gt=0, allow_inf_nan=False)
    turnover: Decimal = Field(ge=0, allow_inf_nan=False)
    deal_count: int = Field(ge=1)
    currency_code: str = Field(pattern=r"^[A-Z]{3}$")
    source_id: UUID
    source_record_reference: str = Field(min_length=1, max_length=300)
    captured_at: AwareDatetime


class QuarantinedRow(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    row_number: int = Field(ge=2)
    raw_record: dict[str, str]
    errors: tuple[str, ...]


class MarketDataImportBatch(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")
    id: UUID = Field(default_factory=uuid4)
    source_id: UUID
    series_type: MarketSeriesType
    filename: str = Field(min_length=1, max_length=255)
    content_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    imported_by: str = Field(min_length=1, max_length=200)
    imported_at: datetime
    accepted_count: int = Field(ge=0)
    quarantined_count: int = Field(ge=0)
    duplicate_count: int = Field(ge=0)
    status: str

    @field_validator("imported_at")
    @classmethod
    def aware_import_time(cls, value):
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("imported_at must include a timezone")
        return value

    @field_validator("filename")
    @classmethod
    def safe_filename(cls, value):
        if "/" in value or chr(92) in value or value in {".", ".."}:
            raise ValueError("filename must be a basename, not a path")
        if any(ord(char) < 32 for char in value):
            raise ValueError("filename cannot contain control characters")
        return value


class MarketDataImportResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    batch: MarketDataImportBatch
    accepted: tuple[EquityDailyBar | IndexDailyLevel | EquityMarketCapSnapshot | MarketDailySummary | BondDailyTrade, ...]
    quarantined: tuple[QuarantinedRow, ...]
    duplicates: int


class DuplicateMarketDataImport(ValueError):
    """The exact source file has already been ingested."""


class MarketDataImportStore(Protocol):
    def transaction(self): ...
    def source_by_code(self, source_code: str) -> MarketDataSource | None: ...
    def begin_import(self, batch: MarketDataImportBatch) -> None: ...
    def contains_daily_bar(self, source_id: UUID, instrument_code: str, trade_date: date) -> bool: ...
    def contains_index_level(self, source_id: UUID, index_code: str, trade_date: date) -> bool: ...
    def contains_market_cap(self, source_id: UUID, instrument_code: str, trade_date: date) -> bool: ...
    def contains_market_summary(self, source_id: UUID, trade_date: date) -> bool: ...
    def contains_bond_trade(self, source_id: UUID, bond_code: str, trade_date: date) -> bool: ...
    def add_bond_trades(self, rows, batch_id: UUID) -> None: ...
    def add_market_caps(self, rows, batch_id: UUID) -> None: ...
    def add_market_summaries(self, rows, batch_id: UUID) -> None: ...
    def add_daily_bars(self, rows: tuple[EquityDailyBar, ...], batch_id: UUID) -> None: ...
    def add_index_levels(self, rows: tuple[IndexDailyLevel, ...], batch_id: UUID) -> None: ...
    def add_quarantine(self, rows: tuple[QuarantinedRow, ...], batch_id: UUID) -> None: ...
    def complete_import(self, batch: MarketDataImportBatch) -> None: ...


EQUITY_COLUMNS = {
    "instrument_code", "trade_date", "open_price", "high_price", "low_price",
    "close_price", "volume", "turnover", "deal_count", "currency_code",
    "source_record_reference",
}
INDEX_COLUMNS = {
    "index_code", "trade_date", "close_level", "currency_code",
    "source_record_reference",
}
MARKET_CAP_COLUMNS = {"instrument_code", "trade_date", "market_cap", "currency_code", "source_record_reference"}
MARKET_SUMMARY_COLUMNS = {
    "trade_date", "total_market_cap", "domestic_market_cap", "equity_turnover",
    "equity_volume", "equity_deal_count", "currency_code", "source_record_reference",
}

BOND_COLUMNS = {
    "bond_code", "trade_date", "clean_price", "yield_percent", "face_value", "turnover",
    "deal_count", "currency_code", "source_record_reference",
}


def _decimal(raw: str) -> Decimal:
    value = Decimal(raw.strip())
    if not value.is_finite() or value < 0:
        raise ValueError("must be a finite non-negative decimal")
    return value


def _parse_rows(content: bytes) -> tuple[list[dict[str, str]], tuple[str, ...]]:
    try:
        decoded = content.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("CSV must be UTF-8 encoded.") from exc
    reader = csv.DictReader(io.StringIO(decoded))
    if not reader.fieldnames:
        raise ValueError("CSV must include a header row.")
    if len(set(reader.fieldnames)) != len(reader.fieldnames):
        raise ValueError("CSV contains duplicate column names.")
    return list(reader), tuple(reader.fieldnames)


def import_dse_csv(
    store: MarketDataImportStore,
    *,
    source_code: str,
    series_type: MarketSeriesType,
    filename: str,
    content: bytes,
    imported_by: str,
    imported_at: datetime,
) -> MarketDataImportResult:
    """Capture a CSV against one pre-registered source, without granting rights."""
    if imported_at.tzinfo is None or imported_at.utcoffset() is None:
        raise ValueError("imported_at must be timezone-aware")
    if not filename.lower().endswith(".csv"):
        raise ValueError("Only CSV imports are supported.")
    source = store.source_by_code(source_code)
    if source is None:
        raise ValueError(f"Market-data source is not registered: {source_code}")
    records, headers = _parse_rows(content)
    required = {
        MarketSeriesType.EQUITY_DAILY_BAR: EQUITY_COLUMNS,
        MarketSeriesType.INDEX_DAILY_LEVEL: INDEX_COLUMNS,
        MarketSeriesType.EQUITY_MARKET_CAP: MARKET_CAP_COLUMNS,
        MarketSeriesType.MARKET_DAILY_SUMMARY: MARKET_SUMMARY_COLUMNS,
        MarketSeriesType.BOND_DAILY_TRADE: BOND_COLUMNS,
    }[series_type]
    # Header validation is exact enough to prevent silently assuming missing fields.
    header = set(headers)
    if not required.issubset(header):
        raise ValueError(f"CSV is missing required columns: {', '.join(sorted(required-header))}")
    digest = hashlib.sha256(content).hexdigest()
    batch_id = uuid4()
    accepted: list[EquityDailyBar | IndexDailyLevel | EquityMarketCapSnapshot | MarketDailySummary | BondDailyTrade] = []
    quarantined: list[QuarantinedRow] = []
    duplicates = 0
    seen: set[tuple[str, date]] = set()
    batch = MarketDataImportBatch(
        id=batch_id, source_id=source.id, series_type=series_type, filename=filename,
        content_sha256=digest, imported_by=imported_by, imported_at=imported_at,
        accepted_count=0, quarantined_count=0, duplicate_count=0, status="running",
    )
    # Lock and reserve the source/file hash before duplicate checks. This serializes
    # concurrent imports from the same source and makes row uniqueness deterministic.
    with store.transaction():
        store.begin_import(batch)
        # One question for the whole file instead of one for each row, where the store offers it.
        if hasattr(store, "remember_stored_rows"):
            store.remember_stored_rows(series_type, source.id, {(raw.get("trade_date") or "").strip() for raw in records})
        for row_number, raw in enumerate(records, start=2):
            try:
                trade_date = date.fromisoformat(raw["trade_date"].strip())
                key_code = (
                    raw["instrument_code"].strip()
                    if series_type in {MarketSeriesType.EQUITY_DAILY_BAR, MarketSeriesType.EQUITY_MARKET_CAP}
                    else raw["bond_code"].strip() if series_type is MarketSeriesType.BOND_DAILY_TRADE
                    else raw.get("index_code", "MARKET").strip() or "MARKET"
                )
                key = (key_code, trade_date)
                if not key_code:
                    raise ValueError("instrument/index code is required")
                if key in seen:
                    duplicates += 1
                    continue
                if series_type is MarketSeriesType.EQUITY_DAILY_BAR:
                    row = EquityDailyBar(
                        instrument_code=key_code, trade_date=trade_date,
                        open_price=_decimal(raw["open_price"]), high_price=_decimal(raw["high_price"]),
                        low_price=_decimal(raw["low_price"]), close_price=_decimal(raw["close_price"]),
                        volume=_decimal(raw["volume"]), turnover=_decimal(raw["turnover"]),
                        deal_count=int(raw["deal_count"]), currency_code=raw["currency_code"].strip().upper(),
                        source_id=source.id, source_record_reference=raw["source_record_reference"].strip(),
                        captured_at=imported_at,
                    )
                    if store.contains_daily_bar(source.id, key_code, trade_date):
                        duplicates += 1
                        continue
                elif series_type is MarketSeriesType.INDEX_DAILY_LEVEL:
                    row = IndexDailyLevel(
                        index_code=key_code, trade_date=trade_date,
                        close_level=_decimal(raw["close_level"]),
                        currency_code=raw["currency_code"].strip().upper(),
                        source_id=source.id, source_record_reference=raw["source_record_reference"].strip(),
                        captured_at=imported_at,
                    )
                    if store.contains_index_level(source.id, key_code, trade_date):
                        duplicates += 1
                        continue
                elif series_type is MarketSeriesType.EQUITY_MARKET_CAP:
                    row = EquityMarketCapSnapshot(
                        instrument_code=key_code, trade_date=trade_date,
                        market_cap=_decimal(raw["market_cap"]),
                        currency_code=raw["currency_code"].strip().upper(),
                        source_id=source.id, source_record_reference=raw["source_record_reference"].strip(),
                        captured_at=imported_at,
                    )
                    if store.contains_market_cap(source.id, key_code, trade_date):
                        duplicates += 1
                        continue
                elif series_type is MarketSeriesType.BOND_DAILY_TRADE:
                    row = BondDailyTrade(
                        bond_code=key_code, trade_date=trade_date,
                        clean_price=_decimal(raw["clean_price"]), yield_percent=Decimal(raw["yield_percent"].strip()),
                        face_value=_decimal(raw["face_value"]), turnover=_decimal(raw["turnover"]),
                        deal_count=int(raw["deal_count"]), currency_code=raw["currency_code"].strip().upper(),
                        source_id=source.id, source_record_reference=raw["source_record_reference"].strip(),
                        captured_at=imported_at,
                    )
                    if store.contains_bond_trade(source.id, key_code, trade_date):
                        duplicates += 1
                        continue
                else:
                    row = MarketDailySummary(
                        trade_date=trade_date,
                        total_market_cap=_decimal(raw["total_market_cap"]),
                        domestic_market_cap=_decimal(raw["domestic_market_cap"]),
                        equity_turnover=_decimal(raw["equity_turnover"]),
                        equity_volume=_decimal(raw["equity_volume"]),
                        equity_deal_count=int(raw["equity_deal_count"]),
                        currency_code=raw["currency_code"].strip().upper(),
                        source_id=source.id, source_record_reference=raw["source_record_reference"].strip(),
                        captured_at=imported_at,
                    )
                    if store.contains_market_summary(source.id, trade_date):
                        duplicates += 1
                        continue
                accepted.append(row)
                seen.add(key)
            except (ValueError, InvalidOperation, ValidationError, KeyError, AttributeError, TypeError) as exc:
                details = tuple(
                    f"{'.'.join(str(part) for part in error.get('loc', ()))}: {error.get('msg')}"
                    for error in exc.errors()
                ) if isinstance(exc, ValidationError) else (str(exc),)
                quarantined.append(QuarantinedRow(
                    row_number=row_number,
                    raw_record={
                        str(k or "__extra_columns__"): (
                            ",".join(str(item) for item in v) if isinstance(v, list) else str(v or "")
                        ) for k, v in raw.items()
                    },
                    errors=details,
                ))
        batch = batch.model_copy(update={
            "accepted_count": len(accepted),
            "quarantined_count": len(quarantined),
            "duplicate_count": duplicates,
            "status": "completed",
        })
        if series_type is MarketSeriesType.EQUITY_DAILY_BAR:
            store.add_daily_bars(tuple(accepted), batch_id)
        elif series_type is MarketSeriesType.INDEX_DAILY_LEVEL:
            store.add_index_levels(tuple(accepted), batch_id)
        elif series_type is MarketSeriesType.EQUITY_MARKET_CAP:
            store.add_market_caps(tuple(accepted), batch_id)
        elif series_type is MarketSeriesType.BOND_DAILY_TRADE:
            store.add_bond_trades(tuple(accepted), batch_id)
        else:
            store.add_market_summaries(tuple(accepted), batch_id)
        store.add_quarantine(tuple(quarantined), batch_id)
        store.complete_import(batch)
    return MarketDataImportResult(
        batch=batch, accepted=tuple(accepted), quarantined=tuple(quarantined),
        duplicates=duplicates,
    )
