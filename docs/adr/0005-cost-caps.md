# 0005 — Cost caps: reserve before calling, settle after

**Status:** accepted

## Context

Paid generation behind an API is an open wallet. Parallel jobs make "check spend, then call" racy: ten requests
can all see $0.90 of a $1.00 cap and all go through.

## Decision

- A per-user, per-UTC-day ledger in SQLite stores amounts in micro-dollars.
- Before a job runs, the worker **reserves** the highest estimate across the providers that could serve it, inside
  `BEGIN IMMEDIATE`, so the check and the insert are one atomic step. If the reservation would pass the cap the
  job fails with `budget_exceeded` and no provider is called.
- On success the reservation is **settled** to the real cost; on failure it is **released**.
- `GET /v1/usage` shows spent and remaining for the caller. The cap is `DAILY_CAP_USD` (default $1).

## Consequences

- The cap holds when several workers share one database (covered by a test with five connections).
- Estimates are list prices configured per adapter; when a vendor changes prices the cap protects you only as
  well as the estimate. Prices can be overridden per deployment.
