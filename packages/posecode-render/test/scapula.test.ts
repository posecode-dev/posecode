/**
 * Shoulder-blade (scapula) bones and the scapulohumeral rhythm. Rig-level tests
 * build IR by hand so they can use angles the parser's ROM would clamp:
 * Y = protract/retract, Z = elevate/depress, right side unmirrored.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { eulerRomFor, parse, type JointTarget, type PosecodeIR } from "posecode-parser";
import { exportBVH } from "../src/bvh.js";
import { swingArms } from "../src/contacts.js";
import { widenedLimits } from "../src/depenetrate.js";
import { buildAnimatedRig } from "../src/gltf.js";
import { solveCCD } from "../src/ik.js";
import { applyGroundLock } from "../src/groundlock.js";
import { buildMannequin, type Mannequin } from "../src/mannequin.js";
import { reachChain, solveReachToPoint, widenedJointLimits } from "../src/reach.js";
import { buildTimeline } from "../src/timeline.js";
import { buildUniMateConstraintManifest } from "../src/unimate.js";

const DEG = Math.PI / 180;
const SIDES = ["left", "right"] as const;
type Side = (typeof SIDES)[number];
type Euler = [number, number, number];

/** Parse a carrier document, then append hand-built targets to its phases. */
function irWith(phases: Record<string, Euler>[]): PosecodeIR {
  const source = [
    'posecode posture "Blades"',
    "  rig humanoid",
    ...phases.map((_, i) => `  step "P${i}" 1s flow:\n    knees: flex 0`),
  ].join("\n");
  const { ir, errors } = parse(source);
  expect(errors).toEqual([]);
  return {
    ...ir!,
    phases: ir!.phases.map((phase, i) => ({
      ...phase,
      targets: Object.entries(phases[i]!).map(
        ([boneId, [x, y, z]]): JointTarget => ({ boneId, euler: { x, y, z } }),
      ),
    })),
  };
}

function poseAt(ir: PosecodeIR, time: number): Mannequin {
  const m = buildMannequin();
  buildTimeline(ir).sample(time, m.bones);
  m.root.updateMatrixWorld(true);
  return m;
}

const pos = (m: Mannequin, id: string): THREE.Vector3 =>
  m.bones.get(id)!.getWorldPosition(new THREE.Vector3());
const quat = (m: Mannequin, id: string): THREE.Quaternion =>
  m.bones.get(id)!.getWorldQuaternion(new THREE.Quaternion());

/** Mirror a right-side blade rotation onto one side. */
const blade = (side: Side, y: number, z: number): Euler =>
  side === "right" ? [0, y, z] : [0, -y, -z];
const blades = (y: number, z: number): Record<string, Euler> => ({
  scapula_left: blade("left", y, z),
  scapula_right: blade("right", y, z),
});

describe("scapula rig", () => {
  it("sits between chest and shoulder without moving the neutral shoulder", () => {
    const m = buildMannequin();
    m.root.updateMatrixWorld(true);
    for (const side of SIDES) {
      const scapula = m.bones.get(`scapula_${side}`)!;
      expect(scapula.parent).toBe(m.bones.get("chest"));
      expect(m.bones.get(`shoulder_${side}`)!.parent).toBe(scapula);
      const local = pos(m, `shoulder_${side}`).sub(pos(m, "chest"));
      expect(local.x).toBeCloseTo(side === "left" ? 0.18 : -0.18, 9);
      expect(local.y).toBeCloseTo(0.12, 9);
      expect(local.z).toBeCloseTo(0, 9);
    }
  });

  it("keeps chest-relative shoulder offsets in caller-supplied proportions", () => {
    const m = buildMannequin(undefined, { offsets: { shoulder_left: [0.24, 0.1, -0.02] } });
    m.root.updateMatrixWorld(true);
    const local = pos(m, "shoulder_left").sub(pos(m, "chest"));
    expect(local.distanceTo(new THREE.Vector3(0.24, 0.1, -0.02))).toBeLessThan(1e-9);
  });

  it("keeps the clavicle meshes in the supine back surface", () => {
    const m = buildMannequin();
    m.root.rotation.x = -90 * DEG;
    // Retraction carries the shoulder girdle toward the mat.
    for (const side of SIDES) {
      const [, y, z] = blade(side, -60, 0);
      m.bones.get(`scapula_${side}`)!.rotation.set(0, y * DEG, z * DEG);
    }
    m.root.updateMatrixWorld(true);
    applyGroundLock(m, ["back"]);
    const box = new THREE.Box3();
    for (const side of SIDES) {
      for (const child of m.bones.get(`scapula_${side}`)!.children) {
        if (child !== m.bones.get(`shoulder_${side}`)) box.union(new THREE.Box3().setFromObject(child));
      }
    }
    expect(box.isEmpty()).toBe(false);
    expect(box.min.y).toBeGreaterThan(-1e-6);
  });
});

