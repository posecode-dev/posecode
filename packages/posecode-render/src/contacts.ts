/** Semantic contact-orientation helpers shared by viewer and eval. */
import * as THREE from "three";
import { eulerRomFor, footContact, type PinTarget, type ReachTarget } from "posecode-parser";
import { readTrunkEuler, writeTrunkEuler } from "./scapula.js";
import { FINGERS, type FingerShare } from "./grip-curl.js";
import type { Mannequin } from "./mannequin.js";
import { flattenFloorFingers, placeFloorPalm } from "./hands.js";
import { effectorBoneId } from "./reach.js";

const DOWN = new THREE.Vector3(0, -1, 0);
const DEG = Math.PI / 180;
/** Natural outward travel as an arm straightens toward an unconstrained floor. */
const HAND_FLOOR_OUTSET = 0.04;
const CONTACT_EULER = new THREE.Euler();

export type BodySide = "left" | "right";
export type HandSide = BodySide;
export type HandContactKind = "palm" | "fist";

/**
 * Actual outward normal of the flattened procedural palm geometry. The palm
 * ellipsoid is shallow on local Z for both hands (see mannequin.addPalm).
 */
export const PALM_LOCAL_NORMAL = [0, 0, 1] as const;
/** Knuckle-bearing direction from wrist to the curled finger bases. */
export const FIST_LOCAL_NORMAL = [0, -1, 0] as const;

function strictClampToRom(node: THREE.Object3D, boneId: string): boolean {
  // The parser has already held a free ankle to the free limit. An ankle that
  // leaves the floor comes back to it over the phase, so a hard stop here would jump.
  const rom = eulerRomFor(boneId, true);
  if (!rom) return false;
  CONTACT_EULER.setFromQuaternion(node.quaternion, "XYZ");
  const x = THREE.MathUtils.clamp(CONTACT_EULER.x, rom.x.min * DEG, rom.x.max * DEG);
  const y = THREE.MathUtils.clamp(CONTACT_EULER.y, rom.y.min * DEG, rom.y.max * DEG);
  const z = THREE.MathUtils.clamp(CONTACT_EULER.z, rom.z.min * DEG, rom.z.max * DEG);
  if (
    Math.abs(x - CONTACT_EULER.x) < 1e-10 &&
    Math.abs(y - CONTACT_EULER.y) < 1e-10 &&
    Math.abs(z - CONTACT_EULER.z) < 1e-10
  ) return false;
  CONTACT_EULER.set(x, y, z, "XYZ");
  node.quaternion.setFromEuler(CONTACT_EULER);
  return true;
}

/**
 * Final safety assertion for renderer-authored terminal corrections. It is
 * intentionally limited to wrists/ankles: timeline hip counter-rotation for a
 * pelvis hinge may legitimately sit outside a raw isolated hip box, whereas
 * contact wrist and ankle locals have no such coupled exception. All three
 * ankle axes are clamped, including the normally locked Y/Z axes.
 */
export function enforceContactRom(m: Mannequin): void {
  let changed = false;
  for (const side of ["left", "right"] as const) {
    for (const joint of [`wrist_${side}`, `ankle_${side}`]) {
      const node = m.bones.get(joint);
      if (node) changed = strictClampToRom(node, joint) || changed;
    }
  }
  if (changed) m.root.updateMatrixWorld(true);
}

function alignWristNormal(
  m: Mannequin,
  side: HandSide,
  normal: readonly [number, number, number],
  weight: number,
): boolean {
  const wristId = `wrist_${side}`;
  const wrist = m.bones.get(wristId);
  if (!wrist?.parent) return false;
  const world = wrist.getWorldQuaternion(new THREE.Quaternion());
  const current = new THREE.Vector3(...normal).applyQuaternion(world).normalize();
  const correction = new THREE.Quaternion().setFromUnitVectors(current, DOWN);
  const safeWeight = THREE.MathUtils.clamp(weight, 0, 1);
  if (safeWeight < 1) {
    correction.slerp(new THREE.Quaternion(), 1 - safeWeight);
  }
  const desiredWorld = correction.multiply(world);
  const parentWorld = wrist.parent.getWorldQuaternion(new THREE.Quaternion());
  wrist.quaternion.copy(parentWorld.invert().multiply(desiredWorld));
  // Contact correction is never allowed to buy contact with a broken wrist.
  strictClampToRom(wrist, wristId);
  return true;
}

