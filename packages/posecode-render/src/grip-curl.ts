/**
 * Finger curl of the driver rig for a hand that holds something. The driver has
 * one curl bone per finger; avatars refine this joint by joint (grip-fit.ts).
 */

import * as THREE from "three";
import { gripCloseWeight } from "./grip-fit.js";
import type { Mannequin } from "./mannequin.js";

export const FINGERS = ["index", "middle", "ring", "pinky"] as const;
export type FingerShare = Readonly<Record<(typeof FINGERS)[number], number>>;

/** Finger curl (radians about the knuckle X axis) that wraps a gripping hand. */
export const FINGER_CURL = -0.95;
/**
 * Share of FINGER_CURL per finger. Shorter fingers start lower on the palm and
 * need less bend to lie on the same bar. Fitted, with the thumb below, to the
 * gap between finger bones and bar surface on the bundled avatars.
 */
const GRIP_CASCADE: FingerShare = { index: 0.95, middle: 1, ring: 0.85, pinky: 0.7 };
/** Thumb opposition curl (radians) toward the fingers. */
export const THUMB_CURL = -0.65;
/** Sideways thumb opposition kept inside the thumb's adduction ROM. */
export const THUMB_OPPOSE = 0.3;
/**
 * Curl the fingers of each gripping hand around the bar. Grips are per-side
 * after resolution (`hand_left` / `hand_right`), so the side comes straight off
 * the effector. The four fingers flex at the knuckle and the thumb opposes,
 * turning the open reach pose into a closed grip on the bar. A grip that is
 * still being taken closes only once the palm is on the bar.
 */
export function wrapGrip(
  m: Mannequin,
  grips: readonly { effector: string; weight?: number }[],
): void {
  const curl = new THREE.Quaternion();
  let changed = false;
  for (const g of grips) {
    const side = /_(left|right)$/.exec(g.effector)?.[1];
    if (!side) continue;
    const close = gripCloseWeight(g.weight ?? 1);
    const oppose = side === "left" ? -THUMB_OPPOSE : THUMB_OPPOSE;
    const targets: [string, THREE.Euler][] = [
      ...FINGERS.map((f): [string, THREE.Euler] =>
        [f, new THREE.Euler(FINGER_CURL * GRIP_CASCADE[f], 0, 0)]),
      // Thumb wraps from the opposite side: curl plus a sideways opposition.
      ["thumb", new THREE.Euler(THUMB_CURL, 0, oppose)],
    ];
    for (const [digit, euler] of targets) {
      const bone = m.bones.get(`${digit}_${side}`);
      if (!bone) continue;
      bone.quaternion.slerp(curl.setFromEuler(euler), close);
      changed = true;
    }
  }
  if (changed) m.root.updateMatrixWorld(true);
}
