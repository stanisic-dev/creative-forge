# 0004 — Provider fallback with retry per provider

**Status:** accepted

## Context

Hosted image models fail in ordinary ways: rate limits, cold starts, 5xx, timeouts, an outage of one vendor.
A user who pressed "remove background" wants a result, not a stack trace, and must never be billed twice.

## Decision

- Each adapter implements one interface: `supports(op)`, `available()`, `estimate(req)`, `run(req, signal)`.
- Errors are classified once: HTTP 408, 409, 425, 429 and 5xx, network errors and timeouts are **retryable**;
  everything else (bad input, 401/403, content policy) is **fatal**.
- `route()` walks the providers in the configured order (`PROVIDERS=fal,replicate,mock`). Retryable errors are
  retried up to 3 times with exponential backoff and full jitter (400 ms base, 8 s cap); a fatal error or
  exhausted retries move to the next provider. Every attempt is recorded and returned with the job.
- The Mock provider is a real provider: pure pixel operations, deterministic, $0. It is the last fallback in
  development and the only provider in CI.

## Consequences

- An outage of one vendor degrades to the next one without client changes; the job shows which provider served it.
- Results from different providers are not identical. The job result names the provider so callers can decide.
- Retrying a non-idempotent remote call could double-bill; the cost ledger (ADR 0005) reserves the worst case
  across the whole chain before the first attempt.
