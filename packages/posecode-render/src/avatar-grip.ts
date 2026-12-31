/**
 * Applies the per-joint bar grip (grip-fit.ts) to an avatar's finger bones.
 */

import * as THREE from "three";
import {
  FINGER_FLESH,
  fitDigit,
  gripCloseWeight,
  PALM_HALF_THICKNESS,
  type GripBar,
  type RestDigit,
} from "./grip-fit.js";
import { holdCenter, type HandHold } from "./hands.js";
import type { HandSide } from "./arm-solver.js";
import type { Mannequin } from "./mannequin.js";

/** Smallest finger bundle a fist can make (metres). */
const MIN_FIST_RADIUS = 0.008;
const DIGITS = ["thumb", "index", "middle", "ring", "pinky"] as const;

/** One finger joint: its bone and its calibrated rest orientation. */
interface RestJoint {
  node: THREE.Object3D;
  restWorld: THREE.Quaternion;
}

interface AvatarDigit {
  joints: RestJoint[];
  rest: RestDigit;
}

interface AvatarHand {
  wristRest: THREE.Quaternion;
  middleKnuckle: THREE.Vector3;
  /** Radius of the bundle the curled fingers make in front of the palm. */
  fistRadius: number;
  digits: AvatarDigit[];
}

interface FittedJoint {
  node: THREE.Object3D;
  local: THREE.Quaternion;
}

/** Closes the avatar's holding hands; `driver` says how each hand sits on what it holds. */
export type AvatarGrip = (holds: readonly HandHold[], driver: Mannequin) => void;

const worldPosition = (node: THREE.Object3D): THREE.Vector3 =>
  node.getWorldPosition(new THREE.Vector3());
const worldRotation = (node: THREE.Object3D): THREE.Quaternion =>
  node.getWorldQuaternion(new THREE.Quaternion());

function readDigit(
  digit: (typeof DIGITS)[number],
  side: HandSide,
  wrist: THREE.Vector3,
  find: (name: string) => THREE.Object3D | undefined,
): AvatarDigit | null {
  const name = `${side === "left" ? "Left" : "Right"}Hand${digit[0]!.toUpperCase()}${digit.slice(1)}`;
  const nodes = [1, 2, 3].map((i) => find(`${name}${i}`));
  const [a, b, c] = nodes;
  if (!a || !b || !c) return null;
  const at = (node: THREE.Object3D): THREE.Vector3 => worldPosition(node).sub(wrist);
  const tipNode = find(`${name}4`);
  // Rigs without an end bone: assume the last segment matches the one before.
  const tip = tipNode ? at(tipNode) : at(c).multiplyScalar(2).sub(at(b));
  return {
    joints: [a, b, c].map((node) => ({ node, restWorld: worldRotation(node) })),
    rest: { points: [at(a), at(b), at(c), tip], thumb: digit === "thumb" },
  };
}

function readHand(
  side: HandSide,
  find: (name: string) => THREE.Object3D | undefined,
): AvatarHand | null {
  const S = side === "left" ? "Left" : "Right";
  const wristNode = find(`${S}Hand`);
  const middle = find(`${S}HandMiddle1`);
  if (!wristNode || !middle) return null;
  const wrist = worldPosition(wristNode);
  const digits = DIGITS.flatMap((digit) => readDigit(digit, side, wrist, find) ?? []);
  // Curled, a finger stands its first segment (plus its flesh) off the palm.
  const reach = Math.max(
    ...digits.filter(({ rest }) => !rest.thumb).map(({ rest }) => rest.points[0].distanceTo(rest.points[1])),
  );
  return {
    wristRest: worldRotation(wristNode),
    middleKnuckle: worldPosition(middle).sub(wrist),
    fistRadius: Math.max(MIN_FIST_RADIUS, (reach + FINGER_FLESH[0] - PALM_HALF_THICKNESS) / 2),
    digits,
  };
}

function fitHand(hand: AvatarHand, hold: HandHold, axis: THREE.Vector3): FittedJoint[] {
  // A fist's "bar" is this hand's own curled fingers, so it has their size.
  const rail = hold.fist ? { ...hold, radius: hand.fistRadius } : hold;
  const bar: GripBar = {
    center: holdCenter(hand.middleKnuckle, rail),
    axis,
    radius: rail.radius,
    ...(hold.fist ? { fist: true } : {}),
  };
  return hand.digits.flatMap(({ joints, rest }) => {
    const turns = fitDigit(rest, bar);
    const worlds = joints.map(({ restWorld }, i) => turns[i]!.clone().multiply(restWorld));
    return joints.map(({ node }, i) => ({
      node,
      local: (i === 0 ? hand.wristRest : worlds[i - 1]!).clone().invert().multiply(worlds[i]!),
    }));
  });
}

/** Direction of a held bar or limb as the driver's wrist sees it. */
function axisInWrist(driver: Mannequin, { side, axis }: HandHold): THREE.Vector3 | null {
  const wrist = driver.bones.get(`wrist_${side}`);
  return wrist ? axis.clone().applyQuaternion(worldRotation(wrist).invert()).normalize() : null;
}

/** Holds this close in direction (a fraction of a degree) share one fit. */
const AXIS_GRID = 200;

/**
 * Read both hands of a calibrated avatar at rest (arms down, palms forward,
 * wrapper scaled) and return a function that closes the holding ones. A hand
 * rarely sits perfectly square on its bar (the wrist runs out of sideways
 * bend at the top of a pull-up), so each fit uses the bar's real direction in
 * the hand. The last fit per hand is kept: a steady hold costs nothing.
 */
export function createAvatarGrip(
  find: (name: string) => THREE.Object3D | undefined,
): AvatarGrip {
  const hands = { left: readHand("left", find), right: readHand("right", find) };
  const last = new Map<HandSide, { key: string; fit: FittedJoint[] }>();
  return (holds, driver) => {
    for (const hold of holds) {
      const hand = hands[hold.side];
      const axis = axisInWrist(driver, hold);
      const close = hold.fist ? hold.weight : gripCloseWeight(hold.weight);
      if (!hand || !axis || close <= 0) continue;
      const shape = [hold.radius, hold.palmT, hold.fist ? 1 : 0, ...axis.toArray()];
      const key = shape.map((v) => Math.round(v * AXIS_GRID)).join(":");
      const kept = last.get(hold.side);
      const fit = kept?.key === key ? kept.fit : fitHand(hand, hold, axis);
      last.set(hold.side, { key, fit });
      for (const { node, local } of fit) node.quaternion.slerp(local, close);
    }
  };
}
