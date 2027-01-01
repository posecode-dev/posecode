#!/usr/bin/env node
/**
 * Captures one 1200x630 key-pose image per launch-ready movement into
 * playground/public/posters/. The movement pages use them as their picture and
 * social card. Run it by hand when a movement or the figure changes, then
 * commit the output and run generate-content-pages.mjs.
 *
 * Usage:
 *   node scripts/capture-move-posters.mjs                # all movements
 *   node scripts/capture-move-posters.mjs squat deadlift # only these
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bootPlayground, gotoDoc } from "./lib/gif-capture.mjs";
import { parseSteps } from "./lib/movement-facts.mjs";
import { loadPlaygroundPresets } from "../playground/scripts/load-presets.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = resolve(repoRoot, "playground/public/posters");
const SIZE = { width: 1200, height: 630 };
const WORKERS = 4;
const JPEG_QUALITY = 0.82;
/** A figure on the overhead bar fills the top of the view: keep that part. */
const HANGS_FROM_BAR = /^\s*prop\s+bar\b/m;

/** End time of the phase with the most total joint movement: the key pose. */
function keyPoseTime(source) {
  const steps = parseSteps(source);
  const effort = steps.map((s) => s.targets.reduce((sum, t) => sum + t.degrees, 0));
  const key = effort.indexOf(Math.max(...effort));
  const end = steps.slice(0, key + 1).reduce((sum, s) => sum + s.seconds, 0);
  return Math.max(0, end - 0.02); // stay inside the phase, before the next one starts
}

async function capture(page, origin, preset) {
  await gotoDoc(page, origin, preset.id);
  const base64 = await page.evaluate(
    async ({ time, width, height, quality, cropFromTop }) => {
      const viewer = window.__posecodeViewer;
      viewer.pause();
      viewer.seek(time);
      viewer.captureFrame();
      const src = document.getElementById("canvas");
      const scale = Math.max(width / src.width, height / src.height);
      const [sw, sh] = [width / scale, height / scale];
      const out = new OffscreenCanvas(width, height);
      out
        .getContext("2d")
        .drawImage(src, (src.width - sw) / 2, cropFromTop ? 0 : (src.height - sh) / 2, sw, sh, 0, 0, width, height);
      const blob = await out.convertToBlob({ type: "image/jpeg", quality });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
    },
    {
      time: keyPoseTime(preset.source),
      ...SIZE,
      quality: JPEG_QUALITY,
      cropFromTop: HANGS_FROM_BAR.test(preset.source),
    },
  );
  await writeFile(resolve(outDir, `${preset.id}.jpg`), Buffer.from(base64, "base64"));
}

const only = process.argv.slice(2);
const presets = (await loadPlaygroundPresets(resolve(repoRoot, "playground"))).filter(
  (p) => p.status === "ready" && (only.length === 0 || only.includes(p.id)),
);
if (presets.length === 0) throw new Error(`no such movement: ${only.join(", ")}`);

await mkdir(outDir, { recursive: true });
const { page, origin, close } = await bootPlayground({ repoRoot, viewport: { width: 1920, height: 1000 } });
try {
  const extra = await Promise.all(
    Array.from({ length: Math.min(WORKERS, presets.length) - 1 }, () => page.context().browser().newPage({ viewport: { width: 1920, height: 1000 } })),
  );
  const pages = [page, ...extra];
  await Promise.all(
    pages.map(async (worker, i) => {
      for (const preset of presets.filter((_, n) => n % pages.length === i)) {
        await capture(worker, origin, preset);
      }
    }),
  );
  console.log(`wrote ${presets.length} posters to playground/public/posters`);
} finally {
  await close();
}
