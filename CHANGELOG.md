# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-09

### Added

- README with hero clip and screenshots, social preview image, GitHub Pages demo.
- `npm run verify` runs every gate, and a fresh clone passes it with `npm ci && npm run verify`.

### Changed

- All workspace packages are versioned 1.0.0 and depend on each other at that version.

## [0.7.0] - 2026-12-09

### Added

- Hero clip and screenshots in `docs/media`, rendered from the built demo.
- Browser QA at 360, 390, 768, 1024, 1440 and 1920 px in dark and light.

## [0.6.0] - 2026-12-09

### Added

- Architecture overview with diagrams and ADRs 0001–0007.
- CI on Node 22 and 24 (types, lint, format, coverage, goldens, e2e, Docker build), GitHub Pages with separate
  build and deploy jobs, tag-driven releases with notes from this file.
- Issue and pull request templates, CODEOWNERS, Dependabot, milestones and a GitHub bootstrap file.
- Ledger test with several workers sharing one database.

## [0.5.0] - 2026-12-09

### Added

- Studio: brand kit (presets, logo upload, palette, fonts, JSON import/export), template gallery, field editor,
  live preview with safe-area overlay, page strip, every size at once.
- Batch from CSV to a ZIP with a per-row report (missing fields, ignored columns, empty rows).
- Exports: PNG, JPEG, WebP, multi-page PDF, every-size ZIP, WebM clip.
- AI tools in Mock mode (cut-out, upscale, new backdrop) and with the user's own fal.ai key.
- Undo/redo with grouped typing, keyboard shortcuts, dark and light themes, phone layout.
- Playwright e2e suite including a pixel comparison between the studio and the server renderer.

### Fixed

- Scaled previews draw unhinted text so letter spacing stays even in thumbnails.

## [0.4.0] - 2026-12-09

### Added

- HTTP API: `POST /v1/jobs` with `Idempotency-Key`, job status and listing, usage, assets, bearer tokens, CORS.
- Dockerfile and docker-compose with optional MinIO storage.

## [0.3.0] - 2026-12-09

### Added

- Pipeline: fal, Replicate and Mock providers; retry with full-jitter backoff; provider fallback.
- SQLite job queue with leases and idempotency keys; per-user daily cost ledger with reserve/settle/release.
- HMAC-signed webhooks with retries; local and S3 (SigV4) storage; the job worker.

## [0.2.0] - 2026-12-09

### Added

- Server renderer on headless Chromium with the same bundle as the browser; CLI.
- PDF and MP4/WebM export; golden-image tests with pixel-diff tolerance.
- Contrast guard for text over shapes.

### Fixed

- Text shrinks instead of breaking a word across lines.

## [0.1.0] - 2026-12-09

### Added

- Template, format and brand kit types with a validator that reports JSON paths.
- 13 output formats with platform safe areas; 3 demo brands and 8 templates.
- Bundled OFL font subsets, TrueType metrics reader, text fitting, deterministic scene builder, canvas painter.
- ZIP and PDF writers; RFC 4180 CSV parser.

[Unreleased]: https://github.com/stanisic-dev/creative-forge/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.7.0...v1.0.0
[0.7.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/stanisic-dev/creative-forge/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/stanisic-dev/creative-forge/releases/tag/v0.1.0
