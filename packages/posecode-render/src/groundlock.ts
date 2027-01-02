/**
 * Floating-root ground-contact solving, independent of the viewer so both the
 * render loop and the headless eval harness (posecode-eval) use the identical
 * solver.
 *
 * "Ground-lock" = keep the declared grouped, per-side, or axial contacts
 * planted while the body moves, tuned per support type:
 *
 * - **Hands + feet (push-up / plank):** pivot the whole rigid body about the
 *   foot line (the toes stay planted) until the hands reach the floor. As the
 *   elbows fold (FK), the hands rise toward the shoulders, so the body tips
 *   down around the toes: the torso lowers in one straight line, a real
 *   push-up. Rotating about an X-axis through the foot midpoint keeps both
 *   feet exactly planted (they differ from the pivot only along X).
 * - **Feet only (squat / hinge / roll-down):** drop the body vertically so the
 *   feet stay planted while the legs keep their authored FK bend: the pelvis
 *   lowers. Legs are never CCD-solved (that would overwrite the pose).
 *   With `anchors`, grounded feet are also held HORIZONTALLY: FK leg motion
 *   (hip/knee) displaces the feet relative to the root, and without the
 *   correction the feet skate across the floor while the pelvis stays put —
 *   backwards from real movement, where planted feet stay fixed and the
 *   pelvis travels (a squat sits the hips back, a hinge shifts them behind
 *   the heels). Only feet near the floor anchor (a swing leg in a curl or
 *   march must stay free), and only the average delta is corrected so
 *   symmetric spreads (jumping jacks) don't fight the lock.
 * - **Back (dead bug / supine floor work):** translate the body vertically so
 *   the pelvis-to-ribcage surface stays on the floor, or on a bench, while the
 *   limbs move.
 *
 * Both paths ground the visible MESH (bounding boxes), not just bone origins:
 * an ankle bone sits ~0.04m above the sole, so anchoring bones alone left the
 * feet sunk into the floor.
 */

import * as THREE from "three";
import type { Mannequin } from "./mannequin.js";
import { footContact } from "posecode-parser";
import { floorTargetForEffector, measureFootContact, type SoleWeights } from "./contacts.js";
import { SCAPULA_PAIRS } from "./scapula.js";

/** Feet that are on their way to a new place beside a held foot. */
export type LandingFeet = Readonly<Record<"left" | "right", boolean>>;

const ROOT_X = new THREE.Vector3(1, 0, 0);

/**
 * Drop the whole figure so its lowest point rests on the floor. Using the
 * mesh bounding-box min (not just hand/foot joints) means ANY pose grounds
 * correctly: standing/plank rest on feet/hands, while supine/prone/seated
 * poses rest on the back, chest, or glutes.
 */
export function groundFigure(m: Mannequin): void {
  m.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m.root);
  if (Number.isFinite(box.min.y)) {
    m.root.position.y -= box.min.y;
    m.root.updateMatrixWorld(true);
  }
}

/** Resolve active grouped/per-side effector names into bone ids. */
function activeEffectorIds(m: Mannequin, active: string[]): string[] {
  const ids = new Set<string>();
  for (const group of active) {
    for (const id of m.effectors[group] ?? []) ids.add(id);
  }
  return [...ids];
}

/** Average world position of a set of effector bones. */
function avgWorld(m: Mannequin, ids: string[]): THREE.Vector3 {
  const p = new THREE.Vector3();
  let n = 0;
  for (const id of ids) {
    const node = m.bones.get(id);
    if (!node) continue;
    p.add(node.getWorldPosition(new THREE.Vector3()));
    n++;
  }
  return n > 0 ? p.multiplyScalar(1 / n) : p;
}

/** Rotate the whole figure about a world-space pivot (X-axis through pivot). */
function rotateRootAboutPivot(m: Mannequin, pivot: THREE.Vector3, angle: number): void {
  const q = new THREE.Quaternion().setFromAxisAngle(ROOT_X, angle);
  m.root.position.sub(pivot).applyQuaternion(q).add(pivot);
  m.root.quaternion.premultiply(q);
  m.root.updateMatrixWorld(true);
}

/** A foot whose visible surface is within this height counts as planted. */
export const GROUND_LOCK_PLANTED_MAX_Y = 0.05;

