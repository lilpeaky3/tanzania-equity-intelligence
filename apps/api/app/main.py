from datetime import UTC, datetime
import logging
import os
import re
import secrets
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict

from app.api.calculations import router as calculations_router
from app.api.extended_calculations import router as extended_calculations_router
from app.api.issuer_reports import router as issuer_reports_router
from app.api.market_data import router as market_data_router
from app.api.service import CLIENT_PATTERN, router as service_router
from app.application.market_data.postgres import PostgresMarketDataImportStore
from app.application.issuer_reports.postgres import PostgresWorkflowStore
from app.application.issuer_reports.services import IssuerReportService
from app.application.issuer_reports.supabase_storage import SupabasePrivateEvidenceStore
from app.application.rate_limit import RateLimiter
from app.application.request_limits import RequestLimitsMiddleware, max_evidence_bytes

logger = logging.getLogger(__name__)


def _safe_postgres_error_message(message: str) -> str:
    message = re.sub(
        r"(?i)(postgres(?:ql)?://)\S*@",
        r"\1[REDACTED]@",
        message,
    )
    message = re.sub(
        r"(?i)(password\s*=\s*)(?:'[^']*'|\"[^\"]*\"|[^\s&]+)",
        r"\1[REDACTED]",
        message,
    )
    return " ".join(message.splitlines())


def _postgres_error_details(error: Exception) -> tuple[str, str]:
    chain = []
    seen = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        chain.append(current)
        current = current.__cause__ or (
            current.__context__ if not current.__suppress_context__ else None
        )

    sqlstate = next(
        (getattr(item, "sqlstate", None) for item in chain if getattr(item, "sqlstate", None)),
        None,
    )
    message = next(
        (
            getattr(getattr(item, "diag", None), "message_primary", None)
            for item in chain
            if getattr(getattr(item, "diag", None), "message_primary", None)
        ),
        None,
    )
    if not message:
        message = next((str(item) for item in reversed(chain) if str(item)), "unavailable")
    return sqlstate or "unavailable", _safe_postgres_error_message(message)


class HealthResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Literal["ok"]
    service: str
    version: str
    timestamp: datetime


# The endpoint catalogue at /docs stays on unless the operator switches it off.
_docs_off = os.getenv("TEI_API_DOCS", "").strip().lower() == "off"

app = FastAPI(
    title="Tanzania Equity Intelligence API",
    version="0.1.0",
    description="Evidence-first API for Tanzanian capital-market research.",
    docs_url=None if _docs_off else "/docs",
    openapi_url=None if _docs_off else "/openapi.json",
    redoc_url=None,
)

# Browser origins must be explicitly allow-listed by the API operator.
web_origins = [
    origin.strip()
    for origin in os.getenv("TEI_WEB_ORIGINS", "").split(",")
    if origin.strip()
]
if "*" in web_origins:
    logger.error("TEI_WEB_ORIGINS contains '*', which is ignored. List each origin.")
    web_origins = [origin for origin in web_origins if origin != "*"]
if web_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=web_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Correlation-ID"],
    )

app.include_router(calculations_router)
app.include_router(extended_calculations_router)
app.include_router(issuer_reports_router)
app.include_router(market_data_router)
app.include_router(service_router)

app.state.rate_limiter = RateLimiter()

# Durable adapters are enabled only when explicit server-side configuration exists.
# No in-memory fallback is permitted for the HTTP workflow.
workflow_store = None
evidence_store = None
if os.getenv("TEI_DATABASE_URL"):
    workflow_store = PostgresWorkflowStore()
if os.getenv("SUPABASE_URL") and os.getenv("SUPABASE_SERVICE_ROLE_KEY"):
    evidence_store = SupabasePrivateEvidenceStore()
app.state.issuer_workflow_store = workflow_store
app.state.issuer_evidence_store = evidence_store
app.state.issuer_report_service = (
    IssuerReportService(workflow_store, evidence_store, max_evidence_bytes=max_evidence_bytes())
    if workflow_store is not None and evidence_store is not None
    else None
)

