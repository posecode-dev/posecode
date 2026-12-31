/**
 * Close an avatar's hand around a round bar, one finger joint at a time.
 *
 * The driver rig has a single curl bone per finger, which cannot follow a bar:
 * the same curl leaves a large hand hanging open and pushes a small one through
 * the steel. Avatars have three joints per finger, so each is bent, from the
 * knuckle outward, until its own flesh meets the bar. The thumb closes around
 * the other side. The hand does not move relative to the bar it holds, so one
 * fit per hand and bar is enough and playback stays deterministic.
 */

import * as THREE from "three";

const DEG = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0);

/** A bar in the wrist's frame: a line along local X. */
export interface GripBar {
  center: THREE.Vector3;
  radius: number;
}

/** One finger, knuckle to tip, at rest in the wrist's frame (metres). */
export interface RestDigit {
  /** The three joints followed by the fingertip. */
  points: readonly [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  thumb: boolean;
}

/** Bone-to-skin distance on the gripping side, knuckle outward, pressed. */
export const FINGER_FLESH = [0.009, 0.008, 0.007] as const;
export const THUMB_FLESH = [0.013, 0.01, 0.008] as const;

/** Most each finger joint bends (radians): anatomical flexion limits. */
const FINGER_BEND = [95 * DEG, 105 * DEG, 75 * DEG] as const;
/** How far a thumb segment runs along the bar rather than around it. */
const THUMB_SLANT = [0.45, 0.1, -0.1] as const;
/** Most each thumb segment turns around the bar from the one before it. */
const THUMB_BEND = [180 * DEG, 75 * DEG, 80 * DEG] as const;
const STEP = 0.5 * DEG;

/** Distance from the bar's axis to the nearest point of a segment. */
export function barDistance(a: THREE.Vector3, b: THREE.Vector3, bar: GripBar): number {
  const [ay, az] = [a.y - bar.center.y, a.z - bar.center.z];
  const [dy, dz] = [b.y - a.y, b.z - a.z];
  const lengthSq = dy * dy + dz * dz;
  const t = lengthSq < 1e-12 ? 0 : THREE.MathUtils.clamp(-(ay * dy + az * dz) / lengthSq, 0, 1);
  return Math.hypot(ay + t * dy, az + t * dz);
}

/**
 * Turn `direction` about X, toward the bar, until the segment touches it.
 * `sign` is the closing sense. Returns the turn in radians.
 */
function closeOnto(
  from: THREE.Vector3,
  direction: THREE.Vector3,
  length: number,
  clearance: number,
  bar: GripBar,
  sign: number,
  limit: number,
): number {
  // A joint already nearer than its flesh allows must not get any nearer.
  const allowed = Math.min(clearance, barDistance(from, from, bar)) - 1e-6;
  const fits = (turn: number): boolean => {
    const end = direction.clone().applyAxisAngle(X, sign * turn).multiplyScalar(length).add(from);
    return barDistance(from, end, bar) >= allowed;
  };
  let turn = 0;
  while (turn + STEP <= limit && fits(turn + STEP)) turn += STEP;
  return turn;
}

/** Rest direction and length of each of the digit's three segments. */
function restSegments(digit: RestDigit): { direction: THREE.Vector3; length: number }[] {
  return [0, 1, 2].map((i) => {
    const span = digit.points[i + 1]!.clone().sub(digit.points[i]!);
    return { direction: span.clone().normalize(), length: span.length() };
  });
}

/** Bend each joint from its rest, carrying the bend of the joints before it. */
function fitFinger(digit: RestDigit, bar: GripBar): THREE.Quaternion[] {
  let turned = 0;
  let from = digit.points[0];
  return restSegments(digit).map(({ direction, length }, i) => {
    const start = direction.clone().applyAxisAngle(X, -turned);
    const clearance = bar.radius + FINGER_FLESH[i]!;
    turned += closeOnto(from, start, length, clearance, bar, -1, FINGER_BEND[i]!);
    const turn = new THREE.Quaternion().setFromAxisAngle(X, -turned);
    from = from.clone().addScaledVector(direction.clone().applyQuaternion(turn), length);
    return turn;
  });
}

/**
 * The thumb leaves the palm on the wrist's side of the bar and closes the other
 * way around, toward the fingertips.
 */
function fitThumb(digit: RestDigit, bar: GripBar): THREE.Quaternion[] {
  const outward = Math.sign(digit.points[0].x) || 1;
  let around = 0;
  let from = digit.points[0];
  let previous = new THREE.Quaternion();
  return restSegments(digit).map(({ direction, length }, i) => {
    // Zero turn points back toward the wrist, clear of the bar.
    const slant = THUMB_SLANT[i]!;
    const open = new THREE.Vector3(outward * slant, Math.sqrt(1 - slant * slant), 0);
    const start = open.clone().applyAxisAngle(X, around);
    const clearance = bar.radius + THUMB_FLESH[i]!;
    around += closeOnto(from, start, length, clearance, bar, 1, THUMB_BEND[i]!);
    const goal = open.clone().applyAxisAngle(X, around);
    // Carry the previous segment's roll so the thumb bends without twisting.
    const carried = direction.clone().applyQuaternion(previous);
    const turn = new THREE.Quaternion().setFromUnitVectors(carried, goal).multiply(previous);
    from = from.clone().addScaledVector(goal, length);
    previous = turn;
    return turn;
  });
}

/** Rotation of each of the digit's three joints, in the wrist's frame. */
export function fitDigit(digit: RestDigit, bar: GripBar): THREE.Quaternion[] {
  return digit.thumb ? fitThumb(digit, bar) : fitFinger(digit, bar);
}