describe("scapula motion", () => {
  it.each([
    ["protract", 20, 0, "z", 1],
    ["retract", -20, 0, "z", -1],
    ["elevate", 0, -20, "y", 1],
    ["depress", 0, 20, "y", -1],
  ] as const)("%s translates both shoulders the same way", (_name, y, z, axis, sign) => {
    const neutral = poseAt(irWith([{}]), 0.999);
    const moved = poseAt(irWith([blades(y, z)]), 0.999);
    for (const side of SIDES) {
      const delta = pos(moved, `shoulder_${side}`).sub(pos(neutral, `shoulder_${side}`));
      expect(delta[axis] * sign, side).toBeGreaterThan(0.03);
    }
  });

  it("never swings the arm, at endpoints or between them, under authored arm angles", () => {
    const arms: Record<string, Euler>[] = [
      { shoulder_left: [-80, 0, 0], shoulder_right: [-150, 20, -40] },
      { shoulder_left: [30, -25, 60], shoulder_right: [0, 0, -90] },
    ];
    const plain = irWith(arms);
    const moving = irWith([
      { ...arms[0]!, ...blades(20, -15) },
      { ...arms[1]!, ...blades(-20, 10) },
    ]);
    for (let t = 0; t < 3; t += 0.05) {
      const a = poseAt(plain, t);
      const b = poseAt(moving, t);
      for (const side of SIDES) {
        const angle = quat(a, `shoulder_${side}`).angleTo(quat(b, `shoulder_${side}`));
        expect(angle, `${side} at ${t.toFixed(2)}s`).toBeLessThan(1e-5);
      }
    }
  });

  it("holds an unauthored arm still when the same rig is sampled repeatedly", () => {
    const m = buildMannequin();
    const timeline = buildTimeline(irWith([blades(20, -10)]));
    for (let i = 0; i < 50; i++) timeline.sample(0.9, m.bones);
    m.root.updateMatrixWorld(true);
    for (const side of SIDES) {
      expect(quat(m, `shoulder_${side}`).angleTo(new THREE.Quaternion())).toBeLessThan(1e-5);
    }
    // The viewer reads bonesUsed as "the author controls this shoulder".
    expect(timeline.bonesUsed).not.toContain("shoulder_left");
  });

  it("leaves free-arm swing in the sagittal plane of the trunk", () => {
    const plain = buildMannequin();
    const moved = buildMannequin();
    buildTimeline(irWith([blades(20, -10)])).sample(0.999, moved.bones);
    for (const m of [plain, moved]) {
      m.bones.get("hip_right")!.rotation.x = -0.6;
      swingArms(m, new Set(), new Set());
      m.root.updateMatrixWorld(true);
    }
    expect(quat(plain, "shoulder_left").angleTo(quat(moved, "shoulder_left"))).toBeLessThan(1e-5);
  });
});

