import { describe, expect, it } from "vitest";
import { BODIES, JOINTS, RIGS } from "./body.js";
import { IDENTITY, rows, turn } from "./fixtures.js";
import { posecodeFeet, sourceFeet, unclampedFeet } from "./measure.js";
import { retarget } from "./retarget.js";
import type { Pose } from "./clip.js";

const pose = (changes: Record<string, number[]> = {}): Pose =>
  new Map(JOINTS.map((joint) => [joint, changes[joint] ?? IDENTITY]));

describe("foot measurements", () => {
  it.each(RIGS)("finds a flat source foot on the floor of %s", (rig) => {
    const { left, right } = sourceFeet(pose(), rig);
    for (const foot of [left, right]) {
      expect(Math.abs(foot.heel)).toBeLessThan(0.01);
      expect(Math.abs(foot.toe)).toBeLessThan(0.01);
      expect(foot.pitch).toBeCloseTo(0);
    }
  });

  it("reads the lifted heel on the correct side", () => {
    const { left, right } = sourceFeet(pose({ footR: rows(turn(20)) }), "body-palm-male");
    expect(left.heel - left.toe).toBeGreaterThan(0.05);
    expect(left.pitch).toBeCloseTo(20);
    expect(right.heel - right.toe).toBeLessThan(0.01);
  });

  it("measures a Posecode foot from its ankle position and orientation", () => {
    const level = posecodeFeet(new Map([["ankle_left", [0, 0.042, 0]], ["ankle_right", [0, 0.042, 0]]]), new Map([["ankle_left", [0, 0, 0, 1]], ["ankle_right", turn(20).toArray() as [number, number, number, number]]]));
    expect(level.left.heel).toBeCloseTo(0);
    expect(level.left.toe).toBeCloseTo(0);
    expect(level.right.heel).toBeGreaterThan(level.right.toe);
  });

  it("shows the retarget alone, before any limit or solver", () => {
    const flat = unclampedFeet(retarget(pose({ thighL: rows(turn(-40)), shinL: rows(turn(30)), thighR: rows(turn(-40)), shinR: rows(turn(30)) }), "body-palm-male").angles);
    expect(Math.abs(flat.left.pitch)).toBeLessThan(0.5);
    expect(flat.left.heel).toBeCloseTo(0, 2);
  });

  it.each(RIGS)("keeps the rest centres of both sides of %s mirrored", (rig) => {
    const { rest } = BODIES[rig];
    expect(rest.hipL!.x).toBeCloseTo(-rest.hipR!.x);
  });
});
