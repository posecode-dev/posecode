/**
 * Hand placement: turning a wrist that is merely in the right PLACE into a hand
 * that is in the right POSE, for palms on the floor and hands on a bar. The
 * viewer and the evaluator both use these functions.
 */

import * as THREE from "three";
import type { GripTarget } from "posecode-parser";
import { PALM_AXIS, solveArm, thumbAxis, type HandGoal, type HandSide } from "./arm-solver.js";
import { fistHolds } from "./fist-hold.js";
import { wrapGrip } from "./grip-curl.js";
import { gripTravelWeight, PALM_HALF_THICKNESS, type GripBar } from "./grip-fit.js";
import type { Mannequin } from "./mannequin.js";

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const FOREARM_EULER = new THREE.Euler();


const horizontal = (v: THREE.Vector3): THREE.Vector3 => v.setY(0);

/**
 * Where the fingers of a floor palm naturally point: along the arm when it
 * reaches out, and toward the head when the hand is under the shoulder (plank).
 */
function floorFingerDirection(m: Mannequin, side: HandSide): THREE.Vector3 {
  const at = (id: string): THREE.Vector3 =>
    m.bones.get(id)?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3();
  const reach = horizontal(at(`wrist_${side}`).sub(at(`shoulder_${side}`)));
  const spine = horizontal(at("chest").sub(at("pelvis")).normalize());
  const front = horizontal(PALM_AXIS.clone().applyQuaternion(m.root.getWorldQuaternion(new THREE.Quaternion())));
  const direction = reach.addScaledVector(spine, 0.35).addScaledVector(front, 0.1);
  return direction.lengthSq() > 1e-6 ? direction.normalize() : PALM_AXIS.clone();
}

/** Press a palm flat on the floor with the fingers pointing somewhere sensible. */
export function placeFloorPalm(m: Mannequin, side: HandSide, weight: number): boolean {
  m.root.updateMatrixWorld(true);
  const fingers = floorFingerDirection(m, side);
  // Palm down, fingers forward: the thumb side faces the midline.
  const thumb = new THREE.Vector3().crossVectors(fingers, UP);
  if (side === "right") thumb.negate();
  const wrist = m.bones.get(`wrist_${side}`);
  if (!wrist) return false;
  return solveArm(m, side, {
    local: new THREE.Vector3(),
    target: wrist.getWorldPosition(new THREE.Vector3()),
    palm: DOWN,
    palmWeight: 1,
    thumb,
    thumbWeight: 0.5,
  }, weight);
}

const FINGERS = ["index", "middle", "ring", "pinky", "thumb"] as const;
const FINGER_FLEX_MAX = 60 * DEG;
const FINGER_EXTEND_MAX = 20 * DEG;

/**
 * Lay each finger along the floor whatever the palm's remaining tilt. When the
 * wrist runs out of extension the heel of the hand rises; the knuckles then
 * extend and the finger pads stay down, as they do on a real hand. `weight`
 * blends from the current curl, so the fingers settle as the contact fades in.
 */
export function flattenFloorFingers(
  m: Mannequin,
  side: HandSide,
  weight: number,
  authoredFingers: ReadonlySet<string> = new Set(),
): void {
  const wrist = m.bones.get(`wrist_${side}`);
  if (!wrist) return;
  const up = UP.clone().applyQuaternion(wrist.getWorldQuaternion(new THREE.Quaternion()).invert());
  for (const finger of FINGERS) {
    const id = `${finger}_${side}`;
    const bone = m.bones.get(id);
    if (!bone || authoredFingers.has(id)) continue;
    // Solve up · Rx(θ)d = 0 for the digit direction d, nearest to straight.
    const d = bone.position.clone().normalize();
    const cos = up.y * d.y + up.z * d.z;
    const sin = up.z * d.y - up.y * d.z;
    const amplitude = Math.hypot(cos, sin);
    if (amplitude < 1e-6) continue;
    const phase = Math.atan2(sin, cos);
    const offset = Math.acos(THREE.MathUtils.clamp((-up.x * d.x) / amplitude, -1, 1));
    const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
    const a = wrap(phase + offset);
    const b = wrap(phase - offset);
    const angle = Math.abs(a) < Math.abs(b) ? a : b;
    const flat = new THREE.Quaternion().setFromAxisAngle(
      X,
      THREE.MathUtils.clamp(angle, -FINGER_FLEX_MAX, FINGER_EXTEND_MAX),
    );
    bone.quaternion.slerp(flat, THREE.MathUtils.clamp(weight, 0, 1));
  }
  m.root.updateMatrixWorld(true);
}

