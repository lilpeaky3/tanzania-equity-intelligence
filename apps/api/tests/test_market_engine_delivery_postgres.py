"""The evening delivery on a real database: first fill, next day, a missed day, and DSE taking over."""
from datetime import UTC, date, datetime, timedelta
import os
from pathlib import Path

import psycopg
import pytest

from app.application.market_data.csv_import import MarketSeriesType, import_dse_csv
from app.application.market_data.engine_delivery import deliver, files_for
from app.application.market_data.feed import _engine_rows, build_feed, market_feed
from app.application.market_data.postgres import PostgresMarketDataImportStore
from app.domains.market_engine.engine import SOURCE_CODE, generate

MIGRATION = Path(__file__).parents[3] / "supabase/migrations/20270102090000_tei_market_engine.sql"


@pytest.fixture(autouse=True)
def clean_database():
    """Other tests share this database, so nothing of these two sources may be left before or after."""
    def clear():
        with psycopg.connect(os.environ["TEI_DATABASE_URL"]) as conn:
            if conn.execute("select to_regclass('public.tei_bond_daily_trades')").fetchone()[0] is None:
                return
            sources = "(select id from public.tei_market_data_sources where source_code in ('TEI_MARKET_ENGINE','DSE_OFFICIAL'))"
            for table in ("tei_market_data_corporate_actions", "tei_market_data_quotes", "tei_bond_daily_trades", "tei_equity_daily_bars", "tei_equity_market_cap_snapshots",
                          "tei_index_daily_levels", "tei_market_daily_summaries"):
                conn.execute(f"delete from public.{table} where source_id in {sources}")
            conn.execute(f"delete from public.tei_market_data_quarantine where batch_id in (select id from public.tei_market_data_import_batches where source_id in {sources})")
            conn.execute(f"delete from public.tei_market_data_import_batches where source_id in {sources}")
            conn.execute("update public.tei_market_data_sources set rights_status='unassessed' where source_code='DSE_OFFICIAL'")
    if not os.getenv("TEI_DATABASE_URL"):
        yield
        return
    clear()
    yield
    clear()


def evening(*day):
    return datetime(*day, 15, 30, tzinfo=UTC)


def test_evening_delivery_then_dse_takes_over():
    url = os.getenv("TEI_DATABASE_URL")
    if not url:
        pytest.skip("TEI_DATABASE_URL is not configured; requires isolated PostgreSQL.")
    store = PostgresMarketDataImportStore(url)

    def run(sql, *values):
        with psycopg.connect(url) as conn:
            result = conn.execute(sql, values or None)
            return result.fetchall() if result.description else None

    for _ in range(2):  # safe to run twice
        run(MIGRATION.read_text("utf-8"))

    first = deliver(store, evening(2026, 12, 22))
    assert first["days_added"] == len(generate(date(2026, 12, 22))) and first["latest"] == "2026-12-22"
    assert deliver(store, evening(2026, 12, 22))["days_added"] == 0
    assert deliver(store, evening(2026, 12, 23))["days_added"] == 1
    # A run that stopped after storing its first file finishes the next time.
    [lost] = [day for day in generate(date(2026, 12, 23)) if day.day == date(2026, 12, 23)]
    run("delete from public.tei_market_daily_summaries where trade_date='2026-12-23'")
    run("delete from public.tei_market_data_import_batches where filename like '%%market_daily_summary%%2026-12-23.csv'")
    assert lost and deliver(store, evening(2026, 12, 23))["rows"] == {"market_daily_summary": 1, "dividend": 0}
    # 24 December is missed. The next run on the 28th brings both days, and the holidays bring none.
    assert deliver(store, evening(2026, 12, 28))["days_added"] == 2

    # What the website gets from the database is exactly what the engine made.
    feed = market_feed(store, evening(2026, 12, 28))
    assert feed == build_feed(SOURCE_CODE, _engine_rows(date(2026, 12, 28)))
    assert run("select count(*) from public.tei_market_data_quarantine q join public.tei_market_data_import_batches b on b.id=q.batch_id "
               "where b.imported_by='market-engine'")[0][0] == 0

    # DSE data arrives through the same importer. It is not shown before the agreement allows display.
    days = generate(date(2026, 12, 28))[-40:]
    for series, content in files_for(days).items():
        import_dse_csv(store, source_code="DSE_OFFICIAL", series_type=series, filename=f"{series}.csv", content=content, imported_by="test", imported_at=evening(2026, 12, 28))
    assert market_feed(store, evening(2026, 12, 28))["source"] == SOURCE_CODE
    grant = ("update public.tei_market_data_sources set rights_status='permitted',agreement_reference='TEST-1',terms_version='1',rights_approved_by='Test',"
             "rights_reviewed_at=now(),rights_expires_at=%s,permitted_uses=array['analytics','display'] where source_code='DSE_OFFICIAL'")
    run(grant, evening(2027, 6, 1))
    dse = market_feed(store, evening(2026, 12, 28))
    assert dse["source"] == "DSE_OFFICIAL" and len(dse["dates"]) == 40
    assert all(share["company"] is None for share in dse["shares"])
    assert {row["source_code"] for row in store.list_analytics_daily_bars("NMB", date(2026, 1, 1), date(2027, 1, 1), 500)} == {"DSE_OFFICIAL"}
    # When the agreement ends the engine returns by itself.
    assert market_feed(store, evening(2027, 6, 1) + timedelta(hours=1))["source"] == SOURCE_CODE


def test_bond_rows_are_checked():
    url = os.getenv("TEI_DATABASE_URL")
    if not url:
        pytest.skip("TEI_DATABASE_URL is not configured; requires isolated PostgreSQL.")
    header = "bond_code,trade_date,clean_price,yield_percent,face_value,turnover,deal_count,currency_code,source_record_reference\n"
    rows = "X,2027-01-04,101.5,11.2,1000000,1015000,1,TZS,a\nX,2027-01-05,0,11.2,1000000,1015000,1,TZS,b\nX,2027-01-05,101,11.2,nan,1015000,1,TZS,c\n"
    result = import_dse_csv(PostgresMarketDataImportStore(url), source_code="TEI_MARKET_ENGINE", series_type=MarketSeriesType.BOND_DAILY_TRADE,
                            filename="bonds.csv", content=(header + rows).encode(), imported_by="test", imported_at=datetime.now(UTC))
    assert (len(result.accepted), len(result.quarantined)) == (1, 2)
