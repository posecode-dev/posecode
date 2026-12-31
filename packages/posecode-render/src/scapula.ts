/**
 * Shoulder-blade coupling shared by the timeline, solvers and exporters.
 *
 * `scapula_*` is a clavicle-like bone between `chest` and `shoulder_*`. It
 * rotates about the chest end, so it CARRIES the shoulder joint around the
 * ribs. The arm must not swing with it: shoulder angles are authored relative
 * to the trunk, so the shoulder's local rotation cancels the blade's.
 *
 *   shoulder.local = blade⁻¹ · armRelativeToTrunk
 *
 * Everything that reads or limits a shoulder angle therefore has to work on
 * `blade · shoulder.local`, which `trunkFrameOf` supplies.
 */

import * as THREE from "three";

const DEG = Math.PI / 180;

const SCAPULA_SIDES = ["left", "right"] as const;

/** Blade/shoulder bone-id pairs, one per side. */
export const SCAPULA_PAIRS = SCAPULA_SIDES.map((side) => ({
  scapula: `scapula_${side}`,
  shoulder: `shoulder_${side}`,
}));

export function isScapula(boneId: string): boolean {
  return boneId.startsWith("scapula_");
}

/**
 * The blade rotation separating a shoulder's local frame from the trunk frame
 * its angles are authored in. Undefined for every other joint, and for a
 * neutral blade, where the two frames coincide.
 */
export function trunkFrameOf(joint: THREE.Object3D): THREE.Quaternion | undefined {
  const parent = joint.parent;
  if (!parent || !isScapula(parent.name)) return undefined;
  const { x, y, z } = parent.quaternion;
  return x === 0 && y === 0 && z === 0 ? undefined : parent.quaternion.clone();
}

/** Read a joint's XYZ Euler angles in the frame its ROM is defined in. */
export function readTrunkEuler(joint: THREE.Object3D, out: THREE.Euler): THREE.Euler {
  const frame = trunkFrameOf(joint);
  return out.setFromQuaternion(frame ? frame.multiply(joint.quaternion) : joint.quaternion, "XYZ");
}

/** Write a joint's XYZ Euler angles, given in the frame its ROM is defined in. */
export function writeTrunkEuler(joint: THREE.Object3D, euler: THREE.Euler): void {
  joint.quaternion.setFromEuler(euler);
  const frame = trunkFrameOf(joint);
  if (frame) joint.quaternion.premultiply(frame.invert());
}

/** `blade⁻¹ · shoulder` as XYZ Euler degrees, for keyframe-only exporters. */
export function counterRotatedShoulderDeg(
  scapulaDeg: readonly [number, number, number],
  shoulderDeg: readonly [number, number, number],
): [number, number, number] {
  const toQuat = ([x, y, z]: readonly [number, number, number]): THREE.Quaternion =>
    new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, "XYZ"));
  const local = toQuat(scapulaDeg).invert().multiply(toQuat(shoulderDeg));
  const euler = new THREE.Euler().setFromQuaternion(local, "XYZ");
  return [euler.x / DEG, euler.y / DEG, euler.z / DEG];
}
