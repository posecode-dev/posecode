import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { probeMovement } from "../src/index.js";

const examplesDir = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../spec/examples",
);
const load = (name: string): string =>
  readFileSync(resolve(examplesDir, `${name}.posecode`), "utf8");

/** Shins 45° forward: past the 35° that a loaded ankle allows, so the heels must lift. */
const OVER_LEANED = `posecode exercise "Over-leaned squat"
  rig humanoid
  pose start = standing
  step "Descend" 1s settle:
    hips: flex 70
    knees: flex 115
    pelvis: hinge 35
    ground-lock: feet
  repeat 1
`;

describe("ground-contact invariants and ROM conflict reporting", () => {
  it("flags an explicit grounding-rom-conflict when the shins lean past the loaded ankle limit", () => {
    const leaned = probeMovement(OVER_LEANED);

    // The heel must lift (> 20mm) and MUST NOT fail silently.
    expect(leaned.diagnostics.feet.left.maxHeelHeightMeters).toBeGreaterThan(0.02);
    expect(leaned.diagnostics.feet.right.maxHeelHeightMeters).toBeGreaterThan(0.02);

    // Explicit diagnostic generated
    const romConflict = leaned.diagnostics.warnings.find(
      (w) => w.kind === "grounding-rom-conflict" && w.phaseName === "Descend",
    );
    expect(romConflict).toBeDefined();
    expect(romConflict?.detail).toMatch(/dorsiflexion limit/);
  });

  it("verifies that general movements (deadlift, squat, demi-plié) pass plantigrade invariants", () => {
    for (const name of ["deadlift", "squat", "demi-plie"]) {
      const probe = probeMovement(load(name));

      // Invariant 1: Heel height stays strictly within 5mm floor tolerance
      expect(probe.diagnostics.feet.left.maxHeelHeightMeters).toBeLessThan(0.005);
      expect(probe.diagnostics.feet.right.maxHeelHeightMeters).toBeLessThan(0.005);

      // Invariant 2: Toe height stays strictly within 5mm floor tolerance
      expect(probe.diagnostics.feet.left.maxToeHeightMeters).toBeLessThan(0.005);
      expect(probe.diagnostics.feet.right.maxToeHeightMeters).toBeLessThan(0.005);

      // Invariant 3: Sole tilt angle stays strictly within 12 degrees
      expect(probe.diagnostics.feet.left.maxSoleAngleDeg).toBeLessThan(12);
      expect(probe.diagnostics.feet.right.maxSoleAngleDeg).toBeLessThan(12);

      // Invariant 4: No grounding-rom-conflicts in standard movements
      const conflicts = probe.diagnostics.warnings.filter(
        (w) => w.kind === "grounding-rom-conflict",
      );
      expect(conflicts).toHaveLength(0);
    }
  });

  it("distinguishes plantigrade contact from intentional ball-of-foot contact", () => {
    for (const name of ["releve", "eleve"]) {
      const probe = probeMovement(load(name));
      // Relevé and Elevé explicitly plantarflex onto the balls of the feet
      // Toe stays grounded
      expect(probe.diagnostics.feet.left.maxToeHeightMeters).toBeLessThan(0.01);
      expect(probe.diagnostics.feet.right.maxToeHeightMeters).toBeLessThan(0.01);
    }
  });
});
