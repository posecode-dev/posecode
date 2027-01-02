import { describe, expect, it } from "vitest";
import { readClip } from "./clip.js";
import { makeClip, rows, turn, type PoseMap } from "./fixtures.js";
import { runForm, summarize } from "./run.js";

/** A leg bend with the shin tilted forward, and the foot pitched or flat. */
const bend = (shin: number, foot: number): PoseMap => Object.fromEntries(["L", "R"].flatMap((side) => [
  [`thigh${side}`, rows(turn(-40))], [`shin${side}`, rows(turn(shin))], [`foot${side}`, rows(turn(foot))],
]));
const clipOf = (shin: number, foot: number, rig = "body-palm-male") =>
  readClip(makeClip({ depth: [0, 0.25, 0.5, 0.75, 1], paths: { good: [{}, bend(shin, foot)] }, header: { rig } }));

describe("runForm", () => {
  it("keeps a flat foot flat while the ankle stays inside its range", () => {
    const summary = summarize(runForm(clipOf(8, 0), "good", "ground-lock"));
    expect(summary.errors).toBe(0);
    expect(summary.clamps).toEqual({});
    expect(summary.heelLift.source).toBeLessThan(0.01);
    expect(summary.heelLift.solved).toBeLessThan(0.01);
  });

  it("separates a heel that the range of motion lifts from the source and the conversion", () => {
    const summary = summarize(runForm(clipOf(45, 0), "good", "ground-lock"));
    expect(summary.clamps["ankle_left dorsiflex"]!.limits).toEqual([35]);
    expect(summary.heelLift.source).toBeLessThan(0.01);
    expect(summary.heelLift.retargetOnly).toBeLessThan(0.01);
    expect(summary.heelLift.solved).toBeGreaterThan(0.03);
  });

  it("shows that ground-lock flattens a lifted heel and a free foot keeps it", () => {
    const clip = clipOf(8, 12);
    expect(summarize(runForm(clip, "good", "ground-lock")).heelLift.solved).toBeLessThan(0.01);
    expect(summarize(runForm(clip, "good", "no-contact")).heelLift.solved).toBeGreaterThan(0.03);
  });

  it("takes the contact of each foot from the source", () => {
    const lifted = runForm(clipOf(8, 12), "good", "from-source");
    expect(lifted.document).toContain("ground-lock: toe_left, toe_right");
    const { heelLift } = summarize(lifted);
    expect(heelLift.solved).toBeCloseTo(heelLift.retargetOnly, 2);
    const flat = runForm(clipOf(8, 0), "good", "from-source");
    expect(flat.document).toContain("ground-lock: foot_left, foot_right");
    expect(flat.document).not.toContain("toe_");
    expect(summarize(flat).heelLift.solved).toBeLessThan(0.01);
  });

  it("uses the rest pose of the body in the clip", () => {
    const flat = summarize(runForm(clipOf(8, 0, "body-palm-female"), "good", "from-source"));
    expect(flat.segmentErrorDeg).toBeLessThan(0.1);
    expect(flat.heelLift.solved).toBeLessThan(0.01);
    const lift = (rig: string) => summarize(runForm(clipOf(8, 12, rig), "good", "from-source")).heelLift;
    // The female foot is shorter, so the same tilt lifts its heel less.
    expect(lift("body-palm-female").source).toBeLessThan(lift("body-palm-male").source - 0.005);
    expect(lift("body-palm-female").solved).toBeCloseTo(lift("body-palm-male").solved, 2);
  });

  it("plants a split stance on the front sole and the back toes", () => {
    const stance: PoseMap = {
      thighR: rows(turn(-75)), shinR: rows(turn(22)), footR: rows(turn(0)),
      thighL: rows(turn(-7)), shinL: rows(turn(98)), footL: rows(turn(48)),
    };
    const clip = readClip(makeClip({ depth: [0, 0.5, 1], paths: { good: [stance, stance] } }));
    const run = runForm(clip, "good", "from-source");
    expect(run.document).toContain("ground-lock: foot_left, toe_right");
    const { clamps, startClamps } = summarize(run);
    // The steps have a contact and use the loaded limit. The start pose cannot declare one.
    expect(clamps["ankle_right dorsiflex"]).toMatchObject({ frames: 2, limits: [35] });
    expect(clamps["ankle_left dorsiflex"]).toBeUndefined();
    expect(startClamps).toEqual(["ankle_left dorsiflex", "ankle_right dorsiflex"]);
  });

  it("does not add movement that the source does not have", () => {
    const summary = summarize(runForm(clipOf(8, 0), "good", "ground-lock"));
    expect(summary.segmentErrorDeg).toBeLessThan(0.1);
    expect(summary.floorError).toBeLessThan(0.001);
    expect(summary.jump.solved).toBeLessThan(2 * summary.jump.source);
  });
});
