/** Reads a TTF1 clip. The bytes are untrusted: everything is checked before use. */
import { z } from "zod";
import { JOINTS, RIGS, type JointName, type RigName } from "./body.js";

/** One 3×4 matrix per joint, row by row. */
export type Pose = ReadonlyMap<JointName, readonly number[]>;

export interface Clip {
  /** The body that the poses belong to. */
  rig: RigName;
  fps: number;
  /** Place on the path per output frame, from 0 to 1. */
  depth: readonly number[];
  /** Form → poses along the path. These are not output frames. */
  paths: ReadonlyMap<string, readonly Pose[]>;
  /** True when a flat bench stands under the body. */
  bench: boolean;
  /** True when the hands hold a barbell. */
  bar: boolean;
}

const MAGIC = "TTF1";
const HEADER_START = 8;
const MIN_BYTES = 16;
const MAX_BYTES = 32 * 1024 * 1024;
const FLOAT_BYTES = 4;
const MATRIX_FLOATS = 12;
const POSE_FLOATS = JOINTS.length * MATRIX_FLOATS;
const ROTATION_TOLERANCE = 1e-3;

const byteCount = z.number().int().nonnegative();
const headerSchema = z.object({
  rig: z.enum(RIGS),
  fps: z.number().positive().max(240),
  paths: z.record(z.string(), z.string()),
  layout: z.record(z.string(), z.tuple([byteCount, byteCount])),
  prop: z.string().optional(),
  pieces: z.array(z.tuple([z.string()]).rest(z.number())).optional(),
});
type Header = z.infer<typeof headerSchema>;

/** The only equipment that this check supports. */
const BARBELL = "bar-heavy";
const FLAT_BENCH = "gym-olympic-flat-bench";
/** Header fields of clips with other equipment. */
const EQUIPMENT = ["propJoints", "stationary", "rigid", "parts"];
const UNSUPPORTED = ["timings", "offsets", "overheadSwitch"];

function fail(message: string): never {
  throw new Error(`TTF1: ${message}`);
}

function readHeader(bytes: Uint8Array, start: number): Header {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(HEADER_START, start)));
  } catch {
    fail("the header is not valid JSON");
  }
  const result = headerSchema.safeParse(raw);
  if (!result.success) {
    fail(result.error.issues.map((issue) => `header ${issue.path.join(".")}: ${issue.message}`).join("; "));
  }
  const keys = Object.keys(raw as object);
  const equipment = keys.find((key) => EQUIPMENT.includes(key));
  if (equipment) fail(`clips with equipment are not supported ("${equipment}")`);
  const { prop, pieces = [] } = result.data;
  const other = [prop === BARBELL ? undefined : prop, ...pieces.map(([name]) => name).filter((name) => name !== FLAT_BENCH)].find(Boolean);
  if (other) fail(`the equipment "${other}" is not supported`);
  const unsupported = keys.find((key) => UNSUPPORTED.includes(key));
  if (unsupported) fail(`clips with "${unsupported}" are not supported`);
  return result.data;
}

function readFloats(bytes: Uint8Array, start: number, header: Header, name: string): number[] {
  if (!Object.hasOwn(header.layout, name)) fail(`section "${name}" is missing`);
  const [offset, size] = header.layout[name]!;
  if (start + offset + size > bytes.byteLength) fail(`section "${name}" is outside the file`);
  if (offset % FLOAT_BYTES || size % FLOAT_BYTES) fail(`section "${name}" does not hold whole floats`);
  const view = new DataView(bytes.buffer, bytes.byteOffset + start + offset, size);
  const values = Array.from({ length: size / FLOAT_BYTES }, (_, i) => view.getFloat32(i * FLOAT_BYTES, true));
  if (!values.every(Number.isFinite)) fail(`section "${name}" has a number that is not finite`);
  return values;
}

/** True for a pure turn: unit rows at right angles, not mirrored. */
function isRotation(m: readonly number[]): boolean {
  const row = (r: number): number[] => m.slice(4 * r, 4 * r + 3);
  const dot = (a: number[], b: number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const [a, b, c] = [row(0), row(1), row(2)] as const;
  const cross = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  return [dot(a, a) - 1, dot(b, b) - 1, dot(a, b), dot(cross, c) - 1, dot(c, c) - 1]
    .every((error) => Math.abs(error) < ROTATION_TOLERANCE);
}

function toPoses(values: number[], name: string): Pose[] {
  const count = values.length / POSE_FLOATS;
  if (!Number.isInteger(count) || count < 2) fail(`path "${name}" does not hold two or more whole poses`);
  return Array.from({ length: count }, (_, pose) => new Map(JOINTS.map((joint, j) => {
    const from = pose * POSE_FLOATS + j * MATRIX_FLOATS;
    const matrix = values.slice(from, from + MATRIX_FLOATS);
    if (!isRotation(matrix)) fail(`path "${name}", pose ${pose}, "${joint}" is not a rotation`);
    return [joint, matrix] as const;
  })));
}

export function readClip(bytes: Uint8Array): Clip {
  if (bytes.byteLength < MIN_BYTES) fail("the file is too short");
  if (bytes.byteLength > MAX_BYTES) fail("the file is too large");
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== MAGIC) fail("this is not a TTF1 clip");
  const start = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true);
  if (start < MIN_BYTES || start % 16 || start >= bytes.byteLength) fail("the payload offset is damaged");

  const header = readHeader(bytes, start);
  if (!Object.hasOwn(header.paths, "good")) fail('the form "good" is missing');
  const depth = readFloats(bytes, start, header, "depth");
  if (depth.length < 2 || depth.some((value) => value < 0 || value > 1)) fail("the depth must hold places from 0 to 1");
  const paths = new Map(Object.entries(header.paths).map(([form, section]) =>
    [form, toPoses(readFloats(bytes, start, header, section), section)] as const));
  const bench = (header.pieces ?? []).length > 0;
  return { rig: header.rig, fps: header.fps, depth, paths, bench, bar: header.prop !== undefined };
}
