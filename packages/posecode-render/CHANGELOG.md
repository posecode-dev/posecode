# posecode-render

## 0.10.0

### Minor Changes

- 1282f67: Add `prop bench`, a flat bench for a figure that lies on its back. `ground-lock: back` rests the back on the bench when the document declares one, and on the floor when it does not. Use `reach: feet floor` to put the feet down. Adds `bodySupport` and `keepFeetAboveFloor`, and `backRest` in the prop scene.
- ad5e75b: A foot that lands beside a held foot now keeps its new place. Before, `ground-lock` pulled it back to where the clip started, so the body jumped by half a step in a lunge. Adds `solvePlants`, and `landing` in the timeline sample.
- ad5e75b: Add a loaded ankle limit and toe contact. A foot under `ground-lock` can now dorsiflex to 35°, and a free foot keeps the 15° limit, so deep squats and pliés keep their heels down. `ground-lock: toes` (or `toe_left`, `toe_right`) plants a foot with the heel up on purpose. Documents with planted feet can look different: heels that the old limit lifted now stay on the floor.

## 0.9.1

### Patch Changes

- 989c0a9: Update runtime dependencies: `three` 0.188 (render), `zod` 4.6.7 (parser and MCP), and the MCP SDK 1.32.3.

## 0.9.0

### Minor Changes

- 501e391: Improve hand placement. A gripping hand now closes around the bar instead of putting the wrist on it, and a character bends each finger joint until it touches the bar, with the thumb around the other side. `pronate` gives an overhand grip on an overhead bar, and `supinate` gives an underhand one. Dip palms press down on the rails. Floor palms lie flat with the fingers ahead, and arms no longer flip between frames. Characters keep untwisted forearms and wrists, and idle fingers rest in a natural curl. The dip rails are 8 cm further apart. A pose no longer depends on the frames played before it. New exports: `solveGrips` and `gripContactPoint`.

  Hands now take hold over time. A figure rises to a bar and comes off it across the phase instead of jumping, and the fingers close after the palm arrives. A hand that reaches for its own ankle, knee, wrist or elbow holds that limb: the palm lies on the skin and the fingers go round. A closed hand makes a real fist on characters, with the fingertips in the palm and the thumb across the fingers. Forearms in a forearm plank rest flat on the floor. A hand that holds a leg no longer counts as a self-collision. `character.sync` now takes the hands' holds as its second argument (use `handHolds`). New exports: `handHolds`, `legHoldingHands`, `reachContactPoint`, `reachLandmarkPoint`, and the types `HandHold` and `HeldGrip`. `measureSelfCollisions` and `measureConstraintDiagnostics` accept the hands that hold a leg.

- 501e391: Add shoulder-blade movement. `scapulae`, `scapula_left`, and `scapula_right` accept `protract`, `retract`, `elevate`, and `depress`, with their own range-of-motion limits. A blade carries the shoulder joint without swinging the arm. The optional header line `rhythm scapulohumeral` makes the blades follow the arms as they rise. Existing documents render the same shoulders, BVH, glTF, and UniMate exports include the two new bones, and custom characters without Mixamo clavicle bones still load.

## 0.8.0

## 0.7.0

### Patch Changes

- c4daeb2: - `posecode-share`: add `buildPlainHash` and read readable `#code=<percent-encoded source>` links, which a language model can write without a base64 tool.
  - `posecode-embed`: add `renderPosecodeBlocks()` and the `data-blocks` script attribute, which turn fenced `posecode` code blocks into live players.
  - `posecode-embed`: load the default figure from `www.posecode.org`. The old address redirected without a CORS header, so other sites always got the fallback mannequin.
  - All packages: link npm pages to posecode.org and add search keywords.

## 0.6.0

### Minor Changes

- 9283e1b: Add a deterministic UniMate constraint manifest exporter for sparse key-pose in-betweening workflows.

### Patch Changes

- posecode-parser@0.6.0

## 0.5.0

### Minor Changes

- 591dfec: Add an optional avatar selector separate from humanoid rig topology, safely hot-swap document-selected characters with procedural fallback, and add hosted avatar defaults.

  Keep the renderer peer range compatible with the parser's additive language/IR update.

## 0.4.3

### Patch Changes

- c955377: Add `Viewer.selectBones()` to highlight canonical bones at their live joint positions without affecting bounds, grounding, exports, or diagnostics.

## 0.4.2

### Patch Changes

- 094d453: Carry the body to its authored travel waypoints in gait moves. A floor foot-pin in a clip that travels and alternates both feet is now solved as a stance foot (leg IK to the fixed plant) while the travelled root stays put, instead of translating the whole body back onto the plant and cancelling the travel. Same-foot travel pins and vertical supports keep the body-translate behaviour.
- 94399be: Add motion export. `exportBVH(ir, options?)` bakes a movement's authored joint motion and root travel/turn into a standard Biovision Hierarchy (`.bvh`) file, and `exportGLTF(ir, options?)` / `buildAnimatedRig(ir, options?)` export the mannequin rig plus a baked `AnimationClip` as a glTF/GLB asset that loads with Three.js `GLTFLoader`. Both sample the timeline headlessly (no WebGL) at a configurable frame rate and bake the full looped runtime; they export authored motion, not the contact/IK-solved motion.

## 0.4.1

## 0.4.0

### Minor Changes

- 645f0aa: Add scoped, ROM-checked custom start-pose overrides with deterministic loop resets, Posecode language/IR v0.3 metadata, and updated authoring guidance.

  Expose solved-frame grounding and residual self-collision diagnostics, plus a metric floor guide with facing, authored travel, and loop-reset paths.

  Keep the renderer peer range compatible with the parser's new start-pose IR.

  Keep the MCP initialization identity synchronized with its published package version.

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

## 0.2.2

### Patch Changes

- Switch package licensing from MIT to Apache-2.0 and include the full license in published packages.
- Updated dependencies
  - posecode-parser@0.2.2

## 0.2.1

### Patch Changes

- posecode-parser@0.2.1
