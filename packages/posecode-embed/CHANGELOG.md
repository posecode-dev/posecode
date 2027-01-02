# posecode-embed

## 0.10.0

### Patch Changes

- Updated dependencies [1282f67]
- Updated dependencies [ad5e75b]
- Updated dependencies [ad5e75b]
  - posecode-parser@0.10.0
  - posecode-render@0.10.0
  - posecode-share@0.10.0

## 0.9.1

### Patch Changes

- Updated dependencies [989c0a9]
  - posecode-parser@0.9.1
  - posecode-render@0.9.1
  - posecode-share@0.9.1

## 0.9.0

### Patch Changes

- Updated dependencies [501e391]
- Updated dependencies [501e391]
  - posecode-render@0.9.0
  - posecode-parser@0.9.0
  - posecode-share@0.9.0

## 0.8.0

### Minor Changes

- 814b148: - Add `posecode-embed/docusaurus`, a plugin that renders fenced `posecode` blocks as live players.
  - Add `posecode-embed/vitepress`, a theme helper that does the same.
  - `renderPosecodeBlocks()` accepts `{ keepSource: true }`, which hides the code block instead of removing it, for pages that React or Vue owns.
  - Read code blocks that separate lines with `<br>`, and replace the whole block including its copy button.

### Patch Changes

- posecode-parser@0.8.0
  - posecode-render@0.8.0
  - posecode-share@0.8.0

## 0.7.0

### Minor Changes

- c4daeb2: - `posecode-share`: add `buildPlainHash` and read readable `#code=<percent-encoded source>` links, which a language model can write without a base64 tool.
  - `posecode-embed`: add `renderPosecodeBlocks()` and the `data-blocks` script attribute, which turn fenced `posecode` code blocks into live players.
  - `posecode-embed`: load the default figure from `www.posecode.org`. The old address redirected without a CORS header, so other sites always got the fallback mannequin.
  - All packages: link npm pages to posecode.org and add search keywords.

### Patch Changes

- Updated dependencies [c4daeb2]
  - posecode-share@0.7.0
  - posecode-parser@0.7.0
  - posecode-render@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [9283e1b]
  - posecode-render@0.6.0
  - posecode-parser@0.6.0
  - posecode-share@0.6.0

## 0.5.0

### Minor Changes

- 591dfec: Add an optional avatar selector separate from humanoid rig topology, safely hot-swap document-selected characters with procedural fallback, and add hosted avatar defaults.

  Keep the renderer peer range compatible with the parser's additive language/IR update.

### Patch Changes

- Updated dependencies [591dfec]
  - posecode-parser@0.5.0
  - posecode-render@0.5.0
  - posecode-share@0.5.0

## 0.4.3

### Patch Changes

- Updated dependencies [c955377]
  - posecode-render@0.4.3
  - posecode-parser@0.4.3
  - posecode-share@0.4.3

## 0.4.2

### Patch Changes

- Updated dependencies [094d453]
- Updated dependencies [94399be]
  - posecode-render@0.4.2
  - posecode-parser@0.4.2
  - posecode-share@0.4.2

## 0.4.1

### Patch Changes

- Updated dependencies [8ae27ad]
  - posecode-parser@0.4.1
  - posecode-render@0.4.1
  - posecode-share@0.4.1

## 0.4.0

### Minor Changes

- 645f0aa: Add scoped, ROM-checked custom start-pose overrides with deterministic loop resets, Posecode language/IR v0.3 metadata, and updated authoring guidance.

  Expose solved-frame grounding and residual self-collision diagnostics, plus a metric floor guide with facing, authored travel, and loop-reset paths.

  Keep the renderer peer range compatible with the parser's new start-pose IR.

  Keep the MCP initialization identity synchronized with its published package version.

### Patch Changes

- Updated dependencies [645f0aa]
  - posecode-parser@0.4.0
  - posecode-render@0.4.0
  - posecode-share@0.4.0

## 0.3.0

### Minor Changes

- 797b1a8: Establish the Posecode 0.3 open-standard and product-layer license boundary. The specification, parser, and share codec remain Apache-2.0. The renderer, embed, and MCP product surfaces move to AGPL-3.0-only with a separately negotiated commercial option. Earlier MIT and Apache-2.0 releases keep their existing rights.

### Patch Changes

- Updated dependencies [1bd0c1f]
- Updated dependencies [cdcd978]
- Updated dependencies [797b1a8]
  - posecode-parser@0.3.0
  - posecode-render@0.3.0
  - posecode-share@0.3.0

## 0.2.2

### Patch Changes

- Switch package licensing from MIT to Apache-2.0 and include the full license in published packages.
- Updated dependencies
  - posecode-parser@0.2.2
  - posecode-render@0.2.2
  - posecode-share@0.2.2

## 0.2.1

### Patch Changes

- posecode-parser@0.2.1
- posecode-render@0.2.1
- posecode-share@0.2.1
