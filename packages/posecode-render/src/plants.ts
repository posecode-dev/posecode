/**
 * Where each foot stands while `ground-lock` holds it.
 *
 * A foot holds the place where the clip starts. When it lands beside a foot that
 * is already held (a lunge, a step), its new place follows from the pose: the
 * held foot stays, so the legs say where the other foot is. Shared by the viewer
 * and the headless probe.
 */
import * as THREE from "three";
import { footContact } from "posecode-parser";
import { measureFootContact, type BodySide } from "./contacts.js";
import { depenetrate } from "./depenetrate.js";
import type { Mannequin } from "./mannequin.js";
import type { BuiltTimeline } from "./timeline.js";

/** Bone id, or `toe_left` / `toe_right`, → world place at the start, before turn and travel. */
export type Anchors = ReadonlyMap<string, THREE.Vector3>;

interface Supports {
  groundLock: readonly string[];
  pins: readonly unknown[];
}

const SIDES: readonly BodySide[] = ["left", "right"];
const other = (side: BodySide): BodySide => (side === "left" ? "right" : "left");
/** Just inside the phase: its end belongs to the next phase. */
const END_EPSILON = 1e-5;
/** Shorter than this on the floor plane, the foot lies on its side and has no heading. */
const MIN_HEADING = 1e-3;
const UP: Readonly<THREE.Vector3> = new THREE.Vector3(0, 1, 0);

/** True when a foot takes the floor in `current` while the other foot is held through both phases. */
export function landsBesideHeldFoot(previous: Supports, current: Supports, side: BodySide): boolean {
  const held = other(side);
  return previous.pins.length === 0 && current.pins.length === 0
    && footContact(previous.groundLock, side) === null && footContact(current.groundLock, side) !== null
    && footContact(previous.groundLock, held) !== null && footContact(current.groundLock, held) !== null;
}

interface FootPlace { ankle: THREE.Vector3; toe: THREE.Vector3; heading: THREE.Vector3 | null }

function footPlace(m: Mannequin, side: BodySide): FootPlace | null {
  const foot = measureFootContact(m, side);
  const bone = m.bones.get(`ankle_${side}`);
  if (!foot || !bone) return null;
  const toe = new THREE.Vector3(...foot.toeCenter);
  // From the foot's side axis, not from heel to toe: that line turns around when the sole points back.
  const heading = new THREE.Vector3(1, 0, 0)
    .applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion())).cross(UP).setY(0);
  return {
    ankle: bone.getWorldPosition(new THREE.Vector3()),
    toe,
    heading: heading.length() > MIN_HEADING ? heading.normalize() : null,
  };
}

/** The anchors of a foot that lands, from the pose at the end of its landing phase. */
function landedAnchors(m: Mannequin, groundLock: readonly string[], side: BodySide, home: Anchors, now: Anchors): [string, THREE.Vector3][] {
  const held = other(side);
  const places = { [side]: footPlace(m, side), [held]: footPlace(m, held) };
  const foot = places[side];
  const support = places[held];
  const point = (of: BodySide): "ankle" | "toe" => (footContact(groundLock, of) === "toes" ? "toe" : "ankle");
  const supportAnchor = now.get(`${point(held)}_${held}`);
  const homeAnkle = home.get(`ankle_${side}`);
  const homeToe = home.get(`toe_${side}`);
  if (!foot?.heading || !support || !supportAnchor || !homeAnkle || !homeToe) return [];
  const landed = supportAnchor.clone().add(foot[point(side)]).sub(support[point(held)]);
  // The other point of the same foot, as if the sole were flat: the heel can come down later.
  const length = Math.hypot(homeToe.x - homeAnkle.x, homeToe.z - homeAnkle.z);
  const toToe = foot.heading.clone().multiplyScalar(length);
  const ankle = point(side) === "ankle" ? landed : landed.clone().sub(toToe);
  return [
    [`ankle_${side}`, ankle.setY(homeAnkle.y)],
    [`toe_${side}`, ankle.clone().add(toToe).setY(homeToe.y)],
  ];
}

/**
 * The anchors of every phase. Poses `m` at phase ends, so the caller must pose it
 * again afterwards. The root must have its start position and turn.
 */
export function solvePlants(
  m: Mannequin,
  timeline: BuiltTimeline,
  phases: readonly Supports[],
  home: Anchors,
): Anchors[] {
  return phases.reduce<Anchors[]>((plants, phase, i) => {
    const previous = phases[i - 1];
    const now = plants[i - 1] ?? home;
    // A foot that is not held forgets its place.
    const released = SIDES.filter((side) => footContact(phase.groundLock, side) === null)
      .flatMap((side) => [`ankle_${side}`, `toe_${side}`]);
    const kept = new Map([...now].map(([id, at]) => [id, released.includes(id) ? home.get(id) ?? at : at]));
    const landing = previous ? SIDES.filter((side) => landsBesideHeldFoot(previous, phase, side)) : [];
    if (landing.length === 0) return [...plants, kept];
    for (const bone of m.bones.values()) bone.quaternion.identity();
    timeline.sample(timeline.segments[i]!.end - END_EPSILON, m.bones);
    m.root.updateMatrixWorld(true);
    depenetrate(m);
    return [...plants, new Map([...kept, ...landing.flatMap((side) => landedAnchors(m, phase.groundLock, side, home, kept))])];
  }, []);
}
