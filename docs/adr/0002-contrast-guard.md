# 0002 — Contrast guard instead of trusting the template

**Status:** accepted

## Context

Templates refer to palette slots (`brand.text`, `brand.primary`), not hex values. A template designed with a
light brand puts dark text on a light panel. Switch to a dark brand kit and the same text can land dark on dark.
The user did nothing wrong, and a batch of 200 banners will not be checked by eye.

## Decision

While building a scene, a `Backdrop` records every shape drawn at ≥ 60 % opacity. For each text layer and the
name-only logo it samples the colours under the text box and computes the WCAG contrast ratio against the worst
one. Below **4.5** for body text or **2.5** for large text, the colour is replaced by the palette colour with the
best worst-case contrast, and the layer is flagged `contrastAdjusted`. The studio shows a "contrast fixed" chip.

## Consequences

- Brand kits can be swapped freely and creatives stay readable.
- The large-text threshold (2.5) is deliberately lower than WCAG AA (3.0): accent-coloured headlines are a
  design choice and 2.5 only steps in when text is genuinely hard to read. This is a rescue, not a certification.
- Images are not sampled (we do not decode pixels during layout); text over photos needs a scrim shape in the
  template. The sample templates do that.
