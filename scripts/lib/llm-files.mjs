/**
 * Text files that teach language models to write Posecode. All of them are
 * rendered from spec/llm-prompt.md, so the prompt can never drift between them.
 */
import { slugTitle } from "./movement-page.mjs";

const REPO = "https://github.com/posecode-dev/posecode";

const INTRO = `# Posecode

> Posecode is an open-source text language for human movement: Mermaid, but for a moving 3D person. A short document lists phases, joint angles, timing, and contacts. A parser validates it, and a Three.js renderer animates it in the browser. People, tools, and LLMs can write it.

- A document says \`knees: flex 95\`, not 3D transforms, so the motion stays readable and editable.
- The same document always gives the same motion. Rendering needs no AI model and no motion-generation inference.
- Joint angles are constrained to configured range-of-motion limits. This does not make a movement safe or accurate.
- The specification and parser use Apache-2.0. The renderer, embed, MCP server, and playground use AGPL-3.0.
`;

function links(site) {
  return `## Docs

- [Short prompt](${site}/prompt.txt): the prompt above as plain text
- [Everything in one file](${site}/llms-full.txt): full authoring guide and language specification
- [LLM authoring guide](${site}/llm-guide.html): contacts, props, timing, and repair rules
- [Language specification](${site}/spec.html): grammar, joints, and range-of-motion tables

## Tools

- [Playground](${site}/play): live editor and 3D viewer. Open a document with \`${site}/play#code=<percent-encoded source>\`
- [MCP server](${REPO}/tree/main/packages/posecode-mcp): \`npx -y posecode-mcp\` lets an agent validate a movement and get a link
- [Web component](${REPO}/tree/main/packages/posecode-embed): \`<posecode-player>\` shows a movement on any page
- [GitHub repository](${REPO}): parser, renderer, share codec, MCP server, and VS Code extension
`;
}

function moveList(moves, site) {
  const lines = moves.map(
    (m) => `- [${slugTitle(m.label)}](${site}/moves/${m.id}.posecode): ${m.domain}, ${m.target.toLowerCase()}`,
  );
  return `## Example movements\n\nEach link is the raw source of a validated movement. Start from the closest one.\n\n${lines.join("\n")}\n`;
}

export function renderLlmsTxt({ prompt, moves, site }) {
  return [INTRO, `## How to write Posecode\n\n${prompt.trim()}\n`, links(site), moveList(moves, site)].join("\n");
}

export function renderLlmsFull({ prompt, guide, spec, moves, site }) {
  return [renderLlmsTxt({ prompt, moves, site }), guide.trim(), spec.trim()].join("\n\n---\n\n") + "\n";
}

export function renderSkill({ prompt }) {
  return `---
name: posecode
description: Show human movement as an animated 3D figure by writing Posecode text. Use when someone asks to see, animate, or demonstrate an exercise, stretch, posture, dance step, or martial-arts move, or mentions .posecode files.
---

<!-- Generated from spec/llm-prompt.md by scripts/generate-content-pages.mjs. Do not edit. -->

# Posecode

${prompt.trim()}

If the Posecode MCP server is connected, call \`validate_posecode\` before you answer and use the link from \`render_posecode\`.
`;
}
