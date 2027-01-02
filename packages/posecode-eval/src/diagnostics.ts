/** Clip-wide aggregation of renderer constraint diagnostics. */
import * as THREE from "three";
import {
  measureFootContact,
  measureSelfCollisions,
  floorContactHeight,
  FOOT_CONTACT_HEIGHT_MAX,
  PLANTIGRADE_SOLE_ANGLE_MAX,
  SELF_COLLISION_DEPTH_MAX,
  isGroundLockFootPlanted,
  type Mannequin,
  type SelfCollisionKind,
} from "posecode-render";
import { footContact, type PinTarget } from "posecode-parser";
import type { Vec3 } from "./probe.js";

export const DEFAULT_DIAGNOSTIC_SAMPLE_RATE_HZ = 12;
/** Warning threshold for one continuously supported foot's horizontal drift. */
export const PLANTED_FOOT_DRIFT_MAX = 0.03;
/** Small proxy/solver allowance while a raised heel pivots on its toe edge. */
export const TIPTOE_FOOT_DRIFT_MAX = 0.04;
/**
 * A flat sole is only *expected* when the shin is near-vertical. Beyond this the
 * foot rests on its ball with the shin laid down (plank, mountain-climber,
 * knee-drive), so a steep sole and a lifted heel are the correct pose — not a
 * grounding artifact. Real flat-foot poses (squat/deadlift/landing/steps) keep
 * the shin well under this, so their genuine heel-lift stays flagged.
 */
export const FLAT_SOLE_SHIN_MAX_DEG = 55;

/** Angle (degrees) of the shin (ankle→knee) away from world-up. */
function shinFromVerticalDeg(m: Mannequin, side: "left" | "right"): number | null {
  const knee = m.bones.get(`knee_${side}`);
  const ankle = m.bones.get(`ankle_${side}`);
  if (!knee || !ankle) return null;
  const shin = knee
    .getWorldPosition(new THREE.Vector3())
    .sub(ankle.getWorldPosition(new THREE.Vector3()));
  const length = shin.length();
  if (length < 1e-6) return null;
  return (Math.acos(THREE.MathUtils.clamp(shin.y / length, -1, 1)) * 180) / Math.PI;
}

export interface DiagnosticLocation {
  timeSec: number;
  phaseName: string;
}

export interface FootClipDiagnostics {
  side: "left" | "right";
  supportedSamples: number;
  plantigradeSamples: number;
  minHeelHeightMeters: number | null;
  maxHeelHeightMeters: number | null;
  minToeHeightMeters: number | null;
  maxToeHeightMeters: number | null;
  maxSoleAngleDeg: number | null;
  /** Maximum X/Z movement from the start of one continuous support interval. */
  maxDriftMeters: number;
  maxPlantigradeDriftMeters: number;
  maxTiptoeDriftMeters: number;
  worstHeel: DiagnosticLocation | null;
  /** Whether the worst heel lift coincided with the configured dorsiflexion bound. */
  worstHeelAtDorsiflexionLimit: boolean;
  /** Local ankle +X angle at the worst heel sample (negative is dorsiflexion). */
  worstHeelAnkleXDeg: number | null;
  worstToe: DiagnosticLocation | null;
  worstSoleAngle: DiagnosticLocation | null;
  worstDrift: DiagnosticLocation | null;
  worstPlantigradeDrift: DiagnosticLocation | null;
  worstTiptoeDrift: DiagnosticLocation | null;
}

export interface SelfCollisionClipDiagnostics extends DiagnosticLocation {
  id: string;
  kind: SelfCollisionKind;
  side: "left" | "right";
  maxDepthMeters: number;
}

export type ClipDiagnosticWarningKind =
  | "heel-height"
  | "toe-height"
  | "sole-angle"
  | "foot-drift"
  | "grounding-rom-conflict"
  | "self-collision";

/** Strict, named constraint breach surfaced without changing the CI gate. */
export interface ClipDiagnosticWarning extends DiagnosticLocation {
  id: string;
  kind: ClipDiagnosticWarningKind;
  value: number;
  limit: number;
  unit: "m" | "deg";
  detail: string;
}

/** Diagnostics aggregated from regularly sampled, fully solved clip frames. */
export interface ClipDiagnostics {
  sampleRateHz: number;
  sampleCount: number;
  feet: Readonly<Record<"left" | "right", FootClipDiagnostics>>;
  selfCollisions: readonly SelfCollisionClipDiagnostics[];
  /** Known constraint breaches; intentionally non-gating until solver fixes land. */
  warnings: readonly ClipDiagnosticWarning[];
}

export interface DiagnosticFrame {
  timeSec: number;
  phaseName: string;
  groundLock: readonly string[];
  pins: readonly PinTarget[];
  rootOffset: Vec3;
  rootYaw: number;
  propPush: Vec3;
  /** Hands that hold a leg this frame: contact there is not a collision. */
  holdingHands?: readonly ("left" | "right")[];
}

