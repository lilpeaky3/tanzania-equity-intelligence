"""Server-to-server endpoints. main.py requires the shared service credential for this prefix."""
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from app.application.market_data.feed import market_feed

router = APIRouter(prefix="/api/v1/service", tags=["service"])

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
