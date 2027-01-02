/**
 * Source joint matrices → angles of the Posecode rig, WITHOUT any limit.
 *
 * Posecode limbs rest straight down and a knee or an elbow turns around one axis
 * only. The source limbs rest at a slight angle. So each limb is described by
 * the directions of its two segments: the bend between them, and the plane they
 * bend in. The parser applies the range-of-motion limits later.
 */
import * as THREE from "three";
import { BODIES, JOINTS, RIGS, SOURCE_SIDE, type Body, type JointName, type RigName, type Side } from "./body.js";
import type { Pose } from "./clip.js";
import { toQuaternion } from "./sample.js";

export interface Angles { x: number; y: number; z: number }

export interface Retargeted {
  /** Posecode bone → authored angles in degrees. A hip counts from the vertical, not from the hinged pelvis. */
  angles: ReadonlyMap<string, Angles>;
  /** Turns in degrees on axes that the Posecode joint does not have. */
  dropped: ReadonlyMap<string, Angles>;
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** Below this bend the plane of the two segments is not reliable, so the source matrix gives the hinge axis. */
const STRAIGHT_DEG = 5;
const SIDES: readonly Side[] = ["left", "right"];
const deg = THREE.MathUtils.radToDeg;

const SEGMENTS: readonly [joint: string, from: string, to: string][] = [
  ["thigh", "hip", "knee"], ["shin", "knee", "ankle"], ["upper", "shoulder", "elbow"],
  ["fore0", "elbow", "wrist"], ["fore1", "elbow", "wrist"], ["fore2", "elbow", "wrist"],
];

function restDirection({ rest }: Body, joint: JointName): THREE.Vector3 | null {
  const side = joint.slice(-1);
  const segment = SEGMENTS.find(([name]) => `${name}${side}` === joint);
  return segment ? rest[segment[2] + side]!.clone().sub(rest[segment[1] + side]!).normalize() : null;
}

type Frames = Readonly<Record<JointName, THREE.Quaternion>>;

const framesOf = (body: Body): Frames => Object.fromEntries(JOINTS.map((joint) => {
  const direction = restDirection(body, joint);
  return [joint, direction ? new THREE.Quaternion().setFromUnitVectors(DOWN, direction) : new THREE.Quaternion()];
})) as Record<JointName, THREE.Quaternion>;

/** Turn from a Posecode rest segment to the source rest segment, per body. */
export const REST_FRAMES = Object.fromEntries(RIGS.map((rig) => [rig, framesOf(BODIES[rig])])) as Readonly<Record<RigName, Frames>>;

/** World turn of a source segment, counted from the Posecode rest segment. */
export const frameOf = (pose: Pose, joint: JointName, rig: RigName): THREE.Quaternion =>
  toQuaternion(pose.get(joint)!).multiply(REST_FRAMES[rig][joint]);

const local = (parent: THREE.Quaternion, child: THREE.Quaternion): THREE.Quaternion =>
  parent.clone().invert().multiply(child);

const aboutX = (degrees: number): THREE.Quaternion =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(degrees), 0, 0));

function anglesOf(q: THREE.Quaternion): Angles {
  const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
  return { x: deg(e.x), y: deg(e.y), z: deg(e.z) };
}

type FrameAt = (joint: JointName) => THREE.Quaternion;

/** Frame of the upper segment, with x as the hinge axis, and the bend in degrees. */
function bendOf(upper: THREE.Quaternion, lower: THREE.Quaternion, hinge: 1 | -1): { frame: THREE.Quaternion; bend: number } {
  const a = DOWN.clone().applyQuaternion(upper);
  const b = DOWN.clone().applyQuaternion(lower);
  const angle = deg(a.angleTo(b));
  if (angle < STRAIGHT_DEG) {
    // Signed, because a resting leg can be bent slightly the other way.
    const inFrame = b.clone().applyQuaternion(upper.clone().invert());
    return { frame: upper, bend: deg(Math.atan2(-inFrame.z, -inFrame.y)) };
  }
  const x = a.clone().cross(b).normalize().multiplyScalar(hinge);
  const y = a.clone().negate();
  const frame = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  return { frame, bend: hinge * angle };
}

function legOf(frameAt: FrameAt, side: Side, hinge: number): { angles: [string, Angles][]; dropped: [string, Angles][] } {
  const s = SOURCE_SIDE[side];
  const { frame, bend } = bendOf(frameAt(`thigh${s}`), frameAt(`shin${s}`), 1);
  const hip = anglesOf(local(aboutX(hinge), frame));
  const ankle = anglesOf(local(frame.clone().multiply(aboutX(bend)), frameAt(`foot${s}`)));
  return {
    angles: [
      // The renderer subtracts the hinge from the hip again.
      [`hip_${side}`, { ...hip, x: hip.x + hinge }],
      [`knee_${side}`, { x: bend, y: 0, z: 0 }],
      [`ankle_${side}`, { x: ankle.x, y: 0, z: 0 }],
    ],
    dropped: [[`ankle_${side}`, { ...ankle, x: 0 }]],
  };
}

function armOf(frameAt: FrameAt, side: Side, chest: THREE.Quaternion): [string, Angles][] {
  const s = SOURCE_SIDE[side];
  const { frame, bend } = bendOf(frameAt(`upper${s}`), frameAt(`fore0${s}`), -1);
  // The turn of the forearm and the hand is not converted: the squat does not need it.
  return [[`shoulder_${side}`, anglesOf(local(chest, frame))], [`elbow_${side}`, { x: bend, y: 0, z: 0 }]];
}

export function retarget(pose: Pose, rig: RigName): Retargeted {
  const frameAt: FrameAt = (joint) => frameOf(pose, joint, rig);
  const pelvis = anglesOf(frameAt("pelvis"));
  const chest = frameAt("chest");
  const legs = SIDES.map((side) => legOf(frameAt, side, pelvis.x));
  return {
    angles: new Map<string, Angles>([
      ["pelvis", { x: pelvis.x, y: 0, z: 0 }],
      ["spine", anglesOf(local(aboutX(pelvis.x), chest))],
      ["neck", anglesOf(local(chest, frameAt("head")))],
      ...legs.flatMap((leg) => leg.angles),
      ...SIDES.flatMap((side) => armOf(frameAt, side, chest)),
    ]),
    dropped: new Map<string, Angles>([["pelvis", { ...pelvis, x: 0 }], ...legs.flatMap((leg) => leg.dropped)]),
  };
}