interface MutableFoot extends FootClipDiagnostics {
  supportKind: "ground-lock" | "pin" | null;
  supportAnchorMode: "sole" | "toe" | null;
  supportAnchor: readonly [x: number, z: number] | null;
  worstHeelAbs: number;
  worstToeAbs: number;
}

const footState = (side: "left" | "right"): MutableFoot => ({
  side,
  supportedSamples: 0,
  plantigradeSamples: 0,
  minHeelHeightMeters: null,
  maxHeelHeightMeters: null,
  minToeHeightMeters: null,
  maxToeHeightMeters: null,
  maxSoleAngleDeg: null,
  maxDriftMeters: 0,
  maxPlantigradeDriftMeters: 0,
  maxTiptoeDriftMeters: 0,
  worstHeel: null,
  worstHeelAtDorsiflexionLimit: false,
  worstHeelAnkleXDeg: null,
  worstToe: null,
  worstSoleAngle: null,
  worstDrift: null,
  worstPlantigradeDrift: null,
  worstTiptoeDrift: null,
  supportKind: null,
  supportAnchorMode: null,
  supportAnchor: null,
  worstHeelAbs: -Infinity,
  worstToeAbs: -Infinity,
});

function supportKind(
  frame: DiagnosticFrame,
  side: "left" | "right",
): "ground-lock" | "pin" | null {
  if (frame.pins.some((pin) =>
    pin.anchor === "floor" && (pin.effector === "feet" || pin.effector === `foot_${side}`))) {
    return "pin";
  }
  return footContact(frame.groundLock, side) !== null
    ? "ground-lock"
    : null;
}

function choreographyRelative(
  point: readonly [number, number, number],
  frame: DiagnosticFrame,
): readonly [number, number] {
  const x = point[0] - frame.rootOffset[0] - frame.propPush[0];
  const z = point[2] - frame.rootOffset[2] - frame.propPush[2];
  const c = Math.cos(-frame.rootYaw);
  const s = Math.sin(-frame.rootYaw);
  return [x * c - z * s, x * s + z * c];
}

export interface ClipDiagnosticsCollector {
  record(m: Mannequin, frame: DiagnosticFrame): void;
  finish(): ClipDiagnostics;
}