/** Geometry of a bar, rail or limb in the hand. */
export interface GripRail {
  /** Radius of the round thing (metres); bars match props.ts. */
  radius: number;
  /** How far from wrist (0) to knuckles (1) the bar crosses the palm. */
  palmT: number;
}

const OVERHEAD_BAR: GripRail = { radius: 0.025, palmT: 0.8 };
const DIP_RAIL: GripRail = { radius: 0.022, palmT: 0.6 };

function isDipRail(anchor: string): boolean {
  return anchor === "bars" || anchor.startsWith("bars_");
}

/** World direction the bar or rail behind `anchor` runs along. */
export function gripBarAxis(anchor: string): THREE.Vector3 {
  return isDipRail(anchor) ? PALM_AXIS.clone() : X.clone();
}

/**
 * Something round in a hand: a bar, a rail, or a limb. `axis` is its world
 * direction; `weight` is how far the hand is through taking hold of it.
 */
export interface HandHold extends GripRail {
  side: HandSide;
  axis: THREE.Vector3;
  weight: number;
  /**
   * A fist: the hold is the hand's own curled fingers, which the thumb lies
   * across, and `weight` is how closed the fist is.
   */
  fist?: boolean;
}

/** Centre of a held round thing in the wrist's frame, given the middle knuckle. */
export function holdCenter(middleKnuckle: THREE.Vector3, { radius, palmT }: GripRail): THREE.Vector3 {
  return middleKnuckle
    .clone()
    .multiplyScalar(palmT)
    .addScaledVector(PALM_AXIS, PALM_HALF_THICKNESS + radius);
}

/**
 * The bar behind `anchor` as a gripping hand holds it, in the wrist's frame.
 * `axis` is the bar's direction there; a hand that sits square on its bar has
 * the bar along its own X.
 */
export function gripBar(
  middleKnuckle: THREE.Vector3,
  anchor: string,
  axis: THREE.Vector3 = X,
): GripBar {
  const rail = railOf(anchor);
  return { center: holdCenter(middleKnuckle, rail), axis: axis.clone().normalize(), radius: rail.radius };
}

const railOf = (anchor: string): GripRail => (isDipRail(anchor) ? DIP_RAIL : OVERHEAD_BAR);
const knuckleOf = (m: Mannequin, side: HandSide): THREE.Vector3 =>
  m.bones.get(`middle_${side}`)?.position ?? new THREE.Vector3(0, -0.05, 0);

/** Centre of the bar a gripping hand holds, in the wrist's local frame. */
function gripLocal(m: Mannequin, side: HandSide, anchor: string): THREE.Vector3 {
  return holdCenter(knuckleOf(m, side), railOf(anchor));
}

/** The side a resolved hand effector names, or null for anything else. */
export function sideOf(effector: string): HandSide | null {
  const match = /_(left|right)$/.exec(effector);
  return match ? (match[1] as HandSide) : null;
}

/**
 * World point at which a hand holds its bar: the centre of the closed fist, not
 * the wrist joint. This is what has to coincide with the grip anchor.
 */
export function gripContactPoint(m: Mannequin, grip: GripTarget): THREE.Vector3 | null {
  const side = sideOf(grip.effector);
  const wrist = side && m.bones.get(`wrist_${side}`);
  if (!side || !wrist) return null;
  return gripLocal(m, side, grip.anchor).applyMatrix4(wrist.matrixWorld);
}

/**
 * Forearm pronation (radians) at which an overhead grip is fully underhand and
 * fully overhand. Between them the hand turns around, so a document that rolls
 * the forearms while it holds the bar changes grip smoothly.
 */
const UNDERHAND_UP_TO = 30 * DEG;
const OVERHAND_FROM = 50 * DEG;

/**
 * How a hand sits on its bar. On an overhead bar, forearm roll chooses between
 * overhand (palm away from the face, thumbs toward each other) and underhand
 * (the chin-up grip). The hand may pitch around a round bar, so its palm
 * direction is only a preference. Dip rails run front to back: palm down, thumb
 * forward. `facing` is +1 or -1 along world Z.
 */
