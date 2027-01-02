/** How the body of a clip starts, what carries it, and what it holds. */
import * as THREE from "three";
import type { Clip } from "./clip.js";
import { contactsOf, type Feet } from "./measure.js";
import { samplePose, toQuaternion } from "./sample.js";

export interface Scene {
  startPose: "standing" | "supine";
  /** World turn of the Posecode root in that start pose. */
  root: THREE.Quaternion;
  bench: boolean;
  /** True when the hands hold a bar: the turn of the forearms and the hands counts then. */
  holdsBar: boolean;
}

/** The contact lines of one step. */
export interface Support {
  groundLock: readonly string[];
  reach: readonly string[];
}

/** More than half way over. */
const LYING_UP_Y = 0.5;

export function sceneOf(clip: Clip): Scene {
  const pelvis = toQuaternion(samplePose(clip, "good", 0).get("pelvis")!);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(pelvis);
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(pelvis);
  const lying = up.y < LYING_UP_Y;
  if (lying && front.y < LYING_UP_Y) throw new Error("TTF1: only a body that stands or lies on its back is supported");
  if (lying && up.z > -LYING_UP_Y) throw new Error("TTF1: a body that lies must have its head to the back");
  if (lying !== clip.bench) throw new Error("TTF1: a body that lies needs a bench, and a bench needs a body that lies");
  return {
    startPose: lying ? "supine" : "standing",
    root: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), lying ? -Math.PI / 2 : 0),
    bench: clip.bench,
    holdsBar: clip.bar,
  };
}

/** A lying body rests on its back. Its feet do not carry it, so each leg reaches the floor. */
export function supportOf(scene: Scene, feet: Feet): Support {
  const touching = contactsOf(feet);
  if (!scene.bench) return { groundLock: touching, reach: [] };
  return { groundLock: ["back"], reach: touching.map((contact) => `foot_${contact.split("_")[1]} floor`) };
}
