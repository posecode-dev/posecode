import { describe, expect, it } from "vitest";
import { parse } from "../src/index.js";

const document = (header: string[], body: string[]): string =>
  ['posecode exercise "Blades"', "  rig humanoid", ...header.map((l) => `  ${l}`),
    '  step "A" 1s flow:', ...body.map((l) => `    ${l}`), "  repeat 1"].join("\n");

describe("shoulder-blade targets", () => {
  it("mirrors a symmetric target onto both blades", () => {
    const { ir, errors, warnings } = parse(document([], ["scapulae: retract 15", "scapulae: elevate 20"]));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    const euler = (id: string) => ir!.phases[0]!.targets.find((t) => t.boneId === id)!.euler;
    expect(euler("scapula_right")).toEqual({ x: 0, y: -15, z: -20 });
    expect(euler("scapula_left")).toEqual({ x: 0, y: 15, z: 20 });
  });

  it("clamps to the configured limit and says so", () => {
    const { ir, warnings } = parse(document([], ["scapula_right: elevate 60"]));
    expect(ir!.phases[0]!.targets[0]!.euler.z).toBe(-30);
    expect(warnings).toHaveLength(1);
  });

  it.each(["scapulae: flex 10", "shoulders: elevate 10", "scapulae: rotate-in 10"])(
    "rejects %s",
    (line) => {
      expect(parse(document([], [line])).errors).not.toEqual([]);
    },
  );

  it("does not offer a blade as a reach target", () => {
    expect(parse(document([], ["reach: hand_left scapula_right"])).errors).not.toEqual([]);
  });
});

describe("rhythm directive", () => {
  it("is absent unless declared", () => {
    expect(parse(document([], ["shoulders: flex 90"])).ir).not.toHaveProperty("rhythm");
  });

  it("reaches the IR", () => {
    const { ir, errors } = parse(document(["rhythm scapulohumeral"], ["shoulders: flex 90"]));
    expect(errors).toEqual([]);
    expect(ir!.rhythm).toBe("scapulohumeral");
  });

  it.each([
    ["rhythm waltz", /unknown rhythm "waltz".*scapulohumeral/],
    ["rhythm", /expected `rhythm scapulohumeral`/],
    ["rhythm scapulohumeral extra", /expected `rhythm scapulohumeral`/],
  ])("explains %s", (line, message) => {
    const { errors } = parse(document([line], ["shoulders: flex 90"]));
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toMatch(message);
    expect(errors[0]!.line).toBe(3);
  });
});
