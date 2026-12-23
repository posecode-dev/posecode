/** Body and structured data for one /moves/<id>.html page. */
import { esc } from "./shell.mjs";
import { jointLabel, parseRepeat, parseSteps, summarize } from "./movement-facts.mjs";

const RELATED_COUNT = 6;
const LICENSE_URL = "https://www.apache.org/licenses/LICENSE-2.0";

export function slugTitle(label) {
  return label.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

/** Related moves: same domain first, then the same body part from elsewhere. */
export function relatedMoves(move, all) {
  const others = all.filter((o) => o.id !== move.id);
  const sameDomain = others.filter((o) => o.domain === move.domain);
  const sameBody = others.filter((o) => o.domain !== move.domain && o.bodyPart === move.bodyPart);
  return [...sameDomain, ...sameBody].slice(0, RELATED_COUNT);
}

function stepHtml(step) {
  const targets = step.targets
    .map((t) => `${jointLabel(t.joint)} ${t.action} ${t.degrees}°`)
    .join(" · ");
  const contacts = step.contacts.map((c) => `${c.kind}: ${c.value}`).join(" · ");
  const detail = [targets, contacts].filter(Boolean).map(esc).join("<br>");
  return `<li>
          <span class="step-name">${esc(step.name)}<span class="step-dur">${step.seconds}s · ${esc(step.easing)}</span></span>
          <span class="step-cue">${step.cue ? esc(step.cue) : "&nbsp;"}</span>
          ${detail ? `<span class="step-targets">${detail}</span>` : ""}
        </li>`;
}

export function movementJsonLd({ move, name, description, site, image }) {
  const url = `${site}/moves/${move.id}.html`;
  const publisher = { "@type": "Organization", name: "Posecode", url: `${site}/` };
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle",
        "@id": `${url}#article`,
        headline: `${name}: editable 3D animation and Posecode source`,
        description,
        url,
        image,
        author: publisher,
        publisher,
        mainEntity: {
          "@type": "SoftwareSourceCode",
          name: `${move.id}.posecode`,
          programmingLanguage: "Posecode",
          codeSampleType: "full solution",
          url: `${site}/moves/${move.id}.posecode`,
          license: LICENSE_URL,
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Posecode", item: `${site}/` },
          { "@type": "ListItem", position: 2, name: "Movement library", item: `${site}/moves/` },
          { "@type": "ListItem", position: 3, name, item: url },
        ],
      },
    ],
  };
}

function embedSnippet(id, site) {
  return `<script src="https://unpkg.com/posecode-embed/dist/posecode-embed.js"></script>
<posecode-player src="${site}/moves/${id}.posecode"></posecode-player>`;
}

export function movementBody({ move, name, all, site, poster }) {
  const steps = parseSteps(move.source);
  const related = relatedMoves(move, all);
  const posterHtml = poster
    ? `<a class="poster" href="/play/${move.id}"><img src="${poster}" width="1200" height="630" alt="3D figure in the ${esc(name)} key pose, rendered from Posecode" /></a>`
    : "";
  const relatedHtml = related.length
    ? `<h2>Related movements</h2>
         <div class="chip-list">${related.map((o) => `<a href="/moves/${o.id}.html">${esc(o.label)}</a>`).join("")}</div>`
    : "";
  return `
      <p class="eyebrow">${esc(move.domain)} · ${esc(move.bodyPart)}</p>
      <h1>${esc(name)}</h1>
      <p class="meta-line"><b>Target</b> ${esc(move.target)} &nbsp;·&nbsp; <b>Equipment</b> ${esc(move.equipment)}
        &nbsp;·&nbsp; <b>Level</b> ${esc(move.difficulty)} &nbsp;·&nbsp; <b>Reps</b> ${parseRepeat(move.source)}</p>
      <p>${esc(summarize(name, move.source))} You can read, change, and reuse all of it: the
        whole movement is the short <a href="/">Posecode</a> text below.</p>
      ${posterHtml}
      <a class="btn" href="/play/${move.id}">▶ Open ${esc(name)} in the playground →</a>

      <h2>Movement phases</h2>
      <p>Phase cues are display-only coaching text. The joint targets and contacts under each
        cue are what moves the figure.</p>
      <ol class="steps">
${steps.map(stepHtml).join("\n")}
      </ol>

      <h2>The .posecode source</h2>
      <p>This is the exact text the playground animates. <a href="/moves/${move.id}.posecode">Get the raw file</a>,
        or give it to an LLM with the <a href="/llm-guide.html">authoring guide</a> and ask for a change.</p>
      <pre class="code-block"><code>${esc(move.source)}</code></pre>

      <h2>Put this animation on your site</h2>
      <p>Paste these two lines into any HTML page. The player is AGPL-3.0, with a
        <a href="/for-products">commercial option</a>.</p>
      <pre class="code-block"><code>${esc(embedSnippet(move.id, site))}</code></pre>

      ${relatedHtml}
      <p class="note">This page documents a code example; it is not exercise instruction. Joint bounds
        constrain the figure. They do not certify that a movement is safe or clinically correct.</p>
    `.trimEnd();
}
