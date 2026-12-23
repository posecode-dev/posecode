/**
 * Provider-neutral product usage analytics.
 *
 * Event payloads intentionally contain only low-cardinality product metadata.
 * Never add Posecode source, share tokens, prompts, or URLs here.
 */

export const USAGE_EVENT_NAMES = {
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
} as const;

export type PresetOpenSource =
  | "library"
  | "direct_url"
  | "shared_link"
  | "landing_cta";
export type DocumentKind = "preset" | "shared" | "custom";
export type RenderTrigger =
  | "initial"
  | "preset_open"
  | "shared_link"
  | "editor_change";
export type ShareKind = "preset" | "encoded";
export type PromptLocation = "landing" | "playground";
export type InstallCommand = "embed" | "packages" | "mcp";
export type GuidedEditSurface = "desktop" | "mobile";
export type GuidedEditStage = "edit" | "success";
export type AttributionSource = string;
export type ExportFormat = "bvh" | "glb";

const ATTRIBUTION_PARAM = "utm_source";
const ATTRIBUTED_PATHS = /^\/(?:$|play(?:\/|$)|for-products$)/;

/** Read a bounded source tag from the page address. Nothing is stored. */
export function resolveAttributionSource(
  url = typeof window === "undefined" ? "" : window.location.href,
): AttributionSource {
  try {
    const source = new URL(url).searchParams.get(ATTRIBUTION_PARAM)?.trim();
    return source && /^[a-z0-9_-]{1,40}$/i.test(source) ? source : "unknown";
  } catch {
    return "unknown";
  }
}

/** Add the page's source tag to a link that leads to another measured page. */
export function withAttribution(href: string, pageUrl: string): string {
  const source = resolveAttributionSource(pageUrl);
  if (source === "unknown") return href;
  try {
    const link = new URL(href, pageUrl);
    if (link.origin !== new URL(pageUrl).origin || !ATTRIBUTED_PATHS.test(link.pathname)) {
      return href;
    }
    link.searchParams.set(ATTRIBUTION_PARAM, source);
    return link.href;
  } catch {
    return href;
  }
}

/**
 * Keep the source tag across pages by passing it in the link, so the browser
 * does not have to store it. `pointerdown` also covers opening in a new tab.
 */
export function carryAttributionThroughLinks(): void {
  const carry = (event: Event) => {
    const link = event.target instanceof Element ? event.target.closest("a") : null;
    if (!link?.href) return;
    const next = withAttribution(link.href, window.location.href);
    if (next !== link.href) link.href = next;
  };
  document.addEventListener("pointerdown", carry, true);
  document.addEventListener("click", carry, true);
}

export interface UsageEventMap {
  preset_opened: { source: PresetOpenSource; preset_id: string };
  editor_changed: { document_kind: DocumentKind; source_tag: AttributionSource };
  render_succeeded: {
    trigger: RenderTrigger;
    document_kind: DocumentKind;
    source_tag: AttributionSource;
  };
  export_completed: {
    format: ExportFormat;
    document_kind: DocumentKind;
    source_tag: AttributionSource;
  };
  prompt_copied: { location: PromptLocation };
  movement_attempted: Record<string, never>;
  share_created: { share_kind: ShareKind };
  guided_edit_shown: { experiment: "superhero_first_edit_v1" };
  guided_edit_started: {
    experiment: "superhero_first_edit_v1";
    surface: GuidedEditSurface;
  };
  guided_edit_completed: { experiment: "superhero_first_edit_v1" };
  guided_edit_dismissed: {
    experiment: "superhero_first_edit_v1";
    stage: GuidedEditStage;
  };
  embed_docs_clicked: { location: "for_products"; source_tag: AttributionSource };
  integration_contact_clicked: {
    location: "for_products";
    source_tag: AttributionSource;
  };
  install_command_copied: {
    command: InstallCommand;
    location: "for_products";
  };
}

export type UsageEventName = keyof UsageEventMap;
export type UsageEventSink = <Name extends UsageEventName>(
  name: Name,
  properties: UsageEventMap[Name],
) => void;

let sink: UsageEventSink | null = null;

export function configureUsageAnalytics(nextSink: UsageEventSink | null): void {
  sink = nextSink;
}

export function trackUsageEvent<Name extends UsageEventName>(
  name: Name,
  properties: UsageEventMap[Name],
): void {
  try {
    sink?.(name, properties);
  } catch {
    // Analytics must never interrupt the product interaction being measured.
  }
}

/**
 * Per-page-session noise control. Internal revision keys are never sent to the
 * provider; they only prevent duplicate render events during lazy boot/reparse.
 */
export class UsageSession {
  private firstEditTracked = false;
  private renderedRevisions = new Set<number>();
  private readonly sourceTag = resolveAttributionSource();
  private funnelEvents = new Set<
    "prompt_copied" | "movement_attempted" | "share_created"
  >();
  private exportedFormats = new Set<ExportFormat>();

  private trackFunnelEventOnce<Name extends
    | "prompt_copied"
    | "movement_attempted"
    | "share_created">(
    name: Name,
    properties: UsageEventMap[Name],
  ): void {
    if (this.funnelEvents.has(name)) return;
    this.funnelEvents.add(name);
    trackUsageEvent(name, properties);
  }

  trackPromptCopied(location: PromptLocation): void {
    this.trackFunnelEventOnce(USAGE_EVENT_NAMES.promptCopied, { location });
  }

  trackFirstValidCustomMovement(): void {
    this.trackFunnelEventOnce(USAGE_EVENT_NAMES.movementAttempted, {});
  }

  trackSuccessfulShare(shareKind: ShareKind): void {
    this.trackFunnelEventOnce(USAGE_EVENT_NAMES.shareCreated, {
      share_kind: shareKind,
    });
  }

  trackFirstEdit(documentKind: DocumentKind): void {
    if (this.firstEditTracked) return;
    this.firstEditTracked = true;
    trackUsageEvent(USAGE_EVENT_NAMES.editorChanged, {
      document_kind: documentKind,
      source_tag: this.sourceTag,
    });
  }

  trackSuccessfulRender(
    revision: number,
    trigger: RenderTrigger,
    documentKind: DocumentKind,
  ): void {
    if (this.renderedRevisions.has(revision)) return;
    this.renderedRevisions.add(revision);
    trackUsageEvent(USAGE_EVENT_NAMES.renderSucceeded, {
      trigger,
      document_kind: documentKind,
      source_tag: this.sourceTag,
    });
  }

  trackSuccessfulExport(format: ExportFormat, documentKind: DocumentKind): void {
    if (this.exportedFormats.has(format)) return;
    this.exportedFormats.add(format);
    trackUsageEvent(USAGE_EVENT_NAMES.exportCompleted, {
      format,
      document_kind: documentKind,
      source_tag: this.sourceTag,
    });
  }
}

export function currentAttributionSource(): AttributionSource {
  return resolveAttributionSource();
}
