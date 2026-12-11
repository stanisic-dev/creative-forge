# creative-forge

[![CI](https://github.com/stanisic-dev/creative-forge/actions/workflows/ci.yml/badge.svg)](https://github.com/stanisic-dev/creative-forge/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Node](https://img.shields.io/badge/node-22%20%7C%2024-339933)
![Canvas](https://img.shields.io/badge/render-Canvas%202D-ff7a45)
![Playwright](https://img.shields.io/badge/e2e-Playwright-2ead33)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

Set up a brand kit once, pick a template, and get the same message as an Instagram carousel, a story, a LinkedIn
PDF, six IAB banners, a YouTube thumbnail and an Open Graph image. Feed it a CSV and it makes one creative per
row and hands you a ZIP. The renderer is deterministic: a PNG exported in the browser and the same creative
rendered on a server are identical pixel for pixel. Behind it sits a small AI media pipeline (background removal,
backdrop generation, upscaling) with provider fallback, retries, idempotency keys and a hard daily spend cap.

**Live demo:** https://stanisic-dev.github.io/creative-forge/ — runs fully in your browser with a fictional tea
brand and eight templates. AI tools work in Mock mode, or with your own fal.ai key.

![creative-forge: brand kit, template, every size, 10 creatives from CSV, ZIP](docs/media/hero.gif)

<sub>[Full-resolution MP4](docs/media/hero.mp4) · brand kit → template → every size live → 10 creatives from a
CSV → one ZIP.</sub>

## Background

At Vendreel, the AI video and content studio I co-founded with [Stefan Ristić](https://github.com/esardev), a large part of the daily work is not the hero video but everything
around it: the carousel for the launch, the story, the banner set, the thumbnail, the link preview, in three
languages and for several products. Doing that by hand in a design tool means the same edit thirty times, and
the copies drift apart. What we needed was "brand kit + template + data in, every size out", with output that
looks the same no matter which machine renders it, and AI image steps that fail over instead of failing.

This repository is that idea rebuilt from scratch as an open, tested project. No code, prompts or assets from
the studio itself are in here; the sample brand, templates and artwork were made for this repo.

## What it does

- **Brand kit.** Logo upload, seven palette slots, heading and body fonts, three presets, JSON import/export.
- **Data-driven templates.** JSON with typed fields, pages and layers (shape, text, image, logo). One template
  covers every size it lists through layout classes (strip, wide, square, tall, tower) with per-class overrides.
- **13 formats with safe areas:** Instagram carousel 1080×1350, post, story (with the header and reply bar kept
  clear), LinkedIn carousel as PDF, LinkedIn post, six IAB banners, YouTube thumbnail, Open Graph image.
- **Smart text fitting.** Auto-fit between a min and max size on a 0.25 px grid, word-aware wrapping, an ellipsis
  only as the last resort, and a "text shortened" warning when that happens.
- **Contrast guard.** Text that would be unreadable on what is underneath switches to the most readable palette
  colour, and the studio says so.
- **Live preview at every size,** page strip for carousels, safe-area overlay, entrance animations for banners.
- **Batch mode.** CSV → N creatives × chosen sizes → ZIP, with a report of missing fields and ignored columns.
- **Exports:** PNG, JPEG, WebP, multi-page PDF, every-size ZIP, WebM in the browser; MP4/WebM on the server.
- **AI tools:** remove background, upscale 2×, new backdrop. Mock mode runs real pixel operations in the tab;
  fal.ai with your own key goes straight from the browser to fal.
- **Undo/redo** with grouped typing, keyboard shortcuts (`?`), dark and light themes, phone layout.
- **API and worker** for the AI pipeline: fal → Replicate → Mock fallback, retry with jittered backoff,
  per-user daily cost cap, idempotency keys, HMAC-signed webhooks, local or S3 storage.

| Workspace (dark)                                  | Workspace (light)                                   |
| ------------------------------------------------- | --------------------------------------------------- |
| ![workspace, dark](docs/media/workspace-dark.png) | ![workspace, light](docs/media/workspace-light.png) |

| Batch from CSV                          | AI tools (Mock)                      |
| --------------------------------------- | ------------------------------------ |
| ![batch from CSV](docs/media/batch.png) | ![AI tools](docs/media/ai-tools.png) |

| Every size (banner set)                        | Export                           | Phone                          |
| ---------------------------------------------- | -------------------------------- | ------------------------------ |
| ![every size](docs/media/every-size-light.png) | ![export](docs/media/export.png) | ![phone](docs/media/phone.png) |

## Quick start

```bash
npm ci
npm run dev        # studio on http://localhost:5173
npm run verify     # types, lint, format, unit + coverage, build, goldens, Playwright e2e, privacy scan
```

Golden and e2e tests need a browser once: `npx playwright install chromium`.

Render on the command line with the same engine:

```bash
npx tsx packages/render/src/node/cli.ts --template promo-banner --brand halden \
  --format iab-300x250,iab-728x90 --asset asset:product-cutout=apps/studio/public/samples/product-cutout.png --out out/
```

Run the AI API (mock provider, local storage, $1/day cap):

```bash
docker compose up
curl -s localhost:8787/v1/jobs -H 'authorization: Bearer dev-token' -H 'idempotency-key: demo-1' \
  -H 'content-type: application/json' \
  -d '{"operation":"generate-background","prompt":"warm linen, soft light","width":512,"height":512}'
```

`docker compose --profile s3 up` stores results in MinIO instead.

## How it works

```mermaid
flowchart LR
  T[Template JSON] & B[Brand kit] & D[CSV row] --> L[buildScene<br/>pure TypeScript]
  M[TTF metrics] --> L
  L --> S[(Scene<br/>display list)]
  S --> PB[paintScene in the studio]
  S --> PS[paintScene in headless Chromium]
  PB --> E1[PNG · JPEG · WebP · PDF · ZIP · WebM]
  PS --> E2[PNG · PDF · MP4 / WebM via ffmpeg]
```

Layout never asks the browser to measure text. The bundled fonts are Latin subsets with their shaping tables
removed; a small TrueType reader gives the advances, the same bytes are registered as a `FontFace`, and the
canvas draws with kerning off. The server does not use a node canvas library: it runs the same bundle in
headless Chromium. That is why the browser and the server agree, and an e2e test checks it on every run.

```mermaid
flowchart LR
  C[client] -- POST /v1/jobs + Idempotency-Key --> A[API]
  A --> Q[(SQLite queue)]
  W[worker] --> Q
  W -- reserve worst case --> L[(cost ledger)]
  W --> R{router}
  R -- retry / fallback --> F[fal] & RP[Replicate] & MK[Mock]
  W --> S[(local FS / S3)]
  W -- signed webhook --> C
```

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the ADRs: [deterministic rendering](docs/adr/0001-deterministic-rendering.md),
[contrast guard](docs/adr/0002-contrast-guard.md), [template schema](docs/adr/0003-template-schema.md),
[provider fallback](docs/adr/0004-provider-fallback.md), [cost caps](docs/adr/0005-cost-caps.md),
[why not Fabric.js or Konva](docs/adr/0006-why-not-fabric-or-konva.md), [keys](docs/adr/0007-keys-and-byok.md).

### Packages

| Path                                     | What it is                                                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`packages/schema`](packages/schema)     | Template and brand kit types, 13 formats, binding, validator with JSON paths, CSV parser, samples        |
| [`packages/render`](packages/render)     | TTF metrics, text fitting, scene builder, contrast guard, painter, ZIP/PDF writers, server renderer, CLI |
| [`packages/pipeline`](packages/pipeline) | Providers (fal, Replicate, Mock), router, queue, cost ledger, webhooks, storage, worker                  |
| [`apps/api`](apps/api)                   | `node:http` API over the pipeline: bearer tokens, idempotency, usage, assets                             |
| [`apps/studio`](apps/studio)             | The editor: Vite + TypeScript, no framework                                                              |

## Tests

- **Unit and integration (Vitest, 187 tests, ~98 % line coverage):** TTF parsing, wrapping and fitting,
  layout per class, contrast decisions, ZIP/PDF bytes, CSV edge cases, template validation; providers against
  scripted HTTP, retry and fallback order, cost cap under several connections to one database, idempotency
  conflicts, lease expiry, webhook signatures, the S3 signature against the AWS example; the API over real HTTP;
  the studio's history, batch planner and shortcuts.
- **Golden images (14):** ten creatives across brands and formats compared with stored PNGs (0.2 % tolerance),
  byte-stable re-renders, JPEG/WebP, a four-page PDF and an MP4.
- **End to end (Playwright, 23):** studio flows, exports (PDF pages, ZIP contents, batch of 10), mock AI, the
  key dialog, six widths in dark and light, and a pixel comparison between the studio export and the server
  renderer. Any console error, failed request or native dialog fails the test.
- CI runs everything on Node 22 and 24. No test makes a paid call.

## Limits

- Latin text only, no kerning or ligatures. That is the price of identical output everywhere (ADR 0001).
- Four bundled fonts; brand font upload is on the roadmap.
- Layers are edited through fields, not dragged on the canvas. Templates are JSON.
- The contrast guard looks at shapes, not photo pixels; text over photos needs a scrim in the template.
- Browser WebM is recorded in real time; frame-exact video comes from the server renderer.
- fal.ai and Replicate prices in the adapters are list-price estimates used for the cap; check them for your
  account.

## Credits

Built by **Stanišić** — founder & lead engineer (Vendreel). Co-authored with **[Stefan Ristić](https://github.com/esardev)**, co-founder of Vendreel. Forks and contributions welcome.

## License

MIT © Stanišić (stanisic-dev) · stanisic.dev@gmail.com
