/**
 * Applies the per-joint bar grip (grip-fit.ts) to an avatar's finger bones.
 */

import * as THREE from "three";
import type { GripTarget } from "posecode-parser";
import { fitDigit, type RestDigit } from "./grip-fit.js";
import { gripBar, sideOf } from "./hands.js";
import type { HandSide } from "./arm-solver.js";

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
  digits: AvatarDigit[];
}

interface FittedJoint {
  node: THREE.Object3D;
  local: THREE.Quaternion;
}

export type AvatarGrip = (grips: readonly GripTarget[]) => void;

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
  return {
    wristRest: worldRotation(wristNode),
    middleKnuckle: worldPosition(middle).sub(wrist),
    digits: DIGITS.flatMap((digit) => readDigit(digit, side, wrist, find) ?? []),
  };
}

function fitHand(hand: AvatarHand, anchor: string): FittedJoint[] {
  const bar = gripBar(hand.middleKnuckle, anchor);
  return hand.digits.flatMap(({ joints, rest }) => {
    const turns = fitDigit(rest, bar);
    const worlds = joints.map(({ restWorld }, i) => turns[i]!.clone().multiply(restWorld));
    return joints.map(({ node }, i) => ({
      node,
      local: (i === 0 ? hand.wristRest : worlds[i - 1]!).clone().invert().multiply(worlds[i]!),
    }));
  });
}

/**
 * Read both hands of a calibrated avatar at rest (arms down, palms forward,
 * wrapper scaled) and return a function that closes the gripping ones. Fits are
 * computed on first use and kept, because a hand always holds a bar the same way.
 */
export function createAvatarGrip(
  find: (name: string) => THREE.Object3D | undefined,
): AvatarGrip {
  const hands = { left: readHand("left", find), right: readHand("right", find) };
  const fits = new Map<string, FittedJoint[]>();
  return (grips) => {
    for (const { effector, anchor } of grips) {
      const side = sideOf(effector);
      const hand = side && hands[side];
      if (!hand) continue;
      const key = `${side}:${anchor}`;
      const fit = fits.get(key) ?? fitHand(hand, anchor);
      fits.set(key, fit);
      for (const { node, local } of fit) node.quaternion.copy(local);
    }
  };
}
