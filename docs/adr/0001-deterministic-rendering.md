# 0001 — Deterministic rendering: one layout, one engine

**Status:** accepted

## Context

A creative made in the studio and the same creative rendered by the server for a batch must look the same.
"Close" is not enough: a headline that fits on two lines in the browser and wraps to three on the server is a
broken ad. The usual causes are font fallback, kerning and ligature differences, sub-pixel rounding in layout,
and two different rendering stacks (DOM in the browser, a node canvas library on the server).

## Decision

- **Layout is pure TypeScript.** `buildScene` produces a flat display list with every glyph run positioned.
  It never asks the browser to measure anything.
- **Metrics come from the font files themselves.** A ~120-line TTF reader (`head`, `hhea`, `hmtx`, `cmap` 4/12)
  gives advances. The same bytes are registered with `FontFace` for drawing, so measuring and drawing cannot
  disagree.
- **No shaping.** The bundled fonts are Latin subsets with GSUB and GPOS removed; the canvas draws with
  `fontKerning = 'none'`. What the layout adds up is what is drawn.
- **Quantised numbers.** Font sizes are searched on a 0.25 px grid; scene coordinates are rounded to 3 decimals.
- **One painting engine.** The server does not use a node canvas library. It loads the same esbuild bundle into
  headless Chromium and calls the same `paintScene`. The studio and the server are the same code in the same
  engine.

## Consequences

- An e2e test exports a PNG from the studio and renders the same input on the server: the images match pixel for
  pixel (tolerance 0.05 % for anti-aliasing between Chromium builds).
- Golden images in `packages/render/test/golden` guard against regressions with a 0.2 % pixel tolerance.
- No complex scripts (Arabic, Devanagari) and no kerning. That is the price; it is listed under Limits.
- Server rendering needs Chromium. For a batch service that is acceptable; the Docker image for rendering can
  start from the Playwright base image.
