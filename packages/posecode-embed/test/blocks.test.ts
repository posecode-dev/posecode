import { describe, expect, it } from "vitest";
import { renderPosecodeBlocks, wantsAutoBlocks } from "../src/blocks.js";

const VALID = 'posecode stretch "A"\n  rig humanoid\n  pose start = standing\n  step "Raise" 1s settle:\n    shoulders: flex 90\n  repeat 1';

interface FakeNode {
  tagName: string;
  textContent: string;
  parent: FakeNode | null;
  parentElement: FakeNode | null;
  attributes: Set<string>;
  style: { display: string };
  next: FakeNode | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string): void;
  after(next: FakeNode): void;
  replacedWith: FakeNode | null;
  cloneNode(): FakeNode;
  querySelectorAll(selector: string): { replaceWith(text: string): void }[];
  closest(selector: string): FakeNode | null;
  replaceWith(next: FakeNode): void;
}

function node(tagName: string, textContent: string, parent: FakeNode | null = null): FakeNode {
  return {
    tagName,
    textContent,
    parent,
    parentElement: parent,
    attributes: new Set(),
    style: { display: "" },
    next: null,
    hasAttribute(name) {
      return this.attributes.has(name);
    },
    setAttribute(name) {
      this.attributes.add(name);
    },
    after(next) {
      this.next = next;
    },
    replacedWith: null,
    cloneNode() {
      return node(this.tagName, this.textContent);
    },
    // "<br>" in the fake text stands for a br element.
    querySelectorAll() {
      return Array.from(this.textContent.matchAll(/<br>/g), () => ({
        replaceWith: (text: string) => {
          this.textContent = this.textContent.replace("<br>", text);
        },
      }));
    },
    closest(selector) {
      return this.tagName === selector.split(".")[0]!.toUpperCase() ? this : (this.parent?.closest(selector) ?? null);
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

  it("replaces the tool's wrapper, but reads only the code", () => {
    const wrapper = node("DIV", `Copy${VALID}`);
    const pre = node("PRE", VALID, wrapper);
    renderPosecodeBlocks(page([pre, node("CODE", VALID, pre)]));
    expect(wrapper.replacedWith?.textContent).toBe(VALID);
    expect(pre.replacedWith).toBeNull();
  });

  it("keeps the lines of a block that separates them with br elements", () => {
    const pre = node("PRE", VALID.replaceAll("\n", "<br>"));
    const [player] = renderPosecodeBlocks(page([pre]));
    expect(player?.textContent).toBe(VALID);
  });

  it("can hide the block instead, and adds only one player on repeated calls", () => {
    const pre = node("PRE", VALID);
    const doc = page([pre]);
    expect(renderPosecodeBlocks(doc, { keepSource: true })).toHaveLength(1);
    expect(renderPosecodeBlocks(doc, { keepSource: true })).toHaveLength(0);
    expect(pre.replacedWith).toBeNull();
    expect(pre.style.display).toBe("none");
    expect(pre.next?.tagName).toBe("POSECODE-PLAYER");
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
