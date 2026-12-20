"""PostgreSQL integration/performance test for synthetic market-data imports.

Only runs when TEI_DATABASE_URL is explicitly configured. CI points this at an
ephemeral PostgreSQL service created for the job; never point it at production.
"""
import os
from datetime import UTC, date, datetime, timedelta
from time import perf_counter
from uuid import uuid4

import psycopg
import pytest

from app.application.market_data.csv_import import MarketSeriesType, import_dse_csv
from app.application.market_data.postgres import PostgresMarketDataImportStore


def _csv_payload() -> bytes:
    lines = [
        "instrument_code,trade_date,open_price,high_price,low_price,close_price,"
        "volume,turnover,deal_count,currency_code,source_record_reference"
    ]
    first_day = date(2025, 1, 1)
    for issuer_index in range(40):
        code = f"SYNTH{issuer_index:02d}"
        base = 100 + issuer_index * 25
        for day_index in range(250):
            trade_day = first_day + timedelta(days=day_index)
            close = base + day_index % 37
            volume = 1000 + day_index * 10 + issuer_index
            lines.append(
                f"{code},{trade_day.isoformat()},{close-1},{close+2},{close-2},"
                f"{close},{volume},{close*volume},0,TZS,"
                f"synthetic-postgres-benchmark/{code}/{day_index + 1}"
            )
    return ("\n".join(lines) + "\n").encode("utf-8")


def test_10k_synthetic_rows_in_isolated_postgres():
    database_url = os.getenv("TEI_DATABASE_URL")
    if not database_url:
        pytest.skip("TEI_DATABASE_URL is not configured; requires isolated PostgreSQL.")

    source_id = uuid4()
    source_code = "TEI_SYNTHETIC_TEST"
    imported_at = datetime.now(UTC)
    payload = _csv_payload()
    store = PostgresMarketDataImportStore(database_url)

    try:
        with psycopg.connect(database_url) as conn:
            conn.execute(
                """insert into public.tei_market_data_sources
                   (id,source_code,display_name,source_type,rights_status,permitted_uses)
                   values (%s,%s,%s,%s,%s,%s)""",
                (source_id, source_code, "TEI synthetic PostgreSQL benchmark (not DSE)",
                 "manual_research", "unassessed", []),
            )

        started = perf_counter()
        result = import_dse_csv(
            store,
            source_code=source_code,
            series_type=MarketSeriesType.EQUITY_DAILY_BAR,
            filename="tei-synthetic-postgres-10k.csv",
            content=payload,
            imported_by="automated-test",
            imported_at=imported_at,
        )
        import_seconds = perf_counter() - started

        assert result.batch.accepted_count == 10_000
        assert result.batch.quarantined_count == 0
        assert result.batch.duplicate_count == 0

        query_started = perf_counter()
        with psycopg.connect(database_url) as conn:
            count = conn.execute(
                """select count(*) from public.tei_equity_daily_bars
                   where source_id=%s and instrument_code=%s""",
                (source_id, "SYNTH00"),
            ).fetchone()[0]
            sample = conn.execute(
                """select trade_date,close_price from public.tei_equity_daily_bars
                   where source_id=%s and instrument_code=%s
                   order by trade_date desc limit 20""",
                (source_id, "SYNTH00"),
            ).fetchall()
            analytics_count = conn.execute(
                """select count(*) from public.tei_analytics_equity_daily_bars
                   where instrument_code like 'SYNTH%'""",
            ).fetchone()[0]
        query_seconds = perf_counter() - query_started

        assert count == 250
        assert len(sample) == 20
        assert analytics_count == 0, "unassessed synthetic source leaked into analytics"
        print(
            "SYNTHETIC_POSTGRES_BENCHMARK "
            f"rows=10000 import_seconds={import_seconds:.3f} "
            f"query_seconds={query_seconds:.3f} rows_per_second={10000/import_seconds:.1f}"
        )
    finally:
        # This test targets an ephemeral CI database only and removes its fixture.
        with psycopg.connect(database_url) as conn:
            conn.execute(
                """delete from public.tei_market_data_quarantine
                   where batch_id in (select id from public.tei_market_data_import_batches where source_id=%s)""",
                (source_id,),
            )
            conn.execute("delete from public.tei_equity_daily_bars where source_id=%s", (source_id,))
            conn.execute("delete from public.tei_market_data_import_batches where source_id=%s", (source_id,))
            conn.execute("delete from public.tei_market_data_sources where id=%s", (source_id,))
