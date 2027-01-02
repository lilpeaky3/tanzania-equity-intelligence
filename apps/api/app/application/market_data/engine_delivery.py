"""Delivers the market engine's days through the same importer a DSE file uses."""
from __future__ import annotations

import csv
from datetime import UTC, date, datetime
import io

from app.application.market_data.csv_import import DuplicateMarketDataImport, MarketSeriesType, import_dse_csv
from app.domains.market_engine.engine import SOURCE_CODE, Session, generate, latest_session
from app.domains.market_engine.reference import BONDS, SHARES

_CURRENCY = {bond.code: bond.currency for bond in BONDS}
_DOMESTIC = {share.code for share in SHARES if share.segment}


def _reference(kind: str, code: str, day: date) -> str:
    return f"{SOURCE_CODE}:{kind}:{code}:{day}"


def _file(header: str, rows: list[tuple]) -> bytes:
    text = io.StringIO()
    writer = csv.writer(text, lineterminator="\n")
    writer.writerow(header.split(","))
    writer.writerows(rows)
    return text.getvalue().encode()


def files_for(days: tuple[Session, ...]) -> dict[MarketSeriesType, bytes]:
    """One CSV for each kind of data, in the column layout the DSE importer expects."""
    bars = [(b.code, b.day, b.open, b.high, b.low, b.close, b.volume, b.turnover, b.deals, "TZS", _reference("bar", b.code, b.day))
            for day in days for b in (*day.shares, *day.funds)]
    summaries = [(day.day, sum(day.caps.values()), sum(cap for code, cap in day.caps.items() if code in _DOMESTIC),
                  sum(b.turnover for b in day.shares), sum(b.volume for b in day.shares), sum(b.deals for b in day.shares),
                  "TZS", _reference("summary", "MARKET", day.day)) for day in days]
    files = {
        MarketSeriesType.EQUITY_DAILY_BAR: _file(
            "instrument_code,trade_date,open_price,high_price,low_price,close_price,volume,turnover,deal_count,currency_code,source_record_reference", bars),
        MarketSeriesType.EQUITY_MARKET_CAP: _file(
            "instrument_code,trade_date,market_cap,currency_code,source_record_reference",
            [(code, day.day, cap, "TZS", _reference("cap", code, day.day)) for day in days for code, cap in day.caps.items()]),
        MarketSeriesType.INDEX_DAILY_LEVEL: _file(
            "index_code,trade_date,close_level,currency_code,source_record_reference",
            [(code, day.day, level, "TZS", _reference("index", code, day.day)) for day in days for code, level in day.indices.items()]),
        MarketSeriesType.BOND_DAILY_TRADE: _file(
            "bond_code,trade_date,clean_price,yield_percent,face_value,turnover,deal_count,currency_code,source_record_reference",
            [(t.code, t.day, t.price, t.bond_yield, t.face_value, t.turnover, t.deals, _CURRENCY[t.code], _reference("bond", t.code, t.day))
             for day in days for t in day.bonds]),
        # Last, because its newest date marks a day as fully delivered.
        MarketSeriesType.MARKET_DAILY_SUMMARY: _file(
            "trade_date,total_market_cap,domestic_market_cap,equity_turnover,equity_volume,equity_deal_count,currency_code,source_record_reference", summaries),
    }
    return files


def deliver(store, now: datetime | None = None, most: int = 400) -> dict:
    """Stores every finished session that is not stored yet, oldest first.

    A missed evening is therefore filled in by the next one, and running it twice adds nothing.
    """
    now = now or datetime.now(UTC)
    source = store.source_by_code(SOURCE_CODE)
    if source is None:
        raise RuntimeError("The market engine is not registered as a source. Apply its migration.")
    stored = store.latest_summary_date(source.id)
    until = latest_session(now)
    missing = tuple(day for day in generate(until) if stored is None or day.day > stored)[:most]
    counts: dict[str, int] = {}
    if missing:
        span = f"{missing[0].day}-to-{missing[-1].day}"
        for series, content in files_for(missing).items():
            try:
                result = import_dse_csv(store, source_code=SOURCE_CODE, series_type=series, filename=f"engine-{series.value}-{span}.csv",
                                        content=content, imported_by="market-engine", imported_at=now)
            except DuplicateMarketDataImport:
                # A run that stopped halfway had already stored this file. A file is stored whole or not at all.
                continue
            if result.quarantined:
                raise RuntimeError(f"{len(result.quarantined)} {series.value} rows failed the importer's checks: {result.quarantined[0].errors}")
            counts[series.value] = len(result.accepted)
        dividends = [(d.code, d.ex_date, d.amount, _reference("dividend", d.code, d.ex_date)) for day in missing for d in day.dividends]
        store.add_dividends(source.id, dividends, now)
        counts["dividend"] = len(dividends)
    return {"source": SOURCE_CODE, "days_added": len(missing), "latest": str(missing[-1].day if missing else stored), "rows": counts}
