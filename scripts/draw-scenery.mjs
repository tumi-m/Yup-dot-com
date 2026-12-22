/**
 * Draws the site's cut-paper landscape and writes it to
 * components/scene/shapes.ts, so the server and every browser show exactly
 * the same outlines. Run after changing it: node scripts/draw-scenery.mjs
 *
 * Units are CSS pixels at full size, on a strip 2880 wide whose middle sits
 * at the middle of the window. Everything on one hill is cut from one sheet:
 * its ridge and its trees are a single outline.
 *
 * Each sheet's soft shadow is baked here too, as a small blurred picture:
 * blurring it in the browser would be done again on every frame that moves.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp"; // comes with next

const W = 2880;
export const H = 420;

let seed = 1;
const seedWith = (n) => (seed = n);
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const between = (a, b) => a + rand() * (b - a);
const n1 = (v) => String(Math.round(v * 10) / 10);
const pt = (x, y) => `${n1(x)} ${n1(y)}`;

/** Smooth, uneven ridge: a few octaves of value noise, never a sine wave. */
function ridge(s, base, tall, wide) {
  seedWith(s);
  const octave = (step) => {
    const v = Array.from({ length: Math.ceil(W / step) + 4 }, () => rand() * 2 - 1);
    return (x) => {
      const i = Math.floor(x / step) + 1;
      const f = x / step - Math.floor(x / step);
      const e = f * f * (3 - 2 * f);
      return v[i] * (1 - e) + v[i + 1] * e;
    };
  };
  const a = octave(wide), b = octave(wide * 0.43), c = octave(wide * 0.17);
  return (x) => base + tall * (a(x) * 0.68 + b(x) * 0.26 + c(x) * 0.06);
}

