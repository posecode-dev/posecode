import { describe, expect, it } from "vitest";
import { readClip } from "./clip.js";
import { IDENTITY, makeClip } from "./fixtures.js";

const edited = (edit: (view: DataView, bytes: Uint8Array) => void): Uint8Array => {
  const bytes = makeClip();
  edit(new DataView(bytes.buffer), bytes);
  return bytes;
};

describe("readClip", () => {
  it("reads the frame rate, the depth track and the poses per path, not per frame", () => {
    const clip = readClip(makeClip({ depth: [0, 0.25, 0.5, 0.75], paths: { good: [{}, {}, {}], heels: [{}, {}] } }));
    expect(clip.fps).toBe(30);
    expect(clip.depth).toEqual([0, 0.25, 0.5, 0.75]);
    expect(clip.paths.get("good")).toHaveLength(3);
    expect(clip.paths.get("heels")).toHaveLength(2);
    expect(clip.paths.get("good")![0]!.get("pelvis")).toEqual(IDENTITY);
  });

  it("keeps the name of the body, for both bodies", () => {
    expect(readClip(makeClip()).rig).toBe("body-palm-male");
    expect(readClip(makeClip({ header: { rig: "body-palm-female" } })).rig).toBe("body-palm-female");
  });

  it("accepts a view into a larger buffer", () => {
    const clip = makeClip();
    const padded = new Uint8Array(clip.length + 5);
    padded.set(clip, 5);
    expect(readClip(padded.subarray(5)).depth).toHaveLength(3);
  });

  it.each<[string, Uint8Array, RegExp]>([
    ["a short file", new Uint8Array(8), /too short/],
    ["another magic", edited((view) => view.setUint8(3, 0x32)), /not a TTF1/],
    ["an unaligned payload offset", edited((view) => view.setUint32(4, 24, true)), /payload offset/],
    ["a payload offset past the end", edited((view) => view.setUint32(4, 1 << 20, true)), /payload offset/],
    ["a header that is not JSON", edited((view) => view.setUint8(8, 0x7d)), /header is not valid JSON/],
    ["a truncated payload", makeClip().slice(0, -4), /"good" .*outside/],
    ["an unknown body", makeClip({ header: { rig: "body-overhead-male" } }), /rig/],
    ["a bad frame rate", makeClip({ header: { fps: 0 } }), /fps/],
    ["a negative section offset", makeClip({ header: { layout: { depth: [-4, 12], good: [0, 912] } } }), /layout/],
    ["a path without its section", makeClip({ header: { paths: { good: "missing" } } }), /"missing"/],
    ["an inherited name as a section", makeClip({ header: { paths: { good: "constructor" } } }), /"constructor"/],
    ["a clip without the good form", makeClip({ header: { paths: {} } }), /"good"/],
    ["a path with one pose", makeClip({ paths: { good: [{}] } }), /poses/],
    ["a path cut inside a pose", makeClip({ header: { layout: { depth: [0, 12], good: [12, 1000] } } }), /poses/],
    ["NaN in a pose", makeClip({ paths: { good: [{ head: [NaN, ...IDENTITY.slice(1)] }, {}] } }), /finite/],
    ["infinity in the depth", makeClip({ depth: [0, Infinity] }), /finite/],
    ["a depth past the path", makeClip({ depth: [0, 1.5] }), /depth/],
    ["a sheared matrix", makeClip({ paths: { good: [{ head: [1, 0.5, ...IDENTITY.slice(2)] }, {}] } }), /rotation/],
    ["a mirrored matrix", makeClip({ paths: { good: [{ head: [-1, ...IDENTITY.slice(1)] }, {}] } }), /rotation/],
    ["another bar", makeClip({ header: { prop: "bar" } }), /"bar" is not supported/],
    ["another bench", makeClip({ header: { pieces: [["gym-ab-bench", 0, 0, 0, 0, 0, 0, 1]] } }), /"gym-ab-bench"/],
    ["machine parts", makeClip({ header: { rigid: ["arm"] } }), /equipment/],
    ["separate timings", makeClip({ header: { timings: { heels: "x" } } }), /timings/],
  ])("rejects %s", (_name, bytes, message) => {
    expect(() => readClip(bytes)).toThrow(message);
  });
});
