# 0006 — Why not Fabric.js or Konva

**Status:** accepted

## Context

Fabric.js and Konva are the usual answer for a canvas editor: object model, selection handles, serialization,
and a node build for servers.

## Decision

Neither. The renderer is about 1,500 lines of our own TypeScript, exporters included.

- **Determinism.** Both libraries measure text with the canvas they run on. On the server that is node-canvas
  (Cairo + Pango), in the browser it is Skia; line breaks and widths differ. ADR 0001 needs layout that does not
  depend on the drawing backend.
- **Templates, not objects.** Our unit is a data-bound template that adapts to 13 sizes by layout class. An
  object-model editor stores absolute positions per object; we would fight it to express "this text sits in 60 %
  of the safe area and shrinks to fit".
- **Weight.** The studio bundle is ~90 kB of JavaScript including the renderer; the server needs no native
  modules.

## Consequences

- No free-form drag-and-drop editing of layers in the studio. Editing is through fields, brand kit and format.
  Freeform editing is on the roadmap as an override layer, not as a different model.
- We maintain our own text fitting and painting, and test it with goldens.