/** The ridge as a smooth outline (Catmull-Rom through points 40 apart). */
function ground(top) {
  const p = [];
  for (let x = -40; x <= W + 40; x += 40) p.push([x, top(Math.min(W, Math.max(0, x)))]);
  let d = `M${pt(...p[0])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [p[Math.max(0, i - 1)], p[i], p[i + 1], p[Math.min(p.length - 1, i + 2)]];
    d += `C${pt(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6)} ${pt(c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6)} ${pt(...c)}`;
  }
  return `${d}V${H + 20}H-40Z`;
}

/*
 * Trees and buildings are lists of pieces, back to front. A piece is one bit
 * of card with its own cut edge, so where two overlap you see which is on top.
 */
const poly = (p) => `M${p.map((q) => pt(...q)).join("L")}Z`;

/** A pine cut from one bit of card: straight strokes, drooping tiers, never the same on both sides. */
function pine(x, y, h, thin = 1) {
  const tiers = Math.max(3, Math.min(7, Math.round(h / 17 + between(-0.6, 1))));
  const half = h * between(0.18, 0.25) * thin;
  const lean = h * between(-0.05, 0.05);
  const side = (dir) => {
    const out = [];
    for (let i = 1; i <= tiers; i++) {
      const t = i / tiers;
      const w = half * Math.pow(t, between(0.75, 0.95)) * between(0.78, 1.16);
      const yy = y - h + h * 1.02 * t + h * between(-0.022, 0.03);
      out.push([x + lean * (1 - t) + dir * w, yy]);
      if (i < tiers) out.push([x + lean * (1 - t) + dir * w * between(0.36, 0.64), yy - h * between(0.004, 0.034)]);
    }
    return out;
  };
  return [poly([[x + lean, y - h], ...side(1), [x + half * 0.5, y + 24], [x - half * 0.5, y + 24], ...side(-1).reverse()])];
}
const larch = (x, y, h) => pine(x, y, h * 1.06, 0.62);

/** A fir built up from three or four skirts, the lowest at the back, on a stub of trunk. */
function fir(x, y, h) {
  const n = h > 62 ? 4 : 3, lean = h * between(-0.03, 0.03), out = [];
  const stem = h * 0.045;
  out.push(poly([[x - stem, y - h * 0.3], [x + stem, y - h * 0.3], [x + stem * 1.2, y + 24], [x - stem * 1.2, y + 24]]));
  for (let i = n; i >= 1; i--) {
    const top = y - h + (h * 0.86 * (i - 1)) / n * 0.92, foot = y - h * 0.1 - (h * 0.86 * (n - i)) / n, w = h * (0.1 + 0.155 * (i / n)) * between(0.92, 1.08);
    const cx = x + lean * (1 - i / n), k = 4 + i;
    const hem = Array.from({ length: k + 1 }, (_, q) => {
      const t = q / k;
      return [cx + w - 2 * w * t, foot + (q % 2 ? -h * 0.022 : h * between(0, 0.018)) + Math.sin(Math.PI * t) * h * 0.035];
    });
    out.push(poly([[cx + between(-0.4, 0.4), top - (i === 1 ? 0 : h * 0.03)], ...hem]));
  }
  return out;
}

/** An uneven, many-sided leaf mass, cut in short straight strokes. */
function mass(cx, cy, rx, ry, n = 15) {
  const turn = between(0, 6.28);
  return poly(Array.from({ length: n }, (_, i) => {
    const a = turn + ((i + between(-0.2, 0.2)) / n) * 2 * Math.PI, k = between(0.86, 1.1);
    return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
  }));
}
/** A forked trunk with two or three leaf masses on it, the front one lower and to one side. */
function broad(x, y, h, wide) {
  const w = Math.max(1.5, h * 0.028), dir = rand() < 0.5 ? -1 : 1, r = h * wide;
  const trunk = poly([[x - w * 1.7, y + 24], [x - w, y - h * 0.2], [x - h * 0.13, y - h * 0.5], [x - h * 0.1, y - h * 0.52], [x, y - h * 0.3], [x + h * 0.12, y - h * 0.54], [x + h * 0.15, y - h * 0.52], [x + w, y - h * 0.2], [x + w * 1.7, y + 24]]);
  return [
    mass(x + dir * r * 0.26, y - h * 0.68, r * 0.92, h * 0.3, 17),
    trunk,
    mass(x - dir * r * 0.42, y - h * 0.52, r * 0.6, h * 0.17, 12),
    ...(h > 56 ? [mass(x + dir * r * 0.5, y - h * 0.6, r * 0.44, h * 0.13, 10)] : []),
  ];
}
const oak = (x, y, h) => broad(x, y, h * 0.96, 0.4);
const ash = (x, y, h) => broad(x, y, h * 1.05, 0.28);
/** A poplar: one narrow flame of leaf with a slip of a second before it. */
const poplar = (x, y, h) => {
  const t = h * 1.18, w = t * 0.115, st = Math.max(1.4, h * 0.026);
  return [
    poly([[x - st, y - t * 0.3], [x + st, y - t * 0.3], [x + st * 1.4, y + 24], [x - st * 1.4, y + 24]]),
    poly([[x + between(-1, 1), y - t], [x + w * 0.6, y - t * 0.82], [x + w * between(0.95, 1.15), y - t * 0.52], [x + w * 0.8, y - t * 0.27], [x + w * 0.2, y - t * 0.15], [x - w * 0.55, y - t * 0.19], [x - w * between(0.95, 1.15), y - t * 0.44], [x - w * 0.75, y - t * 0.74]]),
    poly([[x + w * 0.3, y - t * 0.66], [x + w * 0.72, y - t * 0.45], [x + w * 0.42, y - t * 0.22], [x - w * 0.12, y - t * 0.24], [x - w * 0.08, y - t * 0.5]]),
  ];
};
/** Half the width each kind needs to itself, as a share of its height. */
const KINDS = { p: [pine, 0.17], l: [larch, 0.12], f: [fir, 0.2], o: [oak, 0.42], t: [poplar, 0.16], a: [ash, 0.31] };

/**
 * Trees in stands: `plan` names them left to right, tallest where it says so
 * in capitals. Returns every tree's pieces.
 */
function stand(top, from, tall, plan) {
  const out = [];
  let x = from, was = 0;
  for (const c of plan) {
    if (c === " ") { x += tall * between(0.25, 0.7); was = 0; continue; }
    const k = c.toLowerCase(), slim = "plf".includes(k);
    const h = tall * (c === k ? between(0.46, 0.74) : between(0.9, 1.12));
    const [draw, need] = KINDS[k];
    x += was + need * h * (slim ? between(0.75, 1.2) : 1) + (slim ? 0 : 3);
    out.push(...draw(x, top(x) + 5, h));
    was = need * h * (slim ? 0.85 : 1) + (slim ? 0 : 3);
  }
  return out;
}

/**
 * The wizard's tower, stacked: a leaning side turret behind, the shaft, the
 * parapet standing proud of it, and the hat of a roof on top.
 */
function tower(x, y) {
  const k = 1.12, at = (pts) => poly(pts.map(([a, b]) => [x + a * k, y + b * k]));
  const dark = "shaft", roof = "roof";
  const merlons = (l, r, top, foot, n) => {
    const w = (r - l) / (n * 2 - 1), p = [[l, foot]];
    for (let i = 0; i < n; i++) p.push([l + 2 * i * w, top], [l + (2 * i + 1) * w, top], ...(i < n - 1 ? [[l + (2 * i + 1) * w, top + 6], [l + (2 * i + 2) * w, top + 6]] : []));
    return [...p, [r, foot]];
  };
  const pieces = [
    [dark, at([[13, -8], [19, -28], [19, -62], [35, -62], [35, -28], [28, -8]])],
    [roof, at([[15, -60], [27.5, -92], [39, -60], [33, -58], [27, -60.5], [21, -58]])],
    [dark, at([[-20, 60], [-14, -84], [14, -84], [20, 60]])],
    [dark, at([[-10.5, -86], [-10.5, -112], [10.5, -112], [10.5, -86]])],
    [dark, at([...merlons(-20, 20, -98, -86, 4), [15, -78], [-15, -78]])],
    [roof, at([[-18, -108], [-9.5, -130], [-4, -150], [1.5, -166], [9, -177], [18, -180], [12, -170], [9, -156], [11, -132], [18, -108], [9, -105], [0, -108], [-9, -105]])],
  ];
  const arch = (cx, cy, w, h) => `M${pt(x + (cx - w) * k, y + cy * k)}v${n1(-h * k)}a${n1(w * k)} ${n1(w * k)} 0 0 1 ${n1(w * 2 * k)} 0v${n1(h * k)}Z`;
  return { pieces, lights: [arch(-4, -54, 3.4, 7), arch(3.5, -28, 3, 6.5), arch(27, -40, 2.4, 5.5), arch(0, -101, 2.2, 5)] };
}

/**
 * A cloud with a flat foot, long at one end: `bumps` are [centre, radius] in
 * shares of its width, and the outline follows whichever arc is highest.
 */
function cloud(w, bumps) {
  const h = Math.max(...bumps.map(([, r]) => r)) * w;
  const top = (x) => Math.max(0, ...bumps.map(([c, r]) => Math.sqrt(Math.max(0, (r * w) ** 2 - (x - c * w) ** 2))));
  const from = (bumps[0][0] - bumps[0][1]) * w, last = bumps.at(-1), to = (last[0] + last[1]) * w;
  // The corners where one arc meets the next, and the arcs between them.
  let d = `M${pt(from, h)}`;
  for (let i = 0; i < bumps.length; i++) {
    const [c, r] = [bumps[i][0] * w, bumps[i][1] * w];
    let x = to;
    if (i < bumps.length - 1) {
      const [c2, r2] = [bumps[i + 1][0] * w, bumps[i + 1][1] * w];
      x = (r * r - r2 * r2 - c * c + c2 * c2) / (2 * (c2 - c));
    }
    d += `A${n1(r)} ${n1(r)} 0 0 1 ${pt(x, i < bumps.length - 1 ? h - top(x) : h)}`;
  }
  // The foot: one long pull of the knife, bowed and never quite level, its ends turned under.
  const dip = h * 0.2, run = to - from;
  d += `C${pt(to + dip * 0.1, h + dip * 0.5)} ${pt(to - run * 0.05, h + dip * 0.72)} ${pt(to - run * 0.13, h + dip * 0.7)}`;
  d += `C${pt(to - run * 0.38, h + dip * 0.6)} ${pt(from + run * 0.4, h + dip * 1.25)} ${pt(from + run * 0.16, h + dip * 0.92)}`;
  d += `C${pt(from + run * 0.05, h + dip * 0.78)} ${pt(from - dip * 0.2, h + dip * 0.55)} ${pt(from, h)}`;
  return [Math.round(to), Math.round(h + dip), `${d}Z`];
}

/** A round sheet cut by hand: a circle with a few slow wobbles, 1000 across. */
function round(s) {
  seedWith(s);
  const w = [2, 3, 5].map((n) => [n, between(0.012, 0.03) / Math.sqrt(n - 1), between(0, 6.283)]);
  const n = 28;
  const p = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    const k = 482 * (1 + w.reduce((sum, [f, amp, ph]) => sum + amp * Math.cos(f * a + ph), 0));
    return [500 + k * Math.cos(a), 500 + k * Math.sin(a)];
  });
  let d = `M${pt(...p[0])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
    d += `C${pt(b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6)} ${pt(c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6)} ${pt(...c)}`;
  }
  return `${d}Z`;
}

