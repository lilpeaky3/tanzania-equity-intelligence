"""Incremental and backfill orchestration for licensed market-data providers."""
from __future__ import annotations

from datetime import UTC, date, datetime
import hashlib
from uuid import UUID, uuid4

from app.application.market_data.csv_import import (
    MarketDataImportBatch,
    MarketSeriesType,
)
from app.domains.market_data.models import EquityDailyBar
from app.domains.market_data.providers import DailyBarQuery
from app.domains.market_data.validation import validate_source_for_analytics


def _canonical_bar(bar: EquityDailyBar) -> dict[str, str]:
    values = bar.model_dump(mode="json")
    for field_name in ("id", "batch_id", "source_id"):
        values.pop(field_name, None)
    return {field_name: str(value) for field_name, value in values.items()}


# Values that define an observation. Capture metadata is excluded: it changes on
# every fetch and must not turn an identical re-delivery into a conflict.
_OBSERVATION_FIELDS = (
    "open_price", "high_price", "low_price", "close_price", "volume", "turnover",
    "deal_count", "currency_code", "source_record_reference",
    "adjustment_basis", "adjustment_method",
)


def _matches_stored_bar(existing: dict, bar: EquityDailyBar) -> bool:
    """Compare typed values, so numeric scale (100 vs 100.00) is not a difference."""
    return all(existing[name] == getattr(bar, name) for name in _OBSERVATION_FIELDS)


class MarketDataIngestionService:
    def __init__(self, store, provider, source) -> None:
        self.store = store
        self.provider = provider
        self.source = source

    def run(
        self,
        *,
        instrument_code: str,
        start_date: date,
        end_date: date,
        mode: str = "scheduled",
        retry_count: int = 0,
    ) -> dict:
        validate_source_for_analytics(
            self.source,
            use_case="analytics",
        )
        run_id = uuid4()
        started_at = datetime.now(UTC)
        request_reference = f"dse-{mode}-{run_id}"
        self.store.begin_ingestion_run(
            run_id=run_id,
            source_id=self.source.id,
            mode=mode,
            started_at=started_at,
            requested_from=start_date,
            requested_to=end_date,
            instrument_code=instrument_code,
            request_reference=request_reference,
        )
        try:
            query = DailyBarQuery(
                instrument_code=instrument_code,
                start_date=start_date,
                end_date=end_date,
            )
            batch = self.provider.fetch_daily_bars(query)
            if hasattr(self.provider, "last_raw_payload") and self.provider.last_raw_payload is not None:
                self.store.record_raw_response(
                    run_id=run_id,
                    payload=self.provider.last_raw_payload,
                    captured_at=batch.fetched_at,
                )

            accepted = []
            duplicates = 0
            conflicts = 0
            seen_records: dict[tuple[str, date], EquityDailyBar] = {}
            with self.store.transaction():
                import_batch = MarketDataImportBatch(
                    id=uuid4(),
                    source_id=self.source.id,
                    series_type=MarketSeriesType.EQUITY_DAILY_BAR,
                    filename=f"{mode}-{instrument_code}-{start_date}-{end_date}.json",
                    content_sha256=hashlib.sha256(
                        (
                            batch.request_reference
                            + str(batch.fetched_at)
                            + instrument_code
                            + start_date.isoformat()
                            + end_date.isoformat()
                        ).encode("utf-8")
                    ).hexdigest(),
                    imported_by="automated-market-data-ingestion",
                    imported_at=batch.fetched_at,
                    accepted_count=0,
                    quarantined_count=0,
                    duplicate_count=0,
                    status="running",
                )
                self.store.begin_import(import_batch)
                for bar in batch.records:
                    key = (bar.instrument_code, bar.trade_date)
                    if key in seen_records:
                        first_bar = seen_records[key]
                        canonical_first = _canonical_bar(first_bar)
                        canonical_incoming = _canonical_bar(bar)
                        if canonical_first == canonical_incoming:
                            duplicates += 1
                        else:
                            conflicts += 1
                            self.store.record_conflict(
                                run_id=run_id,
                                source_id=self.source.id,
                                series_type="equity_daily_bar",
                                instrument_code=bar.instrument_code,
                                trade_date=bar.trade_date,
                                existing_values=canonical_first,
                                incoming_values=canonical_incoming,
                                detected_at=batch.fetched_at,
                            )
                        continue

                    existing = self.store.get_daily_bar(
                        self.source.id,
                        bar.instrument_code,
                        bar.trade_date,
                    )
                    if existing is not None:
                        if not _matches_stored_bar(existing, bar):
                            conflicts += 1
                            self.store.record_conflict(
                                run_id=run_id,
                                source_id=self.source.id,
                                series_type="equity_daily_bar",
                                instrument_code=bar.instrument_code,
                                trade_date=bar.trade_date,
                                existing_values={
                                    name: str(value) for name, value in existing.items()
                                },
                                incoming_values=_canonical_bar(bar),
                                detected_at=batch.fetched_at,
                            )
                        else:
                            duplicates += 1
                        continue
                    accepted.append(bar)
                    seen_records[key] = bar
                    self.store.upsert_quote(
                        self.source.id,
                        {
                            "instrument_code": bar.instrument_code,
                            "quoted_at": batch.fetched_at,
                            "trade_date": bar.trade_date,
                            "open_price": bar.open_price,
                            "high_price": bar.high_price,
                            "low_price": bar.low_price,
                            "close_price": bar.close_price,
                            "previous_close": None,
                            "last_price": bar.close_price,
                            "percentage_change": None,
                            "volume": bar.volume,
                            "turnover": bar.turnover,
                            "deal_count": bar.deal_count,
                            "currency_code": bar.currency_code,
                            "source_record_reference": bar.source_record_reference,
                            "captured_at": bar.captured_at,
                            "data_kind": "latest_available",
                        },
                    )
                self.store.add_daily_bars(tuple(accepted), import_batch.id)
                import_batch = import_batch.model_copy(update={
                    "accepted_count": len(accepted),
                    "quarantined_count": 0,
                    "duplicate_count": duplicates,
                    "status": "completed",
                })
                self.store.complete_import(import_batch)

            status = "partial" if conflicts else "succeeded"
            self.store.complete_ingestion_run(
                run_id=run_id,
                status=status,
                completed_at=datetime.now(UTC),
                accepted_count=len(accepted),
                duplicate_count=duplicates,
                conflict_count=conflicts,
                retry_count=retry_count,
            )
            return {
                "run_id": str(run_id),
                "status": status,
                "accepted": len(accepted),
                "duplicates": duplicates,
                "conflicts": conflicts,
                "instrument_code": instrument_code,
                "start_date": start_date,
                "end_date": end_date,
                "source_record_reference": batch.request_reference,
                "fetched_at": batch.fetched_at,
            }
        except Exception as exc:
            self.store.complete_ingestion_run(
                run_id=run_id,
                status="failed",
                completed_at=datetime.now(UTC),
                retry_count=retry_count,
                failure_reason=type(exc).__name__ + ": " + str(exc),
            )
            raise
