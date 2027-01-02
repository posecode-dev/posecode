/** The turn of a forearm and a hand that hold a bar. */
import * as THREE from "three";
import type { Angles } from "./retarget.js";

/**
 * Source hand → Posecode hand. In the axes of the source hand, y runs from the
 * wrist to the fist and z comes out of the palm. A Posecode hand points to -y,
 * with the palm to +z.
 */
const HAND_FRAME = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI);

/** Roll of the forearm around its length, then the bend of the wrist. */
export function handAngles(forearm: THREE.Quaternion, sourceHand: THREE.Quaternion): { roll: number; wrist: Angles } {
  const local = forearm.clone().invert().multiply(sourceHand).multiply(HAND_FRAME);
  const e = new THREE.Euler().setFromQuaternion(local, "YXZ");
  const deg = THREE.MathUtils.radToDeg;
  return { roll: deg(e.y), wrist: { x: deg(e.x), y: 0, z: deg(e.z) } };
}
