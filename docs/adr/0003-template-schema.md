# 0003 — Template schema: one template, every size

**Status:** accepted

## Context

A campaign needs the same message as an Instagram post, a story, a LinkedIn image, six IAB banners and an
Open Graph image. One layout per size does not scale: thirteen formats times N templates.

## Decision

A template is JSON (`schemaVersion: 1`) with:

- `fields` — typed inputs (`text`, `longtext`, `image`) with defaults and length limits. Layers bind them with
  `{{key}}`; CSV columns map to the same keys.
- `pages` — one or more pages (carousels), each with a background and ordered layers: `shape`, `text`,
  `image`, `logo`.
- **Boxes as fractions** of the format's safe area (or of the canvas with `frame: "canvas"` for full-bleed
  shapes). Text sizes are in 1/100 of the canvas short side, with a `{max, min}` range for auto-fit.
- **Layout classes** instead of sizes: `strip` (≥ 3:1), `wide`, `square`, `tall`, `tower` (≤ 0.4). A page can
  override any layer property per class, so a 728×90 leaderboard puts the headline beside the image instead of
  above it.
- Optional `anim` per layer (`fade`, `slide-up`, `slide-left`, `scale` with delay, duration, easing) and a
  `duration` on the template for video export.

`validateTemplate` returns every problem with a JSON path; `template.schema.json` gives editors completion.

## Consequences

- The eight sample templates cover 13 formats with 8 JSON files.
- Absolute pixel control for one specific size is only possible through an override for its class. That is
  intentional: per-size hand tweaks are what make template libraries rot.
