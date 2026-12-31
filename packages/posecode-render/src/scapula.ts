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
import { eulerRomFor, type RhythmName } from "posecode-parser";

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

/**
 * Scapulohumeral rhythm (`rhythm scapulohumeral`). Bone-pin measurements put
 * the clavicle's share of raising the arm at 16° of retraction and 6° of
 * elevation, averaged over flexion, scapular-plane and coronal abduction
 * (Ludewig et al., J Bone Joint Surg Am 2009;91:378-389). The paper plots to
 * 120° of humeral elevation; ramping linearly to that angle, and holding from
 * there, is this renderer's simplification.
 */
const RHYTHM_RETRACT_DEG = 16;
const RHYTHM_ELEVATE_DEG = 6;
const RHYTHM_FULL_AT = 120 * DEG;

const ARM_DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Blade angles (XYZ degrees) for one side: the authored target plus, with a
 * rhythm, the share that follows the arm. `arm` is the shoulder's rotation
 * relative to the trunk. The sum stays inside the blade's configured ROM.
 */
export function bladeEulerDeg(
  scapulaId: string,
  authored: readonly [number, number, number],
  arm: THREE.Quaternion,
  rhythm: RhythmName | undefined,
): [number, number, number] {
  const rom = eulerRomFor(scapulaId);
  if (!rhythm || !rom) return [...authored];
  const direction = ARM_DOWN.clone().applyQuaternion(arm);
  // An arm drawn back behind the trunk is extension, not elevation.
  const inFront = 1 + Math.min(0, direction.z);
  const share = Math.min(1, direction.angleTo(ARM_DOWN) / RHYTHM_FULL_AT) * inFront;
  const mirror = scapulaId.endsWith("_left") ? 1 : -1;
  const [x, y, z] = authored;
  return [
    x,
    THREE.MathUtils.clamp(y + mirror * RHYTHM_RETRACT_DEG * share, rom.y.min, rom.y.max),
    THREE.MathUtils.clamp(z + mirror * RHYTHM_ELEVATE_DEG * share, rom.z.min, rom.z.max),
  ];
}

/** XYZ Euler degrees to a quaternion. */
export function degToQuat([x, y, z]: readonly [number, number, number]): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, "XYZ"));
}

/** `blade⁻¹ · shoulder` as XYZ Euler degrees, for keyframe-only exporters. */
export function counterRotatedShoulderDeg(
  scapulaDeg: readonly [number, number, number],
  shoulderDeg: readonly [number, number, number],
): [number, number, number] {
  const local = degToQuat(scapulaDeg).invert().multiply(degToQuat(shoulderDeg));
  const euler = new THREE.Euler().setFromQuaternion(local, "XYZ");
  return [euler.x / DEG, euler.y / DEG, euler.z / DEG];
}
