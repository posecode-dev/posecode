---
"posecode-share": minor
"posecode-embed": minor
"posecode-parser": patch
"posecode-render": patch
"posecode-mcp": patch
---

- `posecode-share`: add `buildPlainHash` and read readable `#code=<percent-encoded source>` links, which a language model can write without a base64 tool.
- `posecode-embed`: add `renderPosecodeBlocks()` and the `data-blocks` script attribute, which turn fenced `posecode` code blocks into live players.
- `posecode-embed`: load the default figure from `www.posecode.org`. The old address redirected without a CORS header, so other sites always got the fallback mannequin.
- All packages: link npm pages to posecode.org and add search keywords.
