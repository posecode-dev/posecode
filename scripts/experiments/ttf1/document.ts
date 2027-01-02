/** Angles → `.posecode` text. The text keeps the requested angles: the parser clamps and reports them. */
import { actionAxis, actionsForJoint, boneType, type Axis } from "posecode-parser";
import type { Angles } from "./retarget.js";

export interface Key {
  /** Seconds from the start of the clip. */
  time: number;
  angles: ReadonlyMap<string, Angles>;
  /** Contacts on the way to this key, as `ground-lock` names. */
  contacts: readonly string[];
  /** `reach` lines on the way to this key. */
  reach?: readonly string[];
}

export interface Setting { startPose: string; props: readonly string[] }
const ON_THE_FLOOR: Setting = { startPose: "standing", props: [] };

/** Bones whose chain points up, and the knee, bend forward around +x. See `joints.ts` in the parser. */
const POSITIVE_FLEXION = new Set(["knee", "spine", "chest", "neck", "head"]);
const AXES: readonly Axis[] = ["x", "y", "z"];

function signOf(bone: string, action: string): number {
  const { axis, sign } = actionAxis(action)!;
  const flexion = (action === "flex" || action === "extend") && !POSITIVE_FLEXION.has(boneType(bone)) ? -1 : 1;
  const mirror = axis !== "x" && bone.endsWith("_left") ? -1 : 1;
  return sign * flexion * mirror;
}

function lineFor(bone: string, axis: Axis, degrees: number): string | null {
  const actions = actionsForJoint(bone).filter((action) => actionAxis(action)!.axis === axis);
  const value = degrees.toFixed(2);
  if (actions.length === 0) return null;
  const action = actions.find((name) => signOf(bone, name) * degrees >= 0);
  // A joint with one direction only (the hinge) stops at zero.
  return action ? `${bone}: ${action} ${value.replace("-", "")}` : `${bone}: ${actions[0]} 0`;
}

/** Axes that the clip never uses are left out. The arms keep the built-in forearm turn. */
function usedAxes(keys: readonly Key[], bone: string): Axis[] {
  return AXES.filter((axis) => keys.some((key) => Math.abs(key.angles.get(bone)![axis]) >= 0.05));
}

export function toPosecode(name: string, keys: readonly Key[], { startPose, props }: Setting = ON_THE_FLOOR): string {
  const [first, ...rest] = keys;
  if (!first || rest.length === 0) throw new Error("A document needs two or more keys");
  const axes = new Map([...first.angles.keys()].map((bone) => [bone, usedAxes(keys, bone)]));
  const lines = (key: Key): string[] => [...axes].flatMap(([bone, used]) =>
    used.flatMap((axis) => lineFor(bone, axis, key.angles.get(bone)![axis]) ?? []).map((line) => `    ${line}`));
  const steps = rest.flatMap((key, i) => [
    "",
    `  step "K${i + 1}" ${(key.time - keys[i]!.time).toFixed(6)}s linear:`,
    ...lines(key),
    ...(key.contacts.length > 0 ? [`    ground-lock: ${key.contacts.join(", ")}`] : []),
    ...(key.reach ?? []).map((line) => `    reach: ${line}`),
  ]);
  return [
    `posecode exercise "${name.replaceAll('"', "'")}"`,
    "  rig humanoid",
    ...props.map((prop) => `  prop ${prop}`),
    `  pose start = ${startPose}:`,
    ...lines(first),
    ...steps,
    "",
    "  repeat 1",
    "",
  ].join("\n");
}
