/**
 * Turn ```posecode code blocks into live players, the way Mermaid turns
 * ```mermaid blocks into diagrams. Markdown tools disagree on the markup they
 * emit for a fenced block, so the selector covers the common shapes.
 *
 * A block that does not parse stays a normal, readable code block.
 */

import { parse } from "posecode-parser";

const BLOCK_SELECTOR = [
  "pre > code.language-posecode", // CommonMark, Prism, highlight.js, marked
  "pre > code.lang-posecode",
  "pre.language-posecode",
  "pre.posecode",
  'pre[data-lang="posecode"]',
  'pre[data-language="posecode"]', // Shiki / Astro / rehype-pretty-code
  ".language-posecode pre", // Jekyll, VitePress, Docusaurus
].join(",");

const PLAYER_TAG = "posecode-player";
const FALSEY = new Set(["false", "0", "no", "off"]);

/** Replace each valid Posecode block under `root`; returns the new players. */
export function renderPosecodeBlocks(root: ParentNode = document): HTMLElement[] {
  const matches = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  // Nested matches (a pre and its code) belong to one block.
  const blocks = new Set(matches.map((el) => el.closest<HTMLElement>("pre") ?? el));
  const doc = root.ownerDocument ?? (root as Document);

  return Array.from(blocks).flatMap((block) => {
    const source = block.textContent?.trim() ?? "";
    const { ir, errors } = parse(source);
    if (!ir || errors.length > 0) return [];
    const player = doc.createElement(PLAYER_TAG);
    player.textContent = source;
    block.replaceWith(player);
    return [player];
  });
}

/** True when the loading script tag opted in with `data-blocks`. */
export function wantsAutoBlocks(script: Element | null): boolean {
  const value = script?.getAttribute("data-blocks");
  return value !== null && value !== undefined && !FALSEY.has(value.trim().toLowerCase());
}
