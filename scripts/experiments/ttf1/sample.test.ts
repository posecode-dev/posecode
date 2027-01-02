import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { readClip } from "./clip.js";
import { BODIES } from "./body.js";
import { samplePose } from "./sample.js";
import { makeClip, rows, turn } from "./fixtures.js";

const point = (m: readonly number[], p: THREE.Vector3): THREE.Vector3 =>
  new THREE.Vector3(...[0, 4, 8].map((r) => m[r]! * p.x + m[r + 1]! * p.y + m[r + 2]! * p.z + m[r + 3]!) as [number, number, number]);

describe("samplePose", () => {
  it("places a frame by depth, so paths with other pose counts stay in phase", () => {
    const at = (y: number) => ({ pelvis: rows(turn(0), [0, y, 0]) });
    const clip = readClip(makeClip({
      depth: [0, 0.25, 1],
      paths: { good: [at(0), at(1), at(2)], heels: [at(0), at(0.5), at(1), at(1.5), at(2)] },
    }));
    expect(samplePose(clip, "good", 1).get("pelvis")![7]).toBeCloseTo(0.5);
    expect(samplePose(clip, "heels", 1).get("pelvis")![7]).toBeCloseTo(0.5);
    expect(samplePose(clip, "good", 2).get("pelvis")![7]).toBeCloseTo(2);
  });

  it("blends leg matrices plainly, as the player does", () => {
    const clip = readClip(makeClip({ depth: [0, 0.5], paths: { good: [{}, { shinL: rows(turn(90)) }] } }));
    const m = samplePose(clip, "good", 1).get("shinL")!;
    expect([m[5], m[6], m[9], m[10]].map((v) => +v!.toFixed(4))).toEqual([0.5, -0.5, 0.5, 0.5]);
  });

  it("turns an arm around its joint, without shrinking it", () => {
    const clip = readClip(makeClip({ depth: [0, 0.5], paths: { good: [{}, { upperL: rows(turn(90), [0, 0.2, 0]) }] } }));
    const m = samplePose(clip, "good", 1).get("upperL")!;
    const pivot = BODIES["body-palm-male"].pivots.upperL!;
    const end = point(rows(turn(90), [0, 0.2, 0]), pivot);
    expect(point(m, pivot).distanceTo(pivot.clone().lerp(end, 0.5))).toBeLessThan(1e-6);
    expect(Math.hypot(m[1]!, m[5]!, m[9]!)).toBeCloseTo(1);
    expect(m[9]).toBeCloseTo(Math.SQRT1_2);
  });

  it("rejects an unknown form and a frame outside the clip", () => {
    const clip = readClip(makeClip());
    expect(() => samplePose(clip, "heels", 0)).toThrow(/heels/);
    expect(() => samplePose(clip, "good", 3)).toThrow(/frame/);
    expect(() => samplePose(clip, "good", 0.5)).toThrow(/frame/);
  });
});
