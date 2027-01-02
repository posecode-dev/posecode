/** Runs one form of a clip through the parser and the production solve, and measures every frame. */
import * as THREE from "three";
import { probeMovement, type PhasePose } from "posecode-eval";
import { BODIES, SOURCE_SIDE, type JointName, type RigName, type Side } from "./body.js";
import type { Clip, Pose } from "./clip.js";
import { toPosecode } from "./document.js";
import { posecodeFeet, sourceFeet, unclampedFeet, type Feet, type Foot } from "./measure.js";
import { frameOf, retarget } from "./retarget.js";
import { posecodePress, sourcePress, type Press } from "./press.js";
import { samplePose, toMatrix } from "./sample.js";
import { sceneOf, supportOf, type Scene, type Support } from "./scene.js";

/**
 * Where the contacts of a step come from. `from-source` reads them from the source
 * feet and the bench, `ground-lock` always plants the whole feet, and `no-contact` only puts the
 * lowest point on the floor.
 */
export const ROUTES = {
  "from-source": supportOf,
  "ground-lock": () => ({ groundLock: ["feet"], reach: [] }),
  "no-contact": () => ({ groundLock: [], reach: [] }),
} as const satisfies Record<string, (scene: Scene, source: Feet) => Support>;
export type Route = keyof typeof ROUTES;

const SIDES: readonly Side[] = ["left", "right"];
const DOWN = new THREE.Vector3(0, -1, 0);

export interface FrameResult {
  frame: number;
  source: Feet;
  /** Diagnosis: the conversion with no limit and no solver. */
  retargetOnly: Feet;
  solved: Feet;
  /** Lowest mesh point, metres. */
  lowest: number;
  /** Largest angle in degrees between a source segment and the same solved segment. */
  segmentError: Record<string, number>;
  /** Largest move of a joint since the frame before, metres. */
  jump: { source: number; solved: number };
  /** Distance of the ankles from their place in the first solved frame, metres. */
  ankleShift: number;
  press: { source: Press; solved: Press };
}

export interface Clamp { phase: string; joint: string; action: string; requested: number; clamped: number }

export interface FormRun {
  form: string;
  route: Route;
  document: string;
  errors: number;
  clamps: Clamp[];
  frames: FrameResult[];
}

/** Solved segments that are compared with the source: Posecode bone and source joint. */
const SEGMENTS: Record<string, (side: Side) => [bone: string, joint: JointName]> = {
  thigh: (side) => [`hip_${side}`, `thigh${SOURCE_SIDE[side]}`],
  shin: (side) => [`knee_${side}`, `shin${SOURCE_SIDE[side]}`],
  upperArm: (side) => [`shoulder_${side}`, `upper${SOURCE_SIDE[side]}`],
  forearm: (side) => [`elbow_${side}`, `fore0${SOURCE_SIDE[side]}`],
  trunk: () => ["pelvis", "pelvis"],
  head: () => ["neck", "head"],
};

function segmentErrors(pose: Pose, rig: RigName, solved: PhasePose): Record<string, number> {
  return Object.fromEntries(Object.entries(SEGMENTS).map(([name, of]) => [name, Math.max(...SIDES.map((side) => {
    const [bone, joint] = of(side);
    const wanted = DOWN.clone().applyQuaternion(frameOf(pose, joint, rig));
    const actual = DOWN.clone().applyQuaternion(new THREE.Quaternion(...solved.boneQuaternions.get(bone)!));
    return THREE.MathUtils.radToDeg(wanted.angleTo(actual));
  }))]));
}

function solvedMove(a: PhasePose, b: PhasePose, bones: Iterable<string>): number {
  return Math.max(...[...bones].map((bone) => Math.hypot(...a.bones.get(bone)!.map((v, i) => v - b.bones.get(bone)![i]!))));
}

const SOURCE_POINTS: readonly [joint: string, point: string][] = [
  ["thigh", "hip"], ["shin", "knee"], ["foot", "ankle"], ["upper", "shoulder"], ["fore0", "elbow"], ["fore2", "wrist"],
];

function sourceMove(a: Pose, b: Pose, rig: RigName): number {
  return Math.max(...(["L", "R"] as const).flatMap((side) => SOURCE_POINTS.map(([joint, point]) => {
    const at = (pose: Pose): THREE.Vector3 =>
      BODIES[rig].rest[point + side]!.clone().applyMatrix4(toMatrix(pose.get(`${joint}${side}` as JointName)!));
    return at(a).distanceTo(at(b));
  })));
}

