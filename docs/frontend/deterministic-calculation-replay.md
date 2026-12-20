# Deterministic calculation replay

The Academic Research Lab can replay a saved calculation snapshot and compare the
new result fingerprint with the immutable original. Replay is deliberately
allow-listed by calculation key, methodology version, and API engine version.

## Currently supported

The first replay registry supports the three methods currently captured by the
Academic Research Lab:

| Calculation key | API route | Method version | Engine version |
| --- | --- | --- | --- |
| `descriptive_statistics` | `academic/descriptive-statistics` | `1.0.0` | `0.1.0` |
| `pearson_correlation` | `academic/correlation` | `1.0.0` | `0.1.0` |
| `simple_linear_regression` | `academic/regression` | `1.0.0` | `0.1.0` |

The original numeric request payload is stored in the snapshot, so these
calculations do not need to fetch external market data during replay. The
source references and assumptions remain attached to the original record for
research interpretation.

## Replay behavior

1. The browser submits only the saved run ID.
2. The server requires an authenticated research session and retrieves the
   snapshot using the user's Supabase JWT, filtering by both run ID and owner ID.
3. The server resolves the exact calculation key, method version, and engine
   version through the fixed registry. Unknown or changed versions return
   `non_replayable`; there is no fallback to the current method.
4. The stored input is sent to the versioned calculation API using the
   server-only service credential.
5. The replay result is canonicalized and SHA-256 hashed, then compared with
   the saved result fingerprint.

The replay endpoint returns `matched`, `mismatch`, `non_replayable`, or
`replay_failed`. A mismatch never overwrites or edits the original run.

## Scope and limitations

- Replay currently covers only the three Academic Research Lab statistical
  methods above. Other saved calculation keys are explicitly non-replayable.
- The recorded API engine version is currently `0.1.0`; a different engine
  version is not silently accepted.
- This first iteration returns the replay comparison to the signed-in user;
  it does not create a replay-attempt history table. The original snapshot
  remains immutable.
- Exact numeric replay is not a substitute for checking the original source,
  sample construction, units, observation ordering, and documented assumptions.
- A future method release must retain its old implementation in the registry
  before it can be offered as an exact historical replay.

## Security

The route does not accept arbitrary calculation paths, owner IDs, or input
payloads from the browser. It retrieves the stored input itself, scopes the
lookup to the authenticated owner, and keeps the API shared secret server-side.
No service-role Supabase credential is used by this route.