/** Shared swing-foot predicate for ground-lock and its diagnostics. */
export function isGroundLockFootPlanted(surfaceMinY: number): boolean {
  return Number.isFinite(surfaceMinY) && surfaceMinY <= GROUND_LOCK_PLANTED_MAX_Y;
}

/**
 * Apply ground-lock for the phase's active effector groups (see module doc).
 * `anchors` (optional) maps effector bone ids to the world position each
 * planted foot should hold, already transformed by the phase's yaw/travel. A
 * foot under `toes` holds its toe edge at `toe_left` / `toe_right` instead.
 * `soleWeights` (from the timeline) fades a foot from one anchor to the other, and
 * `landing` names the feet that do not hold the body yet. `backRest` is the
 * height of the surface under `back`.
 */
export function applyGroundLock(
  m: Mannequin,
  active: string[],
  anchors?: ReadonlyMap<string, THREE.Vector3>,
  soleWeights?: SoleWeights,
  landing?: LandingFeet,
  backRest = 0,
): void {
  if (active.length === 0) return;
  const ids = activeEffectorIds(m, active);
  const hands = ids.filter((id) => id.startsWith("wrist"));
  const forearms = ids.filter((id) => id.startsWith("elbow"));
  const feet = ids.filter((id) => id.startsWith("ankle"));
  const back = ids.filter((id) => id === "pelvis" || id === "spine" || id === "chest");
  const upperSupports = forearms.length > 0 ? forearms : hands;

  if (back.length > 0) {
    restOwnMeshes(m, back, backRest);
    return;
  }

  if (upperSupports.length > 0 && feet.length > 0) {
    // Plant the feet FIRST: drop the body so the foot mesh rests on the floor,
    // so the pivot the body then rotates about is itself at floor level. The
    // rotation keeps the pivot fixed, so grounding the feet up front is what
    // lets BOTH ends land — without it the pivot sits at whatever height the
    // toes happened to reach and only the forearms plant while the feet float
    // (the "plank feet off the ground" bug). A straight, correctly-authored
    // plank has its forearms/toes near-coplanar, so the follow-up rotation is
    // small; a piked pose still ends with the toes planted.
    dropFeetToFloor(m, feet);
    const pivot = avgWorld(m, feet);
    // Newton iterations: rotate about the toes until the authored upper-body
    // support reaches the floor (palms for high plank, elbows for forearm
    // plank). The final bbox correction accounts for the support mesh radius.
    const upperSurfaceError = (): number => {
      let sum = 0;
      let count = 0;
      for (const id of upperSupports) {
        const node = m.bones.get(id);
        if (!node) continue;
        const semantic = id.replace("wrist_", "hand_");
        const targetY = floorTargetForEffector(m, semantic)?.y ?? 0;
        sum += node.getWorldPosition(new THREE.Vector3()).y - targetY;
        count++;
      }
      return count > 0 ? sum / count : 0;
    };
    for (let i = 0; i < 8; i++) {
      const y0 = upperSurfaceError();
      if (Math.abs(y0) < 0.004) break;
      rotateRootAboutPivot(m, pivot, 0.01);
      const y1 = upperSurfaceError();
      rotateRootAboutPivot(m, pivot, -0.01);
      const deriv = (y1 - y0) / 0.01;
      if (Math.abs(deriv) < 1e-4) break;
      rotateRootAboutPivot(m, pivot, THREE.MathUtils.clamp(-y0 / deriv, -0.35, 0.35));
    }
    // The loop above zeroes the WRIST BONE's height, but the visible hand
    // (wrist ball + forearm capsule) and foot (mesh box) extend a bit below
    // their bones, leaving the mesh sunk into the floor by that offset. Catch
    // it with one final rigid-body vertical nudge (rotation already set the
    // correct tilt; this only corrects the residual bone-vs-mesh gap).
    m.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m.root);
    if (box.min.y < 0) {
      m.root.position.y -= box.min.y;
      m.root.updateMatrixWorld(true);
    }
    return;
  }

  if (feet.length > 0) {
    // Ground the FOOT MESH's lowest point, not the ankle bone's origin: the
    // bone sits ~0.04m above the sole (foot box + capsule radius), so
    // anchoring the bone itself left the visible foot sunk into the floor.
    dropFeetToFloor(m, feet);
    if (anchors) plantFeetHorizontally(m, feet, anchors, active, soleWeights, landing);
  }
}

