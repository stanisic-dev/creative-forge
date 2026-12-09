## What and why

<!-- One or two sentences. Link the issue: Closes #123 -->

## How it was checked

- [ ] `npm run verify` passes locally
- [ ] Tests added or updated for the change
- [ ] Rendering change? Goldens regenerated with `UPDATE_GOLDEN=1` and the diffs looked at, ADR 0001 still holds
- [ ] Template schema change? `schemaVersion`, `template.schema.json` and validator updated
- [ ] Pipeline change? Retry, fallback and cost-cap tests still cover it
- [ ] UI change? Checked at 390, 768 and 1440 px in dark and light
