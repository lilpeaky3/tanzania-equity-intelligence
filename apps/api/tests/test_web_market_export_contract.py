"""Contract: the website's market data export is accepted by the real API importer.

The fixture is written by the web code and checked against it by a Vitest test, so a change on
either side that breaks the other fails CI.
"""
from datetime import UTC, date, datetime
from pathlib import Path

from app.application.market_data.csv_import import MarketSeriesType, import_dse_csv
from app.domains.governance.evidence import SourceRightsStatus
from app.domains.market_data.models import MarketDataSource, MarketDataSourceType

from test_synthetic_market_data_import_benchmark import SyntheticBenchmarkStore

FIXTURE = Path(__file__).parent / "fixtures" / "web_market_export.csv"
NOW = datetime(2027, 1, 2, 6, 0, tzinfo=UTC)
TICKERS = 5
DAYS = 25


def _import():
    store = SyntheticBenchmarkStore()
    store.source = MarketDataSource(
        source_code="TEI_MARKET_ENGINE",
        display_name="TEI market engine",
        source_type=MarketDataSourceType.MANUAL_RESEARCH,
        rights_status=SourceRightsStatus.PERMITTED,
        terms_version="tei-market-engine-v1",
        rights_reviewed_at=NOW,
        permitted_uses=("analytics", "display"),
    )
    result = import_dse_csv(
        store,
        source_code="TEI_MARKET_ENGINE",
        series_type=MarketSeriesType.EQUITY_DAILY_BAR,
        filename="tei-market-data.csv",
        content=FIXTURE.read_bytes(),
        imported_by="automated-test",
        imported_at=NOW,
    )
    return store, result


def test_web_export_imports_without_quarantine():
    _, result = _import()
    assert result.batch.accepted_count == TICKERS * DAYS
    assert result.batch.quarantined_count == 0
    assert result.batch.duplicate_count == 0


def test_web_rows_are_trading_days_with_valid_prices():
    store, _ = _import()
    assert {bar.instrument_code for bar in store.accepted} == {"NMB", "CRDB", "TBL", "VODA", "DSE"}
    for bar in store.accepted:
        assert bar.trade_date.weekday() < 5, f"{bar.trade_date} is a weekend"
        assert bar.high_price >= max(bar.open_price, bar.close_price, bar.low_price)
        assert bar.low_price <= min(bar.open_price, bar.close_price, bar.high_price)
        assert (bar.deal_count > 0) == (bar.volume > 0)
    assert min(bar.trade_date for bar in store.accepted) == date(2025, 12, 1)
