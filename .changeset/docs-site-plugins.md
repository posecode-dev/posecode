---
"posecode-embed": minor
---

- Add `posecode-embed/docusaurus`, a plugin that renders fenced `posecode` blocks as live players.
- Add `posecode-embed/vitepress`, a theme helper that does the same.
- `renderPosecodeBlocks()` accepts `{ keepSource: true }`, which hides the code block instead of removing it, for pages that React or Vue owns.
- Read code blocks that separate lines with `<br>`, and replace the whole block including its copy button.
