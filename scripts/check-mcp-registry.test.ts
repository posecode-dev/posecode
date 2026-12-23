import { describe, expect, it } from "vitest";
import { isRegistryStale, waitForVersion } from "./check-mcp-registry.mjs";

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

describe("waitForVersion", () => {
  const pause = async () => {};
  it("polls until npm shows the version", async () => {
    const answers = [["0.6.0"], ["0.6.0"], ["0.6.0", "0.7.0"]];
    let calls = 0;
    const load = async () => answers[calls++]!;
    expect(await waitForVersion("0.7.0", { load, deadline: 10, now: () => 0, pause })).toContain("0.7.0");
    expect(calls).toBe(3);
  });
  it("gives up at the deadline", async () => {
    expect(await waitForVersion("0.7.0", { load: async () => ["0.6.0"], deadline: 0, now: () => 1, pause })).toEqual(["0.6.0"]);
  });
});
