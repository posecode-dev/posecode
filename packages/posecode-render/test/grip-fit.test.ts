import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { formFists } from "../src/contacts.js";
import { rigCharacter } from "../src/character.js";
import { barDistance, FINGER_FLESH, THUMB_FLESH } from "../src/grip-fit.js";
import { gripBar, gripBarAxis, handHolds } from "../src/hands.js";
import { buildMannequin } from "../src/mannequin.js";

const MODELS = new URL("../../../playground/public/models/", import.meta.url);
const MM = 1000;

// Node has no image decoder. The avatar loads without its textures, which this
// test does not need, once the loader finds the global it looks for.
beforeAll(() => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function loadAvatar(name: string): Promise<THREE.Object3D> {
  const bytes = fs.readFileSync(new URL(`${name}.glb`, MODELS));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return await new Promise((resolve, reject) => {
    new GLTFLoader().parse(buffer, "", (gltf) => resolve(gltf.scene), reject);
  });
}

/**
 * Close one hand and read every finger segment in the wrist's frame. `skewDeg`
 * turns the hand on its bar, as a wrist that has run out of sideways bend does.
 */
async function closedHand(
  avatar: string,
  side: "left" | "right",
  anchor: string,
  skewDeg = 0,
) {
  const scene = await loadAvatar(avatar);
  const character = rigCharacter(scene);
  const driver = buildMannequin(undefined, character.proportions);
  // An overhead bar runs along world X, as a resting hand's knuckles do. Dip
  // rails run along Z: face the figure sideways to lay the hand square on one.
  const square = anchor.startsWith("bars") ? 90 : 0;
  driver.root.rotation.set(0, THREE.MathUtils.degToRad(square), THREE.MathUtils.degToRad(skewDeg));
  driver.root.updateMatrixWorld(true);
  character.sync(driver, handHolds(driver, [{ effector: `hand_${side}`, anchor }]));
  const bones = new Map<string, THREE.Object3D>();
  scene.traverse((node) => {
    if ((node as THREE.Bone).isBone) bones.set(node.name.replace(/^mixamorig\d*:?/, ""), node);
  });
  const toWrist = driver.bones.get(`wrist_${side}`)!.matrixWorld.clone().invert();
  const S = side === "left" ? "Left" : "Right";
  const joints = (digit: string): THREE.Vector3[] => [1, 2, 3, 4].map((i) =>
    bones.get(`${S}Hand${digit}${i}`)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(toWrist));
  const wristWorld = driver.bones.get(`wrist_${side}`)!.getWorldQuaternion(new THREE.Quaternion());
  const axis = gripBarAxis(anchor).applyQuaternion(wristWorld.invert());
  const bar = gripBar(driver.bones.get(`middle_${side}`)!.position, anchor, axis);
  return { joints, bar };
}

describe.each(["xbot", "avatar3"])("%s closes its hand around a bar", (avatar) => {
  it.each([
    ["left", "bar_left"],
    ["right", "bar_right"],
    ["left", "bars_left"],
    ["right", "bars_right"],
  ] as const)("%s hand on %s", async (side, anchor) => {
    const { joints, bar } = await closedHand(avatar, side, anchor);
    for (const digit of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) {
      const flesh = digit === "Thumb" ? THUMB_FLESH : FINGER_FLESH;
      const points = joints(digit);
      const gaps = [0, 1, 2].map((i) =>
        (barDistance(points[i]!, points[i + 1]!, bar) - bar.radius - flesh[i]!) * MM);
      const label = `${digit} ${gaps.map((g) => g.toFixed(1))}`;
      // No joint is pushed through the bar and the tip rests on it. A thumb runs
      // out of bend halfway round, so its middle joint may bridge a small gap.
      expect(Math.min(...gaps), label).toBeGreaterThan(-3);
      expect(gaps[1]!, label).toBeLessThan(digit === "Thumb" ? 10 : 6);
      expect(gaps[2]!, label).toBeLessThan(6);
    }
    // The thumb closes against the fingers, not alongside them.
    const angle = (p: THREE.Vector3): number => Math.atan2(p.y - bar.center.y, p.z - bar.center.z);
    expect(angle(joints("Thumb")[3]!)).toBeLessThan(angle(joints("Thumb")[1]!));
    expect(angle(joints("Index")[3]!)).toBeGreaterThan(angle(joints("Index")[1]!));
  });

  it.each([-25, 25])("keeps every finger on a bar that crosses the hand at %s°", async (skew) => {
    const { joints, bar } = await closedHand(avatar, "left", "bar_left", skew);
    expect(Math.abs(bar.axis.y)).toBeGreaterThan(0.3);
    for (const digit of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) {
      const flesh = digit === "Thumb" ? THUMB_FLESH : FINGER_FLESH;
      const points = joints(digit);
      const gaps = [0, 1, 2].map((i) =>
        (barDistance(points[i]!, points[i + 1]!, bar) - bar.radius - flesh[i]!) * MM);
      const label = `${digit} ${gaps.map((g) => g.toFixed(1))}`;
      expect(Math.min(...gaps), label).toBeGreaterThan(-3);
      expect(Math.min(gaps[1]!, gaps[2]!), label).toBeLessThan(6);
    }
  });
});

/** Make a fist with one hand and read every finger joint in the wrist's frame. */
async function fist(avatar: string, side: "left" | "right") {
  const scene = await loadAvatar(avatar);
  const character = rigCharacter(scene);
  const driver = buildMannequin(undefined, character.proportions);
  formFists(driver, new Set([side]));
  driver.root.updateMatrixWorld(true);
  character.sync(driver, handHolds(driver, []));
  const bones = new Map<string, THREE.Object3D>();
  scene.traverse((node) => {
    if ((node as THREE.Bone).isBone) bones.set(node.name.replace(/^mixamorig\d*:?/, ""), node);
  });
  const toWrist = driver.bones.get(`wrist_${side}`)!.matrixWorld.clone().invert();
  const S = side === "left" ? "Left" : "Right";
  return (digit: string): THREE.Vector3[] => [1, 2, 3, 4].map((i) =>
    bones.get(`${S}Hand${digit}${i}`)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(toWrist));
}

describe.each(["xbot", "avatar3"])("%s makes a fist", (avatar) => {
  it.each(["left", "right"] as const)("%s hand", async (side) => {
    const joints = await fist(avatar, side);
    for (const digit of ["Index", "Middle", "Ring", "Pinky"]) {
      const [knuckle, , , tip] = joints(digit);
      // The fingertip comes back to the palm, on the wrist's side of its knuckle,
      // and presses into the skin there (20 mm from the bone) without going through.
      expect(tip!.z * MM, digit).toBeLessThan(40);
      expect(tip!.z * MM, digit).toBeGreaterThan(14);
      expect(tip!.y, digit).toBeGreaterThan(knuckle!.y);
    }
    // The thumb lies in front of the curled fingers, inside the hand's width.
    const tip = joints("Thumb")[3]!;
    const front = Math.max(...joints("Index").map((p) => p.z));
    expect(Math.abs(tip.x)).toBeLessThan(Math.abs(joints("Index")[0]!.x) + 0.015);
    expect(tip.z).toBeGreaterThan(front - 0.01);
    expect(tip.z).toBeLessThan(front + 0.04);
  });
});