describe("scapula and solvers", () => {
  it("reach leaves the blades alone and still lands", () => {
    const m = poseAt(irWith([blades(20, 0)]), 0.999);
    const before = m.bones.get("scapula_left")!.quaternion.clone();
    expect(reachChain(m, "hand_left").joints).not.toContain(m.bones.get("scapula_left"));
    const target = pos(m, "shoulder_left").add(new THREE.Vector3(0.05, -0.1, 0.4));
    const result = solveReachToPoint(m, "hand_left", "test", target);
    expect(result.reached).toBe(true);
    expect(m.bones.get("scapula_left")!.quaternion.equals(before)).toBe(true);
  });

  it("applies shoulder ROM to the arm-to-trunk angle, not the counter-rotated local", () => {
    const m = poseAt(irWith([blades(30, 0)]), 0.999);
    const shoulder = m.bones.get("shoulder_right")!;
    const rom = eulerRomFor("shoulder_right")!;
    for (const limits of [
      widenedJointLimits("shoulder_right", shoulder)!,
      widenedLimits("shoulder_right", shoulder)!,
    ]) {
      expect(limits.y[0]).toBeCloseTo(rom.y.min * DEG, 5);
      expect(limits.y[1]).toBeCloseTo(rom.y.max * DEG, 5);
    }
    // Drive the arm across the body, past its adduction limit.
    solveCCD({
      joints: [shoulder],
      limits: [widenedJointLimits("shoulder_right", shoulder)],
      effector: m.bones.get("elbow_right")!,
      target: pos(m, "shoulder_right").add(new THREE.Vector3(1, 0.4, 0)),
    });
    const chest = quat(m, "chest").invert();
    const arm = new THREE.Euler().setFromQuaternion(chest.multiply(quat(m, "shoulder_right")), "XYZ");
    for (const axis of ["x", "y", "z"] as const) {
      expect(arm[axis]).toBeGreaterThanOrEqual(rom[axis].min * DEG - 1e-5);
      expect(arm[axis]).toBeLessThanOrEqual(rom[axis].max * DEG + 1e-5);
    }
  });
});

describe("scapula exports", () => {
  const ir = irWith([{ shoulder_left: [-90, 0, 0], ...blades(20, -10) }]);

  it("writes the blades into BVH and glTF", () => {
    const bvh = exportBVH(ir);
    expect(bvh).toMatch(/JOINT scapula_left[\s\S]*?JOINT shoulder_left/);
    const { clip } = buildAnimatedRig(ir);
    expect(clip.tracks.map((t) => t.name)).toContain("scapula_right.quaternion");
  });

  it("gives UniMate the same counter-rotated locals the renderer uses", () => {
    const manifest = buildUniMateConstraintManifest(ir);
    expect(manifest.rig.boneBindings).toContainEqual({
      posecode: "scapula_left",
      mixamo: "LeftShoulder",
    });
    const locals = manifest.keyframes.at(-1)!.localEulerDeg;
    const m = poseAt(ir, 1 - 1e-9);
    for (const id of ["scapula_left", "shoulder_left", "shoulder_right"]) {
      const [x, y, z] = locals[id]!;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, "XYZ"));
      expect(q.angleTo(m.bones.get(id)!.quaternion), id).toBeLessThan(1e-4);
    }
  });
});