function collectFloorHandContacts(
  reaches: readonly (ReachTarget & { weight?: number })[],
  pins: readonly PinTarget[],
  groundLock: readonly string[],
): Map<HandSide, { kind: HandContactKind; weight: number }> {
  const contacts = new Map<HandSide, { kind: HandContactKind; weight: number }>();
  const collect = (effector: string, target: string, weight = 1): void => {
    if (target !== "floor") return;
    const fistMatch = /^fist_(left|right)$/.exec(effector);
    const palmMatch = /^(?:hand|wrist)_(left|right)$/.exec(effector);
    const isFist = effector === "fists" || Boolean(fistMatch);
    const isPalm = effector === "hands" || Boolean(palmMatch);
    if (!isFist && !isPalm) return;
    const kind: HandContactKind = isFist ? "fist" : "palm";
    const add = (side: HandSide): void => {
      const previous = contacts.get(side);
      // An explicit fist wins over a simultaneous generic hand contact.
      if (!previous || kind === "fist" || previous.kind !== "fist") {
        contacts.set(side, {
          kind,
          weight: Math.max(previous?.weight ?? 0, weight),
        });
      }
    };
    if (effector === "hands" || effector === "fists" || fistMatch?.[1] === "left" || palmMatch?.[1] === "left") add("left");
    if (effector === "hands" || effector === "fists" || fistMatch?.[1] === "right" || palmMatch?.[1] === "right") add("right");
  };
  reaches.forEach((r) => collect(r.effector, r.target, r.weight));
  pins.forEach((p) => collect(p.effector, p.anchor));
  groundLock.forEach((effector) => collect(effector, "floor"));
  return contacts;
}

/** Half the thickness of a finger at the knuckle (metres). */
const FINGER_HALF_THICKNESS = 0.01;

function forearmSupportSides(groundLock: readonly string[]): HandSide[] {
  const sides: HandSide[] = ["left", "right"];
  return sides.filter((side) =>
    groundLock.some((name) =>
      name === "forearms" || name === `forearm_${side}` || name === `elbow_${side}`));
}

/** Room under the wrist of a resting forearm for the relaxed, drooping fingers (metres). */
const FOREARM_FINGER_ROOM = 0.015;

/**
 * A forearm that carries the body lies along the floor from elbow to hand.
 * Authored elbow flexion is in whole degrees against a tilted trunk, which
 * leaves the hand hovering; bend the elbow the little it takes to set the edge
 * of the hand down beside the elbow.
 */
