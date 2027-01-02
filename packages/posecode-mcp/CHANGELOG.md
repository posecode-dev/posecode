# posecode-mcp

## 0.10.0

### Minor Changes

- 1282f67: Add `prop bench`, a flat bench for a figure that lies on its back. `ground-lock: back` rests the back on the bench when the document declares one, and on the floor when it does not. Use `reach: feet floor` to put the feet down. Adds `bodySupport` and `keepFeetAboveFloor`, and `backRest` in the prop scene.
- ad5e75b: Add a loaded ankle limit and toe contact. A foot under `ground-lock` can now dorsiflex to 35°, and a free foot keeps the 15° limit, so deep squats and pliés keep their heels down. `ground-lock: toes` (or `toe_left`, `toe_right`) plants a foot with the heel up on purpose. Documents with planted feet can look different: heels that the old limit lifted now stay on the floor.

### Patch Changes

- Updated dependencies [1282f67]
- Updated dependencies [ad5e75b]
  - posecode-parser@0.10.0
  - posecode-share@0.10.0

## 0.9.1

### Patch Changes

- 989c0a9: Update runtime dependencies: `three` 0.188 (render), `zod` 4.6.7 (parser and MCP), and the MCP SDK 1.32.3.
- Updated dependencies [989c0a9]
  - posecode-parser@0.9.1
  - posecode-share@0.9.1

## 0.9.0

### Minor Changes

- 501e391: Add shoulder-blade movement. `scapulae`, `scapula_left`, and `scapula_right` accept `protract`, `retract`, `elevate`, and `depress`, with their own range-of-motion limits. A blade carries the shoulder joint without swinging the arm. The optional header line `rhythm scapulohumeral` makes the blades follow the arms as they rise. Existing documents render the same shoulders, BVH, glTF, and UniMate exports include the two new bones, and custom characters without Mixamo clavicle bones still load.

### Patch Changes

- Updated dependencies [501e391]
  - posecode-parser@0.9.0
  - posecode-share@0.9.0

## 0.8.0

### Patch Changes

- posecode-parser@0.8.0
  - posecode-share@0.8.0

## 0.7.0

### Patch Changes

- c4daeb2: - `posecode-share`: add `buildPlainHash` and read readable `#code=<percent-encoded source>` links, which a language model can write without a base64 tool.
  - `posecode-embed`: add `renderPosecodeBlocks()` and the `data-blocks` script attribute, which turn fenced `posecode` code blocks into live players.
  - `posecode-embed`: load the default figure from `www.posecode.org`. The old address redirected without a CORS header, so other sites always got the fallback mannequin.
  - All packages: link npm pages to posecode.org and add search keywords.
- Updated dependencies [c4daeb2]
  - posecode-share@0.7.0
  - posecode-parser@0.7.0

## 0.6.0

### Patch Changes

- posecode-parser@0.6.0
  - posecode-share@0.6.0

## 0.5.0

### Patch Changes

- Updated dependencies [591dfec]
  - posecode-parser@0.5.0
  - posecode-share@0.5.0

## 0.4.3

### Patch Changes

- 52c2000: Bump `@modelcontextprotocol/sdk` to ^1.30.0.
- posecode-parser@0.4.3
  - posecode-share@0.4.3

## 0.4.2

### Patch Changes

- posecode-parser@0.4.2
- posecode-share@0.4.2

## 0.4.1

### Patch Changes

- 8ae27ad: Bump zod to ^4.4.3. Update the language-server tooling (vscode-languageserver / vscode-languageclient) to ^10.1.0 and adjust the LSP entrypoint import to the package's v10 subpath export.
- Updated dependencies [8ae27ad]
  - posecode-parser@0.4.1
  - posecode-share@0.4.1

## 0.4.0

### Patch Changes

- 645f0aa: Add scoped, ROM-checked custom start-pose overrides with deterministic loop resets, Posecode language/IR v0.3 metadata, and updated authoring guidance.

  Expose solved-frame grounding and residual self-collision diagnostics, plus a metric floor guide with facing, authored travel, and loop-reset paths.

  Keep the renderer peer range compatible with the parser's new start-pose IR.

  Keep the MCP initialization identity synchronized with its published package version.

- Updated dependencies [645f0aa]
  - posecode-parser@0.4.0
  - posecode-share@0.4.0

## 0.3.0

### Minor Changes

- 797b1a8: Establish the Posecode 0.3 open-standard and product-layer license boundary. The specification, parser, and share codec remain Apache-2.0. The renderer, embed, and MCP product surfaces move to AGPL-3.0-only with a separately negotiated commercial option. Earlier MIT and Apache-2.0 releases keep their existing rights.

### Patch Changes

- 1bd0c1f: Add a ballet first-position start pose, keep superhero landing contacts stable
  with an inward planted fist, and prevent visible foot friction in demi-plié.
- cdcd978: Strengthen Posecode motion authoring and playback with strict contact validation,
  grounded multi-contact solving, continuous sparse transitions, explicit forearm
  roll guidance, natural relaxed hands, a mobile-safe phase rail, and more lifelike
  canonical movements.
- Updated dependencies [1bd0c1f]
- Updated dependencies [cdcd978]
- Updated dependencies [797b1a8]
  - posecode-parser@0.3.0
  - posecode-share@0.3.0

## 0.2.2

### Patch Changes

- Switch package licensing from MIT to Apache-2.0 and include the full license in published packages.
- Updated dependencies
  - posecode-parser@0.2.2
  - posecode-share@0.2.2

## 0.2.1

### Patch Changes

- 60403fd: Ship the current authoring guide with the MCP npm package and prepare all public packages for automated releases.
  - posecode-parser@0.2.1
  - posecode-share@0.2.1
