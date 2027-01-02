/** A small copy of the viewer's solve order, for tests that look at every frame. */
import { expect } from "vitest";
import * as THREE from "three";
import { parse } from "posecode-parser";
import { applyGroundLock, groundFigure } from "../src/groundlock.js";
import { enforceContactRom, levelPlantedFeet, toeAnchors } from "../src/contacts.js";
import { buildMannequin } from "../src/mannequin.js";
import { solvePlants, type Anchors } from "../src/plants.js";
import { buildTimeline } from "../src/timeline.js";

export const RATE = 240;
export const doc = (pose: string, steps: string[][]): string => [
  'posecode exercise "Handover"', "  rig humanoid", `  pose start = ${pose}`,
  ...steps.flatMap((lines, i) => [`  step "S${i + 1}" 1s flow:`, ...lines.map((line) => `    ${line}`)]),
  "  repeat 1",
].join("\n");

export interface Frame {
  root: THREE.Vector3;
  ankleDeg: number;
  ankles: Record<"left" | "right", THREE.Vector3>;
  toes: Record<"left" | "right", THREE.Vector3>;
  /** Where ground-lock holds each foot in this phase. */
  plants: Anchors;
}

/** Solves the frames from the first contact change to the last step: the loop reset has no contacts. */
export function solveClip(source: string, first = RATE - 1): Frame[] {
  const { ir, errors } = parse(source);
  expect(errors).toEqual([]);
  const m = buildMannequin();
  const timeline = buildTimeline(ir!);
  const at = (id: string): THREE.Vector3 => m.bones.get(id)!.getWorldPosition(new THREE.Vector3());
  timeline.sample(0, m.bones);
  m.root.updateMatrixWorld(true);
  groundFigure(m);
  const start = m.root.position.clone();
  const home = new Map([...toeAnchors(m), ...["ankle_left", "ankle_right"].map((id) => [id, at(id)] as const)]);
  const plants = solvePlants(m, timeline, ir!.phases, home);
  const last = ir!.phases.length * RATE - 1;
  return Array.from({ length: last - first + 1 }, (_, offset) => {
    m.bones.forEach((bone) => bone.quaternion.identity());
    const info = timeline.sample((first + offset) / RATE, m.bones);
    m.root.position.copy(start);
    m.root.updateMatrixWorld(true);
    applyGroundLock(m, info.groundLock, plants[info.phaseIndex]!, info.soleWeights, info.landing);
    levelPlantedFeet(m, info.groundLock, info.soleWeights);
    enforceContactRom(m);
    groundFigure(m);
    const ankle = m.bones.get("ankle_left")!.quaternion;
    const toes = toeAnchors(m);
    return {
      root: m.root.position.clone(),
      ankleDeg: THREE.MathUtils.radToDeg(new THREE.Euler().setFromQuaternion(ankle).x),
      ankles: { left: at("ankle_left"), right: at("ankle_right") },
      toes: { left: toes.get("toe_left")!, right: toes.get("toe_right")! },
      plants: plants[info.phaseIndex]!,
    };
  });
}

export const largest = (frames: Frame[], of: (a: Frame, b: Frame) => number): number =>
  Math.max(...frames.slice(1).map((frame, i) => of(frames[i]!, frame)));
