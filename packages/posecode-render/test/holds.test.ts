/** Taking hold: weighted grips, a hand on a limb, fists, and resting forearms. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { parse, type GripTarget } from "posecode-parser";
import { aimHead, alignFloorContacts, formFists } from "../src/contacts.js";
import { measureSelfCollisions } from "../src/depenetrate.js";
import { fistHolds, fistWeight } from "../src/fist-hold.js";
import { gripCloseWeight, gripTravelWeight } from "../src/grip-fit.js";
import {
  handHolds,
  holdLimb,
  legHoldingHands,
  limbHoldOf,
  solveGrips,
  type HeldGrip,
} from "../src/hands.js";
import { buildMannequin, type Mannequin } from "../src/mannequin.js";
import { buildProps } from "../src/props.js";
import { reachContactPoint, reachLandmarkPoint } from "../src/reach.js";
import { buildTimeline } from "../src/timeline.js";

const DEG = Math.PI / 180;
const exampleSource = (id: string): string =>
  readFileSync(new URL(`../../../spec/examples/${id}.posecode`, import.meta.url), "utf8");
const pos = (m: Mannequin, id: string): THREE.Vector3 =>
  m.bones.get(id)!.getWorldPosition(new THREE.Vector3());

function example(id: string) {
  const { ir } = parse(exampleSource(id));
  const timeline = buildTimeline(ir!);
  const { anchors } = buildProps(ir!.props);
  const resolve = ({ anchor }: GripTarget): THREE.Vector3 | null => anchors.get(anchor)?.clone() ?? null;
  const segment = (name: string) => timeline.segments.find((s) => s.name === name)!;
  return { timeline, resolve, segment };
}

describe("taking and letting go of a bar", () => {
  it("fades a grip in across the phase that takes it", () => {
    const { timeline, segment } = example("pull-up");
    const m = buildMannequin();
    const hang = segment("Hang");
    const weights = [0.1, 0.5, 0.9, 1].map((share) => {
      const time = hang.start + (hang.end - hang.start) * share - 1e-4;
      return timeline.sample(time, m.bones).grips.map((grip) => grip.weight);
    });
    expect(weights[0]![0]).toBeGreaterThan(0);
    expect(weights[0]![0]).toBeLessThan(weights[1]![0]!);
    expect(weights[1]![0]).toBeLessThan(weights[2]![0]!);
    expect(weights[3]![0]).toBeCloseTo(1, 2);
  });

  it("moves the body to the bar a little at a time, never in one frame", () => {
    const { resolve } = example("pull-up");
    const rootAt = (weight: number): THREE.Vector3 => {
      const m = buildMannequin();
      const grips: HeldGrip[] = ["left", "right"].map((side) =>
        ({ effector: `hand_${side}`, anchor: `bar_${side}`, weight }));
      solveGrips(m, grips, resolve);
      return m.root.position.clone();
    };
    const free = buildMannequin().root.position.clone();
    const held = rootAt(1);
    const whole = free.distanceTo(held);
    expect(whole).toBeGreaterThan(0.1);
    expect(rootAt(0).distanceTo(free)).toBeLessThan(1e-6);
    const steps = Array.from({ length: 61 }, (_, i) => rootAt(i / 60));
    const largest = Math.max(...steps.slice(1).map((at, i) => at.distanceTo(steps[i]!)));
    // Sixty frames to cover the distance: no frame takes more than a twelfth.
    expect(largest).toBeLessThan(whole / 12);
    expect(rootAt(0.7).distanceTo(held)).toBeLessThan(1e-6);
  });

  it("brings the hand to the bar before the fingers close", () => {
    expect(gripTravelWeight(0)).toBe(0);
    expect(gripTravelWeight(0.7)).toBe(1);
    expect(gripCloseWeight(0.6)).toBe(0);
    expect(gripCloseWeight(1)).toBe(1);
    expect(gripCloseWeight(0.8)).toBeGreaterThan(0);
    expect(gripCloseWeight(0.8)).toBeLessThan(1);
  });
});

describe("a hand that holds a limb", () => {
  const quadStretch = (): Mannequin => {
    const { timeline, segment } = example("standing-quad-stretch");
    const m = buildMannequin();
    timeline.sample(segment("Catch the foot").end - 1e-4, m.bones);
    m.root.updateMatrixWorld(true);
    return m;
  };
  const reach = { effector: "hand_right", target: "ankle_right" };

  it("holds the shin above the ankle, on the skin and not in the bone", () => {
    const m = quadStretch();
    const hold = limbHoldOf(m, reach)!;
    expect(hold.side).toBe("right");
    expect(hold.target.distanceTo(pos(m, "ankle_right"))).toBeCloseTo(0.09, 3);
    expect(holdLimb(m, hold)).toBeLessThan(0.03);
    // The wrist stays outside the limb: about a palm and the shin's radius away.
    const fromAxis = pos(m, "wrist_right").sub(hold.target);
    fromAxis.addScaledVector(hold.axis, -fromAxis.dot(hold.axis));
    expect(fromAxis.length()).toBeGreaterThan(hold.radius);
    expect(reachContactPoint(m, reach.effector, reach.target)!.distanceTo(hold.target)).toBeLessThan(0.03);
    expect(reachLandmarkPoint(m, reach.effector, reach.target)!.distanceTo(hold.target)).toBeLessThan(1e-6);
  });

  it("stands part of the way there while the reach fades in", () => {
    const wristAt = (weight: number): THREE.Vector3 => {
      const m = quadStretch();
      holdLimb(m, limbHoldOf(m, { ...reach, weight })!);
      return pos(m, "wrist_right");
    };
    const free = pos(quadStretch(), "wrist_right");
    expect(wristAt(0).distanceTo(free)).toBeLessThan(1e-6);
    const part = wristAt(0.3);
    expect(part.distanceTo(free)).toBeGreaterThan(1e-4);
    expect(part.distanceTo(wristAt(1))).toBeGreaterThan(1e-4);
  });

  it("only treats a hand on a joint of the body as a hold", () => {
    const m = buildMannequin();
    expect(limbHoldOf(m, { effector: "hand_left", target: "floor" })).toBeNull();
    expect(limbHoldOf(m, { effector: "foot_left", target: "knee_right" })).toBeNull();
    expect(limbHoldOf(m, { effector: "hand_left", target: "pelvis" })).toBeNull();
    expect(legHoldingHands(m, [reach, { effector: "hand_left", target: "wrist_right" }])).toEqual(["right"]);
    expect(reachLandmarkPoint(m, "hand_left", "pelvis")!.distanceTo(pos(m, "pelvis"))).toBeLessThan(1e-6);
  });

  it("does not count the holding hand as a collision with the leg", () => {
    const m = quadStretch();
    holdLimb(m, limbHoldOf(m, reach)!);
    const depth = (holding: readonly ("left" | "right")[]): number =>
      measureSelfCollisions(m, holding).find(({ id }) => id === "self-collision:arm_right:body")!.depth;
    expect(depth([])).toBeGreaterThan(0.02);
    expect(depth(["right"])).toBeLessThan(depth([]));
  });

  it("closes an avatar's fingers on what the hand holds", () => {
    const m = quadStretch();
    const holds = handHolds(m, [{ effector: "hand_left", anchor: "bar_left", weight: 0.5 }], [reach]);
    expect(holds.map(({ side, weight }) => [side, weight])).toEqual([["left", 0.5], ["right", 1]]);
    expect(holds[1]!.radius).toBeGreaterThan(holds[0]!.radius);
  });
});

describe("fists", () => {
  it("reads a fist from the curl of the fingers and the thumb", () => {
    const m = buildMannequin();
    expect(fistWeight(m, "left")).toBe(0);
    formFists(m, new Set(["left"]));
    expect(fistWeight(m, "left")).toBe(1);
    expect(fistWeight(m, "right")).toBe(0);
    // Thumbs-up: the fingers are closed and the thumb is not.
    m.bones.get("thumb_left")!.rotation.set(0, 0, 0);
    expect(fistWeight(m, "left")).toBe(0);
  });

  it("leaves a hand that already holds something alone", () => {
    const m = buildMannequin();
    formFists(m, new Set(["left", "right"]));
    expect(fistHolds(m, new Set()).map(({ side, fist }) => [side, fist])).toEqual([
      ["left", true],
      ["right", true],
    ]);
    expect(fistHolds(m, new Set(["left"])).map(({ side }) => side)).toEqual(["right"]);
  });
});

describe("forearms on the floor", () => {
  const plank = () => {
    const { timeline, segment } = example("plank-hold");
    const m = buildMannequin();
    m.root.rotation.x = 80 * DEG;
    m.root.position.y = 0.5;
    const info = timeline.sample(segment("Hold").end - 1e-4, m.bones);
    m.root.updateMatrixWorld(true);
    return { m, info };
  };
  const wristRise = (m: Mannequin, side: string): number =>
    pos(m, `wrist_${side}`).y - pos(m, `elbow_${side}`).y;

  it("lays each forearm down with a little room for the hand", () => {
    const { m, info } = plank();
    alignFloorContacts(m, info.reaches, info.pins, info.groundLock);
    m.root.updateMatrixWorld(true);
    for (const side of ["left", "right"]) {
      expect(wristRise(m, side), side).toBeGreaterThan(0);
      expect(wristRise(m, side), side).toBeLessThan(0.05);
    }
  });

  it("changes nothing on a second pass", () => {
    const { m, info } = plank();
    alignFloorContacts(m, info.reaches, info.pins, info.groundLock);
    m.root.updateMatrixWorld(true);
    const first = wristRise(m, "left");
    alignFloorContacts(m, info.reaches, info.pins, info.groundLock);
    m.root.updateMatrixWorld(true);
    expect(wristRise(m, "left")).toBeCloseTo(first, 5);
  });
});

describe("looking at the bar while taking it", () => {
  const face = (m: Mannequin): THREE.Vector3 => new THREE.Vector3(0, 0, 1)
    .applyQuaternion(m.bones.get("head")!.getWorldQuaternion(new THREE.Quaternion()));
  const lookUp = (weight: number): THREE.Vector3 => {
    const m = buildMannequin();
    m.root.updateMatrixWorld(true);
    aimHead(m, pos(m, "head").add(new THREE.Vector3(0, 0.6, 0.6)), weight);
    m.root.updateMatrixWorld(true);
    return face(m);
  };

  it("turns the head in step with the weight", () => {
    const rest = face(buildMannequin());
    expect(lookUp(0).angleTo(rest)).toBeLessThan(1e-6);
    const half = lookUp(0.5).angleTo(rest);
    const full = lookUp(1).angleTo(rest);
    expect(half).toBeGreaterThan(0.05);
    expect(half).toBeLessThan(full);
  });
});