if os.getenv("TEI_DATABASE_URL"):
    app.state.market_data_import_store = PostgresMarketDataImportStore()
else:
    app.state.market_data_import_store = None


@app.middleware("http")
async def calculation_service_authentication(request: Request, call_next):
    """Require a server-to-server credential for calculation endpoints.

    This protects the service boundary; it is not end-user authentication or
    authorization. The web server keeps the secret server-side and forwards it
    only to this API. Health and OpenAPI documentation remain independently
    usable.
    """
    if request.url.path.startswith(("/api/v1/calculations/", "/api/v1/service/")):
        expected = os.environ.get("TEI_API_SHARED_SECRET", "")
        if not expected:
            return JSONResponse(
                status_code=503,
                content={"detail": "Calculation API service authentication is not configured."},
            )
        supplied = request.headers.get("x-tei-api-key", "")
        if not secrets.compare_digest(supplied.encode("utf-8"), expected.encode("utf-8")):
            return JSONResponse(
                status_code=401,
                content={"detail": "Invalid or missing calculation service credential."},
            )
        # The web server sends a keyed hash of the visitor's address. It is trusted because the
        # caller has just proved it holds the service credential.
        client = request.headers.get("x-tei-client", "")
        if request.url.path.startswith("/api/v1/calculations/") and re.fullmatch(CLIENT_PATTERN, client):
            wait = await run_in_threadpool(
                request.app.state.rate_limiter.take, "calculation-address", client
            )
            if wait:
                return JSONResponse(
                    status_code=429,
                    headers={"Retry-After": str(wait)},
                    content={"detail": "Too many calculations. Wait a moment and try again."},
                )
    return await call_next(request)


# Added last so that it runs first, before anything reads the body.
app.add_middleware(RequestLimitsMiddleware)


@app.get("/health", response_model=HealthResponse, tags=["operations"])
def health() -> HealthResponse:
    """Liveness probe: confirms that the API process is responding."""
    return HealthResponse(
        status="ok",
        service="tei-api",
        version=app.version,
        timestamp=datetime.now(UTC),
    )


@app.get("/ready", tags=["operations"])
def readiness():
    """Dependency readiness probe for the evidence-first issuer workflow.

    This endpoint performs bounded connectivity checks. It never returns
    credentials, connection strings, bucket names, or internal hostnames.
    """
    checks = {
        "workflow_service_configured": app.state.issuer_report_service is not None,
        "identity_configured": all(
            os.getenv(name)
            for name in ("SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY")
        ),
        "calculation_service_configured": bool(os.getenv("TEI_API_SHARED_SECRET")),
        "postgres": False,
        "private_evidence_storage": False,
        "malware_scanner": False,
    }
    if workflow_store is None:
        logger.error("PostgreSQL readiness check skipped: TEI_DATABASE_URL is not configured.")
    else:
        try:
            workflow_store.check_connection()
            checks["postgres"] = True
        except Exception as error:
            sqlstate, message = _postgres_error_details(error)
            logger.error(
                "PostgreSQL readiness check failed (error_type=%s, sqlstate=%s, message=%s)",
                type(error).__name__,
                sqlstate,
                message,
            )
    if evidence_store is not None:
        try:
            storage_checks = evidence_store.check_ready()
            checks["private_evidence_storage"] = storage_checks["private_bucket"]
            checks["malware_scanner"] = storage_checks["malware_scanner"]
        except Exception as error:
            # Never leave a failing dependency invisible to operators.
            logger.error(
                "Evidence-storage readiness check failed (error_type=%s)",
                type(error).__name__,
            )
    ready = all(checks.values())
    return JSONResponse(
        status_code=200 if ready else 503,
        content={"status": "ready" if ready else "not_ready", "checks": checks},
    )
