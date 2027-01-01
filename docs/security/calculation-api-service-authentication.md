# Calculation API service authentication

**Status:** Implemented service-to-service control; deployment configuration remains an operator task.

## Purpose and boundary

All `/api/v1/calculations/*` requests require the `X-TEI-API-Key` header. The FastAPI service compares the supplied value to `TEI_API_SHARED_SECRET` using constant-time comparison. Missing server configuration fails closed with HTTP 503; a missing or incorrect request credential returns HTTP 401.

The health endpoint and OpenAPI documentation remain available without this credential so deployment health checks and API discovery continue to work.

The Next.js portfolio-stress proxy reads `TEI_API_SHARED_SECRET` only on the server and forwards it to FastAPI. It does not expose the secret to browser code. The proxy returns HTTP 503 if the secret is not configured.

## Required deployment configuration

Configure the **same independently generated high-entropy secret** in two server-side environments:

| Service | Environment variable | Use |
|---|---|---|
| FastAPI calculation service | `TEI_API_SHARED_SECRET` | Expected API credential |
| Next.js web deployment | `TEI_API_SHARED_SECRET` | Credential forwarded by server-side proxy |
| Next.js web deployment | `TEI_API_BASE_URL` | FastAPI origin, without route path |

Generate a new random secret using an approved secret manager or cryptographically secure generator. Never paste it into source code, GitHub issues, chat, client-side `NEXT_PUBLIC_*` variables, or deployment logs. Do not reuse a database password, Supabase key, or user password.

This change does not create, rotate, or configure production secrets. Deployment remains intentionally unavailable until an operator configures both values through the hosting providers' secret/environment-variable controls and redeploys.

## Security limitations

This is a shared service credential, not user authentication, user identity, role-based authorization, or tenant isolation. Any holder of the secret can call the calculation endpoints. Request limits and body-size limits are described in [Request protection, limits and headers](web-and-api-hardening.md). Abuse monitoring and network restrictions are still needed before public production use.

Do not put the secret in client components, browser requests, local storage, analytics, error messages, or response bodies. Avoid logging request headers.

## Verification

Automated tests cover:
- valid service credential on calculation routes;
- missing or invalid credential rejected with HTTP 401;
- missing server-side secret fails closed with HTTP 503;
- `/health` remains available without the secret.

After deployment, verify the web proxy reaches the API and that direct unauthenticated calculation requests fail. Do not treat a successful health check as proof that authenticated calculations work.
