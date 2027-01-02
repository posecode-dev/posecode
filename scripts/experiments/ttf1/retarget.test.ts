import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { parse } from "posecode-parser";
import { buildMannequin, buildTimeline } from "posecode-render";
import { JOINTS, type JointName } from "./body.js";
import { retarget, REST_FRAMES } from "./retarget.js";
import { toPosecode } from "./document.js";
import { IDENTITY, rows, turn } from "./fixtures.js";
import type { Pose } from "./clip.js";

const pose = (changes: Partial<Record<JointName, number[]>> = {}): Pose =>
  new Map(JOINTS.map((joint) => [joint, changes[joint] ?? IDENTITY]));

/** World orientations of the Posecode rig for a document, as source matrices. */
const SOURCE_OF: Record<string, JointName> = {
  pelvis: "pelvis", spine: "chest", neck: "head",
  hip_right: "thighL", knee_right: "shinL", ankle_right: "footL", shoulder_right: "upperL", elbow_right: "fore0L",
  hip_left: "thighR", knee_left: "shinR", ankle_left: "footR", shoulder_left: "upperR", elbow_left: "fore0R",
};

function sourcePoseOf(source: string): { pose: Pose; quaternions: Map<string, THREE.Quaternion> } {
  const { ir, errors, warnings } = parse(source);
  expect(errors).toEqual([]);
  expect(warnings).toEqual([]);
  const rig = buildMannequin();
  buildTimeline(ir!).sample(0, rig.bones);
  rig.root.updateMatrixWorld(true);
  const quaternions = new Map([...rig.bones].map(([id, node]) => [id, node.getWorldQuaternion(new THREE.Quaternion())]));
  const changes = Object.fromEntries(Object.entries(SOURCE_OF).map(([bone, joint]) => [
    joint,
    rows(quaternions.get(bone)!.clone().multiply(REST_FRAMES["body-palm-male"][joint]!.clone().invert())),
  ]));
  return { pose: pose(changes), quaternions };
}

describe("retarget", () => {
  it("turns the source rest pose into an almost neutral stance", () => {
    const { angles } = retarget(pose(), "body-palm-male");
    expect(angles.get("knee_left")!.x).toBeLessThan(5);
    expect(Math.abs(angles.get("ankle_left")!.x)).toBeLessThan(5);
    expect(angles.get("pelvis")!.x).toBeCloseTo(0);
  });

  it("maps the source R side (positive x) to the left of the body", () => {
    const { angles } = retarget(pose({ shinR: rows(turn(60)), footR: rows(turn(60)) }), "body-palm-male");
    expect(angles.get("knee_left")!.x).toBeGreaterThan(55);
    expect(angles.get("knee_right")!.x).toBeLessThan(5);
  });

  it("gives the unclamped ankle angle a flat foot needs under a tilted shin", () => {
    const { angles } = retarget(pose({ thighL: rows(turn(-40)), shinL: rows(turn(30)) }), "body-palm-male");
    expect(angles.get("ankle_right")!.x).toBeLessThan(-25);
  });

  it("reports rotation on the axes that the Posecode rig does not have", () => {
    // The resting source leg leans outward, so a flat foot already needs some roll.
    const rest = retarget(pose(), "body-palm-male").dropped.get("ankle_right")!.z;
    const rolled = retarget(pose({ footL: rows(turn(0, 0, 12)) }), "body-palm-male").dropped.get("ankle_right")!.z;
    expect(rolled - rest).toBeCloseTo(12, 0);
  });

  it("recovers an asymmetric pose through the parser and the rig", () => {
    const authored = `posecode exercise "Fixture"
  rig humanoid
  pose start = standing:
    pelvis: hinge 30
    spine: flex 8
    neck: extend 12
    hip_left: flex 70
    hip_left: abduct 15
    hip_left: rotate-out 10
    hip_right: flex 25
    hip_right: abduct 5
    knee_left: flex 80
    knee_right: flex 35
    ankle_left: dorsiflex 9
    ankle_right: plantarflex 20
    shoulder_left: flex 60
    shoulder_left: abduct 10
    shoulder_right: flex 20
    elbow_left: flex 40
    elbow_right: flex 15
  step "Hold" 1s linear:
    hold neutral
  repeat 1
`.replace("    hold neutral\n", "    knee_left: flex 80\n");
    const { pose: source, quaternions } = sourcePoseOf(authored);
    const frame = retarget(source, "body-palm-male");
    const { ir, errors, warnings } = parse(toPosecode("Back", [{ time: 0, angles: frame.angles, contacts: [] }, { time: 1, angles: frame.angles, contacts: ["feet"] }]));
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    const rig = buildMannequin();
    buildTimeline(ir!).sample(0, rig.bones);
    rig.root.updateMatrixWorld(true);
    const axis = new THREE.Vector3(0, -1, 0);
    for (const bone of Object.keys(SOURCE_OF)) {
      const actual = axis.clone().applyQuaternion(rig.bones.get(bone)!.getWorldQuaternion(new THREE.Quaternion()));
      const wanted = axis.clone().applyQuaternion(quaternions.get(bone)!);
      expect(THREE.MathUtils.radToDeg(actual.angleTo(wanted)), bone).toBeLessThan(0.1);
    }
  });
});

describe("toPosecode", () => {
  it("keeps the requested angle in the text, so the parser does and reports the clamp", () => {
    const { angles } = retarget(pose({ thighL: rows(turn(-40)), shinL: rows(turn(30)) }), "body-palm-male");
    const text = toPosecode("Clamp", [{ time: 0, angles, contacts: [] }, { time: 0.5, angles, contacts: ["feet"] }]);
    const { ir, warnings } = parse(text);
    const warning = warnings.find((w) => w.joint === "ankle_right")!;
    expect(warning).toMatchObject({ action: "dorsiflex", clamped: 15 });
    expect(warning.requested).toBeGreaterThan(25);
    expect(ir!.phases).toHaveLength(1);
    expect(ir!.phases[0]!.groundLock).toEqual(["feet"]);
  });

  it("leaves the contact out on request", () => {
    const { angles } = retarget(pose(), "body-palm-male");
    expect(toPosecode("Free", [{ time: 0, angles, contacts: [] }, { time: 1, angles, contacts: [] }])).not.toContain("ground-lock");
  });
});
