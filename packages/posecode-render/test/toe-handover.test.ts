import { describe, expect, it } from "vitest";
import { doc, largest, solveClip } from "./solve-clip.js";

const UP = ["ankles: plantarflex 30", "ground-lock: toes"];
const DOWN = ["ankles: dorsiflex 0", "ground-lock: feet"];

describe("change between a flat foot and the toes", () => {
  it.each<[string, string, string[][]]>([
    ["heels come down", "standing", [UP, DOWN]],
    ["heels come down with turned-out feet", "first-position", [DOWN, UP, DOWN]],
    ["a turned-out foot goes up", "standing", [["hips: rotate-out 45", "ground-lock: feet"], UP]],
    ["a tiptoe foot changes its contact to the toes", "standing", [["ankles: plantarflex 30", "ground-lock: feet"], ["ground-lock: toes"]]],
    ["a tiptoe foot changes its contact to the whole foot", "standing", [UP, ["ground-lock: feet"], ["ground-lock: feet"]]],
  ])("does not jump when %s", (_, pose, steps) => {
    const frames = solveClip(doc(pose, steps));
    expect(largest(frames, (a, b) => a.root.distanceTo(b.root))).toBeLessThan(0.01);
    expect(largest(frames, (a, b) => Math.abs(a.ankleDeg - b.ankleDeg))).toBeLessThan(2);
  });

  it("keeps a carried tiptoe angle through the change", () => {
    const frames = solveClip(doc("standing", [UP, ["ground-lock: feet"], ["ground-lock: feet"]]));
    expect(Math.min(...frames.map(({ ankleDeg }) => ankleDeg))).toBeGreaterThan(29.9);
  });
});
