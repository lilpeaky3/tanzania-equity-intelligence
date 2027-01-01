"""Supabase-authenticated actor dependency for issuer workflow routes.

The caller's JWT is verified by Supabase Auth. Roles are loaded from the
server-controlled role-assignment table; JWT user metadata is never trusted.
Global and issuer-scoped grants are projected into ActorContext.
Services authorize every command against the target report's issuer.
"""
from __future__ import annotations

import os
from uuid import UUID, uuid4

import httpx
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.application.issuer_reports.context import ActorContext, Role

_bearer = HTTPBearer(auto_error=False)


async def authenticated_issuer_actor(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> ActorContext:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=401, detail="A valid bearer token is required.")
    base_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    anon_key = os.getenv("SUPABASE_ANON_KEY", "")
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
    if not base_url or not anon_key or not service_key:
        raise HTTPException(status_code=503, detail="Issuer workflow authentication is not configured.")
    headers = {"apikey": anon_key, "Authorization": f"Bearer {credentials.credentials}"}
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            user_response = await client.get(f"{base_url}/auth/v1/user", headers=headers)
            if user_response.status_code != 200:
                raise HTTPException(status_code=401, detail="Bearer token is invalid or expired.")
            user = user_response.json()
            actor_id = str(UUID(user["id"]))
            role_response = await client.get(
                f"{base_url}/rest/v1/tei_role_assignments",
                params={
                    "select": "role,issuer_code",
                    "user_id": f"eq.{actor_id}",
                    "revoked_at": "is.null",
                },
                headers={
                    "apikey": service_key,
                    "Authorization": f"Bearer {service_key}",
                },
            )
            if role_response.status_code != 200:
                raise HTTPException(status_code=503, detail="Could not resolve issuer workflow roles.")
            role_rows = role_response.json()
            roles = frozenset(Role(row["role"]) for row in role_rows if row["issuer_code"] is None)
            issuer_roles = tuple(
                (row["issuer_code"], Role(row["role"]))
                for row in role_rows
                if row["issuer_code"] is not None
            )
    except HTTPException:
        raise
    except (httpx.HTTPError, KeyError, ValueError, TypeError):
        raise HTTPException(status_code=503, detail="Issuer workflow identity service is unavailable.") from None
    if not roles and not issuer_roles:
        raise HTTPException(status_code=403, detail="No active issuer workflow role is assigned.")
    correlation_id = request.headers.get("x-correlation-id", "").strip()
    if not correlation_id or len(correlation_id) > 120:
        correlation_id = f"req-{uuid4()}"
    return ActorContext(
        actor_id=actor_id,
        roles=roles,
        correlation_id=correlation_id,
        issuer_roles=issuer_roles,
    )


def enforce_user_limit(request: Request, limit: str, actor: ActorContext) -> None:
    """Refuse with 429 once this signed-in user has used up ``limit``."""
    limiter = getattr(request.app.state, "rate_limiter", None)
    wait = limiter.take(limit, actor.actor_id) if limiter is not None else 0
    if wait:
        raise HTTPException(
            status_code=429,
            detail="Too many uploads. Wait before trying again.",
            headers={"Retry-After": str(wait)},
        )
