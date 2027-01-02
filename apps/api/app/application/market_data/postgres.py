"""PostgreSQL persistence for append-only market-data CSV captures."""
from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from datetime import date, datetime, UTC
import hashlib
import json
import os
from uuid import UUID

import psycopg

from app.application.db import connect_database
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.domains.governance.evidence import SourceRightsStatus
from app.domains.market_data.models import MarketDataSource, MarketDataSourceType
from .csv_import import (
    BondDailyTrade, EquityMarketCapSnapshot, IndexDailyLevel, MarketDailySummary, MarketSeriesType,
    DuplicateMarketDataImport, MarketDataImportBatch, QuarantinedRow,
)


# Generated days stop counting the moment licensed DSE data may be used, so the two never mix.
_ONE_SOURCE = """ and not (s.source_code='TEI_MARKET_ENGINE' and exists (
                       select 1 from public.tei_market_data_sources d
                       where d.source_code='DSE_OFFICIAL' and d.rights_status='permitted'
                         and 'analytics'=any(d.permitted_uses)
                         and (d.rights_expires_at is null or d.rights_expires_at>now())))"""


class PostgresMarketDataImportStore:
    def __init__(self, database_url: str | None = None) -> None:
        self._database_url = database_url or os.getenv("TEI_DATABASE_URL")
        if not self._database_url:
            raise RuntimeError("TEI_DATABASE_URL is required for market-data persistence.")
        self._connection: ContextVar[psycopg.Connection | None] = ContextVar(
            f"tei_market_data_connection_{id(self)}", default=None
        )
        self._stored: ContextVar[tuple[MarketSeriesType, set] | None] = ContextVar(
            f"tei_market_data_stored_{id(self)}", default=None
        )

    @contextmanager
    def transaction(self):
        if self._connection.get() is not None:
            raise RuntimeError("Nested market-data transactions are not supported.")
        with connect_database(self._database_url, row_factory=dict_row) as conn:
            token = self._connection.set(conn)
            stored = self._stored.set(None)
            try:
                with conn.transaction():
                    yield
            finally:
                self._stored.reset(stored)
                self._connection.reset(token)

    def _fetchall(self, sql: str, params=()):
        active = self._connection.get()
        if active is not None:
            return active.execute(sql, params).fetchall()
        with connect_database(self._database_url, row_factory=dict_row) as conn:
            return conn.execute(sql, params).fetchall()

    def _execute(self, sql: str, params=(), *, returning=False):
        active = self._connection.get()
        if active is not None:
            cursor = active.execute(sql, params)
            return cursor.fetchone() if returning else None
        with connect_database(self._database_url, row_factory=dict_row) as conn:
            cursor = conn.execute(sql, params)
            return cursor.fetchone() if returning else None

    def _executemany(self, sql: str, rows: list[tuple]) -> None:
        """Sends all rows together, so a long file is not one trip to the database per row."""
        if not rows:
            return
        active = self._connection.get()
        if active is not None:
            with active.cursor() as cursor:
                cursor.executemany(sql, rows)
            return
        with connect_database(self._database_url, row_factory=dict_row) as conn, conn.cursor() as cursor:
            cursor.executemany(sql, rows)

    _KEYS = {
        MarketSeriesType.EQUITY_DAILY_BAR: ("tei_equity_daily_bars", "instrument_code"),
        MarketSeriesType.INDEX_DAILY_LEVEL: ("tei_index_daily_levels", "index_code"),
        MarketSeriesType.EQUITY_MARKET_CAP: ("tei_equity_market_cap_snapshots", "instrument_code"),
        MarketSeriesType.MARKET_DAILY_SUMMARY: ("tei_market_daily_summaries", "'MARKET'"),
        MarketSeriesType.BOND_DAILY_TRADE: ("tei_bond_daily_trades", "bond_code"),
    }

    def remember_stored_rows(self, series_type: MarketSeriesType, source_id: UUID, dates: set[str]) -> None:
        """Loads the keys already stored for a file's dates. Only valid inside the import's transaction."""
        known = []
        for value in dates:
            try:
                known.append(date.fromisoformat(value))
            except ValueError:
                pass  # the importer quarantines this row
        table, code = self._KEYS[series_type]
        rows = self._fetchall(
            f"select {code} as code, trade_date from public.{table} where source_id=%s and trade_date=any(%s)",
            (source_id, known),
        )
        self._stored.set((series_type, {(row["code"], row["trade_date"]) for row in rows}))

    def _is_stored(self, series_type: MarketSeriesType, code: str, trade_date: date) -> bool | None:
        remembered = self._stored.get()
        if remembered is None or remembered[0] is not series_type:
            return None
        return (code, trade_date) in remembered[1]

    def source_by_code(self, source_code: str) -> MarketDataSource | None:
        row = self._execute(
            """select id,source_code,display_name,source_type,rights_status,
                      terms_version,terms_url,rights_reviewed_at,permitted_uses,
                      rights_review_notes,agreement_reference,rights_approved_by,rights_expires_at
               from public.tei_market_data_sources where source_code=%s""",
            (source_code,), returning=True,
        )
        if row is None:
            return None
        return MarketDataSource.model_validate({
            **row,
            "source_type": MarketDataSourceType(row["source_type"]),
            "rights_status": SourceRightsStatus(row["rights_status"]),
        })

    def begin_import(self, batch: MarketDataImportBatch) -> None:
        # Serialize all imports from this source before checking file/row duplicates.
        locked = self._execute(
            "select id from public.tei_market_data_sources where id=%s for update",
            (batch.source_id,), returning=True,
        )
        if locked is None:
            raise LookupError("Registered market-data source disappeared before import.")
        self._execute(
            """insert into public.tei_market_data_import_batches
               (id,source_id,series_type,filename,content_sha256,imported_by,
                imported_at,accepted_count,quarantined_count,duplicate_count,status)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               on conflict (source_id,content_sha256) do nothing""",
            (batch.id,batch.source_id,batch.series_type.value,batch.filename,
             batch.content_sha256,batch.imported_by,batch.imported_at,
             batch.accepted_count,batch.quarantined_count,batch.duplicate_count,batch.status),
        )
        row = self._execute(
            "select id from public.tei_market_data_import_batches where source_id=%s and content_sha256=%s",
            (batch.source_id,batch.content_sha256), returning=True,
        )
        if row is None or row["id"] != batch.id:
            raise DuplicateMarketDataImport("This exact source file has already been imported.")

    def contains_daily_bar(self, source_id: UUID, instrument_code: str, trade_date: date) -> bool:
        known = self._is_stored(MarketSeriesType.EQUITY_DAILY_BAR, instrument_code, trade_date)
        if known is not None:
            return known
        row = self._execute(
            "select 1 from public.tei_equity_daily_bars where source_id=%s and instrument_code=%s and trade_date=%s",
            (source_id,instrument_code,trade_date), returning=True,
        )
        return row is not None

    def get_daily_bar(
        self, source_id: UUID, instrument_code: str, trade_date: date
    ) -> dict | None:
        row = self._execute(
            """select instrument_code,trade_date,open_price,high_price,low_price,
                      close_price,volume,turnover,deal_count,currency_code,
                      source_record_reference,captured_at,adjustment_basis,
                      adjustment_method
               from public.tei_equity_daily_bars
               where source_id=%s and instrument_code=%s and trade_date=%s""",
            (source_id, instrument_code, trade_date), returning=True,
        )
        return dict(row) if row is not None else None

    def contains_index_level(self, source_id: UUID, index_code: str, trade_date: date) -> bool:
        known = self._is_stored(MarketSeriesType.INDEX_DAILY_LEVEL, index_code, trade_date)
        if known is not None:
            return known
        row = self._execute(
            "select 1 from public.tei_index_daily_levels where source_id=%s and index_code=%s and trade_date=%s",
            (source_id,index_code,trade_date), returning=True,
        )
        return row is not None

    def contains_market_cap(self, source_id: UUID, instrument_code: str, trade_date: date) -> bool:
        known = self._is_stored(MarketSeriesType.EQUITY_MARKET_CAP, instrument_code, trade_date)
        if known is not None:
            return known
        row = self._execute(
            "select 1 from public.tei_equity_market_cap_snapshots where source_id=%s and instrument_code=%s and trade_date=%s",
            (source_id,instrument_code,trade_date), returning=True,
        )
        return row is not None

    def contains_market_summary(self, source_id: UUID, trade_date: date) -> bool:
        known = self._is_stored(MarketSeriesType.MARKET_DAILY_SUMMARY, "MARKET", trade_date)
        if known is not None:
            return known
        row = self._execute(
            "select 1 from public.tei_market_daily_summaries where source_id=%s and trade_date=%s",
            (source_id,trade_date), returning=True,
        )
        return row is not None

    def contains_bond_trade(self, source_id: UUID, bond_code: str, trade_date: date) -> bool:
        known = self._is_stored(MarketSeriesType.BOND_DAILY_TRADE, bond_code, trade_date)
        if known is not None:
            return known
        row = self._execute(
            "select 1 from public.tei_bond_daily_trades where source_id=%s and bond_code=%s and trade_date=%s",
            (source_id,bond_code,trade_date), returning=True,
        )
        return row is not None

    def add_bond_trades(self, rows: tuple[BondDailyTrade, ...], batch_id: UUID) -> None:
        self._executemany(
            """insert into public.tei_bond_daily_trades
               (id,batch_id,source_id,bond_code,trade_date,clean_price,yield_percent,face_value,
                turnover,deal_count,currency_code,source_record_reference,captured_at)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            [(row.id,batch_id,row.source_id,row.bond_code,row.trade_date,row.clean_price,
              row.yield_percent,row.face_value,row.turnover,row.deal_count,row.currency_code,
              row.source_record_reference,row.captured_at) for row in rows],
        )

    def add_dividends(self, source_id: UUID, rows, captured_at: datetime) -> None:
        """Each row is (instrument code, ex-dividend date, amount per share, reference)."""
        self._executemany(
            """insert into public.tei_market_data_corporate_actions
               (id,source_id,instrument_code,action_type,ex_date,cash_amount,currency_code,
                source_record_reference,captured_at)
               values (gen_random_uuid(),%s,%s,'dividend',%s,%s,'TZS',%s,%s)
               on conflict do nothing""",
            [(source_id,code,ex_date,amount,reference,captured_at) for code,ex_date,amount,reference in rows],
        )

    def latest_summary_date(self, source_id: UUID) -> date | None:
        row = self._execute(
            "select max(trade_date) as latest from public.tei_market_daily_summaries where source_id=%s",
            (source_id,), returning=True,
        )
        return row["latest"] if row else None

    def read_feed(self, source_id: UUID, start: date) -> dict[str, list[dict]]:
        """Everything a source reported from `start`, for the market feed."""
        def rows(sql: str) -> list[dict]:
            return self._fetchall(sql, (source_id, start))
        return {
            "bars": rows("""select instrument_code as code,trade_date,open_price,high_price,low_price,
                                   close_price,volume,turnover,deal_count
                            from public.tei_equity_daily_bars where source_id=%s and trade_date>=%s"""),
            "indices": rows("""select index_code as code,trade_date,close_level
                               from public.tei_index_daily_levels where source_id=%s and trade_date>=%s"""),
            "summaries": rows("""select trade_date,total_market_cap,domestic_market_cap,equity_turnover,
                                        equity_volume,equity_deal_count
                                 from public.tei_market_daily_summaries where source_id=%s and trade_date>=%s"""),
            "bonds": rows("""select bond_code as code,trade_date,clean_price,yield_percent,face_value,turnover,deal_count
                             from public.tei_bond_daily_trades where source_id=%s and trade_date>=%s"""),
            "dividends": rows("""select instrument_code as code,ex_date,cash_amount
                                 from public.tei_market_data_corporate_actions
                                 where source_id=%s and ex_date>=%s and action_type='dividend'"""),
        }

    def add_market_caps(self, rows: tuple[EquityMarketCapSnapshot, ...], batch_id: UUID) -> None:
        self._executemany(
            """insert into public.tei_equity_market_cap_snapshots
               (id,batch_id,source_id,instrument_code,trade_date,market_cap,
                currency_code,source_record_reference,captured_at)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            [(row.id,batch_id,row.source_id,row.instrument_code,row.trade_date,
             row.market_cap,row.currency_code,row.source_record_reference,row.captured_at) for row in rows],
        )

    def add_market_summaries(self, rows: tuple[MarketDailySummary, ...], batch_id: UUID) -> None:
        self._executemany(
            """insert into public.tei_market_daily_summaries
               (id,batch_id,source_id,trade_date,total_market_cap,domestic_market_cap,
                equity_turnover,equity_volume,equity_deal_count,currency_code,
                source_record_reference,captured_at)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            [(row.id,batch_id,row.source_id,row.trade_date,row.total_market_cap,
             row.domestic_market_cap,row.equity_turnover,row.equity_volume,
             row.equity_deal_count,row.currency_code,row.source_record_reference,row.captured_at) for row in rows],
        )

    def add_daily_bars(self, rows, batch_id: UUID) -> None:
        self._executemany(
            """insert into public.tei_equity_daily_bars
               (id,batch_id,source_id,instrument_code,trade_date,open_price,
                high_price,low_price,close_price,volume,turnover,deal_count,
                currency_code,source_record_reference,captured_at,
                adjustment_basis,adjustment_method)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            [(row.id,batch_id,row.source_id,row.instrument_code,row.trade_date,
             row.open_price,row.high_price,row.low_price,row.close_price,row.volume,
             row.turnover,row.deal_count,row.currency_code,row.source_record_reference,
             row.captured_at,row.adjustment_basis.value,row.adjustment_method) for row in rows],
        )

    def add_index_levels(self, rows: tuple[IndexDailyLevel, ...], batch_id: UUID) -> None:
        self._executemany(
            """insert into public.tei_index_daily_levels
               (id,batch_id,source_id,index_code,trade_date,close_level,
                currency_code,source_record_reference,captured_at)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
            [(row.id,batch_id,row.source_id,row.index_code,row.trade_date,
             row.close_level,row.currency_code,row.source_record_reference,row.captured_at) for row in rows],
        )

    def add_quarantine(self, rows: tuple[QuarantinedRow, ...], batch_id: UUID) -> None:
        for row in rows:
            self._execute(
                """insert into public.tei_market_data_quarantine
                   (batch_id,row_number,raw_record,errors) values (%s,%s,%s,%s)""",
                (batch_id,row.row_number,Jsonb(row.raw_record),Jsonb(list(row.errors))),
            )

    def complete_import(self, batch: MarketDataImportBatch) -> None:
        self._execute(
            """update public.tei_market_data_import_batches
               set accepted_count=%s,quarantined_count=%s,duplicate_count=%s,status=%s
               where id=%s""",
            (batch.accepted_count,batch.quarantined_count,batch.duplicate_count,
             batch.status,batch.id),
        )


    def list_sources(self):
        rows = self._fetchall(
            """select source_code,display_name,source_type,rights_status,
                      terms_version,terms_url,rights_reviewed_at,permitted_uses,
                      rights_review_notes,agreement_reference,rights_approved_by,rights_expires_at
               from public.tei_market_data_sources order by source_code"""
        )
        return [dict(row) for row in rows]

    def list_coverage(self):
        rows = self._fetchall(
            """select source_code,series_type,series_code,observation_count,
                      first_trade_date,last_trade_date,latest_capture_at,
                      rights_status,analytics_eligible
               from public.tei_market_data_coverage
               order by series_type,series_code,source_code"""
        )
        return [dict(row) for row in rows]

    def list_analytics_daily_bars(self, instrument_code: str, start_date: date,
                                  end_date: date, limit: int):
        rows = self._fetchall(
            """select b.instrument_code,b.trade_date,b.open_price,b.high_price,
                      b.low_price,b.close_price,b.volume,b.turnover,b.deal_count,
                      b.currency_code,s.source_code,b.source_record_reference,
                      b.captured_at,b.adjustment_basis,b.adjustment_method
               from public.tei_analytics_equity_daily_bars b
               join public.tei_market_data_sources s on s.id=b.source_id
               where b.instrument_code=%s and b.trade_date between %s and %s""" + _ONE_SOURCE + """
               order by b.trade_date asc limit %s""",
            (instrument_code,start_date,end_date,limit),
        )
        return [dict(row) for row in rows]

    def list_analytics_index_levels(self, index_code: str, start_date: date,
                                    end_date: date, limit: int):
        rows = self._fetchall(
            """select d.index_code,d.trade_date,d.close_level,d.currency_code,
                      s.source_code,d.source_record_reference,d.captured_at
               from public.tei_analytics_index_daily_levels d
               join public.tei_market_data_sources s on s.id=d.source_id
               where d.index_code=%s and d.trade_date between %s and %s""" + _ONE_SOURCE + """
               order by d.trade_date asc limit %s""",
            (index_code,start_date,end_date,limit),
        )
        return [dict(row) for row in rows]

    def begin_ingestion_run(
        self,
        *,
        run_id: UUID,
        source_id: UUID,
        mode: str,
        started_at: datetime,
        requested_from: date | None = None,
        requested_to: date | None = None,
        instrument_code: str | None = None,
        request_reference: str | None = None,
    ) -> None:
        self._execute(
            """insert into public.tei_market_data_ingestion_runs
               (id,source_id,mode,status,started_at,requested_from,requested_to,
                instrument_code,request_reference)
               values (%s,%s,%s,'running',%s,%s,%s,%s,%s)""",
            (run_id, source_id, mode, started_at, requested_from, requested_to,
             instrument_code, request_reference),
        )

    def complete_ingestion_run(
        self,
        *,
        run_id: UUID,
        status: str,
        completed_at: datetime,
        accepted_count: int = 0,
        duplicate_count: int = 0,
        conflict_count: int = 0,
        quarantined_count: int = 0,
        retry_count: int = 0,
        failure_reason: str | None = None,
    ) -> None:
        self._execute(
            """update public.tei_market_data_ingestion_runs
               set status=%s,completed_at=%s,accepted_count=%s,duplicate_count=%s,
                   conflict_count=%s,quarantined_count=%s,retry_count=%s,
                   failure_reason=%s
               where id=%s""",
            (status, completed_at, accepted_count, duplicate_count, conflict_count,
             quarantined_count, retry_count, failure_reason, run_id),
        )

    def record_raw_response(
        self,
        *,
        run_id: UUID,
        payload,
        captured_at: datetime,
        content_type: str = "application/json",
    ) -> None:
        canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
        digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
        self._execute(
            """insert into public.tei_market_data_raw_responses
               (id,run_id,content_type,payload,content_sha256,captured_at)
               values (gen_random_uuid(),%s,%s,%s,%s,%s)
               on conflict (run_id,content_sha256) do nothing""",
            (run_id, content_type, Jsonb(payload), digest, captured_at),
        )

    def record_conflict(
        self,
        *,
        run_id: UUID,
        source_id: UUID,
        series_type: str,
        instrument_code: str | None,
        trade_date: date,
        existing_values,
        incoming_values,
        detected_at: datetime,
    ) -> None:
        existing_json = json.dumps(existing_values, sort_keys=True, separators=(",", ":"), default=str)
        incoming_json = json.dumps(incoming_values, sort_keys=True, separators=(",", ":"), default=str)
        self._execute(
            """insert into public.tei_market_data_conflicts
               (id,run_id,source_id,series_type,instrument_code,trade_date,
                existing_sha256,incoming_sha256,existing_values,incoming_values,detected_at)
               values (gen_random_uuid(),%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               on conflict (run_id,source_id,series_type,instrument_code,trade_date) do nothing""",
            (run_id, source_id, series_type, instrument_code, trade_date,
             hashlib.sha256(existing_json.encode()).hexdigest(),
             hashlib.sha256(incoming_json.encode()).hexdigest(),
             Jsonb(existing_values), Jsonb(incoming_values), detected_at),
        )

    def list_ingestion_runs(self, limit: int = 25):
        rows = self._fetchall(
            """select r.id,r.source_id,s.source_code,r.mode,r.status,r.started_at,
                      r.completed_at,r.requested_from,r.requested_to,r.instrument_code,
                      r.retry_count,r.accepted_count,r.duplicate_count,r.conflict_count,
                      r.quarantined_count,r.request_reference,r.failure_reason
               from public.tei_market_data_ingestion_runs r
               join public.tei_market_data_sources s on s.id=r.source_id
               order by r.started_at desc limit %s""",
            (limit,),
        )
        return [dict(row) for row in rows]

    def list_quotes(self, instrument_codes: tuple[str, ...] = ()) -> list[dict]:
        if instrument_codes:
            rows = self._fetchall(
                """select q.instrument_code,q.quoted_at,q.trade_date,q.open_price,
                          q.high_price,q.low_price,q.close_price,q.previous_close,
                          q.last_price,q.percentage_change,q.volume,q.turnover,
                          q.deal_count,q.currency_code,q.source_record_reference,
                          q.captured_at,q.data_kind,s.source_code
                   from public.tei_market_data_quotes q
                   join public.tei_market_data_sources s on s.id=q.source_id
                   join public.tei_market_data_sources rights
                     on rights.id=q.source_id
                   where q.instrument_code=any(%s)
                     and rights.rights_status='permitted'
                     and 'analytics'=any(rights.permitted_uses)
                     and (rights.rights_expires_at is null or rights.rights_expires_at>now())
                   order by q.instrument_code""",
                (list(instrument_codes),),
            )
        else:
            rows = self._fetchall(
                """select q.instrument_code,q.quoted_at,q.trade_date,q.open_price,
                          q.high_price,q.low_price,q.close_price,q.previous_close,
                          q.last_price,q.percentage_change,q.volume,q.turnover,
                          q.deal_count,q.currency_code,q.source_record_reference,
                          q.captured_at,q.data_kind,s.source_code
                   from public.tei_market_data_quotes q
                   join public.tei_market_data_sources s on s.id=q.source_id
                   where s.rights_status='permitted'
                     and 'analytics'=any(s.permitted_uses)
                     and (s.rights_expires_at is null or s.rights_expires_at>now())""" + _ONE_SOURCE + """
                   order by q.instrument_code""",
            )
        return [dict(row) for row in rows]

    def upsert_quote(self, source_id: UUID, quote: dict) -> None:
        self._execute(
            """insert into public.tei_market_data_quotes
               (id,source_id,instrument_code,quoted_at,trade_date,open_price,
                high_price,low_price,close_price,previous_close,last_price,
                percentage_change,volume,turnover,deal_count,currency_code,
                source_record_reference,captured_at,data_kind)
               values (gen_random_uuid(),%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               on conflict (source_id,instrument_code) do update set
                quoted_at=excluded.quoted_at,trade_date=excluded.trade_date,
                open_price=excluded.open_price,high_price=excluded.high_price,
                low_price=excluded.low_price,close_price=excluded.close_price,
                previous_close=excluded.previous_close,last_price=excluded.last_price,
                percentage_change=excluded.percentage_change,volume=excluded.volume,
                turnover=excluded.turnover,deal_count=excluded.deal_count,
                currency_code=excluded.currency_code,
                source_record_reference=excluded.source_record_reference,
                captured_at=excluded.captured_at,data_kind=excluded.data_kind
               where public.tei_market_data_quotes.trade_date is null
                  or excluded.trade_date >= public.tei_market_data_quotes.trade_date""",
            (source_id, quote["instrument_code"], quote["quoted_at"], quote.get("trade_date"),
             quote.get("open_price"), quote.get("high_price"), quote.get("low_price"),
             quote.get("close_price"), quote.get("previous_close"), quote.get("last_price"),
             quote.get("percentage_change"), quote.get("volume"), quote.get("turnover"),
             quote.get("deal_count"), quote["currency_code"],
             quote["source_record_reference"], quote["captured_at"], quote["data_kind"]),
        )

    def list_market_overview(self) -> dict:
        summary_rows = self._fetchall(
            """select m.trade_date,m.total_market_cap,m.domestic_market_cap,
                      m.equity_turnover,m.equity_volume,m.equity_deal_count,
                      m.currency_code,m.source_record_reference,m.captured_at,
                      s.source_code
               from public.tei_market_daily_summaries m
               join public.tei_market_data_sources s on s.id=m.source_id
               where s.rights_status='permitted' and 'analytics'=any(s.permitted_uses)
                 and (s.rights_expires_at is null or s.rights_expires_at>now())""" + _ONE_SOURCE + """
               order by m.trade_date desc limit 1"""
        )
        index_rows = self._fetchall(
            """select d.index_code,d.trade_date,d.close_level,d.currency_code,
                      d.source_record_reference,d.captured_at,s.source_code
               from public.tei_index_daily_levels d
               join public.tei_market_data_sources s on s.id=d.source_id
               where s.rights_status='permitted' and 'analytics'=any(s.permitted_uses)
                 and (s.rights_expires_at is null or s.rights_expires_at>now())""" + _ONE_SOURCE + """
               order by d.trade_date desc,d.index_code"""
        )
        breadth_rows = self._fetchall(
            """with usable as (
                 select b.instrument_code,b.close_price,b.trade_date,b.captured_at
                 from public.tei_analytics_equity_daily_bars b
                 join public.tei_market_data_sources s on s.id=b.source_id where true""" + _ONE_SOURCE + """)
               select * from usable where trade_date=(select max(trade_date) from usable)
               order by instrument_code"""
        )
        return {
            "summary": dict(summary_rows[0]) if summary_rows else None,
            "indices": [dict(row) for row in index_rows],
            "breadth": [dict(row) for row in breadth_rows],
        }

    def list_corporate_actions(
        self, instrument_code: str | None = None, limit: int = 200
    ) -> list[dict]:
        if instrument_code:
            rows = self._fetchall(
                """select a.instrument_code,a.action_type,a.ex_date,a.effective_date,
                          a.ratio,a.cash_amount,a.currency_code,
                          a.source_record_reference,a.captured_at,a.adjustment_lineage,
                          s.source_code
                   from public.tei_market_data_corporate_actions a
                   join public.tei_market_data_sources s on s.id=a.source_id
                   where a.instrument_code=%s
                     and s.rights_status='permitted'
                     and 'analytics'=any(s.permitted_uses)
                     and (s.rights_expires_at is null or s.rights_expires_at>now())""" + _ONE_SOURCE + """
                   order by a.ex_date desc limit %s""",
                (instrument_code, limit),
            )
        else:
            rows = self._fetchall(
                """select a.instrument_code,a.action_type,a.ex_date,a.effective_date,
                          a.ratio,a.cash_amount,a.currency_code,
                          a.source_record_reference,a.captured_at,a.adjustment_lineage,
                          s.source_code
                   from public.tei_market_data_corporate_actions a
                   join public.tei_market_data_sources s on s.id=a.source_id
                   where s.rights_status='permitted'
                     and 'analytics'=any(s.permitted_uses)
                     and (s.rights_expires_at is null or s.rights_expires_at>now())""" + _ONE_SOURCE + """
                   order by a.ex_date desc limit %s""",
                (limit,),
            )
        return [dict(row) for row in rows]
