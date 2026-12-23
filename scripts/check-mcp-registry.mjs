#!/usr/bin/env node
/**
 * Prints `stale=true` when this version of posecode-mcp is on npm but not in
 * the MCP Registry. The release workflow uses it to decide whether to publish.
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers";
const NPM = "https://registry.npmjs.org";
const TIMEOUT_MS = 15_000;

export function isRegistryStale({ name, version, npmVersions, registryServers }) {
  const listed = registryServers.some(({ server }) => server.name === name && server.version === version);
  return npmVersions.includes(version) && !listed;
}

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${url} answered HTTP ${response.status}`);
  return response.json();
}

async function main() {
  const manifest = JSON.parse(
    readFileSync(new URL("../packages/posecode-mcp/server.json", import.meta.url), "utf8"),
  );
  const [npm, registry] = await Promise.all([
    getJson(`${NPM}/posecode-mcp`),
    getJson(`${REGISTRY}?search=${encodeURIComponent(manifest.name)}&limit=100`),
  ]);
  const stale = isRegistryStale({
    name: manifest.name,
    version: manifest.version,
    npmVersions: Object.keys(npm.versions),
    registryServers: registry.servers ?? [],
  });
  console.log(`stale=${stale}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
