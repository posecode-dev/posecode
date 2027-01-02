import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { parse } from "posecode-parser";
import { buildMannequin, buildTimeline } from "posecode-render";
import { probeMovement, type PhasePose } from "../src/index.js";
import { footSkateDistance } from "../src/metrics.js";

const doc = (...steps: string[][]): string => [
  'posecode exercise "Toe contact"', "  rig humanoid", "  pose start = standing",
  ...steps.flatMap((lines, i) => [`  step "S${i + 1}" 1s linear:`, ...lines.map((line) => `    ${line}`)]),
  "  repeat 1",
].join("\n");
const DEEP = ["hips: flex 80", "knees: flex 108", "pelvis: hinge 35"]; // shin 28 degrees forward

/** Sole pitch in degrees: positive when the heel is above the toes. */
const pitch = (phase: PhasePose, side: "left" | "right"): number => {
  const q = new THREE.Quaternion(...phase.boneQuaternions.get(`ankle_${side}`)!);
  return -THREE.MathUtils.radToDeg(Math.asin(new THREE.Vector3(0, 0, 1).applyQuaternion(q).y));
};
/** Forward place of the toe edge. */
const toeZ = (phase: PhasePose, side: "left" | "right"): number => {
  const q = new THREE.Quaternion(...phase.boneQuaternions.get(`ankle_${side}`)!);
  return new THREE.Vector3(0, -0.042, 0.1425).applyQuaternion(q).z + phase.bones.get(`ankle_${side}`)![2];
};

describe("whole-foot contact", () => {
  it("keeps the sole flat under a shin that leans 28 degrees", () => {
    const { phases, diagnostics } = probeMovement(doc([...DEEP, "ground-lock: feet"]));
    expect(Math.abs(pitch(phases[0]!, "left"))).toBeLessThan(0.5);
    expect(diagnostics.warnings.filter((w) => w.kind !== "self-collision")).toEqual([]);
  });
});

describe("toe contact", () => {
  it("keeps the authored heel lift, with the toes on the floor and in place", () => {
    const { phases, diagnostics } = probeMovement(doc([...DEEP, "ankles: dorsiflex 8", "ground-lock: toes"]));
    const standing = probeMovement(doc(["knees: flex 0", "ground-lock: feet"])).phases[0]!;
    for (const side of ["left", "right"] as const) {
      expect(pitch(phases[0]!, side)).toBeCloseTo(20, 0);
      expect(Math.abs(toeZ(phases[0]!, side) - toeZ(standing, side))).toBeLessThan(0.005);
    }
    expect(Math.abs(phases[0]!.meshMinY)).toBeLessThan(0.001);
    expect(diagnostics.warnings.filter((w) => w.kind !== "self-collision")).toEqual([]);
  });

  it("lifts one heel and keeps the other foot flat", () => {
    const { phases } = probeMovement(doc([...DEEP, "ankle_left: dorsiflex 8", "ground-lock: toe_left, foot_right"]));
    expect(pitch(phases[0]!, "left")).toBeGreaterThan(15);
    expect(Math.abs(pitch(phases[0]!, "right"))).toBeLessThan(0.5);
  });

  it("fades between a flat foot and a lifted heel", () => {
    const { ir } = parse(doc(
      [...DEEP, "ground-lock: feet"], ["ankles: dorsiflex 8", "ground-lock: toes"], ["knees: flex 108", "ground-lock: feet"],
    ));
    const timeline = buildTimeline(ir!);
    const bones = buildMannequin().bones;
    const at = (t: number): number => +timeline.sample(t, bones).soleWeights.left.toFixed(3);
    expect([0.5, 1, 1.5, 1.999, 2, 2.5].map(at)).toEqual([1, 1, 0.5, 0.001, 0, 0.5]);
  });

  it("judges a heel that comes down by the toes, and still sees a real slide", () => {
    const { phases } = probeMovement(doc(
      [...DEEP, "ankles: dorsiflex 8", "ground-lock: toes"], ["hips: flex 0", "knees: flex 0", "pelvis: hinge 0", "ankles: dorsiflex 0", "ground-lock: feet"],
    ));
    const [up, down] = phases as [PhasePose, PhasePose];
    const ankleZ = (phase: PhasePose): number => phase.bones.get("ankle_right")![2];
    expect(Math.abs(ankleZ(up) - ankleZ(down))).toBeGreaterThan(0.02);
    expect(footSkateDistance(up, down, "right")).toBeLessThan(0.005);

    const [x, y, z] = down.toeEdges.right;
    const slid: PhasePose = { ...down, toeEdges: { ...down.toeEdges, right: [x, y, z + 0.05] } };
    expect(footSkateDistance(up, slid, "right")).toBeGreaterThan(0.045);
  });
});
