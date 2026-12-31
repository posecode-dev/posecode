/**
 * Whole-arm pose solver: puts a point of the hand on a target AND turns the hand
 * the right way, using shoulder, elbow, forearm roll and wrist together.
 *
 * Position-only CCD (ik.ts) leaves the arm's axial freedom arbitrary, and the
 * wrist cannot make up for it (70° of extension, no roll). This is a small
 * damped least-squares solve over the joints' own Euler angles, so every joint
 * limit is a plain box on a variable and no iterate can leave the ROM. A weak
 * pull toward the incoming pose picks the nearest solution, which keeps the
 * result continuous from frame to frame.
 */

import * as THREE from "three";
import { eulerRomFor } from "posecode-parser";
import type { Mannequin } from "./mannequin.js";
import { readTrunkEuler, trunkFrameOf, writeTrunkEuler } from "./scapula.js";

export type HandSide = "left" | "right";

/** Outward palm normal in the wrist frame (both hands; see mannequin.addPalm). */
export const PALM_AXIS: Readonly<THREE.Vector3> = new THREE.Vector3(0, 0, 1);

export interface HandGoal {
  /** Point fixed to the hand, in the wrist's frame. */
  local: THREE.Vector3;
  /** World position that point must occupy. */
  target: THREE.Vector3;
  /** World direction the palm should face. */
  palm: THREE.Vector3;
  /** Importance of `palm` (0..1). */
  palmWeight: number;
  /** World direction the thumb side of the hand should face. */
  thumb: THREE.Vector3;
  /** Importance of `thumb` (0..1). */
  thumbWeight: number;
}

/** Residual scales: 5 mm of position and 20° of aim both cost 1. */
const POSITION_SCALE = 200;
const AIM_SCALE = 3;
/**
 * Pull toward the incoming pose per radian, for shoulder, elbow, wrist × X, Y, Z.
 * Swing and elbow bend are what the author wrote, so they are stiff; axial roll
 * and the wrist are what a person adjusts to place a hand, so they are loose.
 */
const DRIFT_SCALE = [1.5, 0.6, 1.5, 3, 0.6, 1, 0.6, 0.3, 0.6] as const;
const MAX_ITERATIONS = 24;
const STEP = 1e-5;
const TWO_PI = Math.PI * 2;
const DEG = Math.PI / 180;
/** Solved Y angles stay short of 90°, past which other passes misread them. */
const DECODABLE_Y = 89 * DEG;

/** Local axis pointing out of the thumb side of the hand. */
export function thumbAxis(side: HandSide): THREE.Vector3 {
  return new THREE.Vector3(side === "left" ? 1 : -1, 0, 0);
}

interface Variable {
  /** Index into the 9 arm angles: shoulder, elbow, wrist × X, Y, Z. */
  index: number;
  min: number;
  max: number;
}

/** Shift an angle by whole turns into [-π, π]. */
function wrap(angle: number): number {
  return angle - TWO_PI * Math.round(angle / TWO_PI);
}

type Angles = [number, number, number];
type Bounds = Record<"x" | "y" | "z", readonly [number, number]>;

/**
 * A joint's Euler angles in the one of their two equivalent forms that fits its
 * ROM. The decoder only ever returns |Y| ≤ 90°, so a forearm supinated to 92°
 * comes back as a flipped triple with X and Z half a turn away.
 */
function anglesInRom({ x, y, z }: THREE.Euler, bounds: Bounds): Angles {
  const excess = (angles: Angles): number =>
    (["x", "y", "z"] as const).reduce((sum, axis, i) => {
      const [min, max] = bounds[axis];
      return sum + Math.max(0, min - angles[i]!) + Math.max(0, angles[i]! - max);
    }, 0);
  const forms: Angles[] = [
    [x, y, z],
    [wrap(x + Math.PI), wrap(Math.PI - y), wrap(z + Math.PI)],
  ];
  // ±180° is the same angle; overhead arms sit right on that seam.
  const all = forms.flatMap((form): Angles[] => [
    form,
    [form[0] - TWO_PI * Math.sign(form[0] || 1), form[1], form[2]],
  ]);
  return all.reduce((best, form) => (excess(form) < excess(best) - 1e-6 ? form : best));
}

