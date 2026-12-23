#!/usr/bin/env node
/**
 * Generates static, indexable content pages for posecode.org:
 *   - playground/public/moves/<id>.html   one page per example movement
 *   - playground/public/moves/index.html  a browsable hub, grouped by domain
 *   - playground/public/spec.html         the language spec, rendered
 *   - playground/public/llm-guide.html    the LLM authoring guide, rendered
 *   - playground/public/moves/<id>.posecode  the raw source of each movement
 *   - playground/public/{prompt,llms,llms-full}.txt  what language models read
 *   - skills/posecode/SKILL.md            the same prompt as an agent skill
 *   - playground/public/sitemap.xml       regenerated to include all of the above
 *
 * These are plain HTML files copied through as-is by Vite (public/). The
 * playground's prebuild hook runs this generator so production cannot
 * publish stale movement counts, language docs, or safety wording.
 *
 * Usage: node scripts/generate-content-pages.mjs
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { pageShell, esc } from "./lib/shell.mjs";
import { renderMarkdown } from "./lib/md.mjs";
import { movementBody, movementJsonLd, slugTitle } from "./lib/movement-page.mjs";
import { parseSteps, peakTargets, jointLabel } from "./lib/movement-facts.mjs";
import { renderLlmsFull, renderLlmsTxt, renderSkill } from "./lib/llm-files.mjs";
import { loadPlaygroundPresets } from "../playground/scripts/load-presets.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const playgroundRoot = resolve(repoRoot, "playground");
const publicDir = resolve(playgroundRoot, "public");
const movesDir = resolve(publicDir, "moves");
const SITE = "https://www.posecode.org";

/** Site path of a movement's captured poster, or null when none was captured. */
function posterPath(id) {
  const path = `/posters/${id}.jpg`;
  return existsSync(resolve(publicDir, `.${path}`)) ? path : null;
}

/** The short prompt with a copy button, shown above the full guide. */
function promptSection(prompt) {
  return `<p class="eyebrow">Optional LLM authoring</p>
<h1>Teach an LLM to write movement</h1>
<p>Paste this short prompt into ChatGPT, Claude, or another assistant, then ask for a movement.
  It is also available as <a href="/prompt.txt">plain text</a>. Coding agents can use the
  <a href="https://github.com/posecode-dev/posecode/tree/main/packages/posecode-mcp">MCP server</a> instead.</p>
<p><button class="btn" type="button" id="copy-prompt">Copy the short prompt</button></p>
<pre class="code-block prompt" id="short-prompt"><code>${esc(prompt.trim())}</code></pre>
<script>
  document.getElementById("copy-prompt").addEventListener("click", async (event) => {
    const button = event.currentTarget;
    const text = document.getElementById("short-prompt").textContent;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Copy failed. Select the text below.";
    }
  });
</script>
`;
}

