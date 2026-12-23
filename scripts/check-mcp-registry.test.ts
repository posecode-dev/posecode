import { describe, expect, it } from "vitest";
import { isRegistryStale } from "./check-mcp-registry.mjs";

const name = "io.github.posecode-dev/posecode-mcp";
const listed = (version: string) => ({ server: { name, version } });

describe("isRegistryStale", () => {
  it("is stale when npm has the version and the registry does not", () => {
    expect(isRegistryStale({ name, version: "0.6.0", npmVersions: ["0.5.0", "0.6.0"], registryServers: [listed("0.5.0")] })).toBe(true);
  });
  it("is current when the registry lists the version", () => {
    expect(isRegistryStale({ name, version: "0.6.0", npmVersions: ["0.6.0"], registryServers: [listed("0.6.0")] })).toBe(false);
  });
  it("waits until npm has the version", () => {
    expect(isRegistryStale({ name, version: "0.7.0", npmVersions: ["0.6.0"], registryServers: [] })).toBe(false);
  });
});
