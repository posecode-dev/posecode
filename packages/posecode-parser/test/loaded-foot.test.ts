import { describe, expect, it } from "vitest";
import { clampAngle, eulerRomFor, footContact, parse, romFor } from "../src/index.js";

const doc = (...steps: string[][]): string => [
  'posecode exercise "Loaded foot"',
  "  rig humanoid",
  "  pose start = standing",
  ...steps.flatMap((lines, i) => [`  step "S${i + 1}" 1s linear:`, ...lines.map((line) => `    ${line}`)]),
  "  repeat 1",
].join("\n");
const ankle = (source: string, phase: number, side = "left"): number | undefined =>
  parse(source).ir!.phases[phase]!.targets.find((t) => t.boneId === `ankle_${side}`)?.euler.x;

describe("loaded ankle limit", () => {
  it("keeps the free limit as the default", () => {
    expect(romFor("ankle_left", "dorsiflex")).toEqual({ min: 0, max: 15 });
    expect(eulerRomFor("ankle_left")!.x).toEqual({ min: -15, max: 50 });
  });

  it("is wider for dorsiflexion only", () => {
    expect(romFor("ankle_left", "dorsiflex", true)).toEqual({ min: 0, max: 35 });
    expect(romFor("ankle_left", "plantarflex", true)).toEqual({ min: 0, max: 50 });
    expect(clampAngle("ankle_left", "dorsiflex", 40, true)).toBe(35);
    expect(eulerRomFor("ankle_left", true)!.x).toEqual({ min: -35, max: 50 });
    expect(eulerRomFor("knee_left", true)).toEqual(eulerRomFor("knee_left"));
  });

  it("applies to a foot under ground-lock, and reports the limit it used", () => {
    const loaded = doc(["ankles: dorsiflex 30", "ground-lock: feet"]);
    expect(parse(loaded).warnings).toEqual([]);
    expect(ankle(loaded, 0)).toBe(-30);
    const { warnings } = parse(doc(["ankles: dorsiflex 40", "ground-lock: toes"]));
    expect(warnings[0]).toMatchObject({ requested: 40, clamped: 35, limit: { min: 0, max: 35 } });
  });

  it("does not apply to the free foot of a one-leg stance, or without a contact", () => {
    const oneLeg = doc(["ankles: dorsiflex 30", "ground-lock: foot_left"]);
    expect(ankle(oneLeg, 0, "left")).toBe(-30);
    expect(ankle(oneLeg, 0, "right")).toBe(-15);
    expect(ankle(doc(["ankles: dorsiflex 30"]), 0)).toBe(-15);
  });

  it("returns a carried ankle to the free limit when the foot leaves the floor", () => {
    const source = doc(["ankles: dorsiflex 30", "ground-lock: feet"], ["knee_left: flex 40", "ground-lock: foot_right"]);
    expect(ankle(source, 1, "left")).toBe(-15);
    expect(ankle(source, 1, "right")).toBeUndefined();
    expect(parse(source).warnings).toEqual([
      expect.objectContaining({ phase: "S2", joint: "ankle_left", action: "dorsiflex", requested: 30, clamped: 15 }),
    ]);
  });
});

describe("toe contact", () => {
  it.each(["toes", "toe_left", "toe_right"])("accepts ground-lock: %s", (name) => {
    expect(parse(doc([`ground-lock: ${name}`])).ir!.phases[0]!.groundLock).toEqual([name]);
  });

  it("accepts the readable form and a flat foot beside it", () => {
    expect(parse(doc(["ground-lock: left toe, right foot"])).ir!.phases[0]!.groundLock).toEqual(["toe_left", "foot_right"]);
  });

  it.each(["feet, toes", "feet, toe_left", "foot_right, toes", "toe_left, foot_left"])("rejects %s: one foot, two contacts", (contacts) => {
    expect(parse(doc([`ground-lock: ${contacts}`])).errors[0]!.message).toMatch(/both the whole foot and the toes/);
  });

  it("names the contact of each foot", () => {
    expect(footContact(["feet"], "left")).toBe("sole");
    expect(footContact(["toe_left", "foot_right"], "left")).toBe("toes");
    expect(footContact(["toe_left", "foot_right"], "right")).toBe("sole");
    expect(footContact(["hands"], "left")).toBeNull();
  });
});
