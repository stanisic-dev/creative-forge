# Architecture

creative-forge is four packages and two apps in one npm workspace. The rule that shapes everything:
**layout is pure TypeScript, painting is one small function, and both run in exactly one engine (Chromium)**,
whether the user is in the studio or a server is rendering a batch.

```mermaid
flowchart LR
  subgraph schema["packages/schema"]
    T[Template JSON<br/>fields · pages · layers · overrides]
    B[BrandKit<br/>palette · fonts · logo]
    F[Formats<br/>13 sizes + safe areas]
    CSV[CSV parser]
  end

  subgraph render["packages/render"]
    TTF[TTF metrics reader] --> FIT[text fitting<br/>0.25 px grid]
    L[buildScene<br/>pure, no DOM] --> SC[(Scene<br/>display list)]
    FIT --> L
    CG[contrast guard] --> L
    SC --> P[paintScene<br/>Canvas 2D]
    X[ZIP · PDF · ffmpeg args]
  end

  subgraph pipeline["packages/pipeline"]
    Q[(SQLite job queue<br/>leases · idempotency)]
    LED[(cost ledger<br/>reserve → settle)]
    R[router<br/>retry + fallback]
    PR[fal · Replicate · Mock]
    ST[local FS · S3 SigV4]
    WH[signed webhooks]
    Q --> R --> PR
    R --> ST
    R --> WH
    LED --- R
  end

  T & B & F --> L
  CSV --> STU

  STU[apps/studio<br/>Vite, canvas in the page] --> P
  SRV[render/node<br/>headless Chromium + same bundle] --> P
  API[apps/api<br/>node:http] --> Q
  STU -. "mock ops run in the tab" .-> PR
```

## Packages

| Package             | What it owns                                                                                                                                                                                                                                                                                                                 |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/schema`   | Types for templates and brand kits, the 13 output formats with platform safe areas, `{{field}}` binding, a validator with JSON paths, an RFC 4180 CSV parser, sample brands and templates. No dependencies.                                                                                                                  |
| `packages/render`   | Reads TTF metrics, fits text, lays a template out into a `Scene` (a flat display list), paints it with Canvas 2D. Writers for ZIP (stored), PDF (one JPEG per page) and the ffmpeg command for MP4/WebM. `render/browser` adds font loading and an image store; `render/node` drives headless Chromium with the same bundle. |
| `packages/pipeline` | AI media jobs: provider interface, fal / Replicate / Mock adapters, retry with jittered backoff, provider fallback, a per-user per-day cost ledger, a SQLite job queue with leases and idempotency keys, HMAC-signed webhooks, local and S3 storage.                                                                         |
| `apps/api`          | A thin `node:http` server over the pipeline: bearer tokens, `Idempotency-Key`, usage, assets. Runs the worker in-process.                                                                                                                                                                                                    |
| `apps/studio`       | The editor. Plain TypeScript and DOM, no framework. State is an immutable value with an undo history; every change re-renders the preview, the page strip and every size.                                                                                                                                                    |

## A render, end to end

1. `buildScene({ template, brand, data, format, page, time })` resolves the page for the format's layout
   class (strip, wide, square, tall, tower), applies per-class overrides, binds fields, places boxes inside the
   safe area, and fits every text layer by binary search on a 0.25 px grid using the bundled font metrics.
2. Coordinates in the scene are rounded to three decimals, so the same input gives the same scene bytes on any
   machine.
3. A contrast guard samples the shapes under each text layer and swaps an unreadable colour for the most
   readable palette colour, marking the layer `contrastAdjusted` so the UI can say so.
4. `paintScene` draws the display list: rectangles, ellipses, text, images. With `fontKerning = 'none'` and
   fonts stripped of GSUB/GPOS, the browser draws exactly the advances the layout measured.
5. Exports wrap the canvas bytes: PNG/JPEG/WebP directly, PDF via a tiny writer, ZIP via a stored-only writer,
   video by piping frames to ffmpeg on the server or MediaRecorder in the browser.

## A job, end to end

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant Q as Queue (SQLite)
  participant W as Worker
  participant L as Ledger
  participant P as Providers
  participant S as Storage
  C->>A: POST /v1/jobs + Idempotency-Key
  A->>Q: insert or return existing (same key + same body)
  A-->>C: 202 { id, status: queued }
  W->>Q: claim (lease)
  W->>L: reserve worst-case estimate (cap check, BEGIN IMMEDIATE)
  W->>P: fal → retry → Replicate → retry → Mock
  P-->>W: bytes + real cost
  W->>S: put jobs/<id>.png
  W->>L: settle real cost
  W->>Q: complete
  W-->>C: webhook job.succeeded (HMAC signed)
```

## Decisions

See [docs/adr](adr/): deterministic rendering (0001), contrast guard (0002), template schema (0003), provider
fallback (0004), cost caps (0005), why not Fabric.js or Konva (0006), keys and BYOK (0007).