export function createClipDiagnosticsCollector(
  sampleRateHz: number,
  isLocomotion = false,
): ClipDiagnosticsCollector {
  const rate = Math.max(
    1,
    Math.min(120, Number.isFinite(sampleRateHz) ? sampleRateHz : DEFAULT_DIAGNOSTIC_SAMPLE_RATE_HZ),
  );
  let sampleCount = 0;
  const feet = { left: footState("left"), right: footState("right") };
  const collisions = new Map<string, SelfCollisionClipDiagnostics>();

  const record = (m: Mannequin, frame: DiagnosticFrame): void => {
    sampleCount++;
    for (const side of ["left", "right"] as const) {
      const state = feet[side];
      let kind = supportKind(frame, side);
      const foot = measureFootContact(m, side, kind === "ground-lock");
      const onToes = footContact(frame.groundLock, side) === "toes";
      // A supported foot whose sole is well off the floor is mid-swing, not
      // planted. Skip it in two cases: (1) the generic `feet` group's lifted
      // swing foot, and (2) any airborne foot in a locomotion clip — at a step
      // transition the stance pin alternates a beat before the landing foot is
      // actually down, so the descending foot is swinging, not a failed plant.
      // The endpoint contact-position check still catches a pin left airborne.
      const airborne =
        kind !== null
        && foot !== null
        && !isGroundLockFootPlanted(floorContactHeight(m, `foot_${side}`) ?? NaN);
      if (
        airborne
        && (
          (kind === "ground-lock"
            && (frame.groundLock.includes("feet") || frame.groundLock.includes("toes"))
            && !frame.groundLock.includes(`foot_${side}`))
          || isLocomotion
        )
      ) kind = null;
      if (!kind || !foot) {
        state.supportKind = null;
        state.supportAnchorMode = null;
        state.supportAnchor = null;
        continue;
      }
      state.supportedSamples++;
      const location = { timeSec: frame.timeSec, phaseName: frame.phaseName };
      // Flat-foot grounding checks (heel/toe height, sole tilt) only apply when a
      // flat foot is expected: the ankle is not plantarflexed AND the shin stands
      // near-vertical. A foot on its ball with the shin laid down (plank,
      // knee-drive) legitimately shows a lifted heel/toe and a steep sole, so
      // measuring it as a failed flat plant fabricates warnings.
      const shinDeg = shinFromVerticalDeg(m, side);
      // A stance foot in a locomotion clip rolls onto its ball as the body
      // travels over it — the toe stays planted while the heel lifts (push-off).
      // That roll is correct gait, not a failed flat plant, so it is exempt from
      // the flat-foot checks. A fully airborne foot (toe also lifted) is not a
      // roll and stays measured; static clips keep the strict flat-foot bar.
      const pushOffRoll =
        isLocomotion
        && Math.abs(foot.toeHeight) <= FOOT_CONTACT_HEIGHT_MAX
        && foot.heelHeight > FOOT_CONTACT_HEIGHT_MAX;
      const expectedFlat =
        foot.plantigrade
        && !onToes
        && !pushOffRoll
        && (shinDeg === null || shinDeg <= FLAT_SOLE_SHIN_MAX_DEG);
      if (expectedFlat) {
        state.minToeHeightMeters = Math.min(state.minToeHeightMeters ?? Infinity, foot.toeHeight);
        state.maxToeHeightMeters = Math.max(state.maxToeHeightMeters ?? -Infinity, foot.toeHeight);
        if (Math.abs(foot.toeHeight) > state.worstToeAbs) {
          state.worstToeAbs = Math.abs(foot.toeHeight);
          state.worstToe = location;
        }
        state.plantigradeSamples++;
        state.minHeelHeightMeters = Math.min(state.minHeelHeightMeters ?? Infinity, foot.heelHeight);
        state.maxHeelHeightMeters = Math.max(state.maxHeelHeightMeters ?? -Infinity, foot.heelHeight);
        state.maxSoleAngleDeg = Math.max(state.maxSoleAngleDeg ?? -Infinity, foot.soleAngleDeg);
        if (Math.abs(foot.heelHeight) > state.worstHeelAbs) {
          state.worstHeelAbs = Math.abs(foot.heelHeight);
          state.worstHeel = location;
          state.worstHeelAtDorsiflexionLimit = foot.atDorsiflexionLimit;
          state.worstHeelAnkleXDeg = foot.plantarflexDeg;
        }
        if (foot.soleAngleDeg >= (state.maxSoleAngleDeg ?? -Infinity)) state.worstSoleAngle = location;
      }

      // A plantigrade foot is supported by its full sole, while a deliberate
      // rise pivots about the toe/ball edge. Measuring the sole centre during
      // plantarflexion fabricates drift from normal foot rotation.
      const anchorMode = foot.plantigrade && !onToes ? "sole" : "toe";
      const contactPoint = anchorMode === "sole" ? foot.center : foot.toeCenter;
      const position = kind === "pin"
        ? [contactPoint[0], contactPoint[2]] as const
        : choreographyRelative(contactPoint, frame);
      if (
        state.supportKind !== kind
        || state.supportAnchorMode !== anchorMode
        || !state.supportAnchor
      ) {
        state.supportKind = kind;
        state.supportAnchorMode = anchorMode;
        state.supportAnchor = position;
      } else {
        const drift = Math.hypot(
          position[0] - state.supportAnchor[0],
          position[1] - state.supportAnchor[1],
        );
        if (drift > state.maxDriftMeters) {
          state.maxDriftMeters = drift;
          state.worstDrift = location;
        }
        if (anchorMode === "sole" && drift > state.maxPlantigradeDriftMeters) {
          state.maxPlantigradeDriftMeters = drift;
          state.worstPlantigradeDrift = location;
        }
        if (anchorMode === "toe" && drift > state.maxTiptoeDriftMeters) {
          state.maxTiptoeDriftMeters = drift;
          state.worstTiptoeDrift = location;
        }
      }
    }

    for (const residual of measureSelfCollisions(m, frame.holdingHands)) {
      const previous = collisions.get(residual.id);
      if (!previous || residual.depth > previous.maxDepthMeters) {
        collisions.set(residual.id, {
          id: residual.id,
          kind: residual.kind,
          side: residual.side,
          maxDepthMeters: residual.depth,
          timeSec: frame.timeSec,
          phaseName: frame.phaseName,
        });
      }
    }
  };

  const finish = (): ClipDiagnostics => {
    const publicFoot = (state: MutableFoot): FootClipDiagnostics => ({
      side: state.side,
      supportedSamples: state.supportedSamples,
      plantigradeSamples: state.plantigradeSamples,
      minHeelHeightMeters: state.minHeelHeightMeters,
      maxHeelHeightMeters: state.maxHeelHeightMeters,
      minToeHeightMeters: state.minToeHeightMeters,
      maxToeHeightMeters: state.maxToeHeightMeters,
      maxSoleAngleDeg: state.maxSoleAngleDeg,
      maxDriftMeters: state.maxDriftMeters,
      maxPlantigradeDriftMeters: state.maxPlantigradeDriftMeters,
      maxTiptoeDriftMeters: state.maxTiptoeDriftMeters,
      worstHeel: state.worstHeel,
      worstHeelAtDorsiflexionLimit: state.worstHeelAtDorsiflexionLimit,
      worstHeelAnkleXDeg: state.worstHeelAnkleXDeg,
      worstToe: state.worstToe,
      worstSoleAngle: state.worstSoleAngle,
      worstDrift: state.worstDrift,
      worstPlantigradeDrift: state.worstPlantigradeDrift,
      worstTiptoeDrift: state.worstTiptoeDrift,
    });
    const publicFeet = { left: publicFoot(feet.left), right: publicFoot(feet.right) };
    const publicCollisions = [...collisions.values()];
    const warnings: ClipDiagnosticWarning[] = [];
    const pushFootWarning = (
      side: "left" | "right",
      kind: Exclude<ClipDiagnosticWarningKind, "self-collision">,
      value: number,
      limit: number,
      unit: "m" | "deg",
      location: DiagnosticLocation | null,
      label: string,
    ): void => {
      if (value <= limit || !location) return;
      warnings.push({
        id: `clip-${kind}:foot_${side}`,
        kind,
        value,
        limit,
        unit,
        timeSec: location.timeSec,
        phaseName: location.phaseName,
        detail: `${label} ${value.toFixed(unit === "m" ? 3 : 1)}${unit} at ${location.phaseName} ${location.timeSec.toFixed(2)}s (want ≤ ${limit.toFixed(unit === "m" ? 3 : 1)}${unit})`,
      });
    };
    for (const side of ["left", "right"] as const) {
      const foot = publicFeet[side];
      const heel = Math.max(
        Math.abs(foot.minHeelHeightMeters ?? 0),
        Math.abs(foot.maxHeelHeightMeters ?? 0),
      );
      const toe = Math.max(
        Math.abs(foot.minToeHeightMeters ?? 0),
        Math.abs(foot.maxToeHeightMeters ?? 0),
      );
      pushFootWarning(side, "heel-height", heel, FOOT_CONTACT_HEIGHT_MAX, "m", foot.worstHeel, `foot_${side} heel floor offset`);
      if (
        heel > FOOT_CONTACT_HEIGHT_MAX
        && foot.worstHeelAtDorsiflexionLimit
        && foot.worstHeel
      ) {
        warnings.push({
          id: `clip-grounding-rom-conflict:foot_${side}`,
          kind: "grounding-rom-conflict",
          value: heel,
          limit: FOOT_CONTACT_HEIGHT_MAX,
          unit: "m",
          timeSec: foot.worstHeel.timeSec,
          phaseName: foot.worstHeel.phaseName,
          detail: `foot_${side} heel is ${heel.toFixed(3)}m off floor while ankle is at ${foot.worstHeelAnkleXDeg?.toFixed(1)}° (configured dorsiflexion limit)`,
        });
      }
      pushFootWarning(side, "toe-height", toe, FOOT_CONTACT_HEIGHT_MAX, "m", foot.worstToe, `foot_${side} toe floor offset`);
      pushFootWarning(side, "sole-angle", foot.maxSoleAngleDeg ?? 0, PLANTIGRADE_SOLE_ANGLE_MAX, "deg", foot.worstSoleAngle, `foot_${side} sole tilt`);
      const plantigradeRatio = foot.maxPlantigradeDriftMeters / PLANTED_FOOT_DRIFT_MAX;
      const tiptoeRatio = foot.maxTiptoeDriftMeters / TIPTOE_FOOT_DRIFT_MAX;
      if (plantigradeRatio >= tiptoeRatio) {
        pushFootWarning(side, "foot-drift", foot.maxPlantigradeDriftMeters, PLANTED_FOOT_DRIFT_MAX, "m", foot.worstPlantigradeDrift, `foot_${side} planted drift`);
      } else {
        pushFootWarning(side, "foot-drift", foot.maxTiptoeDriftMeters, TIPTOE_FOOT_DRIFT_MAX, "m", foot.worstTiptoeDrift, `foot_${side} toe-anchor drift`);
      }
    }
    for (const collision of publicCollisions) {
      if (collision.maxDepthMeters <= SELF_COLLISION_DEPTH_MAX) continue;
      warnings.push({
        id: collision.id,
        kind: "self-collision",
        value: collision.maxDepthMeters,
        limit: SELF_COLLISION_DEPTH_MAX,
        unit: "m",
        timeSec: collision.timeSec,
        phaseName: collision.phaseName,
        detail: `${collision.id} residual ${collision.maxDepthMeters.toFixed(3)}m at ${collision.phaseName} ${collision.timeSec.toFixed(2)}s (want ≤ ${SELF_COLLISION_DEPTH_MAX.toFixed(3)}m)`,
      });
    }
    return {
      sampleRateHz: rate,
      sampleCount,
      feet: publicFeet,
      selfCollisions: publicCollisions,
      warnings,
    };
  };
  return { record, finish };
}
