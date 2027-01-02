/**
 * The male TalktoFit body: joint names and rest positions.
 *
 * A clip holds turns and shifts from this rest stance, but neither the joint
 * names nor the joint centres. The names come from `data/rigs/body-palm-male.json`,
 * the centres from `motions/body.py` and `motions/rig.py`, and the two sole
 * points were measured on the foot of `body-palm-male.bin`
 * (github.com/cihataykas/talktofit-3d-exercises, MIT, commit 45de7f1).
 *
 * Metres, y up, the body looks to +z. `L` is the side of negative x. That is
 * the RIGHT side of the body, so `L` maps to Posecode `_right`.
 */
import * as THREE from "three";

export const RIG = "body-palm-male";

export const JOINTS = [
  "pelvis", "chest", "head",
  "thighL", "shinL", "footL", "upperL", "fore0L", "fore1L", "fore2L", "gripL",
  "thighR", "shinR", "footR", "upperR", "fore0R", "fore1R", "fore2R", "gripR",
] as const;

export type JointName = (typeof JOINTS)[number];
export type SourceSide = "L" | "R";
export type Side = "left" | "right";

export const SOURCE_SIDE: Readonly<Record<Side, SourceSide>> = { left: "R", right: "L" };

const HEIGHT = 1.82;
const centre = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const share = (x: number, y: number, z: number): THREE.Vector3 => centre(x, y, z).multiplyScalar(HEIGHT);

/** Rest positions for the side of positive x. */
const POSITIVE_SIDE = {
  hip: centre(0.092, 0.955, -0.015),
  knee: centre(0.126, 0.53, -0.045),
  ankle: centre(0.145, 0.085, -0.066),
  heel: centre(0.13, 0, -0.125),
  toe: centre(0.18, 0, 0.165),
  shoulder: share(0.106, 0.782, -0.029),
  elbow: share(0.162, 0.641, -0.032),
  wrist: share(0.212, 0.52, -0.004),
};

const mirrored = (p: THREE.Vector3): THREE.Vector3 => centre(-p.x, p.y, p.z);

/** `hipL`, `hipR`, `kneeL`, … in metres. */
export const REST: Readonly<Record<string, THREE.Vector3>> = Object.fromEntries(
  Object.entries(POSITIVE_SIDE).flatMap(([name, p]) => [[`${name}R`, p], [`${name}L`, mirrored(p)]]),
);

/** Joints that the source player turns around their centre instead of blending plainly. */
export const PIVOTS: Readonly<Partial<Record<JointName, THREE.Vector3>>> = Object.fromEntries(
  (["L", "R"] as const).flatMap((side) => [
    [`upper${side}`, REST[`shoulder${side}`]!],
    ...[0, 1, 2].map((i) => [`fore${i}${side}`, REST[`elbow${side}`]!]),
    // A hand is stored in its own axes, so it turns around its own origin.
    [`grip${side}`, new THREE.Vector3()],
  ]),
);
