"""Privileged CSV intake for source-registered market observations."""
from datetime import UTC, date, datetime, timedelta
import logging
import os
import secrets
from typing import Literal
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from starlette.concurrency import run_in_threadpool

from app.application.issuer_reports.context import ActorContext, Role
from app.application.market_data.dse_provider import DSEMarketDataProvider
from app.application.market_data.engine_delivery import deliver
from app.application.market_data.ingestion import MarketDataIngestionService
from app.application.market_data.csv_import import (
    DuplicateMarketDataImport, MarketSeriesType, import_dse_csv,
)
from app.application.market_data.postgres import PostgresMarketDataImportStore
from app.application.request_limits import MAX_CSV_BYTES
from app.api.issuer_auth import authenticated_issuer_actor, enforce_user_limit

_EAT = ZoneInfo("Africa/Dar_es_Salaam")
logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/v1/market-data", tags=["market data"])


def get_market_store(request: Request) -> PostgresMarketDataImportStore:
    store = getattr(request.app.state, "market_data_import_store", None)
    if store is None:
        raise HTTPException(status_code=503, detail="Market-data persistence is not configured.")
    return store


@router.post("/imports/csv", status_code=status.HTTP_201_CREATED)
async def import_market_csv(
    request: Request,
    source_code: str = Query(min_length=2, max_length=40),
    series_type: MarketSeriesType = Query(),
    filename: str = Query(min_length=5, max_length=255),
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    if Role.DATA_ADMIN not in actor.roles:
        raise HTTPException(status_code=403, detail="A global data_admin role is required.")
    await run_in_threadpool(enforce_user_limit, request, "market-import-user", actor)
    if not filename.lower().endswith(".csv"):
        raise HTTPException(status_code=422, detail="filename must end in .csv")
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type not in {"text/csv", "application/octet-stream"}:
        raise HTTPException(status_code=415, detail="Content-Type must be text/csv or application/octet-stream.")
    chunks: list[bytes] = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > MAX_CSV_BYTES:
            raise HTTPException(status_code=413, detail="CSV exceeds the 25 MiB import limit.")
        chunks.append(chunk)
    content = b"".join(chunks)
    if not content:
        raise HTTPException(status_code=422, detail="CSV request body is empty.")
    try:
        # Parsing and database writes are blocking; keep them off the event loop.
        result = await run_in_threadpool(
            import_dse_csv,
            store, source_code=source_code, series_type=series_type,
            filename=filename, content=content, imported_by=actor.actor_id,
            imported_at=datetime.now(UTC),
        )
    except DuplicateMarketDataImport as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from None
    return result.model_dump(mode="json")



def _require_market_reader(actor: ActorContext) -> None:
    allowed = {Role.READER, Role.ANALYST, Role.VALIDATOR, Role.REVIEWER, Role.DATA_ADMIN}
    if not (actor.roles & allowed):
        raise HTTPException(status_code=403, detail="A global market-data reader role is required.")


@router.get("/sources")
def list_market_sources(
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    return {"sources": store.list_sources()}


@router.get("/coverage")
def get_market_data_coverage(
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    return {
        "coverage": store.list_coverage(),
        "analytics_rule": "Only sources with rights_status=permitted and permitted_uses containing analytics may supply analytics observations.",
    }


@router.get("/equity-daily-bars")
def get_equity_daily_bars(
    instrument_code: str = Query(min_length=1, max_length=32),
    start_date: date = Query(),
    end_date: date = Query(),
    limit: int = Query(default=500, ge=1, le=2000),
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    if end_date < start_date:
        raise HTTPException(status_code=422, detail="end_date must not precede start_date.")
    records = store.list_analytics_daily_bars(instrument_code, start_date, end_date, limit)
    return {
        "instrument_code": instrument_code,
        "start_date": start_date,
        "end_date": end_date,
        "records": records,
        "count": len(records),
        "rights_filter": "permitted analytics sources only",
    }


@router.get("/index-daily-levels")
def get_index_daily_levels(
    index_code: str = Query(min_length=1, max_length=32),
    start_date: date = Query(),
    end_date: date = Query(),
    limit: int = Query(default=500, ge=1, le=2000),
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    if end_date < start_date:
        raise HTTPException(status_code=422, detail="end_date must not precede start_date.")
    records = store.list_analytics_index_levels(index_code, start_date, end_date, limit)
    return {
        "index_code": index_code,
        "start_date": start_date,
        "end_date": end_date,
        "records": records,
        "count": len(records),
        "rights_filter": "permitted analytics sources only",
    }


@router.get("/overview")
def get_market_overview(
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    return store.list_market_overview()


@router.get("/quotes")
def get_market_quotes(
    instrument_codes: str = Query(default="", max_length=500),
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    codes = tuple(
        code.strip().upper()
        for code in instrument_codes.split(",")
        if code.strip()
    )[:100]
    quotes = store.list_quotes(codes)
    return {
        "quotes": quotes,
        "count": len(quotes),
        "data_kind_rule": "Only captured latest_available, delayed or real_time provider observations are returned.",
    }


@router.get("/breadth")
def get_market_breadth(
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    overview = store.list_market_overview()
    return {"breadth": overview["breadth"]}


@router.get("/corporate-actions")
def get_corporate_actions(
    instrument_code: str = Query(default="", max_length=32),
    limit: int = Query(default=200, ge=1, le=1000),
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    code = instrument_code.strip().upper() or None
    records = store.list_corporate_actions(code, limit)
    return {"actions": records, "count": len(records)}


@router.get("/ingestion/status")
def get_ingestion_status(
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    _require_market_reader(actor)
    return {"runs": store.list_ingestion_runs()}


def _run_live_ingestion(
    store: PostgresMarketDataImportStore,
    instrument_code: str,
    start_date: date,
    end_date: date,
    mode: str,
) -> dict:
    source = store.source_by_code(os.getenv("TEI_DSE_SOURCE_CODE", "DSE_OFFICIAL"))
    if source is None:
        raise RuntimeError("The DSE_OFFICIAL market-data source is not registered.")
    provider = DSEMarketDataProvider(source=source)
    if not provider.is_configured():
        raise RuntimeError(
            "Live DSE ingestion is not configured: TEI_DSE_API_BASE_URL and "
            "TEI_DSE_API_KEY are required."
        )
    service = MarketDataIngestionService(store, provider, source)
    return service.run(
        instrument_code=instrument_code,
        start_date=start_date,
        end_date=end_date,
        mode=mode,
    )


@router.post("/ingestion/run", status_code=status.HTTP_202_ACCEPTED)
def run_market_ingestion(
    instrument_code: str = Query(min_length=1, max_length=32),
    start_date: date = Query(),
    end_date: date = Query(),
    mode: Literal["manual", "backfill"] = Query(default="manual"),
    actor: ActorContext = Depends(authenticated_issuer_actor),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    if Role.DATA_ADMIN not in actor.roles:
        raise HTTPException(status_code=403, detail="A global data_admin role is required.")
    if end_date < start_date:
        raise HTTPException(status_code=422, detail="end_date must not precede start_date.")
    try:
        return _run_live_ingestion(
            store,
            instrument_code.strip().upper(),
            start_date,
            end_date,
            mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from None


@router.post("/ingestion/scheduled", status_code=status.HTTP_202_ACCEPTED)
def run_scheduled_market_ingestion(
    request: Request,
    instrument_code: str = Query(default="", max_length=32),
    instrument_codes: str = Query(default="", max_length=500),
    end_date: date | None = Query(default=None),
    start_date: date | None = Query(default=None),
    store: PostgresMarketDataImportStore = Depends(get_market_store),
):
    scheduler_secret = (
        os.getenv("TEI_MARKET_DATA_SCHEDULER_SECRET", "")
        or os.getenv("CRON_SECRET", "")
    )
    supplied = request.headers.get("authorization", "")
    if supplied.startswith("Bearer "):
        supplied = supplied[7:]
    # Compare bytes: str inputs containing non-ASCII characters make
    # secrets.compare_digest raise TypeError, which would surface as a 500.
    if not scheduler_secret or not secrets.compare_digest(
        supplied.encode("utf-8"), scheduler_secret.encode("utf-8")
    ):
        raise HTTPException(status_code=401, detail="A valid scheduler credential is required.")

    # DSE trading dates follow East Africa Time, not the server's UTC clock.
    resolved_end = end_date or datetime.now(_EAT).date()
    resolved_start = start_date or (resolved_end - timedelta(days=1))
    if resolved_end < resolved_start:
        raise HTTPException(status_code=422, detail="end_date must not precede start_date.")
    codes = [
        code.strip().upper()
        for code in instrument_codes.split(",")
        if code.strip()
    ]
    if instrument_code.strip():
        codes.insert(0, instrument_code.strip().upper())
    if not codes:
        configured = os.getenv("TEI_DSE_INSTRUMENT_CODES", "")
        codes = [code.strip().upper() for code in configured.split(",") if code.strip()]
    # Until the licensed feed is connected, the evening run stores the market engine's day.
    if not codes and not DSEMarketDataProvider().is_configured():
        try:
            return deliver(store)
        except Exception as exc:
            logger.error("Market engine delivery failed (error_type=%s)", type(exc).__name__)
            raise HTTPException(status_code=503, detail="The evening data could not be stored.") from None

    if not codes:
        raise HTTPException(
            status_code=422,
            detail="Configure TEI_DSE_INSTRUMENT_CODES or pass instrument_code.",
        )
    codes = list(dict.fromkeys(codes))  # de-duplicate, preserving order
    if len(codes) > 100:
        raise HTTPException(status_code=422, detail="Scheduled ingestion supports at most 100 instruments.")
    results: list[dict] = []
    failures: list[dict] = []
    for code in codes:
        try:
            results.append(
                _run_live_ingestion(store, code, resolved_start, resolved_end, "scheduled")
            )
        except Exception as exc:
            logger.error(
                "Scheduled ingestion failed (instrument=%s, error_type=%s)",
                code,
                type(exc).__name__,
            )
            failures.append({"instrument_code": code, "error_type": type(exc).__name__})
    if failures and not results:
        raise HTTPException(
            status_code=503,
            detail={"message": "Scheduled ingestion failed.", "failures": failures},
        )
    return {"runs": results, "count": len(results), "failures": failures}
