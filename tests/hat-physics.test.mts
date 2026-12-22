// The hat on the home page falls, bounces lower each time and comes to rest
// where it belongs, whatever the screen's frame rate.
import { atRest, hatTransform, REST, stepHat } from "../components/landing/hat-physics.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}

function drop(fps: number) {
  const s = { ...REST, y: -420, vy: 240, lean: 15, vl: -34 };
  const hits: number[] = [];
  let t = 0, first = 0, below = 0, lean = 0, squash = 0;
  while (!atRest(s) && t < 8) {
    const hit = stepHat(s, 1 / fps);
    t += 1 / fps;
    if (hit) { hits.push(hit); first ||= t; }
    below = Math.max(below, s.y);
    if (first) lean = Math.max(lean, Math.abs(s.lean));
    squash = Math.max(squash, s.squash);
  }
  return { s, hits, t, first, below, lean, squash };
}

const at60 = drop(60);
check("it bounces, each landing softer than the last", at60.hits.length >= 3 && at60.hits.every((h, i) => i === 0 || h < at60.hits[i - 1] * 0.5), at60.hits);
check("it never sinks into the page", at60.below === 0, at60.below);
check("it comes to rest within four seconds, exactly in place", at60.t < 4 && at60.s.y === 0 && Math.abs(at60.s.lean) < 0.05, at60);
check("it rocks, but never tips over", at60.lean > 3 && at60.lean < 22, at60.lean);
check("landing squashes it, a little", at60.squash > 0.02 && at60.squash < 0.4, at60.squash);
for (const fps of [30, 120, 144]) {
  const d = drop(fps);
  check(`the same fall at ${fps} frames a second`, Math.abs(d.first - at60.first) < 0.04 && Math.abs(d.hits[0] - at60.hits[0]) < 40, [d.first, d.hits[0]]);
}
const long = { ...REST, y: -50 };
stepHat(long, 5);
check("a tab left in the background doesn't fling it", Number.isFinite(long.y) && long.y <= 0 && long.y > -60, long);
check("at rest it adds nothing to the page", hatTransform(REST) === "translateY(0.00px) rotate(0.000deg) scale(1.0000, 1.0000)", hatTransform(REST));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll hat checks passed.");