function gripAim(
  side: HandSide,
  anchor: string,
  pronation: number,
  facing: number,
): Pick<HandGoal, "palm" | "palmWeight" | "thumb" | "thumbWeight"> {
  const front = PALM_AXIS.clone().multiplyScalar(facing);
  if (isDipRail(anchor)) return { palm: DOWN, palmWeight: 1, thumb: front, thumbWeight: 0.6 };
  const medial = X.clone().multiplyScalar(side === "left" ? -facing : facing);
  // Half a turn about the vertical, passing through palms-facing-each-other.
  const turn = Math.PI * THREE.MathUtils.smoothstep(pronation, UNDERHAND_UP_TO, OVERHAND_FROM);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return {
    palm: front.clone().multiplyScalar(-cos).addScaledVector(medial, sin),
    palmWeight: 0.15,
    thumb: medial.clone().multiplyScalar(-cos).addScaledVector(front, -sin),
    thumbWeight: 1,
  };
}

/** Which way along world Z the figure faces its bar. */
function facingOf(m: Mannequin): number {
  const front = PALM_AXIS.clone().applyQuaternion(m.root.getWorldQuaternion(new THREE.Quaternion()));
  return front.z < 0 ? -1 : 1;
}

const GRIP_ITERATIONS = 4;
const ARM_JOINTS = ["shoulder", "elbow", "wrist"] as const;

/** A grip that may still be on its way to the bar (see `gripTravelWeight`). */
export type HeldGrip = GripTarget & { weight?: number };

const armOf = (m: Mannequin, side: HandSide): THREE.Object3D[] =>
  ARM_JOINTS.flatMap((joint) => m.bones.get(`${joint}_${side}`) ?? []);

/**
 * Hang or support the body from its hands. The arms keep as much of their
 * authored pose as the bar allows, so authored elbow flexion lifts the body:
 * move the body by the hands' mean error, let each arm close its own remainder,
 * and repeat. The arms go last, so the hands finish on the bar.
 *
 * A grip with a `weight` below 1 is being taken or let go. The body and that
 * arm then stand part of the way between the free pose and the held one, so
 * the figure rises to the bar and comes off it instead of jumping.
 */
export function solveGrips(
  m: Mannequin,
  grips: readonly HeldGrip[],
  resolveAnchor: (grip: GripTarget) => THREE.Vector3 | null,
): void {
  m.root.updateMatrixWorld(true);
  const facing = facingOf(m);
  const holds = grips.flatMap((grip) => {
    const side = sideOf(grip.effector);
    const target = side && resolveAnchor(grip);
    const elbow = side && m.bones.get(`elbow_${side}`);
    if (!side || !target || !elbow || !gripContactPoint(m, grip)) return [];
    const roll = FOREARM_EULER.setFromQuaternion(elbow.quaternion, "XYZ").y;
    const pronation = side === "left" ? -roll : roll;
    const goal: HandGoal = {
      local: gripLocal(m, side, grip.anchor),
      target,
      ...gripAim(side, grip.anchor, pronation, facing),
    };
    const travel = gripTravelWeight(grip.weight ?? 1);
    const free = armOf(m, side).map((joint) => joint.quaternion.clone());
    return [{ grip, side, goal, travel, free }];
  });
  if (holds.length === 0) return;
  const freeRoot = m.root.position.clone();

  for (let i = 0; i < GRIP_ITERATIONS; i++) {
    const error = new THREE.Vector3();
    for (const { grip, goal } of holds) error.add(goal.target).sub(gripContactPoint(m, grip)!);
    m.root.position.add(error.multiplyScalar(1 / holds.length));
    m.root.updateMatrixWorld(true);
    for (const { side, goal } of holds) solveArm(m, side, goal);
  }

  if (holds.every(({ travel }) => travel >= 1)) return;
  // The body follows the hand that holds most; each arm follows its own grip.
  const bodyTravel = Math.max(...holds.map(({ travel }) => travel));
  m.root.position.lerpVectors(freeRoot, m.root.position, bodyTravel);
  for (const { side, travel, free } of holds) {
    armOf(m, side).forEach((joint, i) => {
      joint.quaternion.copy(free[i]!.clone().slerp(joint.quaternion, travel));
    });
  }
  m.root.updateMatrixWorld(true);
}

/** Joints a hand takes hold of rather than merely touches, with the limb's radius there. */
const LIMB_RADIUS: readonly [RegExp, number][] = [
  [/^ankle_/, 0.037],
  [/^knee_/, 0.058],
  [/^wrist_/, 0.03],
  [/^elbow_/, 0.042],
];
/**
 * A hand holds an ankle by the narrow part of the shin just above it, clear of
 * the heel and of a shoe's collar (metres up the limb from the joint).
 */
const ANKLE_HOLD_RISE = 0.09;
/** A held limb crosses the palm a little nearer the wrist than a bar does. */
const LIMB_PALM_T = 0.6;
const LIMB_THUMB_WEIGHT = 0.5;

