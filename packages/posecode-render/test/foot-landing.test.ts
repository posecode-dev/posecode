import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { doc, largest, RATE, solveClip, type Frame } from "./solve-clip.js";

const BACK = ["hip_right: extend 15", "knee_right: flex 40", "ankle_right: plantarflex 10", "ground-lock: foot_left"];
const DOWN = ["hip_left: flex 60", "knee_left: flex 75", "hip_right: extend 10", "knee_right: flex 80", "ground-lock: foot_left, toe_right"];
const HOME = ["hips: flex 0", "knees: flex 0", "ankles: dorsiflex 0"];
const SWING = [...HOME, "ground-lock: foot_left"];
const FEET = [...HOME, "ground-lock: feet"];

const flat = (a: THREE.Vector3, b: THREE.Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);
const endOf = (frames: Frame[], step: number): Frame => frames[step * RATE - 1]!;

describe("a foot that lands beside a held foot", () => {
  const lunge = solveClip(doc("standing", [BACK, DOWN, [...DOWN, "spine: flex 10"], SWING, FEET]), 0);

  it("does not move the body when the contact starts or ends", () => {
    expect(largest(lunge, (a, b) => a.root.distanceTo(b.root))).toBeLessThan(0.015);
  });

  it("keeps the held foot in its place", () => {
    for (const step of [1, 2, 3, 4, 5]) {
      expect(flat(endOf(lunge, step).ankles.left, lunge[0]!.ankles.left)).toBeLessThan(0.005);
    }
  });

  it("holds the landed foot where it landed, and back at the start when it returns", () => {
    const landed = endOf(lunge, 2).toes.right;
    expect(flat(landed, lunge[0]!.toes.right)).toBeGreaterThan(0.3);
    expect(flat(endOf(lunge, 3).toes.right, landed)).toBeLessThan(0.005);
    expect(flat(endOf(lunge, 5).ankles.right, lunge[0]!.ankles.right)).toBeLessThan(0.005);
  });

  it("lowers the heel of a landed foot without a jump", () => {
    const stance = ["hip_right: extend 15", "hip_left: flex 15", "knees: flex 5"];
    const frames = solveClip(doc("standing", [
      [...stance, "ground-lock: foot_left"],
      [...stance, "ankle_right: plantarflex 10", "ground-lock: foot_left, toe_right"],
      [...stance, "ankle_right: dorsiflex 0", "ground-lock: feet"],
    ]), 0);
    expect(largest(frames.slice(RATE), (a, b) => a.root.distanceTo(b.root))).toBeLessThan(0.01);
    // The leg angles stay, but the ankle moves back about 4 cm as the heel comes down. The feet share that.
    expect(flat(endOf(frames, 3).toes.right, endOf(frames, 2).toes.right)).toBeLessThan(0.025);
  });

  it("does not move the body when a lifted foot comes down far from its first place", () => {
    const frames = solveClip(doc("standing", [
      ["hip_right: extend 20", "knee_right: flex 90", "ground-lock: foot_left"],
      ["hip_right: flex 40", "knee_right: flex 0", "ground-lock: feet"],
      ["hip_right: flex 40", "knee_right: flex 0", "ground-lock: feet"],
    ]), 0);
    expect(largest(frames, (a, b) => a.root.distanceTo(b.root))).toBeLessThan(0.015);
  });

  it("keeps the ankle behind the toes when the sole points back", () => {
    const frames = solveClip(doc("standing", [
      ["hip_right: extend 10", "knee_right: flex 40", "ground-lock: foot_left"],
      ["hip_left: flex 80", "knee_left: flex 60", "hip_right: extend 20", "knee_right: flex 90", "ankle_right: dorsiflex 0", "ground-lock: foot_left, toe_right"],
    ]), 0);
    const plant = frames.at(-1)!.plants;
    const length = (at: typeof plant): number => at.get("toe_right")!.z - at.get("ankle_right")!.z;
    expect(length(plant)).toBeCloseTo(length(frames[0]!.plants), 3);
  });

  it("lets the other foot follow from the new place", () => {
    const frames = solveClip(doc("standing", [
      ["hip_right: flex 25", "ground-lock: foot_left"],
      ["hip_right: flex 25", "ground-lock: feet"],
      ["hip_right: flex 25", "ground-lock: foot_right"],
      [...HOME, "ground-lock: foot_right"],
      FEET,
    ]), 0);
    const step = (side: "left" | "right"): number => endOf(frames, 5).ankles[side].z - frames[0]!.ankles[side].z;
    expect(step("right")).toBeGreaterThan(0.2);
    expect(step("left")).toBeCloseTo(step("right"), 2);
  });
});

describe("feet that do not land beside a held foot", () => {
  it("keeps the start place when both feet land together", () => {
    const frames = solveClip(doc("standing", [["hips: abduct 20"], [...HOME, "hips: abduct 0", "ground-lock: feet"]]), 0);
    expect(flat(endOf(frames, 2).ankles.left, frames[0]!.ankles.left)).toBeLessThan(0.005);
  });
});
