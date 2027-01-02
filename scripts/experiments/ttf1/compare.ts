/**
 * Feasibility check: every form of one TTF1 clip on the Posecode rig.
 *
 *   npx tsx scripts/experiments/ttf1/compare.ts <clip.bin> <output folder>
 *
 * Prints a summary, and writes the documents and `results.json`. Keep the output
 * folder out of git: its files are derived from the third-party clip.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readClip } from "./clip.js";
import { heelLift, ROUTES, runForm, summarize, type Route } from "./run.js";

const cm = (metres: number): string => `${(metres * 100).toFixed(1)} cm`;

function main([clipPath, out]: string[]): void {
  if (!clipPath || !out) throw new Error("Usage: compare.ts <clip.bin> <output folder>");
  const clip = readClip(readFileSync(clipPath));
  const runs = (Object.keys(ROUTES) as Route[]).flatMap((route) => [...clip.paths.keys()].map((form) => runForm(clip, form, route)));
  mkdirSync(out, { recursive: true });
  for (const { form, route, document } of runs) writeFileSync(join(out, `${form}.${route}.posecode`), document);
  const results = runs.map(({ document: _, ...run }) => ({ ...run, summary: summarize({ document: "", ...run }) }));
  writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 1));

  const middle = Math.floor(clip.depth.length / 2);
  for (const { form, route, frames, summary } of results) {
    const bottom = frames.find(({ frame }) => frame === middle)!;
    console.log(`\n${form} / ${route}: ${frames.length} frames, ${summary.errors} errors`);
    console.log(`  heel lift at frame ${middle}: source ${cm(heelLift(bottom.source))}, conversion only ${cm(heelLift(bottom.retargetOnly))}, solved ${cm(heelLift(bottom.solved))}`);
    console.log(`  largest move per frame: source ${cm(summary.jump.source)}, solved ${cm(summary.jump.solved)}; ankle shift ${cm(summary.ankleShift)}`);
    console.log(`  floor error ${cm(summary.floorError)}, segment error ${summary.segmentErrorDeg.toFixed(2)} deg`);
    if (summary.startClamps.length > 0) console.log(`  clamped in the start pose: ${summary.startClamps.join(", ")}`);
    for (const [name, clamp] of Object.entries(summary.clamps)) {
      console.log(`  clamp ${name}: ${clamp.frames} frames, up to ${clamp.requested} -> ${clamp.limits.join(" or ")}`);
    }
  }
}

main(process.argv.slice(2));
