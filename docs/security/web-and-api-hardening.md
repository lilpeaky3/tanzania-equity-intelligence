# Request protection, limits and headers

What protects TEI's web and API boundary, where it lives, and what an operator must set.

## Writes from other websites (CSRF)

`apps/web/src/proxy.ts` checks every POST, PUT, PATCH and DELETE under `/api`. New routes are covered automatically.

| Request | Answer |
|---|---|
| `Origin` is a TEI address | Allowed |
| `Origin` is anything else, including `null` | 403 |
| No `Origin`, and `Sec-Fetch-Site` is `same-origin` | Allowed |
| No `Origin`, and `Sec-Fetch-Site` is anything else | 403 |
| Neither header, with a TEI session cookie | 403 |
| Neither header, without a session cookie | Allowed. There is no session to abuse. |

Trusted addresses are listed in `apps/web/src/lib/trusted-origin.ts`. Vercel's own deployment addresses are added from its environment, and `TEI_TRUSTED_ORIGINS` adds a custom domain. Host and forwarded headers are never used. Localhost is trusted only outside Vercel.

There is no separate CSRF token. Session cookies are HttpOnly and SameSite=Lax, browsers always send `Origin` on a cross-site write, and a write without one is refused when a session is present. A token would protect against nothing more.

**Before TEI moves to its own domain, add it to `TEI_TRUSTED_ORIGINS`.** Otherwise sign-in and calculations there return 403.

## Request limits

Counts live in `public.tei_rate_limits`, so every serverless instance shares them. The numbers are in `apps/api/app/application/rate_limit.py`.

| Action | Counted by | Limit |
|---|---|---|
| Sign in | Address and email together | 10 in 15 minutes |
| Sign in | Address | 100 in 10 minutes |
| Register | Address | 60 an hour |
| Ask for a recovery email | Email | 5 an hour |
| Ask for a recovery email | Address | 60 an hour |
| Set a new password | Address | 60 an hour |
| Calculate | Address | 240 a minute |
| Save or replay a calculation | Person | 60 in 10 minutes |
| Upload evidence | Person | 30 an hour |
| Import prices | Person | 30 an hour |

Address limits are generous because a whole campus can share one address. The web server sends the API a keyed hash, so no address or email is stored.

If the database cannot count, each API instance counts alone and logs an error. If the API cannot be reached, sign-in continues and Supabase Auth's own limits still apply. The migration `20270101090000_tei_rate_limits.sql` must be applied for the shared count to work.

## Uploads

- The default file limit is 3 MiB. Vercel refuses any request body above 4.5 MB, and base64 makes a file a third larger.
- `TEI_MAX_EVIDENCE_BYTES` changes the limit, up to 50 MiB. Set it on both the website and the API. It cannot lift Vercel's own limit.
- Size is checked from the declared length and again while the body arrives, before anything is parsed or decoded.
- Content must match its type. Two files are processed at a time in each instance.
- Scanning has a deadline. A file is refused if the scanner is missing, slow, or unclear.
- If storage does not confirm an upload, TEI removes the object. If removal fails, the object name is logged for an operator.

Larger reports need a direct upload to private storage, with the scan run before the file is accepted. That is a separate piece of work.

## Who worked out a saved result

A fingerprint shows that a record has not changed. It does not show who calculated it. When a calculation is saved, the server runs the inputs again:

- **Confirmed by TEI**: the method version and the whole result match. The server signs the owner, project, inputs, method and result.
- **As submitted**: everything else, including older records, relative valuation and IRR.

The signature is checked against the stored content each time history is read, so a row altered or added outside TEI shows as submitted. Changing `TEI_API_SHARED_SECRET` makes earlier confirmed records show as submitted. Their content is unaffected.

"Confirmed" covers the arithmetic only. It says nothing about the quality of the inputs or their sources.

## Headers

`apps/web/src/config/security-headers.ts` sets them, and its tests check them. Scripts still allow `'unsafe-inline'`, because Next.js places inline scripts in every page it builds ahead of time. Removing it needs a nonce, and then no page could be served from cache. Scripts from other sites, `eval`, plug-ins and calls to other sites are blocked.

Vercel adds `Strict-Transport-Security` to every HTTPS answer.

## API settings

- `TEI_API_DOCS=off` removes `/docs` and `/openapi.json`. They are on by default.
- `*` in `TEI_WEB_ORIGINS` is ignored and logged.
