# Roadmap

## Shipped in 1.0

- Brand kit, 8 data-driven templates, 13 formats with safe areas, live preview at every size.
- Batch from CSV to a ZIP, PNG/JPEG/WebP/PDF/WebM in the browser, MP4/WebM on the server.
- Identical output in the browser and on the server (ADR 0001), golden-image tests.
- AI pipeline: fal, Replicate, Mock; retry, fallback, cost caps, idempotency, webhooks, local or S3 storage.

## Next

- **Template editor.** Edit layers visually as per-class overrides, with the JSON kept as the source of truth.
- **More scripts.** Optional HarfBuzz (WASM) shaping for kerning and non-Latin scripts, behind a flag that keeps
  the current deterministic path as default.
- **Brand fonts.** Upload a font; subset it and strip layout tables in the browser so it stays deterministic.
- **Render worker in the API.** `POST /v1/renders` for server-side batches with the same queue and webhooks.
- **Image-aware contrast.** Sample decoded image pixels under text, not only shapes.
- **Animated GIF export** for banner networks that still require it.
