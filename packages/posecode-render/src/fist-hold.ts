/**
 * A closed fist on an avatar: fingertips in the palm, thumb across the fingers.
 *
 * The driver rig bends each digit as one bone, which leaves an avatar's fist
 * half open with the thumb sticking out beside it. Each finger joint bends
 * instead until the fingertip meets the palm, and the thumb closes across the
 * curled fingers, much as a hand closes onto a bar (grip-fit.ts).
 */

import * as THREE from "three";
import type { HandSide } from "./arm-solver.js";
import type { HandHold } from "./hands.js";
import type { Mannequin } from "./mannequin.js";

const DEG = Math.PI / 180;
const X = new THREE.Vector3(1, 0, 0);
const FINGERS = ["index", "middle", "ring", "pinky"] as const;

/** The bundle of curled fingers: its radius and where it crosses the palm. */
const FIST_BUNDLE = { radius: 0.018, palmT: 0.85 } as const;
/** Finger curl at which the hand starts and finishes reading as a fist. */
const FIST_CURL_RANGE = [55 * DEG, 78 * DEG] as const;
/** Thumb curl over the same change: an extended thumb (thumbs-up) stays out. */
const THUMB_CURL_RANGE = [20 * DEG, 45 * DEG] as const;

/** Flexion of a driver digit, in radians (digits curl about -X). */
function curlOf(m: Mannequin, id: string): number {
  return -(m.bones.get(id)?.rotation.x ?? 0);
}

/** How much of a fist this hand makes, 0 (open) to 1 (closed). */
export function fistWeight(m: Mannequin, side: HandSide): number {
  const loosest = Math.min(...FINGERS.map((finger) => curlOf(m, `${finger}_${side}`)));
  const fingers = THREE.MathUtils.smoothstep(loosest, ...FIST_CURL_RANGE);
  const thumb = THREE.MathUtils.smoothstep(curlOf(m, `thumb_${side}`), ...THUMB_CURL_RANGE);
  return fingers * thumb;
}

/** The fists of the hands that hold nothing else, for the avatar's thumbs. */
export function fistHolds(m: Mannequin, busy: ReadonlySet<HandSide>): HandHold[] {
  return (["left", "right"] as const).flatMap((side): HandHold[] => {
    const wrist = m.bones.get(`wrist_${side}`);
    const weight = busy.has(side) || !wrist ? 0 : fistWeight(m, side);
    if (weight <= 0) return [];
    const axis = X.clone().applyQuaternion(wrist!.getWorldQuaternion(new THREE.Quaternion()));
    return [{ side, ...FIST_BUNDLE, axis, weight, fist: true }];
  });
}
