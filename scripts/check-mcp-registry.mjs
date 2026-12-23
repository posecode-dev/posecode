#!/usr/bin/env node
/**
 * Prints `stale=true` when this version of posecode-mcp is on npm but not in
 * the MCP Registry. The release workflow uses it to decide whether to publish.
 *
 * npm can take minutes to show a version after a successful publish. Set
 * NPM_WAIT_MINUTES to wait for it.
 */
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers";
const NPM = "https://registry.npmjs.org";
const TIMEOUT_MS = 15_000;
const NPM_POLL_MS = 15_000;

export function isRegistryStale({ name, version, npmVersions, registryServers }) {
  const listed = registryServers.some(({ server }) => server.name === name && server.version === version);
  return npmVersions.includes(version) && !listed;
}

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
  return response.json();
}

/** Versions on npm, polling until `version` appears or the deadline passes. */
export async function waitForVersion(version, { load, deadline, now = Date.now, pause = sleep }) {
  const versions = await load();
  if (versions.includes(version) || now() >= deadline) return versions;
  await pause(NPM_POLL_MS);
  return waitForVersion(version, { load, deadline, now, pause });
}

async function main() {
  const manifest = JSON.parse(
    readFileSync(new URL("../packages/posecode-mcp/server.json", import.meta.url), "utf8"),
  );
  const waitMinutes = Number(process.env.NPM_WAIT_MINUTES ?? 0);
  const npmVersions = await waitForVersion(manifest.version, {
    load: async () => Object.keys((await getJson(`${NPM}/posecode-mcp`)).versions),
    deadline: Date.now() + waitMinutes * 60_000,
  });
  const registry = await getJson(`${REGISTRY}?search=${encodeURIComponent(manifest.name)}&limit=100`);
  const stale = isRegistryStale({
    name: manifest.name,
    version: manifest.version,
    npmVersions,
    registryServers: registry.servers ?? [],
  });
  console.log(`stale=${stale}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
