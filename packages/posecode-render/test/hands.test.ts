/** Hand placement: whole-arm solving, floor palms, and bar grips. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { eulerRomFor, parse, type GripTarget } from "posecode-parser";
import { solveArm } from "../src/arm-solver.js";
import { alignFloorContacts, wrapGrip } from "../src/contacts.js";
import { gripContactPoint, solveGrips } from "../src/hands.js";
import { buildMannequin, type Mannequin } from "../src/mannequin.js";
import { buildProps } from "../src/props.js";
import { readTrunkEuler } from "../src/scapula.js";
import { buildTimeline } from "../src/timeline.js";

const DEG = Math.PI / 180;
const SIDES = ["left", "right"] as const;
type Side = (typeof SIDES)[number];
const DOWN = new THREE.Vector3(0, -1, 0);

const pos = (m: Mannequin, id: string): THREE.Vector3 =>
  m.bones.get(id)!.getWorldPosition(new THREE.Vector3());
const axisOf = (m: Mannequin, id: string, axis: THREE.Vector3): THREE.Vector3 =>
  axis.clone().applyQuaternion(m.bones.get(id)!.getWorldQuaternion(new THREE.Quaternion()));
const palm = (m: Mannequin, side: Side): THREE.Vector3 =>
  axisOf(m, `wrist_${side}`, new THREE.Vector3(0, 0, 1));
const thumb = (m: Mannequin, side: Side): THREE.Vector3 =>
  axisOf(m, `wrist_${side}`, new THREE.Vector3(side === "left" ? 1 : -1, 0, 0));

/** Every arm joint must sit in its configured box, in one of its Euler forms. */
function expectArmInRom(m: Mannequin, label: string): void {
  const euler = new THREE.Euler();
  for (const side of SIDES) {
    for (const joint of ["shoulder", "elbow", "wrist"]) {
      const id = `${joint}_${side}`;
      const rom = eulerRomFor(id)!;
      readTrunkEuler(m.bones.get(id)!, euler);
      const { x, y, z } = euler;
      const turn = 2 * Math.PI;
      const forms = [[x, y, z], [x + Math.PI, Math.PI - y, z + Math.PI]].map((form) =>
        form.map((angle) => angle - turn * Math.round(angle / turn)));
      const fits = forms.some((form) => (["x", "y", "z"] as const).every((axis, i) =>
        [0, turn, -turn].some((shift) =>
          form[i]! + shift >= rom[axis].min * DEG - 1e-3 &&
          form[i]! + shift <= rom[axis].max * DEG + 1e-3)));
      expect(fits, `${label}: ${id} ${[x, y, z].map((v) => (v / DEG).toFixed(1))}`).toBe(true);
    }
  }
}

function example(id: string) {
  const { ir } = parse(
    readFileSync(new URL(`../../../spec/examples/${id}.posecode`, import.meta.url), "utf8"),
  );
  const timeline = buildTimeline(ir!);
  const { anchors } = buildProps(ir!.props);
  const resolve = ({ anchor }: GripTarget): THREE.Vector3 | null => anchors.get(anchor)?.clone() ?? null;
  const m = buildMannequin();
  const rest = m.root.position.clone();
  const poseAt = (time: number): GripTarget[] => {
    for (const bone of m.bones.values()) bone.quaternion.identity();
    m.root.position.copy(rest);
    const { grips } = timeline.sample(time, m.bones);
    solveGrips(m, grips, resolve);
    return grips;
  };
  const endOf = (name: string): GripTarget[] =>
    poseAt(timeline.segments.find((segment) => segment.name === name)!.end - 1e-4);
  return { m, timeline, resolve, poseAt, endOf };
}

describe("solveArm", () => {
  it("puts the hand on target facing the right way, inside ROM", () => {
    for (const side of SIDES) {
      const m = buildMannequin();
      const sign = side === "left" ? 1 : -1;
      const target = pos(m, `shoulder_${side}`).add(new THREE.Vector3(0.05 * sign, -0.2, 0.35));
      const inward = new THREE.Vector3(-sign, 0, 0);
      const solved = solveArm(m, side, {
        local: new THREE.Vector3(),
        target,
        palm: DOWN,
        palmWeight: 1,
        thumb: inward,
        thumbWeight: 1,
      });
      expect(solved).toBe(true);
      expect(pos(m, `wrist_${side}`).distanceTo(target)).toBeLessThan(0.005);
      expect(palm(m, side).angleTo(DOWN) / DEG).toBeLessThan(35);
      expect(thumb(m, side).angleTo(inward) / DEG).toBeLessThan(35);
      expectArmInRom(m, side);
    }
  });

  it("reads a forearm supinated past 90° without flipping the elbow", () => {
    const m = buildMannequin();
    m.bones.get("elbow_left")!.rotation.set(-60 * DEG, 92 * DEG, 0);
    m.root.updateMatrixWorld(true);
    const target = pos(m, "wrist_left");
    solveArm(m, "left", {
      local: new THREE.Vector3(),
      target,
      palm: palm(m, "left"),
      palmWeight: 1,
      thumb: thumb(m, "left"),
      thumbWeight: 1,
    });
    expect(pos(m, "wrist_left").distanceTo(target)).toBeLessThan(0.005);
    expectArmInRom(m, "supinated");
  });

  it("reports a rig without the arm instead of throwing", () => {
    const m = buildMannequin();
    m.bones.delete("wrist_left");
    const v = new THREE.Vector3(0, 0, 1);
    expect(solveArm(m, "left", { local: v, target: v, palm: v, palmWeight: 1, thumb: v, thumbWeight: 1 })).toBe(false);
  });
});

