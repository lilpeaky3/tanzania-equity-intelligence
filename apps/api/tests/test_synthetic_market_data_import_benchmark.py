"""10k-row synthetic DSE-shaped import benchmark.

This exercises the existing CSV ingestion application service with an isolated
in-memory store. It never connects to Supabase/PostgreSQL or the hosted API.
All generated values and the TEI_SYNTHETIC_TEST source are test-only.
"""
from contextlib import nullcontext
from datetime import UTC, date, datetime, timedelta
from time import perf_counter

from app.application.market_data.csv_import import MarketSeriesType, import_dse_csv
from app.domains.governance.evidence import SourceRightsStatus
from app.domains.market_data.models import MarketDataSource, MarketDataSourceType


NOW = datetime(2026, 12, 20, 6, 0, tzinfo=UTC)
ISSUER_CODES = tuple(f"SYNTH{i:02d}" for i in range(40))
ROWS_PER_ISSUER = 250


class SyntheticBenchmarkStore:
    """Minimal isolated store implementing the production import protocol."""

    def __init__(self):
        self.source = MarketDataSource(
            source_code="TEI_SYNTHETIC_TEST",
            display_name="TEI synthetic benchmark fixture (not DSE)",
            source_type=MarketDataSourceType.MANUAL_RESEARCH,
            rights_status=SourceRightsStatus.UNASSESSED,
        )
        self.observations = set()
        self.accepted = []
        self.quarantined = []
        self.batch = None

    def transaction(self):
        return nullcontext()

    def source_by_code(self, source_code):
        return self.source if source_code == self.source.source_code else None

    def begin_import(self, batch):
        self.batch = batch

    def contains_daily_bar(self, source_id, instrument_code, trade_date):
        return (source_id, instrument_code, trade_date) in self.observations

    def contains_index_level(self, source_id, index_code, trade_date):
        return False

    def contains_market_cap(self, source_id, instrument_code, trade_date):
        return False

    def contains_market_summary(self, source_id, trade_date):
        return False

    def add_daily_bars(self, rows, batch_id):
        self.accepted.extend(rows)
        self.observations.update(
            (row.source_id, row.instrument_code, row.trade_date) for row in rows
        )

    def add_index_levels(self, rows, batch_id):
        raise AssertionError("equity benchmark must not write index rows")

    def add_market_caps(self, rows, batch_id):
        raise AssertionError("equity benchmark must not write market-cap rows")

    def add_market_summaries(self, rows, batch_id):
        raise AssertionError("equity benchmark must not write summary rows")

    def add_quarantine(self, rows, batch_id):
        self.quarantined.extend(rows)

    def complete_import(self, batch):
        self.batch = batch


def build_synthetic_equity_csv() -> bytes:
    lines = [
        "instrument_code,trade_date,open_price,high_price,low_price,close_price,"
        "volume,turnover,deal_count,currency_code,source_record_reference"
    ]
    first_day = date(2025, 1, 1)
    for issuer_index, code in enumerate(ISSUER_CODES):
        base = 100 + issuer_index * 25
        for day_index in range(ROWS_PER_ISSUER):
            trade_day = first_day + timedelta(days=day_index)
            close = base + day_index % 37
            open_price = close - 1
            high = close + 2
            low = close - 2
            volume = 1000 + day_index * 10 + issuer_index
            turnover = close * volume
            # The workbook does not report deal_count. Zero is an explicit
            # synthetic placeholder solely for exercising the current schema.
            lines.append(
                f"{code},{trade_day.isoformat()},{open_price},{high},{low},"
                f"{close},{volume},{turnover},0,TZS,"
                f"synthetic-workbook-benchmark/{code}/{day_index + 1}"
            )
    return ("\n".join(lines) + "\n").encode("utf-8")


def test_10k_synthetic_rows_through_existing_market_data_importer():
    content = build_synthetic_equity_csv()
    store = SyntheticBenchmarkStore()

    started = perf_counter()
    result = import_dse_csv(
        store,
        source_code="TEI_SYNTHETIC_TEST",
        series_type=MarketSeriesType.EQUITY_DAILY_BAR,
        filename="tei-synthetic-10k-equity-bars.csv",
        content=content,
        imported_by="automated-test",
        imported_at=NOW,
    )
    elapsed_seconds = perf_counter() - started

    assert result.batch.accepted_count == 10_000
    assert result.batch.quarantined_count == 0
    assert result.batch.duplicate_count == 0
    assert len(result.accepted) == 10_000
    assert len(store.observations) == 10_000
    assert store.source.rights_status is SourceRightsStatus.UNASSESSED
    assert result.batch.content_sha256
    assert elapsed_seconds > 0
