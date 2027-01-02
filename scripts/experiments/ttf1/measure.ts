/** Foot contact of the source body and of the Posecode rig, in the same terms. */
import * as THREE from "three";
import { buildMannequin } from "posecode-render";
import { BODIES, SOURCE_SIDE, type JointName, type RigName, type Side } from "./body.js";
import type { Pose } from "./clip.js";
import type { Angles } from "./retarget.js";
import { toMatrix, toQuaternion } from "./sample.js";

export interface Foot {
  /** Height of the heel and the toe edge of the sole, metres. */
  heel: number;
  toe: number;
  /** Tilt of the sole in degrees. Positive: the heel is higher than the toes. */
  pitch: number;
}
export type Feet = Record<Side, Foot>;
type Tuple3 = readonly [number, number, number];
type Tuple4 = readonly [number, number, number, number];

const feet = (of: (side: Side) => Foot): Feet => ({ left: of("left"), right: of("right") });

function pitchOf(q: THREE.Quaternion): number {
  return -THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(new THREE.Vector3(0, 0, 1).applyQuaternion(q).y, -1, 1)));
}

export function sourceFeet(pose: Pose, rig: RigName): Feet {
  return feet((side) => {
    const s = SOURCE_SIDE[side];
    const m = pose.get(`foot${s}` as JointName)!;
    const height = (point: string): number => BODIES[rig].rest[point + s]!.clone().applyMatrix4(toMatrix(m)).y;
    return { heel: height("heel"), toe: height("toe"), pitch: pitchOf(toQuaternion(m)) };
  });
}

/**
 * The height at which Posecode says that a planted heel or toe has left the floor.
 * See "Measurable Thresholds" in docs/research/rom-profiles-and-ground-invariants.md.
 */
const CONTACT_TOLERANCE = 0.005;

/** The `ground-lock` names for what touches the floor: the whole foot, the toes, or nothing. */
export function contactsOf(measured: Feet): string[] {
  return (Object.entries(measured) as [Side, Foot][]).flatMap(([side, { heel, toe }]) => {
    if (toe > CONTACT_TOLERANCE) return [];
    return [heel > CONTACT_TOLERANCE ? `toe_${side}` : `foot_${side}`];
  });
}

/** Middle of the heel edge and the toe edge of the rig's sole mesh, in the axes of the ankle. */
const SOLE: Readonly<Record<Side, { heel: THREE.Vector3; toe: THREE.Vector3 }>> = (() => {
  const rig = buildMannequin();
  const edges = (side: Side): { heel: THREE.Vector3; toe: THREE.Vector3 } => {
    const mesh = rig.contactSurfaces[`foot_${side}`][0] as THREE.Mesh;
    const box = new THREE.Box3().setFromBufferAttribute(mesh.geometry.getAttribute("position") as THREE.BufferAttribute)
      .translate(mesh.position);
    return { heel: new THREE.Vector3(0, box.min.y, box.min.z), toe: new THREE.Vector3(0, box.min.y, box.max.z) };
  };
  return { left: edges("left"), right: edges("right") };
})();

export function posecodeFeet(bones: ReadonlyMap<string, Tuple3>, turns: ReadonlyMap<string, Tuple4>): Feet {
  return feet((side) => {
    const ankle = new THREE.Vector3(...bones.get(`ankle_${side}`)!);
    const q = new THREE.Quaternion(...turns.get(`ankle_${side}`)!);
    const height = (point: THREE.Vector3): number => point.clone().applyQuaternion(q).add(ankle).y;
    return { heel: height(SOLE[side].heel), toe: height(SOLE[side].toe), pitch: pitchOf(q) };
  });
}

/**
 * Diagnosis only: the retargeted angles on the rig with no limit and no solver,
 * lowest sole point on the floor. It shows what the conversion itself keeps.
 * This pose never goes into a document.
 */
export function unclampedFeet(angles: ReadonlyMap<string, Angles>, root = new THREE.Quaternion()): Feet {
  const rig = buildMannequin();
  rig.root.quaternion.copy(root);
  const hinge = angles.get("pelvis")!.x;
  for (const [bone, { x, y, z }] of angles) {
    const [rx, ry, rz] = [bone.startsWith("hip_") ? x - hinge : x, y, z].map(THREE.MathUtils.degToRad);
    rig.bones.get(bone)!.rotation.set(rx!, ry!, rz!, "XYZ");
  }
  rig.root.updateMatrixWorld(true);
  const of = (id: string): THREE.Object3D => rig.bones.get(id)!;
  const ids = ["ankle_left", "ankle_right"];
  const measured = posecodeFeet(
    new Map(ids.map((id) => [id, of(id).getWorldPosition(new THREE.Vector3()).toArray() as Tuple3])),
    new Map(ids.map((id) => [id, of(id).getWorldQuaternion(new THREE.Quaternion()).toArray() as Tuple4])),
  );
  const lowest = Math.min(...Object.values(measured).flatMap(({ heel, toe }) => [heel, toe]));
  return feet((side) => ({ ...measured[side], heel: measured[side].heel - lowest, toe: measured[side].toe - lowest }));
}
