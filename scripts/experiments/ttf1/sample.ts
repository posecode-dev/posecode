/**
 * The pose of one output frame. Follows the web player of the source
 * (`web/src/player/skin.ts`): look up the depth of the frame, then blend the two
 * poses around that place on the path.
 */
import * as THREE from "three";
import { BODIES } from "./body.js";
import type { Clip, Pose } from "./clip.js";

export function toMatrix(m: readonly number[]): THREE.Matrix4 {
  return new THREE.Matrix4().set(
    m[0]!, m[1]!, m[2]!, m[3]!,
    m[4]!, m[5]!, m[6]!, m[7]!,
    m[8]!, m[9]!, m[10]!, m[11]!,
    0, 0, 0, 1,
  );
}

/** The turn of a matrix, also when a plain blend made it slightly too small. */
export function toQuaternion(m: readonly number[]): THREE.Quaternion {
  const column = (c: number): THREE.Vector3 => new THREE.Vector3(m[c]!, m[4 + c]!, m[8 + c]!);
  const x = column(0).normalize();
  const z = x.clone().cross(column(1)).normalize();
  const y = z.clone().cross(x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).normalize();
}

function blendPlain(a: readonly number[], b: readonly number[], t: number): number[] {
  return a.map((value, i) => value + t * (b[i]! - value));
}

function blendAround(pivot: THREE.Vector3, a: readonly number[], b: readonly number[], t: number): number[] {
  const rotation = toQuaternion(a).slerp(toQuaternion(b), t);
  const place = pivot.clone().applyMatrix4(toMatrix(a)).lerp(pivot.clone().applyMatrix4(toMatrix(b)), t);
  const shift = place.sub(pivot.clone().applyQuaternion(rotation));
  const e = new THREE.Matrix4().compose(shift, rotation, new THREE.Vector3(1, 1, 1)).elements;
  return [0, 1, 2].flatMap((r) => [e[r]!, e[4 + r]!, e[8 + r]!, e[12 + r]!]);
}

export function samplePose(clip: Clip, form: string, frame: number): Pose {
  const poses = clip.paths.get(form);
  if (!poses) throw new Error(`TTF1: the clip has no form "${form}"`);
  const depth = clip.depth[frame];
  if (depth === undefined) throw new Error(`TTF1: frame ${frame} is not in the clip`);
  const place = depth * (poses.length - 1);
  const key = Math.min(Math.floor(place), poses.length - 2);
  const t = place - key;
  const next = poses[key + 1]!;
  const { pivots } = BODIES[clip.rig];
  return new Map([...poses[key]!].map(([joint, a]) => {
    const pivot = pivots[joint];
    const b = next.get(joint)!;
    return [joint, pivot ? blendAround(pivot, a, b, t) : blendPlain(a, b, t)] as const;
  }));
}