async function main() {
  const PRESETS = await loadPlaygroundPresets(playgroundRoot);
  const readyPresets = PRESETS.filter((preset) => preset.status === "ready");

  await rm(movesDir, { recursive: true, force: true });
  await mkdir(movesDir, { recursive: true });

  const sitemapUrls = [
    { loc: `${SITE}/` },
    { loc: `${SITE}/play` },
    { loc: `${SITE}/moves/` },
    { loc: `${SITE}/for-products` },
    { loc: `${SITE}/ai-animation-mcp.html` },
    { loc: `${SITE}/spec.html` },
    { loc: `${SITE}/llm-guide.html` },
  ];

  // --- Per-movement pages ---------------------------------------------------
  const byDomain = new Map();
  for (const p of readyPresets) {
    const name = slugTitle(p.label);
    const url = `/moves/${p.id}.html`;
    const poster = posterPath(p.id);
    const peak = peakTargets(parseSteps(p.source), 2)
      .map((t) => `${jointLabel(t.joint)} ${t.action} ${t.degrees}°`)
      .join(", ");
    const description = `${name} as an editable 3D animation: ${parseSteps(p.source).length} phases${peak ? `, ${peak}` : ""}. Read the source, change it in the browser, or embed it.`;

    const html = pageShell({
      title: `${name} 3D Animation & Editable Source | Posecode`,
      description,
      canonicalPath: url,
      ...(poster ? { image: poster } : {}),
      jsonLd: movementJsonLd({
        move: p,
        name,
        description,
        site: SITE,
        image: `${SITE}${poster ?? "/og.png"}`,
      }),
      bodyHtml: movementBody({ move: p, name, all: readyPresets, site: SITE, poster }),
    });
    await writeFile(resolve(movesDir, `${p.id}.html`), html, "utf8");
    await writeFile(resolve(movesDir, `${p.id}.posecode`), p.source, "utf8");
    sitemapUrls.push({ loc: `${SITE}${url}`, ...(poster ? { image: `${SITE}${poster}` } : {}) });

    if (!byDomain.has(p.domain)) byDomain.set(p.domain, []);
    byDomain.get(p.domain).push(p);
  }

  // --- Library hub page -------------------------------------------------------
  const groupsHtml = [...byDomain.entries()]
    .map(
      ([domain, presets]) => `
      <div class="domain-group">
        <h2>${esc(domain)}</h2>
        <div class="move-grid">
          ${presets
            .map(
              (p) => `<a class="move-card" href="/moves/${p.id}.html">
                <span class="mc-name">${esc(p.label)}</span>
                <span class="mc-meta">${esc(p.target)} · ${esc(p.equipment)} · ${esc(p.difficulty)}</span>
              </a>`,
            )
            .join("\n")}
        </div>
      </div>`,
    )
    .join("\n");

  const indexHtml = pageShell({
    title: `${readyPresets.length} Editable 3D Movement Examples | Posecode`,
    description:
      `Browse ${readyPresets.length} editable 3D movement examples across fitness, physiotherapy, yoga, dance, and martial arts, each with inspectable source and live browser playback.`,
    canonicalPath: "/moves/",
    bodyHtml: `
      <p class="eyebrow">Movement library</p>
      <h1>${readyPresets.length} launch-ready movements, written as text</h1>
      <p>Launch-ready examples grouped by practice. Each page shows the phases, cues, and exact
        <code>.posecode</code> source, with a link that opens live 3D playback. Experimental
        previews are deliberately excluded from these static pages; opt into them from the
        <a href="/play">playground's movement library</a>.</p>
      ${groupsHtml}
    `,
  });
  await writeFile(resolve(movesDir, "index.html"), indexHtml, "utf8");

  // --- Doc pages (spec + LLM authoring guide), rendered from markdown --------
  const specMd = await readFile(resolve(repoRoot, "spec/SPEC.md"), "utf8");
  const specHtml = pageShell({
    title: "Posecode Language Specification: The .posecode Kinematic Motion DSL",
    description:
      "The full Posecode v0.3 grammar, timing modes, joints, actions, and configured range-of-motion tables for inspectable human movement as text.",
    canonicalPath: "/spec.html",
    bodyHtml: `<p class="eyebrow">Reference</p>\n${renderMarkdown(specMd)}`,
  });
  await writeFile(resolve(publicDir, "spec.html"), specHtml, "utf8");

  const guideMd = await readFile(resolve(repoRoot, "spec/llm-authoring.md"), "utf8");
  const prompt = await readFile(resolve(repoRoot, "spec/llm-prompt.md"), "utf8");
  const guideHtml = pageShell({
    title: "Posecode Prompt for ChatGPT, Claude, and Other LLMs",
    description:
      "Copy one short prompt and an LLM can write 3D human movement as Posecode text. The full authoring guide covers joints, contacts, timing, and worked examples.",
    canonicalPath: "/llm-guide.html",
    bodyHtml: promptSection(prompt) + renderMarkdown(guideMd).replace("<h1>", "<h2>").replace("</h1>", "</h2>"),
  });
  await writeFile(resolve(publicDir, "llm-guide.html"), guideHtml, "utf8");

  // --- Files for language models ----------------------------------------------
  const skillDir = resolve(repoRoot, "skills/posecode");
  const llmInput = { prompt, guide: guideMd, spec: specMd, moves: readyPresets, site: SITE };
  await mkdir(skillDir, { recursive: true });
  await writeFile(resolve(publicDir, "prompt.txt"), prompt, "utf8");
  await writeFile(resolve(publicDir, "llms.txt"), renderLlmsTxt(llmInput), "utf8");
  await writeFile(resolve(publicDir, "llms-full.txt"), renderLlmsFull(llmInput), "utf8");
  await writeFile(resolve(skillDir, "SKILL.md"), renderSkill(llmInput), "utf8");

  // --- Sitemap -----------------------------------------------------------------
  // No <lastmod>: this runs on every deploy, so a build date would claim that all
  // pages changed each time, and crawlers stop trusting such dates.
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${sitemapUrls
  .map(
    (u) =>
      `  <url>\n    <loc>${u.loc}</loc>${u.image ? `\n    <image:image><image:loc>${u.image}</image:loc></image:image>` : ""}\n  </url>`,
  )
  .join("\n")}
</urlset>
`;
  await writeFile(resolve(publicDir, "sitemap.xml"), sitemap, "utf8");

  console.log(
    `Generated ${readyPresets.length} launch-ready movement pages, 1 library index, 2 doc pages, and a ${sitemapUrls.length}-url sitemap.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
