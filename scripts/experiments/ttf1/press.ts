/** What a bench press looks like, in the same terms for the source body and the Posecode rig. */
import * as THREE from "three";
import type { PhasePose } from "posecode-eval";
import { BODIES, SOURCE_SIDE, type JointName, type RigName, type Side } from "./body.js";
import type { Pose } from "./clip.js";
import { toMatrix } from "./sample.js";

export interface Press {
  /** Distance between the wrists, metres. A bar keeps it the same. */
  gripWidth: number;
  /** Height difference between the wrists, metres. */
  tilt: number;
  /** Height of the wrists above the shoulders, metres. */
  height: number;
  /** Angle between the upper arms and the sides of the trunk, degrees. */
  flare: number;
  /** Height of the hips above the shoulders, metres. */
  hips: number;
}

type Place = (point: "shoulder" | "elbow" | "wrist" | "hip", side: Side) => THREE.Vector3;
const SIDES: readonly Side[] = ["left", "right"];

function pressOf(at: Place): Press {
  const middle = (point: Parameters<Place>[0]): THREE.Vector3 => at(point, "left").add(at(point, "right")).multiplyScalar(0.5);
  const [shoulders, wrists, hips] = [middle("shoulder"), middle("wrist"), middle("hip")];
  const down = hips.clone().sub(shoulders);
  const flares = SIDES.map((side) => THREE.MathUtils.radToDeg(at("elbow", side).sub(at("shoulder", side)).angleTo(down)));
  return {
    gripWidth: at("wrist", "left").distanceTo(at("wrist", "right")),
    tilt: Math.abs(at("wrist", "left").y - at("wrist", "right").y),
    height: wrists.y - shoulders.y,
    flare: (flares[0]! + flares[1]!) / 2,
    hips: hips.y - shoulders.y,
  };
}

const SOURCE_JOINT = { shoulder: "upper", elbow: "upper", wrist: "fore2", hip: "thigh" } as const;

export const sourcePress = (pose: Pose, rig: RigName): Press => pressOf((point, side) => {
  const s = SOURCE_SIDE[side];
  return BODIES[rig].rest[point + s]!.clone().applyMatrix4(toMatrix(pose.get(`${SOURCE_JOINT[point]}${s}` as JointName)!));
});

export const posecodePress = ({ bones }: Pick<PhasePose, "bones">): Press =>
  pressOf((point, side) => new THREE.Vector3(...bones.get(`${point}_${side}`)!));