export function runForm(clip: Clip, form: string, route: Route): FormRun {
  const scene = sceneOf(clip);
  const poses = clip.depth.map((_, frame) => samplePose(clip, form, frame));
  const converted = poses.map((pose) => retarget(pose, clip.rig, scene));
  const keys = converted.map(({ angles }, frame) => {
    const { groundLock: contacts, reach } = ROUTES[route](scene, sourceFeet(poses[frame]!, clip.rig));
    return { time: frame / clip.fps, angles, contacts, reach };
  });
  const document = toPosecode(`TTF1 ${form}`, keys, { startPose: scene.startPose, props: scene.bench ? ["bench"] : [] });
  const result = probeMovement(document);
  // Phase i ends at source frame i + 1. Frame 0 is the start pose.
  const frames = result.phases.map((phase, i): FrameResult => ({
    frame: i + 1,
    source: sourceFeet(poses[i + 1]!, clip.rig),
    retargetOnly: unclampedFeet(converted[i + 1]!.angles, scene.root),
    solved: posecodeFeet(phase.bones, phase.boneQuaternions),
    lowest: phase.meshMinY,
    segmentError: segmentErrors(poses[i + 1]!, clip.rig, phase),
    jump: {
      source: i === 0 ? 0 : sourceMove(poses[i]!, poses[i + 1]!, clip.rig),
      solved: i === 0 ? 0 : solvedMove(result.phases[i - 1]!, phase, phase.bones.keys()),
    },
    ankleShift: solvedMove(result.phases[0]!, phase, ["ankle_left", "ankle_right"]),
    press: { source: sourcePress(poses[i + 1]!, clip.rig), solved: posecodePress(phase) },
  }));
  const clamps = result.warnings.map(({ phase, joint, action, requested, clamped }) => ({ phase, joint, action, requested, clamped }));
  return { form, route, document, errors: result.errors.length, clamps, frames };
}

/** The name that the parser gives to targets under `pose start`. */
const START_POSE = "start pose";

/** How much higher the heel is than the toes, on the side where it is most. */
export const heelLift = (feet: Feet): number => Math.max(...Object.values(feet).map(({ heel, toe }: Foot) => heel - toe));

export interface FormSummary {
  errors: number;
  /** `joint action` of the clamps in the start pose: it has no contact, so a planted ankle gets the free limit. */
  startClamps: string[];
  /** In the steps: `joint action` → frames that were clamped, the largest request, and the limits that applied. An ankle has two: free and planted. */
  clamps: Record<string, { frames: number; requested: number; limits: number[] }>;
  heelLift: Record<"source" | "retargetOnly" | "solved", number>;
  segmentErrorDeg: number;
  floorError: number;
  jump: { source: number; solved: number };
  ankleShift: number;
}

/** The largest value of each measurement over the clip. Metres and degrees. */
export function summarize({ errors, clamps, frames }: FormRun): FormSummary {
  const most = (of: (frame: FrameResult) => number): number => Math.max(...frames.map(of));
  const namesOf = (list: readonly Clamp[]): string[] => [...new Set(list.map(({ joint, action }) => `${joint} ${action}`))];
  const inSteps = clamps.filter(({ phase }) => phase !== START_POSE);
  return {
    errors,
    startClamps: namesOf(clamps.filter(({ phase }) => phase === START_POSE)),
    clamps: Object.fromEntries(namesOf(inSteps).map((name) => {
      const own = inSteps.filter(({ joint, action }) => `${joint} ${action}` === name);
      return [name, { frames: own.length, requested: Math.max(...own.map((c) => c.requested)), limits: [...new Set(own.map((c) => c.clamped))] }];
    })),
    heelLift: {
      source: most((f) => heelLift(f.source)),
      retargetOnly: most((f) => heelLift(f.retargetOnly)),
      solved: most((f) => heelLift(f.solved)),
    },
    segmentErrorDeg: most((f) => Math.max(...Object.values(f.segmentError))),
    floorError: most((f) => Math.abs(f.lowest)),
    jump: { source: most((f) => f.jump.source), solved: most((f) => f.jump.solved) },
    ankleShift: most((f) => f.ankleShift),
  };
}
