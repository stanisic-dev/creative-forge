# Bundled fonts

Latin subsets of Noto Sans (Regular, Bold), Noto Serif (Bold) and Quicksand (Bold), licensed under the
SIL Open Font License 1.1 (`OFL.txt`). They were subset with `pyftsubset` and their OpenType layout
features removed, so there is no kerning or ligature substitution: a canvas draws each glyph at its `hmtx`
advance, which is exactly what `src/ttf.ts` measures. See `docs/adr/0001-deterministic-rendering.md`.

Copyright: Noto fonts © Google LLC; Quicksand © 2011 The Quicksand Project Authors.
