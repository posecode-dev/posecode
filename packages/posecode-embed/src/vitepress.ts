/**
 * VitePress theme helper: renders ```posecode code blocks as live players.
 *
 *   // .vitepress/theme/index.js
 *   import DefaultTheme from "vitepress/theme";
 *   import { enhancePosecode } from "posecode-embed/vitepress";
 *   export default { extends: DefaultTheme, enhanceApp: enhancePosecode };
 */

/** The part of VitePress's enhanceApp context that this helper uses. */
export interface VitePressContext {
  app: { mixin(options: { mounted(this: { $parent: unknown }): void }): unknown };
}

async function start(): Promise<void> {
  const { renderPosecodeBlocks } = await import("./index.js");
  const render = () => renderPosecodeBlocks(document, { keepSource: true });
  render();
  // VitePress swaps page content in place, so watch for new blocks.
  new MutationObserver(render).observe(document.body, { childList: true, subtree: true });
}

export function enhancePosecode({ app }: VitePressContext): void {
  if (typeof window === "undefined") return; // static build
  app.mixin({
    mounted() {
      // Only the root component: by then Vue has finished hydrating the page.
      if (this.$parent) return;
      start().catch((error: unknown) => console.error("Posecode could not load.", error));
    },
  });
}
