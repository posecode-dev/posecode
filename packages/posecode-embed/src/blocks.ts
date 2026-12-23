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

/** Marks a block that already has a player, so repeated calls add nothing. */
const DONE_ATTRIBUTE = "data-posecode-rendered";

export interface BlockOptions {
  /**
   * Hide the code block and put the player after it, instead of replacing it.
   * Use this where React or Vue owns the page: they fail when a node that they
   * created disappears.
   */
  keepSource?: boolean;
}

/** The whole visual block: the tool's wrapper (copy button, label) or the pre. */
function outerBlock(match: HTMLElement): HTMLElement {
  const pre = match.closest<HTMLElement>("pre") ?? match;
  return pre.parentElement?.closest<HTMLElement>("div.language-posecode") ?? pre;
}

/** The code as written. Docusaurus ends lines with <br>, which textContent drops. */
function codeText(pre: HTMLElement): string {
  const copy = pre.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  return copy.textContent?.trim() ?? "";
}

/** Turn each valid Posecode block under `root` into a player; returns the new players. */
export function renderPosecodeBlocks(
  root: ParentNode = document,
  { keepSource = false }: BlockOptions = {},
): HTMLElement[] {
  const matches = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  // Nested matches (a wrapper, its pre, and its code) belong to one block.
  const sources = new Map(
    matches.map((el) => [outerBlock(el), codeText(el.closest<HTMLElement>("pre") ?? el)]),
  );
  const doc = root.ownerDocument ?? (root as Document);

  return Array.from(sources).flatMap(([block, source]) => {
    if (block.hasAttribute(DONE_ATTRIBUTE)) return [];
    const { ir, errors } = parse(source);
    if (!ir || errors.length > 0) return [];
    const player = doc.createElement(PLAYER_TAG);
    player.textContent = source;
    if (keepSource) {
      block.setAttribute(DONE_ATTRIBUTE, "");
      block.style.display = "none";
      block.after(player);
    } else {
      block.replaceWith(player);
    }
    return [player];
  });
}

/** True when the loading script tag opted in with `data-blocks`. */
export function wantsAutoBlocks(script: Element | null): boolean {
  const value = script?.getAttribute("data-blocks");
  return value !== null && value !== undefined && !FALSEY.has(value.trim().toLowerCase());
}
