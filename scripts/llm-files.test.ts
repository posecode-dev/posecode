import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  MODES,
  MOVEMENT_KINDS,
  PROP_TYPES,
  START_POSE_NAMES,
  parse,
} from "../packages/posecode-parser/src/index.js";
import { buildPlainHash, readShareHash } from "../packages/posecode-share/src/index.js";
import { renderSkill } from "./lib/llm-files.mjs";

const root = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");
const prompt = read("spec/llm-prompt.md");

function document(body: string[]): string {
  return [
    'posecode exercise "Check"',
    "  rig humanoid",
    "  pose start = standing",
    '  step "One" 1s settle:',
    ...body.map((line) => `    ${line}`),
    "  repeat 1",
  ].join("\n");
}

describe("short LLM prompt", () => {
  it("has an example that parses without warnings and survives a plain link", () => {
    const source = /```posecode\n([\s\S]*?)\n```/.exec(prompt)?.[1] ?? "";
    const { ir, errors, warnings } = parse(source);
    expect({ errors, warnings }).toEqual({ errors: [], warnings: [] });
    expect(ir?.phases).toHaveLength(2);
    expect(readShareHash(buildPlainHash(source))).toBe(source);
  });

  it("lists only joint and action pairs that the parser accepts", () => {
    const lines = [...prompt.matchAll(/^ {2}- (.+?): (.+)$/gm)];
    expect(lines.length).toBeGreaterThan(7);
    for (const [, joints, actions] of lines) {
      for (const [, joint] of joints!.matchAll(/`([^`]+)`/g)) {
        for (const [, action] of actions!.matchAll(/`([^`]+)`/g)) {
          const { errors } = parse(document([`${joint}: ${action} 5`]));
          expect({ joint, action, errors }).toEqual({ joint, action, errors: [] });
        }
      }
    }
  });

  it("names every kind, start pose, timing mode, and prop", () => {
    for (const word of [...MOVEMENT_KINDS, ...START_POSE_NAMES, ...MODES, ...PROP_TYPES]) {
      expect(prompt, `missing ${word}`).toContain(word);
    }
  });

  it("uses contacts and prop placement that parse", () => {
    for (const contact of ["feet", "foot_left", "foot_right", "toes", "toe_left", "toe_right", "hands", "forearms", "back"]) {
      expect(prompt).toContain(contact);
      expect(parse(document([`ground-lock: ${contact}`])).errors).toEqual([]);
    }
    expect(parse(document(["reach: hand_left ankle_left"])).errors).toEqual([]);
    for (const prop of PROP_TYPES) {
      const source = document(["knees: flex 5"]).replace("  pose start", `  prop ${prop}\n  pose start`);
      expect(parse(source).errors).toEqual([]);
    }
  });
});

describe("generated files for language models", () => {
  it.each(["prompt.txt", "llms.txt", "llms-full.txt"])("%s carries the current prompt", (file) => {
    expect(read(`playground/public/${file}`)).toContain(prompt.trim());
  });

  it("keeps the agent skill in step with the prompt", () => {
    expect(read("skills/posecode/SKILL.md")).toBe(renderSkill({ prompt }));
  });

  it("links raw sources that exist and match a page", () => {
    const ids = [...read("playground/public/llms.txt").matchAll(/\/moves\/([\w-]+)\.posecode\)/g)].map(
      ([, id]) => id,
    );
    const files = readdirSync(resolve(root, "playground/public/moves"));
    expect(ids.length).toBeGreaterThan(40);
    for (const id of ids) {
      expect(files).toContain(`${id}.posecode`);
      expect(files).toContain(`${id}.html`);
      expect(parse(read(`playground/public/moves/${id}.posecode`)).errors).toEqual([]);
    }
  });
});

describe("search markup", () => {
  const jsonLd = (html: string) =>
    JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!);

  it("shows every FAQ answer from the home page's structured data on the page", () => {
    const home = read("playground/index.html");
    const visible = home.slice(home.indexOf('<section id="faq"'));
    const faq = jsonLd(home)["@graph"].find((n: { "@type": string }) => n["@type"] === "FAQPage");
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(7);
    for (const { name, acceptedAnswer } of faq.mainEntity) {
      expect(visible).toContain(`<summary>${name}</summary>`);
      expect(visible).toContain(`<p>${acceptedAnswer.text}</p>`);
    }
  });

  it("gives every movement page its own description, picture, and breadcrumb", () => {
    const pages = readdirSync(resolve(root, "playground/public/moves")).filter(
      (f) => f.endsWith(".html") && f !== "index.html",
    );
    const descriptions = pages.map((file) => {
      const html = read(`playground/public/moves/${file}`);
      const id = file.replace(".html", "");
      expect(html).toContain(`<meta property="og:image" content="https://www.posecode.org/posters/${id}.jpg" />`);
      expect(jsonLd(html)["@graph"].map((n: { "@type": string }) => n["@type"])).toEqual([
        "TechArticle",
        "BreadcrumbList",
      ]);
      return /<meta name="description" content="([^"]+)"/.exec(html)![1];
    });
    expect(new Set(descriptions).size).toBe(pages.length);
  });

  it("lists the AI agent page that the home page links to", () => {
    expect(read("playground/index.html")).toContain('href="/ai-animation-mcp.html"');
    expect(read("playground/public/sitemap.xml")).toContain("/ai-animation-mcp.html</loc>");
    expect(read("playground/public/ai-animation-mcp.html")).toContain("posecode-mcp");
  });

  it("does not claim a change date it cannot know", () => {
    expect(read("playground/public/sitemap.xml")).not.toContain("<lastmod>");
  });
});
