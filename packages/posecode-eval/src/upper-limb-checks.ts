/** Movement signatures for shoulder-blade work and for hands on bars. */
import type { MovementChecks } from "./checks.js";
import {
  distanceBetween,
  heightOf,
  palmBarAngleDeg,
  palmFloorAngleDeg,
} from "./metrics.js";
import type { PhasePose } from "./probe.js";

type Check = MovementChecks["checks"][number];

/** Compare one measurement between two named phases of a movement. */
function phaseChange(
  id: string,
  from: string,
  to: string,
  measure: (pose: PhasePose) => number,
  min: number,
  max: number,
): Check {
  return (result) => {
    const start = result.phases.find((pose) => pose.name === from);
    const end = result.phases.find((pose) => pose.name === to);
    if (!start || !end) return { id, pass: false, detail: `phase "${from}" or "${to}" not found` };
    const change = measure(end) - measure(start);
    return {
      id,
      pass: change >= min && change <= max,
      detail: `${change.toFixed(3)}m from "${from}" to "${to}" (want ${min} to ${max})`,
    };
  };
}

/** Largest reading over both hands in one phase must stay under `max` degrees. */
function bothPalms(
  id: string,
  name: string,
  measure: (pose: PhasePose, side: "left" | "right") => number,
  max: number,
): Check {
  return (result) => {
    const pose = result.phases.find((candidate) => candidate.name === name);
    if (!pose) return { id, pass: false, detail: `phase "${name}" not found` };
    const angle = Math.max(measure(pose, "left"), measure(pose, "right"));
    return { id, pass: angle <= max, detail: `${angle.toFixed(1)}° (want ≤ ${max}°)` };
  };
}

const shoulderHeight = (pose: PhasePose): number => heightOf(pose, "shoulder_left");
const pelvisHeight = (pose: PhasePose): number => heightOf(pose, "pelvis");
const armLength = (pose: PhasePose): number => distanceBetween(pose, "shoulder_left", "wrist_left");
/** Chest height over the shoulder joints: rises when the body pushes away. */
const chestOverShoulders = (pose: PhasePose): number => heightOf(pose, "chest") - shoulderHeight(pose);
const palmBehind: typeof palmBarAngleDeg = (pose, side) => 180 - palmBarAngleDeg(pose, side);

export const UPPER_LIMB_CHECKS: MovementChecks[] = [
  {
    movement: "shoulder-shrug",
    checks: [
      phaseChange("shoulders-rise", "Press down", "Shrug", shoulderHeight, 0.05, 0.16),
      phaseChange("arms-stay-long", "Press down", "Shrug", armLength, -0.005, 0.005),
    ],
  },
  {
    movement: "scapular-push-up",
    checks: [
      phaseChange("body-pushes-away", "Sink", "Push away", chestOverShoulders, 0.03, 0.16),
      phaseChange("elbows-stay-straight", "Sink", "Push away", armLength, -0.01, 0.01),
      bothPalms("palms-flat", "Sink", palmFloorAngleDeg, 35),
    ],
  },
  {
    movement: "scapular-pull-up",
    checks: [
      phaseChange("body-rises", "Long hang", "Set the shoulders", pelvisHeight, 0.03, 0.16),
      phaseChange("elbows-stay-straight", "Long hang", "Set the shoulders", armLength, -0.01, 0.01),
    ],
  },
  {
    movement: "scapulohumeral-rhythm",
    checks: [
      phaseChange("shoulder-follows-arm", "Lower", "Raise to the side", shoulderHeight, 0.008, 0.05),
    ],
  },
  {
    movement: "pull-up",
    checks: [
      bothPalms("overhand-hang", "Hang", palmBarAngleDeg, 45),
      bothPalms("overhand-top", "Pull up", palmBarAngleDeg, 45),
      phaseChange("body-rises", "Hang", "Pull up", pelvisHeight, 0.2, 0.7),
    ],
  },
  {
    movement: "chin-up",
    checks: [
      bothPalms("underhand-hang", "Hang", palmBehind, 45),
      bothPalms("underhand-top", "Pull up", palmBehind, 45),
      phaseChange("body-rises", "Hang", "Pull up", pelvisHeight, 0.2, 0.7),
    ],
  },
  {
    movement: "triceps-dips",
    checks: [
      bothPalms("palms-press-down-top", "Support", palmFloorAngleDeg, 35),
      // The forearm leans back here and the wrist stops at 70° of extension.
      bothPalms("palms-press-down-bottom", "Lower", palmFloorAngleDeg, 50),
    ],
  },
];
