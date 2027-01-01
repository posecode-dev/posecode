/**
 * Close an avatar's hand around a round bar, one finger joint at a time.
 *
 * The driver rig has a single curl bone per finger, which cannot follow a bar:
 * the same curl leaves a large hand hanging open and pushes a small one through
 * the steel. Avatars have three joints per finger, so each is bent, from the
 * knuckle outward, until its own flesh meets the bar. The thumb closes around
 * the other side. The fit depends only on the hand and on where the bar lies in
 * it, so playback stays deterministic.
 */

import * as THREE from "three";

const DEG = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0);

/** A bar in the wrist's frame: a line through `center` along the unit `axis`. */
export interface GripBar {
  center: THREE.Vector3;
  axis: THREE.Vector3;
  radius: number;
  /**
   * The "bar" is the hand's own curled fingers: the fingers close all the way
   * into the palm, and the thumb lies across them instead of going round.
   */
  fist?: boolean;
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
/** Bone-to-palm distance of a fingertip squeezed into the palm (metres). */
const FIST_PAD = 0.003;
/** Most each finger joint bends in a closed fist. */
const FIST_BEND = [88 * DEG, 105 * DEG, 75 * DEG] as const;
/** Wrist-bone plane to palm skin, pressed (metres); measured on the avatars. */
export const PALM_HALF_THICKNESS = 0.02;
/** How far a thumb segment runs along the bar rather than around it. */
const THUMB_SLANT = [0.45, 0.1, -0.1] as const;
/** How far across the hand the fist thumb's first two segments aim (1 = its own side). */
const FIST_THUMB_REACH = [1.2, -0.25] as const;
/** How far toward the wrist-side edge of the fingers the thumb pad lands (0..1). */
const FIST_THUMB_EDGE = 0.25;
/** The thumb tip bends at its last joint: across, toward the knuckles, and in. */
const FIST_THUMB_TIP = [1, -0.7, -0.4] as const;
/** Most each thumb segment turns around the bar from the one before it. */
const THUMB_BEND = [180 * DEG, 75 * DEG, 80 * DEG] as const;
const COARSE_STEP = 4 * DEG;
const FINE_STEP = 0.5 * DEG;

/**
 * Share of the way to the bar the body and arm have travelled, for a grip that
 * is `weight` of the way through being taken (or let go). The hand arrives
 * before the phase ends, which leaves time for the fingers to close on it.
 */
export function gripTravelWeight(weight: number): number {
  return THREE.MathUtils.smoothstep(weight, 0, 0.7);
}

/** How far the fingers have closed: they wait until the palm is on the bar. */
export function gripCloseWeight(weight: number): number {
  return THREE.MathUtils.smoothstep(weight, 0.62, 1);
}

/** Distance from the bar's axis to the nearest point of a segment. */
export function barDistance(a: THREE.Vector3, b: THREE.Vector3, bar: GripBar): number {
  // Drop the part along the bar: what is left is a segment against a point.
  const across = (v: THREE.Vector3): THREE.Vector3 => v.addScaledVector(bar.axis, -v.dot(bar.axis));
  const start = across(a.clone().sub(bar.center));
  const span = across(b.clone().sub(a));
  const lengthSq = span.lengthSq();
  const t = lengthSq < 1e-12 ? 0 : THREE.MathUtils.clamp(-start.dot(span) / lengthSq, 0, 1);
  return start.addScaledVector(span, t).length();
}

/**
 * Turn `direction` about `hinge` until the segment touches the bar. Returns the
 * turn in radians, at most `limit`.
 */
function closeOnto(
  from: THREE.Vector3,
  direction: THREE.Vector3,
  length: number,
  clearance: number,
  bar: GripBar,
  hinge: THREE.Vector3,
  limit: number,
): number {
  // A joint already nearer than its flesh allows must not get any nearer.
  const allowed = Math.min(clearance, barDistance(from, from, bar)) - 1e-6;
  return turnWhile(limit, (turn) => {
    const end = direction.clone().applyAxisAngle(hinge, turn).multiplyScalar(length).add(from);
    return barDistance(from, end, bar) >= allowed;
  });
}

/** The largest turn, at most `limit`, reached in steps that all pass `fits`. */
function turnWhile(limit: number, fits: (turn: number) => boolean): number {
  const advance = (turn: number, step: number): number =>
    turn + step <= limit && fits(turn + step) ? advance(turn + step, step) : turn;
  return advance(advance(0, COARSE_STEP), FINE_STEP);
}

/**
 * Curl a finger segment into a fist: as far as the joint bends, or until the
 * segment's far end comes down onto the skin of the palm.
 */
function closeOntoPalm(
  from: THREE.Vector3,
  direction: THREE.Vector3,
  length: number,
  joint: number,
): number {
  const skin = PALM_HALF_THICKNESS + FIST_PAD;
  return turnWhile(FIST_BEND[joint]!, (turn) => {
    const end = direction.clone().applyAxisAngle(CURL, turn).multiplyScalar(length).add(from);
    // The first segment starts in the palm: only the outer two can land on it.
    return joint === 0 || end.z >= skin;
  });
}

/** Rest direction and length of each of the digit's three segments. */
function restSegments(digit: RestDigit): { direction: THREE.Vector3; length: number }[] {
  return [0, 1, 2].map((i) => {
    const span = digit.points[i + 1]!.clone().sub(digit.points[i]!);
    return { direction: span.clone().normalize(), length: span.length() };
  });
}

const CURL = X.clone().negate();

/** Bend each joint from its rest, carrying the bend of the joints before it. */
function fitFinger(digit: RestDigit, bar: GripBar): THREE.Quaternion[] {
  let turned = 0;
  let from = digit.points[0];
  return restSegments(digit).map(({ direction, length }, i) => {
    const start = direction.clone().applyAxisAngle(CURL, turned);
    const clearance = bar.radius + FINGER_FLESH[i]!;
    turned += bar.fist
      ? closeOntoPalm(from, start, length, i)
      : closeOnto(from, start, length, clearance, bar, CURL, FINGER_BEND[i]!);
    const turn = new THREE.Quaternion().setFromAxisAngle(CURL, turned);
    from = from.clone().addScaledVector(direction.clone().applyQuaternion(turn), length);
    return turn;
  });
}

/**
 * Point each segment along its goal direction in turn. Each joint carries the
 * roll of the one before it, so the digit bends without twisting.
 */
function aimSegments(
  digit: RestDigit,
  goalOf: (from: THREE.Vector3, length: number, i: number) => THREE.Vector3,
): THREE.Quaternion[] {
  let from = digit.points[0];
  let previous = new THREE.Quaternion();
  return restSegments(digit).map(({ direction, length }, i) => {
    const goal = goalOf(from, length, i);
    const carried = direction.clone().applyQuaternion(previous);
    const turn = new THREE.Quaternion().setFromUnitVectors(carried, goal).multiply(previous);
    from = from.clone().addScaledVector(goal, length);
    previous = turn;
    return turn;
  });
}

/**
 * The thumb leaves the palm on the wrist's side of the bar and closes the other
 * way around, toward the fingertips.
 */
function fitThumb(digit: RestDigit, bar: GripBar): THREE.Quaternion[] {
  const outward = Math.sign(digit.points[0].x) || 1;
  // The bar's axis, pointing the way the hand's own X does.
  const along = bar.axis.clone().multiplyScalar(bar.axis.x < 0 ? -1 : 1);
  const skew = new THREE.Quaternion().setFromUnitVectors(X, along);
  let around = 0;
  return aimSegments(digit, (from, length, i) => {
    // Zero turn points back toward the wrist, clear of the bar.
    const slant = THUMB_SLANT[i]!;
    const open = new THREE.Vector3(outward * slant, Math.sqrt(1 - slant * slant), 0)
      .applyQuaternion(skew);
    const start = open.clone().applyAxisAngle(along, around);
    const clearance = bar.radius + THUMB_FLESH[i]!;
    around += closeOnto(from, start, length, clearance, bar, along, THUMB_BEND[i]!);
    return open.applyAxisAngle(along, around);
  });
}

/**
 * On a fist the thumb lies across the curled fingers: its first segment comes
 * up to their wrist-side edge, the second lands on the front of them, and the
 * tip carries on toward the little finger.
 */
function fistThumb(digit: RestDigit, bundle: GripBar): THREE.Quaternion[] {
  const base = digit.points[0];
  const inward = -(Math.sign(base.x) || 1);
  const skin = bundle.radius + THUMB_FLESH[1];
  const onBundle = (x: number, wristward: number, forward: number): THREE.Vector3 =>
    new THREE.Vector3(x, bundle.center.y + wristward * skin, bundle.center.z + forward * skin);
  const landings = [
    onBundle(base.x * FIST_THUMB_REACH[0], Math.SQRT1_2, Math.SQRT1_2),
    onBundle(base.x * FIST_THUMB_REACH[1], FIST_THUMB_EDGE, Math.sqrt(1 - FIST_THUMB_EDGE ** 2)),
  ];
  const [across, toKnuckles, inToFingers] = FIST_THUMB_TIP;
  const tip = new THREE.Vector3(inward * across, toKnuckles, inToFingers).normalize();
  return aimSegments(digit, (from, _length, i) => {
    const landing = landings[i];
    return landing ? landing.sub(from).normalize() : tip;
  });
}

/** Rotation of each of the digit's three joints, in the wrist's frame. */
export function fitDigit(digit: RestDigit, bar: GripBar): THREE.Quaternion[] {
  if (!digit.thumb) return fitFinger(digit, bar);
  return bar.fist ? fistThumb(digit, bar) : fitThumb(digit, bar);
}
