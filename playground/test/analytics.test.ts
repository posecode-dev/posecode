import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureUsageAnalytics,
  currentAttributionSource,
  trackUsageEvent,
  resolveAttributionSource,
  UsageSession,
  USAGE_EVENT_NAMES,
  type UsageEventSink,
  withAttribution,
} from "../src/analytics.js";

describe("product usage analytics", () => {
  const sink = vi.fn<UsageEventSink>();

  beforeEach(() => {
    sink.mockClear();
    configureUsageAnalytics(sink);
  });

  it("keeps stable event names in one typed dictionary", () => {
    expect(USAGE_EVENT_NAMES).toEqual({
      presetOpened: "preset_opened",
      editorChanged: "editor_changed",
      renderSucceeded: "render_succeeded",
      exportCompleted: "export_completed",
      promptCopied: "prompt_copied",
      movementAttempted: "movement_attempted",
      shareCreated: "share_created",
      guidedEditShown: "guided_edit_shown",
      guidedEditStarted: "guided_edit_started",
      guidedEditCompleted: "guided_edit_completed",
      guidedEditDismissed: "guided_edit_dismissed",
      embedDocsClicked: "embed_docs_clicked",
      integrationContactClicked: "integration_contact_clicked",
      installCommandCopied: "install_command_copied",
    });
  });

  it("deduplicates the first meaningful user edit per page session", () => {
    const session = new UsageSession();
    session.trackFirstEdit("preset");
    session.trackFirstEdit("custom");

    expect(sink).toHaveBeenCalledOnce();
    expect(sink).toHaveBeenCalledWith("editor_changed", {
      document_kind: "preset",
      source_tag: "unknown",
    });
  });

  it("deduplicates successful renders by internal revision", () => {
    const session = new UsageSession();
    session.trackSuccessfulRender(4, "editor_change", "custom");
    session.trackSuccessfulRender(4, "editor_change", "custom");
    session.trackSuccessfulRender(5, "preset_open", "preset");

    expect(sink).toHaveBeenCalledTimes(2);
  });

  it("deduplicates each confirmed funnel outcome per page session", () => {
    const session = new UsageSession();

    session.trackPromptCopied("landing");
    session.trackPromptCopied("playground");
    session.trackFirstValidCustomMovement();
    session.trackFirstValidCustomMovement();
    session.trackSuccessfulShare("encoded");
    session.trackSuccessfulShare("preset");

    expect(sink.mock.calls).toEqual([
      ["prompt_copied", { location: "landing" }],
      ["movement_attempted", {}],
      ["share_created", { share_kind: "encoded" }],
    ]);
  });

  it("tracks successful exports with attribution", () => {
    const session = new UsageSession();
    session.trackSuccessfulExport("glb", "custom");
    session.trackSuccessfulExport("glb", "custom");
    session.trackSuccessfulExport("bvh", "custom");

    expect(sink).toHaveBeenCalledTimes(2);
    expect(sink.mock.calls).toEqual([
      ["export_completed", {
        format: "glb",
        document_kind: "custom",
        source_tag: "unknown",
      }],
      ["export_completed", {
        format: "bvh",
        document_kind: "custom",
        source_tag: "unknown",
      }],
    ]);
  });

  it("does not let a blocked provider break product behavior", () => {
    configureUsageAnalytics((() => {
      throw new Error("blocked");
    }) as UsageEventSink);

    expect(() =>
      trackUsageEvent("share_created", { share_kind: "encoded" }),
    ).not.toThrow();
  });

  it("keeps direct attribution available for integration intent events", () => {
    expect(currentAttributionSource()).toBe("unknown");
  });

  it("accepts only a bounded source tag", () => {
    const page = "https://www.posecode.org/?utm_source=";
    expect(resolveAttributionSource(`${page}reddit_threejs`)).toBe("reddit_threejs");
    expect(resolveAttributionSource(`${page}a%40b.com`)).toBe("unknown");
    expect(resolveAttributionSource(page + "a".repeat(41))).toBe("unknown");
    expect(resolveAttributionSource("")).toBe("unknown");
  });

  it("passes the source tag only to measured pages on the same site", () => {
    const site = "https://www.posecode.org";
    const page = `${site}/?utm_source=reddit`;
    expect(withAttribution("/play/squat", page)).toBe(`${site}/play/squat?utm_source=reddit`);
    expect(withAttribution("/for-products#integrate", page)).toBe(`${site}/for-products?utm_source=reddit#integrate`);
    expect(withAttribution("/spec.html", page)).toBe("/spec.html");
    expect(withAttribution("https://github.com/play", page)).toBe("https://github.com/play");
    expect(withAttribution("mailto:hello@posecode.org", page)).toBe("mailto:hello@posecode.org");
    expect(withAttribution("/play", `${site}/`)).toBe("/play");
  });

  it("never stores the source tag in the browser", () => {
    const source = readFileSync(new URL("../src/analytics.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/localStorage|sessionStorage|document\.cookie/);
  });
});
