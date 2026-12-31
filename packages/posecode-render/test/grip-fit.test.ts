import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { rigCharacter } from "../src/character.js";
import { barDistance, FINGER_FLESH, THUMB_FLESH } from "../src/grip-fit.js";
import { gripBar } from "../src/hands.js";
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

/** Close one hand and read every finger segment in the wrist's frame. */
async function closedHand(avatar: string, side: "left" | "right", anchor: string) {
  const scene = await loadAvatar(avatar);
  const character = rigCharacter(scene);
  const driver = buildMannequin(undefined, character.proportions);
  driver.root.updateMatrixWorld(true);
  character.sync(driver, [{ effector: `hand_${side}`, anchor }]);
  const bones = new Map<string, THREE.Object3D>();
  scene.traverse((node) => {
    if ((node as THREE.Bone).isBone) bones.set(node.name.replace(/^mixamorig\d*:?/, ""), node);
  });
  const toWrist = driver.bones.get(`wrist_${side}`)!.matrixWorld.clone().invert();
  const S = side === "left" ? "Left" : "Right";
  const joints = (digit: string): THREE.Vector3[] => [1, 2, 3, 4].map((i) =>
    bones.get(`${S}Hand${digit}${i}`)!.getWorldPosition(new THREE.Vector3()).applyMatrix4(toWrist));
  const bar = gripBar(driver.bones.get(`middle_${side}`)!.position, anchor);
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
});