describe("floor palms", () => {
  const plank = (): Mannequin => {
    const m = buildMannequin();
    m.root.rotation.x = 80 * DEG;
    for (const side of SIDES) m.bones.get(`shoulder_${side}`)!.rotation.x = -80 * DEG;
    m.root.updateMatrixWorld(true);
    alignFloorContacts(m, [], [{ effector: "hands", anchor: "floor" }]);
    return m;
  };

  it("lays the hand down with fingers ahead and thumbs inward", () => {
    const m = plank();
    for (const side of SIDES) {
      expect(palm(m, side).angleTo(DOWN) / DEG, side).toBeLessThan(30);
      const fingers = axisOf(m, `wrist_${side}`, DOWN);
      expect(fingers.z, side).toBeGreaterThan(0.7);
      expect(thumb(m, side).x * (side === "left" ? -1 : 1), side).toBeGreaterThan(0.7);
    }
    expectArmInRom(m, "plank");
  });

  it("keeps the fingers level with the floor when the wrist runs out of range", () => {
    const m = plank();
    for (const side of SIDES) {
      const id = `middle_${side}`;
      const digit = axisOf(m, id, m.bones.get(id)!.position.clone().normalize());
      expect(Math.abs(Math.asin(digit.y)) / DEG, side).toBeLessThan(8);
    }
  });

  it("leaves authored fingers alone", () => {
    const m = buildMannequin();
    m.bones.get("index_left")!.rotation.x = -1;
    alignFloorContacts(m, [], [{ effector: "hands", anchor: "floor" }], [], new Set(["index_left"]));
    expect(m.bones.get("index_left")!.rotation.x).toBeCloseTo(-1, 6);
  });
});

describe("bar grips", () => {
  it.each([
    ["pull-up", "Hang"],
    ["pull-up", "Pull up"],
    ["chin-up", "Hang"],
    ["chin-up", "Pull up"],
    ["scapular-pull-up", "Set the shoulders"],
    ["triceps-dips", "Support"],
    ["triceps-dips", "Lower"],
  ])("%s / %s holds the bar in the fist, not at the wrist", (id, phase) => {
    const { m, resolve, endOf } = example(id);
    const grips = endOf(phase);
    expect(grips).toHaveLength(2);
    for (const grip of grips) {
      const anchor = resolve(grip)!;
      expect(gripContactPoint(m, grip)!.distanceTo(anchor), grip.effector).toBeLessThan(0.015);
      const wrist = pos(m, grip.effector.replace("hand", "wrist"));
      expect(wrist.distanceTo(anchor), grip.effector).toBeGreaterThan(0.03);
    }
    expectArmInRom(m, `${id} ${phase}`);
  });

  it.each([
    ["pull-up", -1, 1],
    ["chin-up", 1, -1],
  ])("%s lays the knuckles along the bar", (id, outward, front) => {
    const { m, endOf } = example(id);
    endOf("Hang");
    for (const side of SIDES) {
      expect(thumb(m, side).x * (side === "left" ? 1 : -1) * outward, side).toBeGreaterThan(0.85);
      expect(palm(m, side).z * front, side).toBeGreaterThan(0.6);
    }
  });

  it("follows a figure that has turned to face the other way", () => {
    const { m, timeline, resolve } = example("pull-up");
    const hang = timeline.segments.find((segment) => segment.name === "Hang")!;
    const { grips } = timeline.sample(hang.end - 1e-4, m.bones);
    m.root.rotation.y = Math.PI;
    const crossed = grips.map((grip) => ({
      ...grip,
      anchor: grip.anchor.endsWith("left") ? "bar_right" : "bar_left",
    }));
    solveGrips(m, crossed, resolve);
    for (const side of SIDES) expect(palm(m, side).z, side).toBeLessThan(-0.6);
  });

  it.each(["pull-up", "chin-up", "triceps-dips"])("%s never snaps between frames", (id) => {
    const { m, timeline, poseAt } = example(id);
    const joints = SIDES.flatMap((side) => ["shoulder", "elbow", "wrist"].map((j) => `${j}_${side}`));
    const read = (): THREE.Quaternion[] => joints.map((j) => m.bones.get(j)!.quaternion.clone());
    for (const segment of timeline.segments) {
      let previous: THREE.Quaternion[] | null = null;
      for (let time = segment.start + 1e-3; time < segment.end; time += 1 / 60) {
        if (poseAt(time).length === 0) break;
        const current = read();
        previous?.forEach((q, i) => {
          const step = q.angleTo(current[i]!) / DEG;
          expect(step, `${segment.name} ${joints[i]} at ${time.toFixed(2)}s`).toBeLessThan(12);
        });
        previous = current;
      }
    }
  });

  it("ignores a grip whose anchor does not resolve", () => {
    const m = buildMannequin();
    const before = m.root.position.clone();
    solveGrips(m, [{ effector: "hand_left", anchor: "nowhere" }], () => null);
    expect(m.root.position.equals(before)).toBe(true);
  });

  it("bends the shorter fingers less so they rest on the same bar", () => {
    const m = buildMannequin();
    wrapGrip(m, [{ effector: "hand_left", anchor: "bar_left" }]);
    const curl = (finger: string): number => -m.bones.get(`${finger}_left`)!.rotation.x;
    expect(curl("pinky")).toBeLessThan(curl("ring"));
    expect(curl("ring")).toBeLessThan(curl("middle"));
    expect(curl("pinky")).toBeGreaterThan(0.5);
  });
});