/**
 * The same outline in relative steps, whole tenths kept from drifting: about
 * half the bytes. Clouds, few and with absolute arcs, are left as they are.
 */
function small(d) {
  let x = 0, y = 0, sx = 0, sy = 0, out = "", was = "";
  const step = (v) => { const t = Math.round(v * 10); return t === 0 ? "0" : String(t / 10).replace(/^(-?)0\./, "$1."); };
  const put = (cmd, nums) => {
    const body = nums.map(step).reduce((acc, n) => acc + (acc && !n.startsWith("-") ? " " : "") + n, "");
    out += cmd === was && cmd !== "m" ? (body.startsWith("-") ? "" : " ") + body : cmd + body;
    was = cmd;
  };
  for (const [, c, rest] of d.matchAll(/([MLCHVZ])([^MLCHVZ]*)/g)) {
    const v = (rest.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (c === "Z") { out += "z"; was = "z"; x = sx; y = sy; }
    else if (c === "M") { put("m", [v[0] - x, v[1] - y]); [x, y] = v; [sx, sy] = v; }
    else if (c === "H") { put("h", [v[0] - x]); x = v[0]; }
    else if (c === "V") { put("v", [v[0] - y]); y = v[0]; }
    else if (c === "L") for (let i = 0; i < v.length; i += 2) { put("l", [v[i] - x, v[i + 1] - y]); x = v[i]; y = v[i + 1]; }
    else for (let i = 0; i < v.length; i += 6) { put("c", v.slice(i, i + 6).map((n, k) => n - (k % 2 ? y : x))); x = v[i + 4]; y = v[i + 5]; }
  }
  return out;
}

/** The ridges. A long tilt is laid over the far one, so nowhere does it run level. */
const farNoise = ridge(11, 128, 96, 380), midNoise = ridge(29, 226, 74, 470), nearNoise = ridge(47, 310, 46, 560);
const far = (x) => farNoise(x) + 15 * Math.sin(x / 118 + 0.6) + 5 * Math.sin(x / 47);
const mid = (x) => midNoise(x) + 7 * Math.sin(x / 91 + 2);
const near = (x) => nearNoise(x) + 5 * Math.sin(x / 133);
const foot = (() => { const f = ridge(83, 374, 13, 700); return (x) => f(x) + 2.5 * Math.sin(x / 84); })();
seedWith(7);
const TOWER_X = 1497;
const farTrees = [[70, "pFp lp"], [560, "plp"], [960, "pPlFp"], [1236, "lp"], [2140, "pFpl"], [2430, "Plp fp"]].flatMap(([a, plan]) => stand(far, a, 36, plan));
const midTrees = [[20, "pFO p"], [400, "TfPp"], [742, "pFPl a"], [1130, "AfP"], [1350, "pl"], [1986, "oF"], [2110, "pPlfP O"], [2440, "aFp Tt"], [2720, "fPo"]].flatMap(([a, plan]) => stand(mid, a, 66, plan));
const nearTrees = [[96, "FlP a"], [470, "Op"], [640, "f"], [1012, "lPfF"], [2098, "PfO"], [2360, "lF"], [2560, "pPFl T"]].flatMap(([a, plan]) => stand(near, a, 98, plan));
const t = tower(TOWER_X, mid(TOWER_X));

/*
 * Relief: what the lamp does to the cut edges, painted once here as faint
 * white and black over whatever colour the card is. Each piece in turn gets a
 * rounded edge, lit where it faces the lamp and dark where it turns away, and
 * drops a small shadow on the pieces behind it.
 */
const LAMP = [-0.62, -0.785];

/** Coverage of an outline, 0 to 1, on a w by h grid at `k` pixels a unit. */
async function cover(d, w, h, k) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${Math.round(w * k)}" height="${Math.round(h * k)}"><path d="${d}" fill="#fff"/></svg>`;
  return (await sharp(Buffer.from(svg)).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })).data;
}
/** Smooths a field in place, `n` small box passes. */
function soften(f, w, h, n) {
  const g = new Float32Array(f.length);
  while (n--) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; g[i] = (f[i - (x > 0)] + 2 * f[i] + f[i + (x < w - 1)]) / 4; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; f[i] = (g[i - (y > 0 ? w : 0)] + 2 * g[i] + g[i + (y < h - 1 ? w : 0)]) / 4; }
  }
}
/**
 * The relief of `pieces` (outlines, back to front), saved as a picture with
 * `k` pixels to a unit. `edge` is how wide the rounding is, `depth` how far
 * each stands off the one behind.
 */
