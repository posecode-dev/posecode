import { describe, expect, it } from "vitest";
import { buildPlainHash, MAX_SOURCE_LENGTH, readShareHash } from "../src/index.js";

const SOURCE = 'posecode stretch "Reach ≈90°"\n  rig humanoid\n  pose start = standing\n  repeat 1';

describe("plain-text share links", () => {
  it("round-trips a document through #code=", () => {
    const hash = buildPlainHash(SOURCE);
    expect(hash.startsWith("#code=posecode%20stretch%20%22")).toBe(true);
    expect(readShareHash(hash)).toBe(SOURCE);
  });

  it("escapes characters that break Markdown links", () => {
    const hash = buildPlainHash('cue "(slow) it\'s *fine*!"');
    expect(hash).not.toMatch(/[()'*!\s"]/);
    expect(readShareHash(hash)).toBe('cue "(slow) it\'s *fine*!"');
  });

  it("accepts the minimal escaping a language model tends to write", () => {
    expect(readShareHash('#code=posecode%20stretch%20"A"%0A%20%20rig%20humanoid')).toBe(
      'posecode stretch "A"\n  rig humanoid',
    );
  });

  it("degrades to null on malformed, empty, or oversized links", () => {
    expect(readShareHash("#code=%E0%A4%A")).toBeNull();
    expect(readShareHash("#code=")).toBeNull();
    expect(readShareHash("#code=%20%0A")).toBeNull();
    expect(readShareHash(`#code=${"a".repeat(MAX_SOURCE_LENGTH + 1)}`)).toBeNull();
  });

  it("rejects documents that cannot be linked", () => {
    expect(() => buildPlainHash("")).toThrow(TypeError);
    expect(() => buildPlainHash("a".repeat(MAX_SOURCE_LENGTH + 1))).toThrow(RangeError);
  });
});