interface LimbHold extends HandHold {
  /** World centre of the limb where the hand holds it. */
  target: THREE.Vector3;
}

/**
 * A hand reaching for a limb of its own body (`reach: hand_left ankle_left`)
 * holds it: the palm lies on the skin and the fingers go round. Reaching the
 * joint's centre instead would bury the hand in the limb. Returns null for any
 * other reach.
 */
export function limbHoldOf(
  m: Mannequin,
  reach: { effector: string; target: string; weight?: number },
): LimbHold | null {
  const side = /^hand_(left|right)$/.exec(reach.effector)?.[1] as HandSide | undefined;
  const radius = LIMB_RADIUS.find(([joint]) => joint.test(reach.target))?.[1];
  const joint = m.bones.get(reach.target);
  if (!side || radius === undefined || !joint?.parent) return null;
  const at = joint.getWorldPosition(new THREE.Vector3());
  const axis = at.clone().sub(joint.parent.getWorldPosition(new THREE.Vector3()));
  if (axis.lengthSq() < 1e-8) return null;
  axis.normalize();
  const rise = reach.target.startsWith("ankle_") ? ANKLE_HOLD_RISE : 0;
  const target = at.addScaledVector(axis, -rise);
  return { side, radius, palmT: LIMB_PALM_T, axis, weight: reach.weight ?? 1, target };
}

/** The hands that hold a leg this frame; such a hand lies on the leg by design. */
export function legHoldingHands(
  m: Mannequin,
  reaches: readonly { effector: string; target: string; weight?: number }[],
): HandSide[] {
  return reaches.flatMap((reach) =>
    /^(ankle|knee)_/.test(reach.target) ? limbHoldOf(m, reach)?.side ?? [] : []);
}

/** World point of the palm that lies on a held limb's centre line. */
export function limbContactPoint(m: Mannequin, hold: HandHold): THREE.Vector3 | null {
  const wrist = m.bones.get(`wrist_${hold.side}`);
  return wrist ? holdCenter(knuckleOf(m, hold.side), hold).applyMatrix4(wrist.matrixWorld) : null;
}

/**
 * Take hold of a limb. The arm keeps as near its incoming pose as the hold
 * allows, and stands part of the way there while the reach fades in or out.
 * Returns the distance left between palm and limb, or null without an arm.
 */
export function holdLimb(m: Mannequin, hold: LimbHold): number | null {
  m.root.updateMatrixWorld(true);
  const wrist = m.bones.get(`wrist_${hold.side}`);
  if (!wrist) return null;
  const free = armOf(m, hold.side).map((joint) => joint.quaternion.clone());
  // Lay the knuckles along the limb, whichever way round is nearer.
  const thumbNow = thumbAxis(hold.side).applyQuaternion(wrist.getWorldQuaternion(new THREE.Quaternion()));
  const thumb = hold.axis.clone().multiplyScalar(thumbNow.dot(hold.axis) < 0 ? -1 : 1);
  solveArm(m, hold.side, {
    local: holdCenter(knuckleOf(m, hold.side), hold),
    target: hold.target,
    palm: DOWN,
    palmWeight: 0,
    thumb,
    thumbWeight: LIMB_THUMB_WEIGHT,
  });
  const travel = gripTravelWeight(hold.weight);
  armOf(m, hold.side).forEach((joint, i) => {
    joint.quaternion.copy(free[i]!.clone().slerp(joint.quaternion, travel));
  });
  wrapGrip(m, [{ effector: `hand_${hold.side}`, weight: hold.weight }]);
  m.root.updateMatrixWorld(true);
  return limbContactPoint(m, hold)?.distanceTo(hold.target) ?? null;
}

/** Everything the hands hold this frame, for an avatar's fingers to close on. */
export function handHolds(
  m: Mannequin,
  grips: readonly HeldGrip[],
  reaches: readonly { effector: string; target: string; weight?: number }[] = [],
): HandHold[] {
  const bars = grips.flatMap((grip): HandHold[] => {
    const side = sideOf(grip.effector);
    return side
      ? [{ side, ...railOf(grip.anchor), axis: gripBarAxis(grip.anchor), weight: grip.weight ?? 1 }]
      : [];
  });
  const held = [...bars, ...reaches.flatMap((reach) => limbHoldOf(m, reach) ?? [])];
  return [...held, ...fistHolds(m, new Set(held.map(({ side }) => side)))];
}
