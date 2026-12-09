# Contributing

Thanks for looking. Small, focused pull requests are the easiest to review.

## Setup

```bash
npm ci
npx playwright install chromium   # golden + e2e tests
npm run dev                        # studio on http://localhost:5173
```

ffmpeg is only needed for the server video test.

## Before you open a PR

```bash
npm run verify
```

runs types, lint, formatting, unit tests with coverage, the build, golden images, Playwright e2e and the
private-data check. CI runs the same steps on Node 22 and 24.

## Changing how things render

Rendering is covered by golden images. If a change is intended, regenerate and look at every diff before
committing:

```bash
UPDATE_GOLDEN=1 npm run test:golden
```

Diff images of failing cases are written to `packages/render/test/out/`.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/): `feat(render): …`, `fix(studio): …`,
`test(pipeline): …`, `docs: …`. One logical change per commit.

## Keys

Never commit keys or paste them into issues. Tests use the Mock provider; nothing in CI makes paid calls.
