/**
 * Hand placement: turning a wrist that is merely in the right PLACE into a hand
 * that is in the right POSE, for palms on the floor and hands on a bar. The
 * viewer and the evaluator both use these functions.
 */

import * as THREE from "three";
import type { GripTarget } from "posecode-parser";
import { PALM_AXIS, solveArm, type HandGoal, type HandSide } from "./arm-solver.js";
import type { GripBar } from "./grip-fit.js";
import type { Mannequin } from "./mannequin.js";

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(1, 0, 0);
const FOREARM_EULER = new THREE.Euler();

/** Wrist-bone plane to palm skin, pressed (metres); measured on the avatars. */
const PALM_HALF_THICKNESS = 0.02;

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

/** Geometry of the bar or rail behind a grip anchor. */
interface GripRail {
  /** Radius of the round bar (metres); matches props.ts. */
  radius: number;
  /** How far from wrist (0) to knuckles (1) the bar crosses the palm. */
  palmT: number;
}

const OVERHEAD_BAR: GripRail = { radius: 0.025, palmT: 0.8 };
const DIP_RAIL: GripRail = { radius: 0.022, palmT: 0.6 };

function isDipRail(anchor: string): boolean {
  return anchor === "bars" || anchor.startsWith("bars_");
}

/** The bar behind `anchor` as a gripping hand holds it, in the wrist's frame. */
export function gripBar(middleKnuckle: THREE.Vector3, anchor: string): GripBar {
  const { radius, palmT } = isDipRail(anchor) ? DIP_RAIL : OVERHEAD_BAR;
  const center = middleKnuckle
    .clone()
    .multiplyScalar(palmT)
    .addScaledVector(PALM_AXIS, PALM_HALF_THICKNESS + radius);
  return { center, radius };
}

/** Centre of the bar a gripping hand holds, in the wrist's local frame. */
function gripLocal(m: Mannequin, side: HandSide, anchor: string): THREE.Vector3 {
  const knuckle = m.bones.get(`middle_${side}`)?.position ?? new THREE.Vector3(0, -0.05, 0);
  return gripBar(knuckle, anchor).center;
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

/**
 * Hang or support the body from its hands. The arms keep as much of their
 * authored pose as the bar allows, so authored elbow flexion lifts the body:
 * move the body by the hands' mean error, let each arm close its own remainder,
 * and repeat. The arms go last, so the hands finish on the bar.
 */
export function solveGrips(
  m: Mannequin,
  grips: readonly GripTarget[],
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
    return [{ grip, side, goal }];
  });
  if (holds.length === 0) return;

  for (let i = 0; i < GRIP_ITERATIONS; i++) {
    const error = new THREE.Vector3();
    for (const { grip, goal } of holds) error.add(goal.target).sub(gripContactPoint(m, grip)!);
    m.root.position.add(error.multiplyScalar(1 / holds.length));
    m.root.updateMatrixWorld(true);
    for (const { side, goal } of holds) solveArm(m, side, goal);
  }
}
