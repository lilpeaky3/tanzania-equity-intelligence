"""Rehearses the day DSE data goes live, on a real PostgreSQL database.

It uses the same feed adapter, importer, database rules and go-live scripts that production
uses. Only the exchange is played by a stand-in, with invented prices for a share called TEST.
Runs when TEI_DATABASE_URL is set. CI points it at a throwaway database.
"""
from datetime import UTC, date, datetime, timedelta
import os
from pathlib import Path

import httpx
import psycopg
import pytest

from app.application.market_data.csv_import import MarketSeriesType, import_dse_csv
from app.application.market_data.dse_provider import DSEMarketDataProvider
from app.application.market_data.ingestion import MarketDataIngestionService
from app.application.market_data.postgres import PostgresMarketDataImportStore
from app.domains.market_data.validation import MarketDataInputError

ROOT = Path(__file__).parents[3]
SCRIPTS = ROOT / "scripts/go-live"
SAMPLE_CSV = b"""instrument_code,trade_date,open_price,high_price,low_price,close_price,volume,turnover,deal_count,currency_code,source_record_reference
NMB-SIM,2026-01-05,100,104,99,102,500,51000,4,TZS,old-sample-1
NMB-SIM,2026-01-06,102,105,101,104,300,31200,3,TZS,old-sample-2
"""
SAMPLE_SOURCE = ROOT / "supabase/migrations/20261220000100_tei_synthetic_demo_market_source.sql"
FIRST, LAST = date(2027, 1, 4), date(2027, 1, 5)


def _feed(request: httpx.Request) -> httpx.Response:
    close = {"2027-01-04": "104", "2027-01-05": "106"}
    return httpx.Response(200, json={"records": [
        {"date": day, "symbol": "TEST", "open": "100", "high": "110", "low": "99", "close": price,
         "volume": "2000", "turnover": "208000", "deals": 9, "currency": "TZS", "id": f"dse/{day}"}
        for day, price in close.items()
    ]})


def test_dse_goes_live_samples_leave_and_an_ended_agreement_stops_everything():
    url = os.getenv("TEI_DATABASE_URL")
    if not url:
        pytest.skip("TEI_DATABASE_URL is not configured; requires isolated PostgreSQL.")
    store = PostgresMarketDataImportStore(url)

    def run(sql: str):
        with psycopg.connect(url) as conn:
            conn.execute(sql)

    def script(name: str, end_date: str = ""):
        run((SCRIPTS / name).read_text("utf-8").replace("YYYY-MM-DD", end_date))

    def import_day():
        source = store.source_by_code("DSE_OFFICIAL")
        provider = DSEMarketDataProvider(
            base_url="https://feed.example", api_key="test", source=source,
            retries=0, transport=httpx.MockTransport(_feed),
        )
        return MarketDataIngestionService(store, provider, source).run(
            instrument_code="TEST", start_date=FIRST, end_date=LAST
        )

    def closes(code: str, start=FIRST, end=LAST):
        return [int(row["close_price"]) for row in store.list_analytics_daily_bars(code, start, end, 2000)]

    def samples():
        return len(closes("NMB-SIM", date(2026, 1, 1), date(2026, 12, 31)))

    # Today: sample prices only.
    run(SAMPLE_SOURCE.read_text("utf-8"))
    import_dse_csv(
        store, source_code="TEI_SYNTHETIC_DEMO", series_type=MarketSeriesType.EQUITY_DAILY_BAR,
        filename="sample.csv", content=SAMPLE_CSV, imported_by="rehearsal",
        imported_at=datetime.now(UTC),
    )
    stored_samples = samples()
    assert stored_samples > 0

    # Without an agreement the feed is refused before it is contacted.
    with pytest.raises(MarketDataInputError):
        import_day()
    assert closes("TEST") == []

    # The agreement is recorded and the feed is read. Reading it twice adds nothing.
    script("dse-agreement-record.sql", (datetime.now(UTC) + timedelta(days=30)).date().isoformat())
    first, again = import_day(), import_day()
    assert (first["accepted"], again["accepted"], again["duplicates"], again["conflicts"]) == (2, 0, 2, 0)
    assert closes("TEST") == [104, 106]
    assert [q["source_code"] for q in store.list_quotes(("TEST",))] == ["DSE_OFFICIAL"]
    assert samples() == stored_samples

    # Samples are hidden, shown again, then deleted. DSE prices never change.
    script("sample-data-hide.sql")
    assert samples() == 0
    assert closes("TEST") == [104, 106]
    script("sample-data-show.sql")
    assert samples() == stored_samples
    script("sample-data-delete.sql")
    assert store.source_by_code("TEI_SYNTHETIC_DEMO") is None
    assert samples() == 0
    assert closes("TEST") == [104, 106]
    assert [row["instrument_code"] for row in store.list_market_overview()["breadth"]] == ["TEST"]

    # The agreement ends: nothing from DSE is shown, and the feed is refused again.
    run("update public.tei_market_data_sources set rights_expires_at=now()-interval '1 minute' "
        "where source_code='DSE_OFFICIAL'")
    assert closes("TEST") == []
    assert store.list_quotes(("TEST",)) == []
    assert store.list_quotes() == []
    assert store.list_market_overview()["breadth"] == []
    with pytest.raises(MarketDataInputError):
        import_day()

    # Every one of those decisions is on record.
    with psycopg.connect(url) as conn:
        changes = conn.execute(
            "select count(*) from public.tei_market_data_rights_log where source_code in "
            "('DSE_OFFICIAL','TEI_SYNTHETIC_DEMO')"
        ).fetchone()[0]
    assert changes >= 6
