import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { parse } from "posecode-parser";
import { applyGroundLock, groundFigure } from "../src/groundlock.js";
import { enforceContactRom, levelPlantedFeet, toeAnchors } from "../src/contacts.js";
import { buildMannequin } from "../src/mannequin.js";
import { buildTimeline } from "../src/timeline.js";

const RATE = 240;
const doc = (pose: string, steps: string[][]): string => [
  'posecode exercise "Handover"', "  rig humanoid", `  pose start = ${pose}`,
  ...steps.flatMap((lines, i) => [`  step "S${i + 1}" 1s flow:`, ...lines.map((line) => `    ${line}`)]),
  "  repeat 1",
].join("\n");

interface Frame { root: THREE.Vector3; ankleDeg: number }

/**
 * Solves the clip frame by frame, in the order of the viewer. Returns the frames from
 * the first contact change to the last step: the loop reset after it has no contacts.
 */
function solveClip(source: string): Frame[] {
  const { ir, errors } = parse(source);
  expect(errors).toEqual([]);
  const m = buildMannequin();
  const timeline = buildTimeline(ir!);
  timeline.sample(0, m.bones);
  m.root.updateMatrixWorld(true);
  groundFigure(m);
  const start = m.root.position.clone();
  const anchors = new Map([...toeAnchors(m), ...["ankle_left", "ankle_right"].map((id) =>
    [id, m.bones.get(id)!.getWorldPosition(new THREE.Vector3())] as const)]);
  const first = RATE - 1;
  const last = ir!.phases.length * RATE - 1;
  return Array.from({ length: last - first + 1 }, (_, offset) => {
    m.bones.forEach((bone) => bone.quaternion.identity());
    const info = timeline.sample((first + offset) / RATE, m.bones);
    m.root.position.copy(start);
    m.root.updateMatrixWorld(true);
    applyGroundLock(m, info.groundLock, anchors, info.soleWeights);
    levelPlantedFeet(m, info.groundLock, info.soleWeights);
    enforceContactRom(m);
    groundFigure(m);
    const ankle = m.bones.get("ankle_left")!.quaternion;
    return { root: m.root.position.clone(), ankleDeg: THREE.MathUtils.radToDeg(new THREE.Euler().setFromQuaternion(ankle).x) };
  });
}

const largest = (frames: Frame[], of: (a: Frame, b: Frame) => number): number =>
  Math.max(...frames.slice(1).map((frame, i) => of(frames[i]!, frame)));

const UP = ["ankles: plantarflex 30", "ground-lock: toes"];
const DOWN = ["ankles: dorsiflex 0", "ground-lock: feet"];

describe("change between a flat foot and the toes", () => {
  it.each<[string, string, string[][]]>([
    ["heels come down", "standing", [UP, DOWN]],
    ["heels come down with turned-out feet", "first-position", [DOWN, UP, DOWN]],
    ["a turned-out foot goes up", "standing", [["hips: rotate-out 45", "ground-lock: feet"], UP]],
    ["a tiptoe foot changes its contact to the toes", "standing", [["ankles: plantarflex 30", "ground-lock: feet"], ["ground-lock: toes"]]],
    ["a tiptoe foot changes its contact to the whole foot", "standing", [UP, ["ground-lock: feet"], ["ground-lock: feet"]]],
  ])("does not jump when %s", (_, pose, steps) => {
    const frames = solveClip(doc(pose, steps));
    expect(largest(frames, (a, b) => a.root.distanceTo(b.root))).toBeLessThan(0.01);
    expect(largest(frames, (a, b) => Math.abs(a.ankleDeg - b.ankleDeg))).toBeLessThan(2);
  });

  it("keeps a carried tiptoe angle through the change", () => {
    const frames = solveClip(doc("standing", [UP, ["ground-lock: feet"], ["ground-lock: feet"]]));
    expect(Math.min(...frames.map(({ ankleDeg }) => ankleDeg))).toBeGreaterThan(29.9);
  });
});