/** Configured ROM in radians; an unknown joint is held where it is. */
function romRadians(id: string, current: THREE.Euler): Bounds {
  const rom = eulerRomFor(id);
  const axis = (key: "x" | "y" | "z"): readonly [number, number] =>
    rom ? [rom[key].min * DEG, rom[key].max * DEG] : [current[key], current[key]];
  return { x: axis("x"), y: axis("y"), z: axis("z") };
}

/** Solve `A·x = b` for a small symmetric positive-definite system. */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const rows = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(rows[row]![col]!) > Math.abs(rows[pivot]![col]!)) pivot = row;
    }
    [rows[col], rows[pivot]] = [rows[pivot]!, rows[col]!];
    const head = rows[col]!;
    for (let row = col + 1; row < n; row++) {
      const factor = rows[row]![col]! / head[col]!;
      for (let k = col; k <= n; k++) rows[row]![k]! -= factor * head[k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = rows[row]![n]!;
    for (let k = row + 1; k < n; k++) sum -= rows[row]![k]! * x[k]!;
    x[row] = sum / rows[row]![row]!;
  }
  return x;
}

/** Damped least squares over box-bounded variables. Returns the best angles. */
function minimize(
  start: readonly number[],
  variables: readonly Variable[],
  residuals: (angles: readonly number[]) => number[],
): number[] {
  const cost = (r: readonly number[]): number => r.reduce((sum, v) => sum + v * v, 0);
  let angles = [...start];
  let r = residuals(angles);
  let best = cost(r);
  let damping = 1e-3;
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    const columns = variables.map(({ index }) => {
      const probe = [...angles];
      probe[index]! += STEP;
      return residuals(probe).map((value, i) => (value - r[i]!) / STEP);
    });
    const gradient = columns.map((column) => column.reduce((sum, v, i) => sum + v * r[i]!, 0));
    // A variable resting on its limit and pushed outward is not free to move.
    const free = variables.flatMap(({ index, min, max }, i) => {
      const blocked =
        (angles[index]! <= min + 1e-9 && gradient[i]! > 0) ||
        (angles[index]! >= max - 1e-9 && gradient[i]! < 0);
      return blocked ? [] : [i];
    });
    if (free.length === 0) break;
    const normal = free.map((i) =>
      free.map((j) => columns[i]!.reduce((sum, v, k) => sum + v * columns[j]![k]!, 0)));

    let improved = false;
    for (let attempt = 0; attempt < 6 && !improved; attempt++) {
      const damped = normal.map((row, i) =>
        row.map((value, j) => (i === j ? value * (1 + damping) + damping : value)));
      const step = solveLinear(damped, free.map((i) => -gradient[i]!));
      const next = [...angles];
      free.forEach((i, k) => {
        const { index, min, max } = variables[i]!;
        next[index] = THREE.MathUtils.clamp(angles[index]! + step[k]!, min, max);
      });
      const nextResiduals = residuals(next);
      const nextCost = cost(nextResiduals);
      if (nextCost < best) {
        const gain = best - nextCost;
        angles = next;
        r = nextResiduals;
        best = nextCost;
        damping = Math.max(damping / 5, 1e-7);
        improved = true;
        if (gain < 1e-8) return angles;
      } else {
        damping *= 8;
      }
    }
    if (!improved) break;
  }
  return angles;
}

/**
 * Pose one arm for `goal`. `aimWeight` scales the two directions (not the
 * position), so a contact can fade its hand orientation in while the hand stays
 * where it is. Returns false when the rig lacks the arm.
 */
