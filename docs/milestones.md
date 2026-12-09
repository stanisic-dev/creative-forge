# Milestones

| Milestone                  | Scope                                                                  | Status  |
| -------------------------- | ---------------------------------------------------------------------- | ------- |
| M1 — Schema and layout     | Types, formats, validator, fonts, text fitting, scene builder, painter | done    |
| M2 — Server parity         | Headless Chromium renderer, goldens, PDF and video export              | done    |
| M3 — Pipeline              | Providers, retry/fallback, queue, cost caps, webhooks, storage, worker | done    |
| M4 — API and Docker        | HTTP API, idempotency, usage, Dockerfile, compose with MinIO           | done    |
| M5 — Studio                | Brand kit, gallery, fields, every size, batch, exports, mock AI, BYOK  | done    |
| M6 — Release               | ADRs, CI, Pages, hero clip, QA at six widths, v1.0.0                   | done    |
| M7 — Template editor       | Visual layer editing stored as per-class overrides                     | planned |
| M8 — Shaping and own fonts | Optional HarfBuzz path, font upload with in-browser subsetting         | planned |
| M9 — Server batches        | `POST /v1/renders`, render jobs on the same queue and webhooks         | planned |

Issues for each milestone are in [`tools/gh-bootstrap.json`](../tools/gh-bootstrap.json).
