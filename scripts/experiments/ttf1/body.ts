/**
 * The TalktoFit bodies: joint names and rest positions.
 *
 * A clip holds turns and shifts from a rest stance, but neither the joint names
 * nor the joint centres. The names come from `data/rigs/body-palm-*.json`, the
 * centres from `motions/body.py` and `motions/rig.py`, and the two sole points
 * were measured on the foot of `body-palm-*.bin`
 * (github.com/cihataykas/talktofit-3d-exercises, MIT, commit 45de7f1).
 *
 * Metres, y up, the body looks to +z. `L` is the side of negative x. That is
 * the RIGHT side of the body, so `L` maps to Posecode `_right`.
 */
import * as THREE from "three";

export const RIGS = ["body-palm-male", "body-palm-female", "body-grip-male", "body-grip-female"] as const;
export type RigName = (typeof RIGS)[number];

export const JOINTS = [
  "pelvis", "chest", "head",
  "thighL", "shinL", "footL", "upperL", "fore0L", "fore1L", "fore2L", "gripL",
  "thighR", "shinR", "footR", "upperR", "fore0R", "fore1R", "fore2R", "gripR",
] as const;

export type JointName = (typeof JOINTS)[number];
export type SourceSide = "L" | "R";
export type Side = "left" | "right";

export const SOURCE_SIDE: Readonly<Record<Side, SourceSide>> = { left: "R", right: "L" };

export interface Body {
  /** Rest positions: `hipL`, `hipR`, `kneeL`, … in metres. */
  rest: Readonly<Record<string, THREE.Vector3>>;
  /** Joints that the source player turns around their centre instead of blending plainly. */
  pivots: Readonly<Partial<Record<JointName, THREE.Vector3>>>;
}

type Point = "hip" | "knee" | "ankle" | "heel" | "toe" | "shoulder" | "elbow" | "wrist";
const centre = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const shareOf = (height: number) => (x: number, y: number, z: number): THREE.Vector3 =>
  centre(x, y, z).multiplyScalar(height);
const ofMale = shareOf(1.82);
const ofFemale = shareOf(1.71);

/** Rest positions for the side of positive x. */
const POSITIVE_SIDE: Readonly<Record<"body-palm-male" | "body-palm-female", Readonly<Record<Point, THREE.Vector3>>>> = {
  "body-palm-male": {
    hip: centre(0.092, 0.955, -0.015),
    knee: centre(0.126, 0.53, -0.045),
    ankle: centre(0.145, 0.085, -0.066),
    heel: centre(0.13, 0, -0.125),
    toe: centre(0.18, 0, 0.165),
    shoulder: ofMale(0.106, 0.782, -0.029),
    elbow: ofMale(0.162, 0.641, -0.032),
    wrist: ofMale(0.212, 0.52, -0.004),
  },
  "body-palm-female": {
    hip: centre(0.082, 0.9, -0.022),
    knee: centre(0.089, 0.505, -0.038),
    ankle: centre(0.105, 0.08, -0.048),
    heel: centre(0.097, 0, -0.097),
    toe: centre(0.101, 0, 0.157),
    shoulder: ofFemale(0.081, 0.795, -0.039),
    elbow: ofFemale(0.132, 0.646, -0.035),
    wrist: ofFemale(0.184, 0.541, 0),
  },
};

const mirrored = (p: THREE.Vector3): THREE.Vector3 => centre(-p.x, p.y, p.z);

function bodyFrom(points: Readonly<Record<Point, THREE.Vector3>>): Body {
  const rest: Record<string, THREE.Vector3> = Object.fromEntries(
    Object.entries(points).flatMap(([name, p]) => [[`${name}R`, p], [`${name}L`, mirrored(p)]]),
  );
  const pivots = Object.fromEntries((["L", "R"] as const).flatMap((side) => [
    [`upper${side}`, rest[`shoulder${side}`]!],
    ...[0, 1, 2].map((i) => [`fore${i}${side}`, rest[`elbow${side}`]!]),
    // A hand is stored in its own axes, so it turns around its own origin.
    [`grip${side}`, new THREE.Vector3()],
  ]));
  return { rest, pivots };
}

export const BODIES: Readonly<Record<RigName, Body>> = {
  "body-palm-male": bodyFrom(POSITIVE_SIDE["body-palm-male"]),
  "body-palm-female": bodyFrom(POSITIVE_SIDE["body-palm-female"]),
  // The same bodies with closed hands. The joint centres do not change.
  "body-grip-male": bodyFrom(POSITIVE_SIDE["body-palm-male"]),
  "body-grip-female": bodyFrom(POSITIVE_SIDE["body-palm-female"]),
};
