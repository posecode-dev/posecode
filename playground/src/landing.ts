/**
 * Posecode landing page. Demo-forward: a live hero viewer and an examples gallery
 * whose cards deep-link into the playground via the shared permalink codec.
 * Reuses the same parser, renderer, and share encoding as the tool: no
 * bespoke logic that could drift.
 */

import { parse } from "posecode-parser";
import { carryAttributionThroughLinks, UsageSession } from "./analytics.js";
import { initializeAnalytics } from "./vercel-analytics.js";
import { PRESETS } from "./presets.js";
import llmPrompt from "../../spec/llm-authoring.md?raw";

const usageSession = new UsageSession();
carryAttributionThroughLinks();

// Preserve permalinks shared before the tool moved from `/` to `/play`.
if (/^#(doc|code)=/.test(location.hash)) {
  location.replace(`/play${location.hash}`);
} else {
  // The redirect target records the visit; do not double-count the legacy URL.
  initializeAnalytics();
}

const prefersReducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

// --- Hero: a live 3D figure ------------------------------------------------
// Three.js is heavy, so load the viewer *after* first paint (dynamic import →
// its own chunk) and let the studio card's frame render instantly. Honors
// reduced-motion by neither auto-rotating nor auto-playing.
function initHero(): void {
  const heroCanvas = document.getElementById("hero-canvas") as HTMLCanvasElement | null;
  if (!heroCanvas) return;
  void import("posecode-render").then(({ createViewer }) => {
    const viewer = createViewer(heroCanvas, {
      autoRotate: !prefersReducedMotion,
      // Realistic skinned figure without flashing the procedural fallback.
      characterUrl: "/models/xbot.glb",
      showProceduralWhileLoading: false,
    });
    const phaseEl = document.getElementById("hero-phase");
    const cueEl = document.getElementById("hero-cue");
    const ribbonItems = Array.from(
      document.querySelectorAll<HTMLElement>(".studio-ribbon span"),
    );
    const sourcePhaseLines = Array.from(
      document.querySelectorAll<HTMLElement>(".phase-source-line"),
    );
    viewer.onPhase(({ phaseIndex, phaseName, cue }) => {
      if (phaseEl) phaseEl.textContent = phaseName === "reset" ? "" : phaseName;
      if (cueEl) cueEl.textContent = phaseName === "reset" ? "" : cue ?? "";
      ribbonItems.forEach((item, index) =>
        item.classList.toggle("active", index === phaseIndex),
      );
      sourcePhaseLines.forEach((line) =>
        line.classList.toggle("active", phaseIndex === 0),
      );
    });
    // The launch hero is procedural. The visible chip is a contact-phase
    // excerpt from the preset source driving the XBot, with no hidden mocap.
    const heroPreset = PRESETS.find((p) => p.id === "superhero-landing") ?? PRESETS[0]!;
    const { ir } = parse(heroPreset.source);
    if (ir) {
      viewer.load(ir);
      viewer.setLoop(true);
      if (!prefersReducedMotion) viewer.play();
    }
  });
}

if ("requestIdleCallback" in window) {
  requestIdleCallback(initHero, { timeout: 1200 });
} else {
  // `window` narrows to `never` here (lib.dom always declares
  // requestIdleCallback), so call the global directly.
  setTimeout(initHero, 200);
}

// --- Examples gallery: a curated taste, not the full library ----------------
// The full library already has a proper filterable/grouped gallery in the
// playground itself (domain, body part, equipment, difficulty). Dumping all
// library into the landing page turned this section into a long doom-scroll
// on mobile, so show a handful of visually distinct highlights spanning
// different domains, then hand off to the real gallery.
// Launch surfaces feature examples that have cleared the experimental
// gate. Experimental movements remain available in the full library.
const HIGHLIGHT_IDS = ["squat", "deadlift", "front-kick", "sit-to-stand", "demi-plie"];
const READY_PRESETS = PRESETS.filter((p) => p.status === "ready");
const EXPERIMENTAL_PRESETS = PRESETS.filter((p) => p.status === "experimental");

const catalogMeta = document.getElementById("catalog-meta");
if (catalogMeta) {
  catalogMeta.textContent =
    `${READY_PRESETS.length} launch-ready moves · ${EXPERIMENTAL_PRESETS.length} experimental previews · ` +
    "validated text · open source · runs on-device";
}

const grid = document.getElementById("examples-grid");
if (grid) {
  const byId = new Map(PRESETS.map((p) => [p.id, p]));
  for (const id of HIGHLIGHT_IDS) {
    const preset = byId.get(id);
    if (!preset) continue;
    const card = document.createElement("a");
    card.className = "example-card";
    card.href = `/play/${preset.id}`;
    card.innerHTML = `
      <span class="example-kind">${preset.domain}</span>
      <span class="example-name">${preset.label}</span>
      <span class="example-go">Open in playground →</span>`;
    grid.append(card);
  }

  const remaining = READY_PRESETS.length - HIGHLIGHT_IDS.length;
  const more = document.createElement("a");
  more.className = "example-card example-more";
  more.href = "/play";
  more.innerHTML = `
    <span class="example-kind">Full library</span>
    <span class="example-name">+${remaining} more launch-ready movements</span>
    <span class="example-go">Browse ready work or opt into ${EXPERIMENTAL_PRESETS.length} previews →</span>`;
  grid.append(more);
}

// --- Copy the LLM authoring prompt ------------------------------------------
async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      // Clipboard permissions can remain pending in embedded browsers. Keep
      // the button responsive and fall back to the classic selection path.
      await Promise.race([
        navigator.clipboard.writeText(text),
        new Promise<never>((_, reject) =>
          window.setTimeout(() => reject(new Error("clipboard timeout")), 800),
        ),
      ]);
      return;
    } catch {
      // Continue to the local fallback below.
    }
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  if (!copied) throw new Error("clipboard unavailable");
}

for (const copyBtn of document.querySelectorAll<HTMLButtonElement>("[data-copy-prompt]")) {
  const lbl = copyBtn.querySelector<HTMLElement>(".lbl") ?? copyBtn;
  copyBtn.addEventListener("click", async () => {
    const prev = lbl.textContent;
    copyBtn.disabled = true;
    lbl.textContent = "Copying…";
    try {
      await writeClipboard(llmPrompt);
      usageSession.trackPromptCopied("landing");
      lbl.textContent = "Copied ✓";
    } catch {
      lbl.textContent = "Copy failed";
    }
    window.setTimeout(() => {
      lbl.textContent = prev;
      copyBtn.disabled = false;
    }, 1500);
  });
}

// --- Scroll-triggered reveals ----------------------------------------------
const io = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      if (e.isIntersecting) {
        e.target.classList.add("in");
        io.unobserve(e.target);
      }
    }
  },
  { threshold: 0.12, rootMargin: "0px 0px -8% 0px" },
);
for (const el of document.querySelectorAll(".reveal")) io.observe(el);
