import { describe, expect, it } from "vitest";
import { renderPosecodeBlocks, wantsAutoBlocks } from "../src/blocks.js";

const VALID = 'posecode stretch "A"\n  rig humanoid\n  pose start = standing\n  step "Raise" 1s settle:\n    shoulders: flex 90\n  repeat 1';

interface FakeNode {
  tagName: string;
  textContent: string;
  parent: FakeNode | null;
  replacedWith: FakeNode | null;
  closest(selector: string): FakeNode | null;
  replaceWith(next: FakeNode): void;
}

function node(tagName: string, textContent: string, parent: FakeNode | null = null): FakeNode {
  return {
    tagName,
    textContent,
    parent,
    replacedWith: null,
    closest(selector) {
      return this.tagName === selector.toUpperCase() ? this : (this.parent?.closest(selector) ?? null);
    },
    replaceWith(next) {
      this.replacedWith = next;
    },
  };
}

/** Only the slice of Document that renderPosecodeBlocks touches. */
function page(matches: FakeNode[]): Document {
  return {
    querySelectorAll: () => matches,
    createElement: (tag: string) => node(tag.toUpperCase(), ""),
  } as unknown as Document;
}

describe("renderPosecodeBlocks", () => {
  it("replaces a highlighted code block with a player that holds its source", () => {
    const pre = node("PRE", VALID);
    const players = renderPosecodeBlocks(page([node("CODE", VALID, pre)]));
    expect(players).toHaveLength(1);
    expect(pre.replacedWith?.tagName).toBe("POSECODE-PLAYER");
    expect(pre.replacedWith?.textContent).toBe(VALID);
  });

  it("leaves an invalid block readable instead of replacing it", () => {
    const pre = node("PRE", "posecode nonsense");
    expect(renderPosecodeBlocks(page([node("CODE", pre.textContent, pre)]))).toHaveLength(0);
    expect(pre.replacedWith).toBeNull();
  });

  it("renders a block once when both pre and code match", () => {
    const pre = node("PRE", VALID);
    expect(renderPosecodeBlocks(page([pre, node("CODE", VALID, pre)]))).toHaveLength(1);
  });
});

describe("wantsAutoBlocks", () => {
  const script = (value: string | null) =>
    ({ getAttribute: () => value }) as unknown as HTMLScriptElement;

  it("is opt-in through data-blocks on the script tag", () => {
    expect(wantsAutoBlocks(null)).toBe(false);
    expect(wantsAutoBlocks(script(null))).toBe(false);
    expect(wantsAutoBlocks(script("false"))).toBe(false);
    expect(wantsAutoBlocks(script(""))).toBe(true);
    expect(wantsAutoBlocks(script("true"))).toBe(true);
  });
});