/**
 * Rest only the meshes owned by the selected bones on a surface. `Box3` on
 * a torso bone would include its child limbs, so an overhead arm could
 * otherwise lift a supine person's back. Bone child subtrees are deliberately
 * excluded; non-bone groups (capsules/ellipsoids) remain part of the surface.
 */
function restOwnMeshes(m: Mannequin, boneIds: string[], height: number): void {
  const boneNodes = new Set(m.bones.values());
  const box = new THREE.Box3();
  const childBox = new THREE.Box3();
  let found = false;

  // The clavicle meshes hang off the blades but are part of the chest's back.
  const surfaceIds = boneIds.includes("chest")
    ? [...boneIds, ...SCAPULA_PAIRS.map((pair) => pair.scapula)]
    : boneIds;
  for (const id of surfaceIds) {
    const bone = m.bones.get(id);
    if (!bone) continue;
    for (const child of bone.children) {
      if (boneNodes.has(child)) continue;
      childBox.setFromObject(child);
      if (!childBox.isEmpty()) {
        box.union(childBox);
        found = true;
      }
    }
  }

  if (found && Number.isFinite(box.min.y)) {
    m.root.position.y += height - box.min.y;
    m.root.updateMatrixWorld(true);
  }
}

/**
 * Drop the whole body vertically so the lowest FOOT-mesh point rests on the
 * floor. Grounds the visible sole (bounding box), not the ankle bone, which
 * sits ~0.04m above it. Shared by the feet-only path and the plank/push-up path
 * (which grounds the feet before pivoting the body onto its hands).
 */
function dropFeetToFloor(m: Mannequin, feet: string[]): void {
  let minY = Infinity;
  for (const id of feet) {
    const node = m.bones.get(id);
    if (!node) continue;
    const box = new THREE.Box3().setFromObject(node);
    if (Number.isFinite(box.min.y)) minY = Math.min(minY, box.min.y);
  }
  if (Number.isFinite(minY)) {
    m.root.position.y -= minY;
    m.root.updateMatrixWorld(true);
  }
}

/**
 * Translate the root in X/Z so grounded feet return to their anchors (see
 * module doc). Runs after vertical grounding so "near the floor" is judged in
 * the final vertical placement. A landing foot follows its leg while another
 * foot holds the body: the pose brings it to its new anchor when the phase ends.
 */
function plantFeetHorizontally(
  m: Mannequin,
  feet: string[],
  anchors: ReadonlyMap<string, THREE.Vector3>,
  active: readonly string[],
  soleWeights?: SoleWeights,
  landing?: LandingFeet,
): void {
  const pulls: { offset: THREE.Vector3; landing: boolean }[] = [];
  for (const id of feet) {
    const side = id.endsWith("_left") ? "left" : "right";
    const anchor = anchors.get(id);
    const node = m.bones.get(id);
    if (!anchor || !node) continue;
    const box = new THREE.Box3().setFromObject(node);
    if (!isGroundLockFootPlanted(box.min.y)) continue; // swing foot
    const offset = anchor.clone().sub(node.getWorldPosition(new THREE.Vector3()));
    const soleWeight = soleWeights?.[side] ?? (footContact(active, side) === "toes" ? 0 : 1);
    const toeAnchor = anchors.get(`toe_${side}`);
    const toe = soleWeight < 1 && toeAnchor ? measureFootContact(m, side) : null;
    if (toe) offset.lerp(toeAnchor!.clone().sub(new THREE.Vector3(...toe.toeCenter)), 1 - soleWeight);
    pulls.push({ offset, landing: landing?.[side] ?? false });
  }
  const holding = pulls.filter((pull) => !pull.landing);
  const used = holding.length > 0 ? holding : pulls;
  if (used.length === 0) return;
  m.root.position.x += used.reduce((sum, { offset }) => sum + offset.x, 0) / used.length;
  m.root.position.z += used.reduce((sum, { offset }) => sum + offset.z, 0) / used.length;
  m.root.updateMatrixWorld(true);
}