async function relief(name, pieces, w, h, k, { edge = 2.6, depth = 2.4, light = 0.5, dark = 0.42, quality = 55 } = {}) {
  const [W2, H2] = [Math.round(w * k), Math.round(h * k)];
  const tone = new Float32Array(W2 * H2), seen = new Float32Array(W2 * H2);
  for (const d of pieces) {
    const a = await cover(d, w, h, k);
    let [x0, y0, x1, y1] = [W2, H2, 0, 0];
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) if (a[y * W2 + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const m = Math.ceil((edge + depth * 3 + 2) * k);
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(W2 - 1, x1 + m); y1 = Math.min(H2 - 1, y1 + m);
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, box = new Float32Array(bw * bh);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) box[y * bw + x] = a[(y + y0) * W2 + x + x0] / 255;
    // Its shadow on what is behind: the outline, moved away from the lamp and softened.
    const cast = Float32Array.from(box);
    soften(cast, bw, bh, Math.round(2.2 * k * k));
    const ox = Math.round(-LAMP[0] * depth * k), oy = Math.round(-LAMP[1] * depth * k);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
      const sx = x - ox, sy = y - oy;
      if (sx < 0 || sy < 0 || sx >= bw || sy >= bh) continue;
      const i = (y + y0) * W2 + x + x0;
      tone[i] -= cast[sy * bw + sx] * 0.4 * seen[i];
    }
    // The rounded edge: a blurred outline is a soft slope; its steepness facing the lamp is the light.
    const hill = Float32Array.from(box);
    soften(hill, bw, bh, Math.round(edge * edge * k * k * 0.5));
    for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) {
      const c = box[y * bw + x];
      if (!c) continue;
      const q = y * bw + x, i = (y + y0) * W2 + x + x0;
      const gx = (hill[q + 1] - hill[q - 1]) * 0.5 * edge * k * 2.1, gy = (hill[q + bw] - hill[q - bw]) * 0.5 * edge * k * 2.1;
      const l = gx * -LAMP[0] + gy * -LAMP[1];
      const v = l > 0 ? Math.min(1, l) * light : Math.max(-1, l) * dark;
      tone[i] = tone[i] * (1 - c) + v * c;
      seen[i] = Math.max(seen[i], c);
    }
  }
  const out = Buffer.alloc(W2 * H2 * 4);
  for (let i = 0; i < tone.length; i++) {
    const v = tone[i], o = i * 4;
    if (v > 0) out[o] = out[o + 1] = out[o + 2] = 255;
    else [out[o], out[o + 1], out[o + 2]] = [5, 7, 32];
    out[o + 3] = Math.min(255, Math.round(Math.abs(v) * 255)) & 0xfc;
  }
  writeFileSync(new URL(`../public/scenery/relief/${name}.webp`, import.meta.url), await sharp(out, { raw: { width: W2, height: H2, channels: 4 } }).webp({ quality, alphaQuality: 60, effort: 6 }).toBuffer());
}
mkdirSync(new URL("../public/scenery/relief/", import.meta.url), { recursive: true });

