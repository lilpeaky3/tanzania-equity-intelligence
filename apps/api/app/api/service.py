"""Server-to-server endpoints. main.py requires the shared service credential for this prefix."""
import logging
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field

from app.application.market_data.dse_provider import DSEMarketDataProvider
from app.application.market_data.engine_delivery import deliver
from app.application.market_data.feed import market_feed

router = APIRouter(prefix="/api/v1/service", tags=["service"])
logger = logging.getLogger(__name__)

CLIENT_PATTERN = r"^[a-f0-9]{64}$"


class RateLimitCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")
    limit: Literal[
        "login-address", "login-account", "register-address", "recover-address",
        "recover-account", "reset-address", "calculation-save-user",
    ]
    client: str = Field(pattern=CLIENT_PATTERN)


class RateLimitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    checks: Annotated[list[RateLimitCheck], Field(min_length=1, max_length=4)]


@router.post("/rate-limit")
def take_rate_limit(payload: RateLimitRequest, request: Request) -> dict[str, int]:
    """Count one request against each limit. ``client`` is a keyed hash, never an address."""
    limiter = request.app.state.rate_limiter
    return {"retry_after": max(limiter.take(check.limit, check.client) for check in payload.checks)}


@router.get("/market-feed")
def get_market_feed(request: Request) -> dict:
    """Every share, fund, index and bond, from DSE once it is licensed and from the market engine until then."""
    return market_feed(request.app.state.market_data_import_store)


@router.post("/market-engine/deliver")
def deliver_engine_days(request: Request) -> dict:
    """Store the market engine's finished sessions. Calling it again adds nothing.

    It takes no input and does nothing once the licensed feed is connected.
    """
    if DSEMarketDataProvider().is_configured():
        return {"days_added": 0, "latest": None}
    try:
        result = deliver(request.app.state.market_data_import_store)
    except Exception as exc:
        logger.error("Market engine delivery failed (error_type=%s)", type(exc).__name__)
        raise HTTPException(status_code=503, detail="The evening data could not be stored.") from None
    return {"days_added": result["days_added"], "latest": result["latest"]}
