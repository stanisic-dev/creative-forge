# 0007 — Keys: bring your own, never stored

**Status:** accepted

## Context

The demo is a static site on GitHub Pages. It cannot hold a key, and it should not ask anyone to trust it with one.

## Decision

- **Studio:** AI tools run in Mock mode by default. "fal.ai, your key" asks for a key in an in-page dialog; the
  key lives in a variable for the life of the tab, is never written to storage, and is only sent to `fal.run`.
- **API:** provider keys come from environment variables (`FAL_KEY`, `REPLICATE_API_TOKEN`) and never appear in
  responses or logs; job input images are not echoed back. Client access uses bearer tokens from `API_TOKENS`;
  without them the API only starts in development mode.
- **CI and tests** use the Mock provider and recorded HTTP fixtures. No test makes a paid call.

## Consequences

- A reload forgets the key. That is the intended trade.
- The fal call from the browser is billed to the user's own account, which the dialog says before they paste.