const SHADOWS = new URL("../public/scenery/shadows/", import.meta.url);
mkdirSync(SHADOWS, { recursive: true });
const save = async (name, data, info) =>
  writeFileSync(new URL(`${name}.webp`, SHADOWS), await sharp(data, { raw: info }).webp({ quality: 40, alphaQuality: 72, effort: 6 }).toBuffer());

/**
 * The soft shadow of an outline, moved down and right, as a small file. Drawn
 * small: it is all blur. `pad` is the room round the box for it to fall in.
 */
async function shadow(name, d, w, h, pad, scale, { dx = 9, dy = 13, blur = 11, color = "#050720", crop = h } = {}) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w + 2 * pad} ${crop + 2 * pad}" width="${Math.round((w + 2 * pad) * scale)}" height="${Math.round((crop + 2 * pad) * scale)}"><path d="${d}" fill="${color}" transform="translate(${dx} ${dy})"/></svg>`;
  // One flat colour, so only the blur itself is stored.
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().blur(Math.max(0.3, blur * scale)).raw().toBuffer({ resolveWithObject: true });
  const [r, g, b] = [1, 3, 5].map((k) => parseInt(color.slice(k, k + 2), 16));
  for (let k = 0; k < data.length; k += 4) [data[k], data[k + 1], data[k + 2]] = [r, g, b];
  await save(name, data, info);
}
/** The tower's, on its own box beside it. */
const towerShadow = async () => {
  const [x, y] = [TOWER_X - 70, Math.round(mid(TOWER_X) - 230)];
  const moved = `<g transform="translate(${-x} ${-y})">`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="105" height="160" viewBox="0 0 210 320">${moved}<path d="${t.pieces.map(([, d]) => d).join("")}" fill="#050720" transform="translate(9 13)"/></g></svg>`;
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().blur(4.5).raw().toBuffer({ resolveWithObject: true });
  for (let k = 0; k < data.length; k += 4) [data[k], data[k + 1], data[k + 2]] = [5, 7, 32];
  await save("tower", data, info);
};
const rounds = [3, 8, 14, 21, 34, 55, 89].map(round);
const clouds = [
  cloud(210, [[0.07, 0.07], [0.21, 0.13], [0.42, 0.2], [0.63, 0.145], [0.8, 0.115], [0.93, 0.06]]),
  cloud(128, [[0.09, 0.09], [0.29, 0.15], [0.55, 0.22], [0.8, 0.12]]),
  cloud(260, [[0.05, 0.05], [0.16, 0.09], [0.33, 0.12], [0.53, 0.185], [0.72, 0.13], [0.88, 0.08]]),
];
/** On a sheet 1000 across, the shadow keeps its size on screen: `px` is how wide the sheet is usually shown. */
const roundShadow = (name, d, px, color) => shadow(name, d, 1000, 1000, 60, 0.12, { dx: 9000 / px, dy: 13000 / px, blur: 11000 / px, color });
await Promise.all([
  shadow("far", ground(far) + farTrees.join(""), W, H, 0, 0.2),
  shadow("mid", ground(mid) + midTrees.join(""), W, H, 0, 0.25),
  shadow("near", ground(near) + nearTrees.join(""), W, H, 0, 0.25),
  towerShadow(),
  ...rounds.map((d, i) =>
    roundShadow(`round-${i}`, d, [1950, 1600, 1250, 970, 665, 540, 418][i], i < 5 ? "#050720" : i === 5 ? "#5C2417" : "#5E3F1A")
  ),
  relief("far", [...farTrees, ground(far)], W, H, 1.25, { edge: 1.8, depth: 1.4 }),
  relief("mid", [...midTrees, ground(mid)], W, H, 1.5, { edge: 2.3, depth: 2 }),
  relief("near", [...nearTrees, ground(near)], W, H, 1.5, { edge: 2.9, depth: 2.6, light: 0.42 }),
  relief("ground", [ground(foot)], W, H, 1, { edge: 3.4, light: -0.13, dark: 0.1 }),
  relief("tower", t.pieces.map(([, d]) => d.replace(/([ML])(-?[\d.]+) (-?[\d.]+)/g, (_, c, a, b) => `${c}${n1(a - (TOWER_X - 70))} ${n1(b - Math.round(mid(TOWER_X) - 230))}`)), 210, 320, 3, { edge: 2.4, depth: 2.6 }),
  ...rounds.map((d, i) => relief(`round-${i}`, [d], 1000, 1000, [0.9, 0.9, 1, 1.1, 1.1, 1.1, 1][i], { edge: 3200 / [1950, 1600, 1250, 970, 665, 540, 418][i], quality: 40, light: i < 3 ? 0.24 : 0.46 })),
  ...clouds.map(([w, h, d], i) => relief(`cloud-${i}`, [d], w, h, 2, { edge: 3 })),
  ...clouds.map(([w, h, d], i) => shadow(`cloud-${i}`, d, w, h, 40, 0.4, { blur: 8 })),
]);

const out = `/* Drawn by scripts/draw-scenery.mjs: change it there. */

/** The strip every outline below is drawn on; its middle is the middle of the window. */
export const STRIP = { w: ${W}, h: ${H} } as const;

/** Hills far to near, the trees tucked behind each, and the ground in front. */
export const FAR = "${small(ground(far))}";
export const FAR_TREES = "${small(farTrees.join(""))}";
export const MID = "${small(ground(mid))}";
export const MID_TREES = "${small(midTrees.join(""))}";
export const NEAR = "${small(ground(near))}";
export const NEAR_TREES = "${small(nearTrees.join(""))}";
export const GROUND = "${small(ground(foot))}";
/** The wizard's tower on the middle hill, and its lit windows. */
/** Its pieces back to front: [is it roof?, outline]. */
export const TOWER = ${JSON.stringify(t.pieces.map(([k, d]) => [k === "roof", small(d)]))} as const;
export const TOWER_LIGHTS = "${t.lights.join("")}";

/** Clouds, each in its own box: [width, height, outline]. */
export const CLOUDS: [number, number, string][] = [
${clouds.map(([w, h, d]) => `  [${w}, ${h}, "${d}"],`).join("\n")}
];

/** Round sheets of the sky, each 1000 across, widest first. */
export const ROUNDS = [
${rounds.map((d) => `  "${small(d)}",`).join("\n")}
];

/** Where the tower's soft shadow (public/scenery/shadows) lies on the strip. */
export const TOWER_SHADOW = { x: ${TOWER_X - 70}, y: ${Math.round(mid(TOWER_X) - 230)}, w: 210, h: 320 } as const;
`;
writeFileSync(new URL("../components/scene/shapes.ts", import.meta.url), out);
console.log(`${(out.length / 1024).toFixed(1)} KB`);
