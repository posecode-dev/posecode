import { describe, expect, it } from "vitest";
import { jointLabel, parseRepeat, parseSteps, peakTargets, summarize } from "./movement-facts.mjs";

const SOURCE = `posecode exercise "Reach"
  rig humanoid
  pose start = standing:
    elbows: flex 20
  step "Down" 1.5s settle:
    knee_left: flex 95   # deep
    shoulders: flex 70
    reach: hand_left ankle_left
    ground-lock: feet
    cue "Bend: slowly"
  step "Up" 1s drive:
    knee_left: flex 0
    shoulders: flex 90
  repeat 4`;

describe("movement facts", () => {
  it("reads steps, targets, contacts, and cues, but not start-pose overrides", () => {
    const [down, up] = parseSteps(SOURCE);
    expect(down).toMatchObject({ name: "Down", seconds: 1.5, easing: "settle", cue: "Bend: slowly" });
    expect(down.targets).toEqual([
      { joint: "knee_left", action: "flex", degrees: 95 },
      { joint: "shoulders", action: "flex", degrees: 70 },
    ]);
    expect(down.contacts).toEqual([
      { kind: "reach", value: "hand_left ankle_left" },
      { kind: "ground-lock", value: "feet" },
    ]);
    expect(up.cue).toBe("");
    expect(parseRepeat(SOURCE)).toBe(4);
    expect(parseRepeat("")).toBe(1);
  });

  it("keeps one peak per joint and ignores returns to zero", () => {
    expect(peakTargets(parseSteps(SOURCE)).map((t) => t.degrees)).toEqual([95, 90]);
  });

  it("writes a factual summary", () => {
    expect(jointLabel("knee_left")).toBe("left knee");
    expect(summarize("Reach", SOURCE)).toBe(
      "This Reach animation has 2 phases and takes 2.5 seconds per repetition. Its largest joint targets are left knee flex 95°, shoulders flex 90°.",
    );
  });
});
