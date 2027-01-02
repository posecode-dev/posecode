/** Synthetic TTF1 bytes for the tests. No third-party data is used here. */
import * as THREE from "three";
import { JOINTS, type JointName } from "./body.js";

export type Rows = number[];
export type PoseMap = Partial<Record<JointName, Rows>>;

export const IDENTITY: Rows = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export function rows(rotation: THREE.Quaternion, translation: [number, number, number] = [0, 0, 0]): Rows {
  const e = new THREE.Matrix4().makeRotationFromQuaternion(rotation).elements;
  return [0, 1, 2].flatMap((r) => [e[r]!, e[4 + r]!, e[8 + r]!, translation[r]!]);
}

export const turn = (x: number, y = 0, z = 0): THREE.Quaternion =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(...[x, y, z].map(THREE.MathUtils.degToRad) as [number, number, number], "XYZ"));

export interface ClipSpec {
  depth?: number[];
  paths?: Record<string, PoseMap[]>;
  header?: Record<string, unknown>;
}

/** One little-endian TTF1 file: magic, payload offset, padded JSON header, payload. */
export function makeClip({ depth = [0, 0.5, 1], paths = { good: [{}, {}] }, header = {} }: ClipSpec = {}): Uint8Array {
  const arrays: [string, number[]][] = [
    ["depth", depth],
    ...Object.entries(paths).map(([name, poses]): [string, number[]] => [
      name,
      poses.flatMap((pose) => JOINTS.flatMap((joint) => pose[joint] ?? IDENTITY)),
    ]),
  ];
  let offset = 0;
  const layout: Record<string, [number, number]> = {};
  for (const [name, values] of arrays) {
    layout[name] = [offset, values.length * 4];
    offset += values.length * 4;
  }
  const json = JSON.stringify({
    rig: "body-palm-male",
    fps: 30,
    paths: Object.fromEntries(Object.keys(paths).map((name) => [name, name])),
    layout,
    ...header,
  });
  const start = Math.ceil((8 + json.length) / 16) * 16;
  const bytes = new Uint8Array(start + offset);
  const view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode(`TTF1`));
  view.setUint32(4, start, true);
  bytes.fill(0x20, 8, start);
  bytes.set(new TextEncoder().encode(json), 8);
  arrays.flatMap(([, values]) => values).forEach((value, i) => view.setFloat32(start + 4 * i, value, true));
  return bytes;
}
