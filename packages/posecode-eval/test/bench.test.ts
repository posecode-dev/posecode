import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildProps } from "posecode-render";
import { probeMovement, type PhasePose } from "../src/index.js";

const TOP = buildProps(["bench"]).backRest;
const LEGS = ["hips: extend 10", "knees: flex 80"];
const ARMS = ["shoulders: flex 90", "elbows: flex 5"];
const doc = (steps: string[][], props = ["  prop bench"]): string => [
  'posecode exercise "Bench"', "  rig humanoid", ...props, "  pose start = supine",
  ...steps.flatMap((lines, i) => [`  step "S${i + 1}" 1s flow:`, ...lines.map((line) => `    ${line}`)]),
  "  repeat 1",
].join("\n");
const solve = (steps: string[][], props?: string[]): PhasePose[] => {
  const result = probeMovement(doc(steps, props));
  expect(result.errors).toEqual([]);
  return [...result.phases];
};
const heightOf = (phase: PhasePose, bone: string): number => phase.bones.get(bone)![1];
const BACK = ["pelvis", "chest"];

describe("prop bench", () => {
  const [floor] = solve([[...ARMS, "ground-lock: back"]], []);

  it("carries the back at the height of the pad", () => {
    const [onBench] = solve([[...ARMS, "ground-lock: back"]]);
    for (const bone of BACK) expect(heightOf(onBench!, bone) - heightOf(floor!, bone)).toBeCloseTo(TOP, 3);
  });

  it("lets the feet reach the floor while the back stays on the pad", () => {
    const [set] = solve([[...ARMS, ...LEGS, "ground-lock: back", "reach: feet floor"]]);
    expect(heightOf(set!, "chest") - heightOf(floor!, "chest")).toBeCloseTo(TOP, 2);
    expect(set!.meshMinY).toBeCloseTo(0, 2);
    for (const contact of set!.contactResiduals.filter(({ kind }) => kind === "reach")) expect(contact.error).toBeLessThan(0.02);
  });

  it("does not pull the body down when the feet leave the floor", () => {
    const [raised] = solve([[...ARMS, "hips: flex 90", "knees: flex 90", "ground-lock: back"]]);
    expect(heightOf(raised!, "pelvis") - heightOf(floor!, "pelvis")).toBeCloseTo(TOP, 3);
    expect(raised!.meshMinY).toBeGreaterThan(0.3);
  });

  it("keeps a lying figure on the pad in a step with no contact", () => {
    const [, free] = solve([[...ARMS, "ground-lock: back"], ARMS]);
    expect(heightOf(free!, "chest") - heightOf(floor!, "chest")).toBeCloseTo(TOP, 3);
  });

  it("bends the legs, and does not lift the back, when a step lets the feet go below the floor", () => {
    const legs = ["hips: extend 20", "knees: flex 90"];
    const phases = solve([[...ARMS, ...legs, "ground-lock: back", "reach: feet floor"], ARMS, [...ARMS, "ground-lock: back"]]);
    for (const phase of phases) {
      expect(heightOf(phase, "chest") - heightOf(floor!, "chest")).toBeCloseTo(TOP, 2);
      expect(phase.meshMinY).toBeGreaterThan(-0.001);
    }
  });

  it("has the pad under the whole trunk, and the knees past its end", () => {
    const [set] = solve([[...ARMS, ...LEGS, "ground-lock: back", "reach: feet floor"]]);
    const pad = new THREE.Box3().setFromObject(buildProps(["bench"]).group.getObjectByName("bench-pad")!);
    const along = (bone: string): number => set!.bones.get(bone)![2];
    for (const bone of ["pelvis", "chest", "head"]) {
      expect(along(bone)).toBeGreaterThan(pad.min.z);
      expect(along(bone)).toBeLessThan(pad.max.z);
    }
    for (const bone of ["knee_left", "knee_right"]) expect(along(bone)).toBeGreaterThan(pad.max.z);
  });
});
