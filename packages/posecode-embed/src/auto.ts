/**
 * CDN entry: bundled to a single IIFE (`dist/posecode-embed.js`) that exposes a
 * global `Posecode` and auto-registers `<posecode-player>`. Drop it on any page:
 *
 *   <script src="https://.../posecode-embed.js"></script>
 *   <posecode-player doc="…"></posecode-player>
 *
 * Importing ./index already calls definePosecodePlayer(); we simply re-export
 * the API so it hangs off the `Posecode` global for programmatic use.
 *
 * With `data-blocks` on the script tag, every ```posecode code block on the
 * page also becomes a live player once the document has been parsed.
 */

import { renderPosecodeBlocks, wantsAutoBlocks } from "./blocks.js";

export * from "./index.js";

// currentScript is only set while this bundle first runs, so read it now.
if (typeof document !== "undefined" && wantsAutoBlocks(document.currentScript)) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => renderPosecodeBlocks(), { once: true });
  } else {
    renderPosecodeBlocks();
  }
}
