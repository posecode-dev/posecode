import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { BODIES } from "./body.js";
import { readClip, type Clip } from "./clip.js";
import { makeClip, rows, turn, type PoseMap } from "./fixtures.js";
import { runForm, summarize, type FormRun } from "./run.js";
import { sceneOf } from "./scene.js";

const LYING = -90;
const EQUIPMENT = { rig: "body-grip-male", prop: "bar-heavy", pieces: [["gym-olympic-flat-bench", 0, 0, 0, 0, 0, 0, 1]] };

/** The matrix of a joint that turns, with one point of the rest body at a place in the room. */
function placed(q: THREE.Quaternion, rest: THREE.Vector3, at: THREE.Vector3): number[] {
  return rows(q, at.clone().sub(rest.clone().applyQuaternion(q)).toArray());
}

/**
 * A body on its back with the feet down. `press` opens the elbows to the side
 * below upright forearms, `bridge` tips the trunk up around the shoulders.
 */
function lying(press: number, bridge = 0): PoseMap {
  const { rest } = BODIES["body-grip-male"];
  const trunk = turn(LYING - bridge);
  const middle = (point: string): THREE.Vector3 => rest[`${point}L`]!.clone().setX(0);
  const shoulders = new THREE.Vector3(0, 0.55, -0.3);
  const inRoom = (point: THREE.Vector3): THREE.Vector3 => point.clone().sub(middle("shoulder")).applyQuaternion(trunk).add(shoulders);
  return Object.fromEntries([
    ...["pelvis", "chest", "head"].map((joint) => [joint, placed(trunk, middle("shoulder"), shoulders)]),
    ...["L", "R"].flatMap((side) => {
      const shoulder = rest[`shoulder${side}`]!;
      const elbow = rest[`elbow${side}`]!;
      const upper = turn(180, 0, (side === "L" ? -1 : 1) * (10 + press));
      const elbowAt = elbow.clone().sub(shoulder).applyQuaternion(upper).add(inRoom(shoulder));
      return [
        [`thigh${side}`, placed(turn(-75), rest[`hip${side}`]!, inRoom(rest[`hip${side}`]!))],
        [`shin${side}`, rows(turn(5))], [`foot${side}`, rows(turn(0))],
        [`upper${side}`, placed(upper, shoulder, inRoom(shoulder))],
        ...["fore0", "fore1", "fore2"].map((joint) => [`${joint}${side}`, placed(turn(180), elbow, elbowAt)]),
        [`grip${side}`, rows(turn(0))],
      ];
    }),
  ]);
}
const clipOf = (poses: PoseMap[], header: Record<string, unknown> = EQUIPMENT): Clip =>
  readClip(makeClip({ depth: [0, 0.25, 0.5, 0.75, 1], paths: { good: poses }, header }));
const pressOf = (run: FormRun) => run.frames.map(({ press }) => press);

describe("a bench press clip", () => {
  const run = runForm(clipOf([lying(0), lying(60)]), "good", "from-source");

  it("lies on a bench, with the back held and the feet on the floor", () => {
    expect(run.errors).toBe(0);
    expect(run.document).toContain("prop bench");
    expect(run.document).toContain("pose start = supine:");
    expect(run.document).toContain("ground-lock: back");
    expect(run.document).toContain("reach: foot_left floor");
  });

  it("keeps the directions of the arms and the trunk", () => {
    for (const { segmentError } of run.frames) {
      for (const part of ["upperArm", "forearm", "trunk"]) expect(segmentError[part]).toBeLessThan(0.1);
    }
  });

  it("lowers the wrists as the source does, and level", () => {
    const press = pressOf(run);
    const drop = (body: "source" | "solved"): number => press[0]![body].height - press.at(-1)![body].height;
    expect(drop("source")).toBeGreaterThan(0.05);
    expect(drop("solved")).toBeCloseTo(drop("source"), 1);
    for (const { solved } of press) expect(solved.tilt).toBeLessThan(0.001);
  });

  it("asks for more forearm turn than the rig allows, and says so", () => {
    expect(summarize(run).clamps["elbow_left pronate"]!.limits).toEqual([84]);
  });

  it("lifts the hips when the trunk tips towards the head", () => {
    const press = pressOf(runForm(clipOf([lying(0), lying(0, 12)]), "good", "from-source"));
    expect(press.at(-1)!.source.hips - press[0]!.source.hips).toBeGreaterThan(0.05);
    // Less than the source: the pelvis of the rig does not tip back, so only the spine does this.
    expect(press.at(-1)!.solved.hips - press[0]!.solved.hips).toBeGreaterThan(0.03);
  });
});

describe("sceneOf", () => {
  it("leaves a standing body on the floor", () => {
    expect(sceneOf(readClip(makeClip()))).toMatchObject({ startPose: "standing", bench: false, holdsBar: false });
  });

  it("rejects a body that lies with the head to the front", () => {
    const turned = { pelvis: rows(turn(0, 180).multiply(turn(LYING))) };
    expect(() => sceneOf(clipOf([turned, turned]))).toThrow(/head to the back/);
  });

  it("rejects a body that lies with no bench, or stands on one", () => {
    expect(() => sceneOf(clipOf([lying(0), lying(0)], { rig: "body-grip-male" }))).toThrow(/needs a bench/);
    expect(() => sceneOf(clipOf([{}, {}]))).toThrow(/needs a bench/);
  });
});