function layForearm(m: Mannequin, side: HandSide): boolean {
  const elbowId = `elbow_${side}`;
  const elbow = m.bones.get(elbowId);
  const wrist = m.bones.get(`wrist_${side}`);
  if (!elbow?.parent || !wrist) return false;
  m.root.updateMatrixWorld(true);
  const from = elbow.getWorldPosition(new THREE.Vector3());
  const to = wrist.getWorldPosition(new THREE.Vector3());
  // The hand rests on its little-finger edge, half a palm's width below the
  // wrist; the elbow rests on the arm's own radius. The wrist rides higher by
  // the difference. Read off the rig's proportions, so it does not depend on
  // the pose and a second pass changes nothing.
  const knuckle = (finger: string): number => m.bones.get(`${finger}_${side}`)?.position.x ?? 0;
  const halfPalm = Math.abs(knuckle("index") - knuckle("pinky")) / 2 + FINGER_HALF_THICKNESS;
  const rise = Math.max(0, halfPalm - m.collision.arm) + FOREARM_FINGER_ROOM;
  const along = to.sub(from);
  const length = along.length();
  const flat = Math.hypot(along.x, along.z);
  if (length < 1e-6 || flat < 1e-6 || Math.abs(rise) >= length) return false;
  const run = Math.sqrt(length * length - rise * rise) / flat;
  const level = new THREE.Vector3(along.x * run, rise, along.z * run);
  const turn = new THREE.Quaternion().setFromUnitVectors(along.normalize(), level.normalize());
  const world = turn.multiply(elbow.getWorldQuaternion(new THREE.Quaternion()));
  elbow.quaternion.copy(elbow.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
  strictClampToRom(elbow, elbowId);
  return true;
}

/**
 * Orient floor contacts by their real geometry: a palm presents its flattened
 * +Z face, while a fist presents the wrist→knuckle (-Y) direction. The two are
 * intentionally distinct. Palm contacts may also roll the forearm and swing the
 * elbow (see hands.ts); fists remain wrist-only so knuckle semantics are
 * unaffected. Every wrist correction is strict-ROM-clamped.
 */
export function alignFloorContacts(
  m: Mannequin,
  reaches: readonly (ReachTarget & { weight?: number })[],
  pins: readonly PinTarget[],
  groundLock: readonly string[] = [],
  authoredFingers: ReadonlySet<string> = new Set(),
): void {
  const contacts = collectFloorHandContacts(reaches, pins, groundLock);
  let changed = false;
  for (const side of forearmSupportSides(groundLock)) changed = layForearm(m, side) || changed;
  for (const [side, contact] of contacts) {
    if (contact.kind === "palm") {
      changed = placeFloorPalm(m, side, contact.weight) || changed;
      flattenFloorFingers(m, side, contact.weight, authoredFingers);
    } else {
      changed = alignWristNormal(m, side, FIST_LOCAL_NORMAL, contact.weight) || changed;
    }
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/** Backwards-compatible name retained for eval/embedders; now handles fists too. */
export function alignFloorPalms(
  m: Mannequin,
  reaches: readonly (ReachTarget & { weight?: number })[],
  pins: readonly PinTarget[],
  groundLock: readonly string[] = [],
): void {
  alignFloorContacts(m, reaches, pins, groundLock);
}

/**
 * Bone-origin target whose corresponding visible contact surface rests on y=0.
 * Joint effectors (knee/elbow) use their local contact radius instead of the
 * whole descendant subtree—otherwise a knee target incorrectly measures the
 * shin/foot and folds the knee upward while still claiming floor contact.
 */
export function floorTargetForEffector(
  m: Mannequin,
  effectorName: string,
): THREE.Vector3 | null {
  const effector = m.bones.get(effectorBoneId(effectorName));
  if (!effector) return null;
  const p = effector.getWorldPosition(new THREE.Vector3());
  if (effectorName === "pelvis") {
    p.y = pelvisFloorDrop(m);
    return p;
  }
  if (effectorName.startsWith("knee_")) {
    // Measure only the two rounded caps meeting at the knee. A subtree would
    // wrongly include the whole shin/foot, while a fixed proxy radius misses
    // the vertical extent as the bent limb changes orientation.
    const side = effectorName.endsWith("_left") ? "left" : "right";
    p.y = jointSurfaceDrop(
      m,
      `knee_${side}`,
      m.contactSurfaces[`knee_${side}`],
      Math.max(m.collision.shin, m.collision.thigh),
    );
    return p;
  }
  if (effectorName.startsWith("elbow_")) {
    p.y = m.collision.arm;
    return p;
  }
  // Fists are fixed knuckle contacts (e.g. superhero landing), not sliding
  // open palms, so they deliberately retain their authored X/Z target.
  const handMatch = /^(?:hand|wrist)_(left|right)$/.exec(effectorName);
  if (handMatch) {
    // A floor is an infinite contact plane, not a fixed X/Z landmark. Lowering
    // a nearly straight arm naturally carries the hand a few centimetres away
    // from the shoulder; targeting the wrist's old vertical projection makes
    // safe elbow ROM miss Cobra's otherwise reachable landing point.
    const shoulder = m.bones.get(`shoulder_${handMatch[1]}`);
    if (shoulder) {
      const shoulderPosition = shoulder.getWorldPosition(new THREE.Vector3());
      const outward = new THREE.Vector3(
        p.x - shoulderPosition.x,
        0,
        p.z - shoulderPosition.z,
      );
      if (outward.lengthSq() > 1e-8) p.add(outward.normalize().multiplyScalar(HAND_FLOOR_OUTSET));
    }
  }
  const box = new THREE.Box3().setFromObject(effector);
  p.y = Number.isFinite(box.min.y) ? Math.max(0, p.y - box.min.y) : 0;
  return p;
}

/** Signed height of an effector's actual contact surface above the floor. */
export function floorContactHeight(m: Mannequin, effectorName: string): number | null {
  const effector = m.bones.get(effectorBoneId(effectorName));
  if (!effector) return null;
  const originY = effector.getWorldPosition(new THREE.Vector3()).y;
  if (effectorName.startsWith("elbow_")) return originY - m.collision.arm;
  if (effectorName.startsWith("knee_")) {
    const side = effectorName.endsWith("_left") ? "left" : "right";
    return originY - jointSurfaceDrop(
      m,
      `knee_${side}`,
      m.contactSurfaces[`knee_${side}`],
      Math.max(m.collision.shin, m.collision.thigh),
    );
  }
  if (effectorName === "pelvis") return originY - pelvisFloorDrop(m);
  const minY = new THREE.Box3().setFromObject(effector).min.y;
  return Number.isFinite(minY) ? minY : null;
}

/** How far each ground-locked foot is held flat: 1 on the sole, 0 on the toes. */
export type SoleWeights = Readonly<Record<BodySide, number>>;

export interface FootContactMeasurement {
  side: BodySide;
  /** Lowest heel-edge point of the visible sole above the world floor (metres). */
  heelHeight: number;
  /** Lowest toe-edge point of the visible sole above the world floor (metres). */
  toeHeight: number;
  /** World-space centre of the sampled sole footprint. */
  center: readonly [x: number, y: number, z: number];
  /** World-space midpoint of the heel edge. */
  heelCenter: readonly [x: number, y: number, z: number];
  /** World-space midpoint of the toe/ball edge used as a tiptoe contact anchor. */
  toeCenter: readonly [x: number, y: number, z: number];
  /** Angle between the visible sole normal and world-up; 0 means flat. */
  soleAngleDeg: number;
  /** Current local ankle plantarflexion (+X) in degrees. */
  plantarflexDeg: number;
  /** True when the local ankle has reached its configured dorsiflexion bound. */
  atDorsiflexionLimit: boolean;
  /** False when explicit plantarflexion opts the foot into intentional tiptoe contact. */
  plantigrade: boolean;
}

/**
 * Measure the real procedural sole at its heel and toe edges. Unlike ankle-bone
 * height, these samples distinguish a flat planted foot from a foot balanced on
 * its ball while the ankle origin remains close to the floor.
 */
export function measureFootContact(
  m: Mannequin,
  side: BodySide,
  loaded = false,
): FootContactMeasurement | null {
  const ankle = m.bones.get(`ankle_${side}`);
  const sole = m.contactSurfaces[`foot_${side}`]?.[0] as THREE.Mesh | undefined;
  const geometry = sole?.geometry;
  if (!ankle || !sole || !geometry) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds) return null;

  m.root.updateMatrixWorld(true);
  const points = (z: number): THREE.Vector3[] => [bounds.min.x, bounds.max.x].map((x) =>
    sole.localToWorld(new THREE.Vector3(x, bounds.min.y, z)),
  );
  const heel = points(bounds.min.z);
  const toe = points(bounds.max.z);
  const midpoint = (edge: readonly THREE.Vector3[]): THREE.Vector3 =>
    edge.reduce((sum, point) => sum.add(point), new THREE.Vector3())
      .multiplyScalar(1 / edge.length);
  const heelCenter = midpoint(heel);
  const toeCenter = midpoint(toe);
  const footprint = [...heel, ...toe];
  const center = new THREE.Vector3();
  for (const point of footprint) center.add(point);
  center.multiplyScalar(1 / footprint.length);

  const world = sole.getWorldQuaternion(new THREE.Quaternion());
  const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(world).normalize();
  const soleAngleDeg = Math.acos(THREE.MathUtils.clamp(normal.dot(new THREE.Vector3(0, 1, 0)), -1, 1)) / DEG;
  TMP_EULER.setFromQuaternion(ankle.quaternion, "XYZ");
  const plantarflexDeg = TMP_EULER.x / DEG;
  const ankleRom = eulerRomFor(`ankle_${side}`, loaded);
  return {
    side,
    heelHeight: Math.min(...heel.map((point) => point.y)),
    toeHeight: Math.min(...toe.map((point) => point.y)),
    center: [center.x, center.y, center.z],
    heelCenter: [heelCenter.x, heelCenter.y, heelCenter.z],
    toeCenter: [toeCenter.x, toeCenter.y, toeCenter.z],
    soleAngleDeg,
    plantarflexDeg,
    atDorsiflexionLimit: ankleRom
      ? Math.abs(TMP_EULER.x - ankleRom.x.min * DEG) <= 0.25 * DEG
      : false,
    plantigrade: TMP_EULER.x <= PLANTARFLEX_SKIP + 1e-6,
  };
}

/**
 * Places of the toe edges, keyed `toe_left` / `toe_right`. Ground-lock holds a
 * foot that stands on its toes there, because its ankle moves as the heel lifts.
 */
export function toeAnchors(m: Mannequin): Map<string, THREE.Vector3> {
  return new Map(FOOT_SIDES.flatMap((side) => {
    const foot = measureFootContact(m, side);
    return foot ? [[`toe_${side}`, new THREE.Vector3(...foot.toeCenter)] as const] : [];
  }));
}

function jointSurfaceDrop(
  m: Mannequin,
  boneId: string,
  surfaces: readonly THREE.Object3D[],
  fallback: number,
): number {
  const bone = m.bones.get(boneId);
  if (!bone) return fallback;
  const originY = bone.getWorldPosition(new THREE.Vector3()).y;
  let minY = Infinity;
  for (const surface of surfaces) {
    const y = new THREE.Box3().setFromObject(surface).min.y;
    if (Number.isFinite(y)) minY = Math.min(minY, y);
  }
  return Number.isFinite(minY) ? Math.max(0.001, originY - minY) : fallback;
}

/** Current trunk-surface drop below the pelvis origin (translation invariant). */
function pelvisFloorDrop(m: Mannequin): number {
  const pelvis = m.bones.get("pelvis");
  if (!pelvis) return Math.max(0.08, m.collision.torso * 0.85);
  const originY = pelvis.getWorldPosition(new THREE.Vector3()).y;
  let minY = Infinity;
  for (const surface of m.contactSurfaces.pelvis) {
    const y = new THREE.Box3().setFromObject(surface).min.y;
    if (Number.isFinite(y)) minY = Math.min(minY, y);
  }
  return Number.isFinite(minY)
    ? Math.max(0.08, originY - minY)
    : Math.max(0.08, m.collision.torso * 0.85);
}

const SOLE_LOCAL = new THREE.Vector3(0, -1, 0);
/** Foot mesh-bottom height at/below which the sole is fully leveled (m). */
export const PLANT_FADE = 0.06;
/** Authored plantarflex (ankle local +X) beyond this opts out of leveling (rad). */
export const PLANTARFLEX_SKIP = 15 * DEG;

const FOOT_SIDES: Array<"left" | "right"> = ["left", "right"];
const TMP_EULER = new THREE.Euler();

/**
 * Level each ground-locked foot: rotate the ankle so the sole normal points
 * world-down (the whole sole rests flat), weighted by how planted the foot is
 * and skipped when the ankle is authored into plantarflexion (tiptoe intent).
 * The plantigrade analogue of `alignFloorPalms` for feet: it fixes the
 * squat/lunge "balancing on the toes" artifact that ground-lock alone leaves,
 * where a leg-induced foot tilt makes the ball the lowest mesh point.
 *
 * A foot under `toes` keeps its authored tilt. `soleWeights` (from the timeline)
 * fades the levelling while a foot changes between the two contacts.
 */
export function levelPlantedFeet(
  m: Mannequin,
  activeGroundLock: readonly string[],
  soleWeights?: SoleWeights,
): void {
  let changed = false;
  for (const side of FOOT_SIDES) {
    const contact = footContact(activeGroundLock, side);
    if (!contact) continue;
    const soleWeight = soleWeights?.[side] ?? (contact === "sole" ? 1 : 0);
    if (soleWeight <= 0) continue;
    const ankle = m.bones.get(`ankle_${side}`);
    if (!ankle?.parent) continue;
    // Tiptoe opt-out: an ankle authored into plantarflexion (local +X) is a
    // deliberate relevé / calf-raise / demi-plié — leave it on its toes.
    TMP_EULER.setFromQuaternion(ankle.quaternion, "XYZ");
    const authoredX = TMP_EULER.x;
    if (authoredX > PLANTARFLEX_SKIP) {
      // Preserve deliberate tiptoe pitch, but still assert the ankle's locked
      // axial/frontal axes and configured plantarflexion ceiling.
      changed = strictClampToRom(ankle, `ankle_${side}`) || changed;
      continue;
    }
    // Planted-ness weight from the foot mesh bottom height: fully level when the
    // sole is on the floor, fading out as a swing foot lifts past PLANT_FADE.
    const box = new THREE.Box3().setFromObject(ankle);
    const y = Number.isFinite(box.min.y) ? box.min.y : 0;
    // While the contact changes, a foot near the tiptoe opt-out is levelled less,
    // so it does not snap flat as its ankle crosses that angle.
    const tiptoe = THREE.MathUtils.clamp(authoredX / PLANTARFLEX_SKIP, 0, 1);
    const fade = soleWeight * (1 - tiptoe) ** (1 - soleWeight);
    const weight = fade * THREE.MathUtils.clamp((PLANT_FADE - y) / PLANT_FADE, 0, 1);
    if (weight <= 1e-3) continue;
    // Minimal rotation aligning the sole normal to world-down (preserves yaw).
    const world = ankle.getWorldQuaternion(new THREE.Quaternion());
    const current = SOLE_LOCAL.clone().applyQuaternion(world).normalize();
    const correction = new THREE.Quaternion().setFromUnitVectors(current, DOWN);
    if (weight < 1) correction.slerp(new THREE.Quaternion(), 1 - weight);
    const desiredWorld = correction.multiply(world);
    const parentWorld = ankle.parent.getWorldQuaternion(new THREE.Quaternion());
    const local = parentWorld.invert().multiply(desiredWorld);
    ankle.quaternion.copy(local);
    // Clamp X/Y/Z strictly. In particular, ankle Y/Z are locked axes; leaving
    // either component from the world-space correction created twisted soles.
    strictClampToRom(ankle, `ankle_${side}`);
    changed = true;
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/**
 * Whether ground-lock must be solved again after the hands and limbs settle: a
 * floor reach may have moved a limb, and a palm laid flat on a re-tilted body
 * has a different contact height than the one the body was balanced on.
 */
export function needsSupportRefinement(info: {
  groundLock: readonly string[];
  reaches: readonly unknown[];
}): boolean {
  return info.groundLock.length > 0 &&
    (info.reaches.length > 0 || info.groundLock.some((effector) => effector.startsWith("hand")));
}

export { FINGER_CURL, THUMB_CURL, THUMB_OPPOSE, wrapGrip } from "./grip-curl.js";

/** Closed-fist finger curl, still inside the 100deg finger-flexion limit. */
export const FIST_CURL = -1.5;
export const FIST_THUMB_CURL = -1.15;
export const FIST_THUMB_OPPOSE = 0.45;

/** True for the parallel-rail anchors belonging to the dip-bars prop. */
export function isDipBarGrip(anchor: string): boolean {
  return anchor === "bars" || anchor.startsWith("bars_");
}

/**
 * Establish a deterministic dip-bar forearm frame before body translation/IK.
 * Removing inherited elbow axial twist makes the palm face available for the
 * downward support contact instead of leaving each hand turned toward a thigh.
 */
export function prepareGripFrames(
  m: Mannequin,
  grips: readonly { effector: string; anchor: string }[],
): void {
  let changed = false;
  for (const grip of grips) {
    if (!isDipBarGrip(grip.anchor)) continue;
    const match = /_(left|right)$/.exec(grip.effector);
    if (!match) continue;
    const side = match[1] as HandSide;
    const elbowId = `elbow_${side}`;
    const elbow = m.bones.get(elbowId);
    if (!elbow) continue;
    CONTACT_EULER.setFromQuaternion(elbow.quaternion, "XYZ");
    CONTACT_EULER.y = 0;
    elbow.quaternion.setFromEuler(CONTACT_EULER);
    strictClampToRom(elbow, elbowId);
    changed = true;
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/**
 * Finish the stable dip-bar frame after IK: the flattened palm presses down on
 * the rail while wrist flexion/extension remains strictly ROM-safe.
 */
export function alignGripFrames(
  m: Mannequin,
  grips: readonly { effector: string; anchor: string }[],
): void {
  let changed = false;
  for (const grip of grips) {
    if (!isDipBarGrip(grip.anchor)) continue;
    const match = /_(left|right)$/.exec(grip.effector);
    if (!match) continue;
    changed = alignWristNormal(
      m,
      match[1] as HandSide,
      PALM_LOCAL_NORMAL,
      1,
    ) || changed;
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/**
 * Close semantic fist effectors without overwriting explicitly authored digit
 * bones. Wrist/contact corrections never touch these locals, so the curl is
 * preserved while the knuckles are oriented onto a target.
 */
export function formFists(
  m: Mannequin,
  sides: ReadonlySet<HandSide>,
  authoredFingers: ReadonlySet<string> = new Set(),
): void {
  let changed = false;
  for (const side of sides) {
    for (const finger of FINGERS) {
      const id = `${finger}_${side}`;
      if (authoredFingers.has(id)) continue;
      const bone = m.bones.get(id);
      if (!bone) continue;
      bone.rotation.set(FIST_CURL, 0, 0);
      changed = true;
    }
    const thumbId = `thumb_${side}`;
    if (!authoredFingers.has(thumbId)) {
      const thumb = m.bones.get(thumbId);
      if (thumb) {
        thumb.rotation.set(
          FIST_THUMB_CURL,
          0,
          side === "left" ? -FIST_THUMB_OPPOSE : FIST_THUMB_OPPOSE,
        );
        changed = true;
      }
    }
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/**
 * Relaxed resting finger curl (radians) for an idle hand in the air. A truly
 * relaxed hand is not flat: the fingers settle into a soft inward hook (~18°),
 * which reads as a natural cupped hand instead of a stiff splayed palm.
 */
export const REST_CURL = -0.32;
/**
 * Resting cascade: each finger rests a little more bent than its neighbour,
 * from index to little finger. Equal curls read as a mechanical claw.
 */
const REST_CASCADE: FingerShare = {
  index: 0.6,
  middle: 0.95,
  ring: 1.25,
  pinky: 1.45,
};
/** Gentle thumb opposition for a relaxed hand, within adduction ROM. */
export const REST_THUMB_OPPOSE = 0.26;
/** Finger bones are intentionally single-DOF; their authored rest offsets
 * provide natural spacing without inventing an out-of-ROM lateral rotation. */
export const REST_ADDUCT = 0;
/**
 * Near-flat curl (radians) for a hand pressed onto the floor (plank, push-up,
 * cobra). The palm lies flat with the fingers extended forward; the resting
 * inward hook would instead claw the fingertips into the ground.
 */
export const FLOOR_CURL = -0.06;

/**
 * Give idle hands a natural relaxed shape instead of a flat splayed palm.
 * Applied every frame to any hand that is NOT gripping this phase (those are
 * wrapped by `wrapGrip`) and whose fingers are NOT explicitly authored
 * (make-a-fist, finger-spell, hand-wave keep their pose).
 *
 * Two resting shapes by context:
 * - **Free hand** (arms swinging, a crunch, hands by the hips): a soft inward
 *   hook with the fingers drawn slightly together — a relaxed cupped hand.
 * - **Floor-planted hand** (`reach`/`pin: hands floor`): fingers stay extended
 *   and flat so the palm rests on the ground instead of clawing into it.
 *
 * A mesh-only-style aliveness layer: it writes only finger-bone locals, so it
 * can never disturb the solved pose.
 */
export function relaxHands(
  m: Mannequin,
  gripSides: ReadonlySet<"left" | "right">,
  authoredFingers: ReadonlySet<string>,
  floorSides: ReadonlySet<"left" | "right"> = new Set(),
): void {
  let changed = false;
  for (const side of ["left", "right"] as const) {
    if (gripSides.has(side)) continue;
    const planted = floorSides.has(side);
    // Adduction sign: fingers on each hand draw toward the middle, i.e. toward
    // the thumb side, which is +Z on the left hand and -Z on the right.
    const adduct = planted ? 0 : side === "left" ? REST_ADDUCT : -REST_ADDUCT;
    for (const f of FINGERS) {
      const id = `${f}_${side}`;
      if (authoredFingers.has(id)) continue;
      const bone = m.bones.get(id);
      if (bone) {
        bone.rotation.set(planted ? FLOOR_CURL : REST_CURL * REST_CASCADE[f], 0, adduct);
        changed = true;
      }
    }
    const thumbId = `thumb_${side}`;
    if (!authoredFingers.has(thumbId)) {
      const thumb = m.bones.get(thumbId);
      if (thumb) {
        // Planted: thumb lies alongside the flat palm. Free: opposes softly.
        const thumbCurl = planted ? FLOOR_CURL : REST_CURL * 0.6;
        const thumbOppose = planted ? 0 : REST_THUMB_OPPOSE;
        thumb.rotation.set(thumbCurl, 0, side === "left" ? -thumbOppose : thumbOppose);
        changed = true;
      }
    }
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/** Fraction of the contralateral hip's sagittal angle carried into arm swing. */
export const SWING_GAIN = 0.4;
const SWING_EULER = new THREE.Euler();
const HIP_EULER = new THREE.Euler();

/**
 * Contralateral arm swing: during locomotion the arms counter-swing to the legs
 * (right leg forward ↔ left arm forward). Adds a swing to each free shoulder
 * proportional to the OPPOSITE hip's sagittal (local X) angle, so any move that
 * animates the hips (walk, march, box-step) gets natural arm swing for free.
 * Skips shoulders the document authors and any contact-constrained hand side.
 */
export function swingArms(
  m: Mannequin,
  authoredShoulders: ReadonlySet<string>,
  protectedSides: ReadonlySet<"left" | "right">,
): void {
  let changed = false;
  for (const side of ["left", "right"] as const) {
    if (protectedSides.has(side)) continue;
    const shoulderId = `shoulder_${side}`;
    if (authoredShoulders.has(shoulderId)) continue;
    const shoulder = m.bones.get(shoulderId);
    const contraHip = m.bones.get(`hip_${side === "left" ? "right" : "left"}`);
    if (!shoulder || !contraHip) continue;
    HIP_EULER.setFromQuaternion(contraHip.quaternion, "XYZ");
    if (Math.abs(HIP_EULER.x) < 1e-3) continue; // legs still → no swing
    readTrunkEuler(shoulder, SWING_EULER);
    // This pass runs every render frame. Assign the procedural channel instead
    // of adding to last frame's result, otherwise an unauthored shoulder keeps
    // accumulating rotation (most visibly the left arm in a forward lunge).
    SWING_EULER.x = HIP_EULER.x * SWING_GAIN;
    writeTrunkEuler(shoulder, SWING_EULER);
    changed = true;
  }
  if (changed) m.root.updateMatrixWorld(true);
}

/** Max head turn toward a look target (radians) so the neck never over-rotates. */
export const MAX_LOOK = 55 * (Math.PI / 180);
const LOOK_FWD = new THREE.Vector3(0, 0, 1);

/**
 * Turn the head toward a world focus point (look-at): aims the face (+Z) at the
 * target, clamped to MAX_LOOK so the head tracks the action (up at the bar in a
 * pull-up, down at the hands in a floor fold) without spinning unnaturally.
 * `weight` is the share of the turn taken, for a focus that is fading in or out.
 */
export function aimHead(m: Mannequin, focus: THREE.Vector3, weight = 1): void {
  const head = m.bones.get("head");
  if (!head?.parent) return;
  const headPos = head.getWorldPosition(new THREE.Vector3());
  const desired = focus.clone().sub(headPos);
  if (desired.lengthSq() < 1e-6) return;
  desired.normalize();
  const world = head.getWorldQuaternion(new THREE.Quaternion());
  const currentZ = LOOK_FWD.clone().applyQuaternion(world).normalize();
  const full = new THREE.Quaternion().setFromUnitVectors(currentZ, desired);
  const angle = 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(full.w), -1, 1));
  const correction =
    angle > MAX_LOOK
      ? new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), full, MAX_LOOK / angle)
      : full;
  const desiredWorld = correction.multiply(world);
  const parentWorld = head.parent.getWorldQuaternion(new THREE.Quaternion());
  head.quaternion.slerp(parentWorld.invert().multiply(desiredWorld), THREE.MathUtils.clamp(weight, 0, 1));
  m.root.updateMatrixWorld(true);
}