describe("scapula vocabulary", () => {
  const document = (line: string, header = ""): PosecodeIR => {
    const { ir, errors, warnings } = parse(
      `posecode posture "P"\n  rig humanoid\n${header}  step "A" 1s flow:\n    ${line}\n`,
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    return ir!;
  };

  it.each([
    ["protract 20", "z", 1],
    ["retract 20", "z", -1],
    ["elevate 30", "y", 1],
    ["depress 10", "y", -1],
  ] as const)("scapulae: %s moves both shoulders the way it says", (action, axis, sign) => {
    const neutral = poseAt(irWith([{}]), 0.999);
    const moved = poseAt(document(`scapulae: ${action}`), 0.999);
    for (const side of SIDES) {
      const delta = pos(moved, `shoulder_${side}`).sub(pos(neutral, `shoulder_${side}`));
      expect(delta[axis] * sign, side).toBeGreaterThan(0.015);
    }
  });
});

describe("rhythm scapulohumeral", () => {
  const source = (body: string, rhythm: boolean): PosecodeIR => {
    const { ir, errors } = parse(
      `posecode posture "P"\n  rig humanoid\n${rhythm ? "  rhythm scapulohumeral\n" : ""}  step "A" 1s flow:\n${body}\n`,
    );
    expect(errors).toEqual([]);
    return ir!;
  };
  const bladeDeg = (m: Mannequin, side: Side): { retract: number; elevate: number } => {
    const e = new THREE.Euler().setFromQuaternion(m.bones.get(`scapula_${side}`)!.quaternion, "XYZ");
    const sign = side === "left" ? 1 : -1;
    return { retract: (sign * e.y) / DEG, elevate: (sign * e.z) / DEG };
  };

  it("is off by default", () => {
    const m = poseAt(source("    shoulders: abduct 150", false), 0.999999);
    expect(m.bones.get("scapula_left")!.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
  });

  it.each([
    ["shoulders: abduct 120", 16, 6],
    ["shoulders: flex 120", 16, 6],
    ["shoulders: flex 60", 8, 3],
    ["shoulders: abduct 180", 16, 6],
  ])("%s carries the blades by the cited share", (line, retract, elevate) => {
    const m = poseAt(source(`    ${line}`, true), 0.999999);
    for (const side of SIDES) {
      const blade = bladeDeg(m, side);
      expect(blade.retract, side).toBeCloseTo(retract, 1);
      expect(blade.elevate, side).toBeCloseTo(elevate, 1);
    }
  });

  it("moves only the blade of the arm that rises", () => {
    const m = poseAt(source("    shoulder_left: abduct 120", true), 0.999999);
    expect(bladeDeg(m, "left").retract).toBeCloseTo(16, 1);
    expect(bladeDeg(m, "right").retract).toBeCloseTo(0, 5);
  });

  it("adds to authored blade targets and stays inside their ROM", () => {
    const m = poseAt(source("    shoulders: abduct 120\n    scapulae: retract 12\n    scapulae: elevate 10", true), 0.999999);
    expect(bladeDeg(m, "left").retract).toBeCloseTo(20, 1);
    expect(bladeDeg(m, "left").elevate).toBeCloseTo(16, 1);
  });

  it("keeps the arm pointing where it was authored, on repeated samples too", () => {
    const body = "    shoulders: abduct 140\n    elbows: flex 20";
    const plain = poseAt(source(body, false), 0.7);
    const m = buildMannequin();
    const timeline = buildTimeline(source(body, true));
    for (const time of [0.2, 0.9, 0.7]) timeline.sample(time, m.bones);
    m.root.updateMatrixWorld(true);
    for (const side of SIDES) {
      expect(quat(plain, `elbow_${side}`).angleTo(quat(m, `elbow_${side}`))).toBeLessThan(1e-6);
    }
  });

  it("does not claim blades or unauthored shoulders as authored", () => {
    const { bonesUsed } = buildTimeline(source("    knees: flex 20", true));
    expect(bonesUsed).not.toContain("shoulder_left");
  });

  it("reaches the BVH, glTF, and UniMate exports", () => {
    const ir = source("    shoulders: abduct 120", true);
    const { clip } = buildAnimatedRig(ir);
    const track = clip.tracks.find((t) => t.name === "scapula_left.quaternion");
    expect(track).toBeDefined();
    const peak = Math.min(...[...track!.values].filter((_, i) => i % 4 === 3));
    expect(peak).toBeLessThan(0.995);
    expect(exportBVH(ir)).not.toBe(exportBVH(source("    shoulders: abduct 120", false)));

    const locals = buildUniMateConstraintManifest(ir).keyframes.at(-1)!.localEulerDeg;
    const m = poseAt(ir, 1 - 1e-9);
    for (const id of ["scapula_left", "scapula_right", "shoulder_left", "shoulder_right"]) {
      const [x, y, z] = locals[id]!;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG, "XYZ"));
      expect(q.angleTo(m.bones.get(id)!.quaternion), id).toBeLessThan(1e-4);
    }
  });
});

describe("prone raises", () => {
  it.each(["prone-a-raise", "prone-t-raise", "prone-y-raise"])(
    "%s lowers the blades back to where the rep started",
    (id) => {
      const source = readFileSync(
        new URL(`../../../spec/examples/${id}.posecode`, import.meta.url),
        "utf8",
      );
      const { ir, errors } = parse(source);
      expect(errors).toEqual([]);
      const { segments } = buildTimeline(ir!);
      const endOf = (name: string): Mannequin =>
        poseAt(ir!, segments.find((segment) => segment.name === name)!.end - 1e-4);
      const [set, lift, lower] = ["Set", "Lift", "Lower"].map(endOf);
      for (const side of SIDES) {
        const blade = (m: Mannequin): THREE.Quaternion => m.bones.get(`scapula_${side}`)!.quaternion;
        expect(blade(lift!).angleTo(blade(set!)) / DEG, side).toBeGreaterThan(5);
        expect(blade(lower!).angleTo(blade(set!)) / DEG, side).toBeLessThan(0.1);
      }
    },
  );
});
