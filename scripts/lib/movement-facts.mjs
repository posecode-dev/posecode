/**
 * Facts for a movement page, read from the movement's own source, so every
 * page says something specific and true about that one movement.
 */

const STEP = /^\s*step\s+"([^"]+)"\s+([\d.]+)s\s+([\w-]+):/;
const TARGET = /^\s+([a-z][a-z_]*):\s+([a-z-]+)\s+([\d.]+)\s*(?:#.*)?$/;
const CONTACT = /^\s+(ground-lock|reach|pin|grip):\s+([^#]+?)\s*(?:#.*)?$/;
const CUE = /^\s+cue\s+"([^"]+)"/;
const PEAK_COUNT = 3;

function parseBlock([header, ...body]) {
  const [, name, seconds, easing] = STEP.exec(header);
  const pick = (re) => body.map((line) => re.exec(line)).filter(Boolean);
  return {
    name,
    seconds: Number(seconds),
    easing,
    cue: pick(CUE)[0]?.[1] ?? "",
    targets: pick(TARGET).map(([, joint, action, degrees]) => ({
      joint,
      action,
      degrees: Number(degrees),
    })),
    contacts: pick(CONTACT).map(([, kind, value]) => ({ kind, value })),
  };
}

/** Split source into its steps: name, seconds, easing, cue, targets, contacts. */
export function parseSteps(source) {
  const lines = source.split("\n");
  const starts = lines.flatMap((line, i) => (STEP.test(line) ? [i] : []));
  return starts.map((start, i) => parseBlock(lines.slice(start, starts[i + 1] ?? lines.length)));
}

export function parseRepeat(source) {
  const match = /^\s*repeat\s+(\d+)/m.exec(source);
  return match ? Number(match[1]) : 1;
}

/** The largest joint targets, one per joint, biggest first. */
export function peakTargets(steps, count = PEAK_COUNT) {
  const sorted = steps
    .flatMap((step) => step.targets)
    .filter((target) => target.degrees > 0)
    .toSorted((a, b) => b.degrees - a.degrees);
  return sorted
    .filter((target, i) => sorted.findIndex((other) => other.joint === target.joint) === i)
    .slice(0, count);
}

export function jointLabel(joint) {
  const [, name, side] = /^(.*?)(?:_(left|right))?$/.exec(joint);
  return side ? `${side} ${name}` : name;
}

export function totalSeconds(steps) {
  return Number(steps.reduce((sum, step) => sum + step.seconds, 0).toFixed(2));
}

/** One or two sentences that answer "what is in this animation?". */
export function summarize(name, source) {
  const steps = parseSteps(source);
  const phases = steps.length === 1 ? "one phase" : `${steps.length} phases`;
  const peaks = peakTargets(steps).map(
    (t) => `${jointLabel(t.joint)} ${t.action} ${t.degrees}°`,
  );
  const first = `This ${name} animation has ${phases} and takes ${totalSeconds(steps)} seconds per repetition.`;
  return peaks.length ? `${first} Its largest joint targets are ${peaks.join(", ")}.` : first;
}
