/**
 * A back that lies on a bench and not on the floor. Shared by the viewer and the
 * headless probe.
 */
import { floorContactHeight, floorTargetForEffector } from "./contacts.js";
import type { Mannequin } from "./mannequin.js";
import { solveReachToPoint } from "./reach.js";

interface Supports {
  groundLock: readonly string[];
  pins: readonly unknown[];
  grips: readonly unknown[];
}

const BACK: readonly string[] = ["back"];
const FEET = ["foot_left", "foot_right"] as const;
const PASSES = 3;
/** Metres. */
const TOLERANCE = 1e-4;

export interface BodySupport {
  /** The contacts for ground-lock. */
  groundLock: string[];
  /** Height of the bench under the back, or 0 when the floor carries the body. */
  backRest: number;
}

/**
 * What carries the body in a phase. With a bench, `back` rests on the pad. A
 * figure that starts `supine` also stays there in a step with no contact and
 * while the loop resets, because it would fall through the bench otherwise.
 */
export function bodySupport(phase: Supports, startPose: string | undefined, backRest: number): BodySupport {
  const free = phase.groundLock.length === 0 && phase.pins.length === 0 && phase.grips.length === 0;
  const onBench = backRest > 0 && (phase.groundLock.includes("back") || (free && startPose === "supine"));
  return onBench
    ? { groundLock: phase.groundLock.length > 0 ? [...phase.groundLock] : [...BACK], backRest }
    : { groundLock: [...phase.groundLock], backRest: 0 };
}

/**
 * Bends a leg that goes below the floor. The bench holds the back, so the floor
 * must not push the whole body up.
 */
export function keepFeetAboveFloor(m: Mannequin): void {
  // The sole tilts as the leg bends, so its lowest point changes: solve again.
  for (let pass = 0; pass < PASSES; pass++) {
    const low = FEET.filter((foot) => (floorContactHeight(m, foot) ?? 0) < -TOLERANCE);
    if (low.length === 0) return;
    for (const foot of low) {
      const target = floorTargetForEffector(m, foot);
      if (target) solveReachToPoint(m, foot, "floor", target, 1);
    }
  }
}