export function solveArm(m: Mannequin, side: HandSide, goal: HandGoal, aimWeight = 1): boolean {
  const ids = [`shoulder_${side}`, `elbow_${side}`, `wrist_${side}`];
  const [shoulder, elbow, wrist] = ids.map((id) => m.bones.get(id));
  if (!shoulder?.parent || !elbow || !wrist) return false;
  const joints = [shoulder, elbow, wrist];
  m.root.updateMatrixWorld(true);

  const euler = new THREE.Euler();
  const start: number[] = [];
  const variables: Variable[] = [];
  joints.forEach((joint, j) => {
    readTrunkEuler(joint, euler);
    const bounds = romRadians(ids[j]!, euler);
    const angles = anglesInRom(euler, bounds);
    start.push(...angles);
    (["x", "y", "z"] as const).forEach((axis, a) => {
      const [low, high] = bounds[axis];
      const cap = axis === "y" ? DECODABLE_Y : Infinity;
      // Never yank an incoming pose that is already past a bound.
      const min = Math.min(Math.max(low, -cap), angles[a]!);
      const max = Math.max(Math.min(high, cap), angles[a]!);
      if (max - min > 1e-6) variables.push({ index: j * 3 + a, min, max });
    });
  });

  // Fixed part of the chain: the frame the shoulder's trunk-relative angles
  // are measured in, and the joint centres.
  const base = shoulder.parent.getWorldQuaternion(new THREE.Quaternion());
  const trunk = trunkFrameOf(shoulder);
  if (trunk) base.multiply(trunk.clone().invert());
  const origin = shoulder.getWorldPosition(new THREE.Vector3());
  const thumbLocal = thumbAxis(side);
  const aim = AIM_SCALE * THREE.MathUtils.clamp(aimWeight, 0, 1);
  const palmScale = aim * Math.sqrt(goal.palmWeight);
  const thumbScale = aim * Math.sqrt(goal.thumbWeight);

  const world = new THREE.Quaternion();
  const local = new THREE.Quaternion();
  const point = new THREE.Vector3();
  const v = new THREE.Vector3();
  const turn = (angles: readonly number[], j: number): void => {
    euler.set(angles[j * 3]!, angles[j * 3 + 1]!, angles[j * 3 + 2]!, "XYZ");
    world.multiply(local.setFromEuler(euler));
  };
  const residuals = (angles: readonly number[]): number[] => {
    world.copy(base);
    point.copy(origin);
    turn(angles, 0);
    point.add(v.copy(elbow.position).applyQuaternion(world));
    turn(angles, 1);
    point.add(v.copy(wrist.position).applyQuaternion(world));
    turn(angles, 2);
    point.add(v.copy(goal.local).applyQuaternion(world)).sub(goal.target);
    const out = [point.x * POSITION_SCALE, point.y * POSITION_SCALE, point.z * POSITION_SCALE];
    v.copy(thumbLocal).applyQuaternion(world).sub(goal.thumb);
    out.push(v.x * thumbScale, v.y * thumbScale, v.z * thumbScale);
    v.copy(PALM_AXIS).applyQuaternion(world).sub(goal.palm);
    out.push(v.x * palmScale, v.y * palmScale, v.z * palmScale);
    for (const { index } of variables) out.push((angles[index]! - start[index]!) * DRIFT_SCALE[index]!);
    return out;
  };

  const solved = minimize(start, variables, residuals);
  joints.forEach((joint, j) => {
    euler.set(solved[j * 3]!, solved[j * 3 + 1]!, solved[j * 3 + 2]!, "XYZ");
    writeTrunkEuler(joint, euler);
  });
  m.root.updateMatrixWorld(true);
  return true;
}

/** Bring the wrist to a point with the least change of pose; direction is free. */
export function moveWrist(m: Mannequin, side: HandSide, target: THREE.Vector3): boolean {
  return solveArm(m, side, {
    local: new THREE.Vector3(),
    target,
    palm: PALM_AXIS.clone(),
    palmWeight: 0,
    thumb: thumbAxis(side),
    thumbWeight: 0,
  }, 0);
}
