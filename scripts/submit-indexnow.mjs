#!/usr/bin/env node
/**
 * Tells IndexNow (Bing and others) which pages changed in a production deploy.
 *
 *   node scripts/submit-indexnow.mjs --all            every URL in the sitemap
 *   node scripts/submit-indexnow.mjs --deployment ID  pages changed since the
 *                                                     previous successful deploy
 *
 * Add --dry-run to print the URLs without sending them. --deployment needs
 * GITHUB_REPOSITORY, GITHUB_TOKEN and the full git history.
 *
 * The key is public by design: IndexNow reads it from the site to check that
 * the sender controls the host.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

export const INDEXNOW_KEY = "ed48a96a11e2d6017f326c141bdd0c4b";
export const SITE = "https://www.posecode.org";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const SITEMAP = "playground/public/sitemap.xml";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TIMEOUT_MS = 15_000;
const KEY_ATTEMPTS = 10;
const KEY_PAUSE_MS = 15_000;

/** Pages that Vite builds from playground/*.html. The rest are static files. */
const BUILT_PAGES = {
  "/": "playground/index.html",
  "/play": "playground/play.html",
  "/for-products": "playground/for-products.html",
};

export function sitemapUrls(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
}

export function sourceFile(url) {
  const { pathname } = new URL(url);
  const file = pathname.endsWith("/") ? `${pathname}index.html` : pathname;
  return BUILT_PAGES[pathname] ?? `playground/public${file}`;
}

/** Old and new sitemap URLs whose page was added, changed or deleted. */
export function changedUrls({ before, after, changedFiles }) {
  const changed = new Set(changedFiles);
  return [...new Set([...after, ...before])].filter((url) => changed.has(sourceFile(url)));
}

/** The newest successful deployment before `id`. `deployments` is newest first. */
export async function previousDeployment(id, deployments, isSuccessful) {
  for (const deployment of deployments.filter((candidate) => candidate.id < id)) {
    if (await isSuccessful(deployment)) return deployment;
  }
  return undefined;
}

export function buildPayload(urlList) {
  return { host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList };
}

/** Waits until the live site serves the key: without it IndexNow answers 403. */
export async function waitForKey({ load, attempts = KEY_ATTEMPTS, pause = sleep }) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if ((await load())?.trim() === INDEXNOW_KEY) return;
    if (attempt < attempts) await pause(KEY_PAUSE_MS);
  }
  throw new Error(`${SITE}/${INDEXNOW_KEY}.txt does not serve the IndexNow key`);
}

export async function submit(urlList, send = fetch) {
  const response = await send(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(buildPayload(urlList)),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // 202 means accepted, with the key check still to come.
  if (response.status !== 200 && response.status !== 202) {
    throw new Error(`IndexNow answered HTTP ${response.status}: ${await response.text()}`);
  }
  return response.status;
}

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" });

async function github(path) {
  const response = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
    headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status} for ${path}`);
  return response.json();
}

async function urlsOfDeployment(id) {
  const current = await github(`deployments/${id}`);
  const deployments = await github("deployments?environment=Production&per_page=50");
  const previous = await previousDeployment(id, deployments, async (deployment) => {
    const statuses = await github(`deployments/${deployment.id}/statuses`);
    return statuses.some(({ state }) => state === "success");
  });
  if (!previous) throw new Error(`No successful production deployment found before ${id}`);
  console.log(`Comparing ${previous.sha} with ${current.sha}`);
  return changedUrls({
    before: sitemapUrls(git("show", `${previous.sha}:${SITEMAP}`)),
    after: sitemapUrls(git("show", `${current.sha}:${SITEMAP}`)),
    changedFiles: git("diff", "--name-only", "--no-renames", previous.sha, current.sha).split("\n"),
  });
}

async function loadKey() {
  try {
    const response = await fetch(`${SITE}/${INDEXNOW_KEY}.txt`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return response.ok ? await response.text() : undefined;
  } catch (error) {
    console.warn(`Could not read the key file: ${error.message}`);
    return undefined;
  }
}

async function selectUrls(args) {
  if (args.includes("--all")) return sitemapUrls(readFileSync(new URL(`../${SITEMAP}`, import.meta.url), "utf8"));
  const id = Number(args[args.indexOf("--deployment") + 1]);
  if (!args.includes("--deployment") || !Number.isInteger(id)) throw new Error("Use --all or --deployment ID");
  return urlsOfDeployment(id);
}

async function main(args) {
  const urls = await selectUrls(args);
  console.log(urls.length ? urls.join("\n") : "No page changed.");
  if (!urls.length || args.includes("--dry-run")) return;
  await waitForKey({ load: loadKey });
  console.log(`IndexNow answered HTTP ${await submit(urls)} for ${urls.length} URLs`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv.slice(2));
