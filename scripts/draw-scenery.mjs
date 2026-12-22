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

/**
 * A pine cut with a knife: straight strokes, drooping tiers, no two alike.
 * Its lowest boughs run into the hill, so no sliver of light is left between
 * them that a blade couldn't have cut.
 */
function pine(x, y, h, thin = 1) {
  const tiers = Math.max(3, Math.min(7, Math.round(h / 15 + between(-0.5, 0.9))));
  const half = h * between(0.18, 0.25) * thin;
  const lean = h * between(-0.03, 0.03);
  const side = (dir) => {
    const out = [];
    for (let i = 1; i <= tiers; i++) {
      const t = i / tiers;
      const w = half * Math.pow(t, 0.85) * between(0.86, 1.12);
      const yy = y - h + h * 1.03 * t;
      out.push([x + lean * (1 - t) + dir * w, yy + h * between(-0.008, 0.02)]);
      if (i < tiers) out.push([x + lean * (1 - t) + dir * w * between(0.42, 0.6), yy - h * between(0.01, 0.028)]);
    }
    return out;
  };
  const right = side(1), left = side(-1).reverse();
  return `M${pt(x + lean, y - h)}L${right.map((q) => pt(...q)).join("L")}V${n1(y + 26)}H${n1(left[0][0])}V${n1(left[0][1])}L${left.slice(1).map((q) => pt(...q)).join("L")}Z`;
}
const larch = (x, y, h) => pine(x, y, h * 1.06, 0.62);

/**
 * A broad-leaved tree in the pines' own hand: a crown of clumps, each two or
 * three straight strokes with a notch before the next, on a trunk that forks
 * into it. In the taller ones the ribs of the crown are cut right through,
 * so what stands behind shows as veins.
 */
function crown(x, y, h, wide, belly, clumps) {
  const stem = Math.max(1.6, h * 0.026), foot = h * between(0.19, 0.24);
  const cy = y - foot - (h - foot) * belly, up = (h - foot) * (1 - belly), down = (h - foot) * belly;
  const lean = h * between(-0.05, 0.05);
  const at = (a, k) => {
    const s = Math.sin(a);
    return [x + lean * Math.max(0, -s) + Math.cos(a) * h * wide * k, cy + s * (s < 0 ? up : down) * k];
  };
  const pts = [];
  for (let i = 0; i < clumps; i++) {
    const step = (2 * Math.PI) / clumps, a = -Math.PI / 2 - step / 2 + i * step + between(-0.06, 0.06), k = between(0.94, 1.07);
    pts.push(at(a, 0.84 * k), at(a + step * 0.2, 0.99 * k), at(a + step * 0.52, 1.05 * k), at(a + step * 0.84, 0.97 * k));
  }
  const line = (p) => p.map((q) => pt(...q)).join("L");
  let d = `M${line(pts)}Z`;
  // Same way round as the hill and the crown, or it would cut a hole in them.
  d += `M${line([[x + stem * 2, y + 24], [x + stem, y - foot * 1.05], [x + h * 0.07, cy + down * 0.45], [x, y - foot * 1.5], [x - h * 0.07, cy + down * 0.5], [x - stem, y - foot * 1.05], [x - stem * 2, y + 24]].reverse())}Z`;
  if (h > 44) {
    // Wound the other way round from the crown, so they are holes in it.
    const slit = (x1, y1, x2, y2, w) => {
      const [dx, dy] = [x2 - x1, y2 - y1], l = Math.hypot(dx, dy), [nx, ny] = [(-dy / l) * w, (dx / l) * w], m = 0.42;
      return `M${line([[x1, y1], [x1 + dx * m + nx, y1 + dy * m + ny], [x2, y2], [x1 + dx * m - nx, y1 + dy * m - ny]])}Z`;
    };
    const w = Math.max(0.9, h * 0.0125), mid = (t) => [x + lean * t * 0.7, cy + down * 0.3 - (up + down * 0.3) * t];
    d += slit(...mid(0.02), ...mid(0.78), w);
    for (const [t, len] of [[0.12, 0.6], [0.36, 0.52], [0.57, 0.36]]) for (const dir of [-1, 1]) {
      const [a, b] = mid(t + (dir > 0 ? 0.05 : 0));
      const [ex, ey] = [a + dir * h * wide * len, b - h * wide * len * 0.72];
      d += dir > 0 ? slit(a + w * 2.2, b - w, ex, ey, w * 0.85) : slit(a - w * 2.2, b - w, ex, ey, w * 0.85);
    }
  }
  return d;
}
const oak = (x, y, h) => crown(x, y, h, 0.37, 0.4, 9);
const poplar = (x, y, h) => crown(x, y, h * 1.16, 0.135, 0.36, 9);
const ash = (x, y, h) => crown(x, y, h * 1.04, 0.255, 0.38, 8);
/** Half the width each kind needs to itself, as a share of its height. */
const KINDS = { p: [pine, 0.17], l: [larch, 0.12], o: [oak, 0.39], t: [poplar, 0.16], a: [ash, 0.28] };

/**
 * Trees in stands: `plan` names them left to right, tallest where it says so
 * in capitals. Broad crowns never touch; pines may shoulder each other.
 */
function stand(top, from, tall, plan) {
  let d = "", x = from, was = 0;
  for (const c of plan) {
    if (c === " ") { x += tall * between(0.3, 0.55); was = 0; continue; }
    const k = c.toLowerCase();
    const h = tall * (c === k ? between(0.5, 0.74) : between(0.92, 1.1));
    const [draw, need] = KINDS[k];
    x += was + need * h * between(1, 1.3) + (k === "p" || k === "l" ? 0 : 4);
    d += draw(x, top(x) + 3, h);
    was = need * h + (k === "p" || k === "l" ? 0 : 4);
  }
  return d;
}

/** The wizard's tower: battlements deep enough to cut, a turret on its own corbel, and holes for the lamplight. */
function tower(x, y) {
  const k = 1.28;
  const at = (pts) => pts.map(([a, b]) => pt(x + a * k, y + b * k)).join("L");
  const body = `M${at([[-19, 60], [-15, -66], [-22, -75], [-22, -90], [-15, -90], [-15, -83], [-7.5, -83], [-7.5, -90], [0, -90], [0, -83], [7.5, -83], [7.5, -90], [15, -90], [15, -83], [15, -83], [15, -90], [22, -90], [22, -75], [15, -66], [19, 60]])}Z`;
  const drum = `M${at([[-11, -80], [-11, -100], [11, -100], [11, -80]])}Z`;
  const roof = `M${at([[-17, -98], [-9, -119], [-3.5, -140], [2, -156], [11, -163], [6.5, -152], [7.5, -138], [11, -119], [17, -98]])}Z`;
  // Listed the same way round as the body it overlaps, or the overlap would be a hole.
  const turret = `M${at([[8, -8], [24, -26], [27, -34], [27, -54], [31, -54], [20.5, -80], [10, -54], [8, -54]].reverse())}Z`;
  const arch = (cx, cy, w, h) => `M${pt(x + (cx - w) * k, y + cy * k)}v${n1(-h * k)}a${n1(w * k)} ${n1(w * k)} 0 0 1 ${n1(w * 2 * k)} 0v${n1(h * k)}Z`;
  return { body: body + drum + roof + turret, lights: arch(-3, -52, 3.4, 7) + arch(1, -22, 3, 6) + arch(20.5, -40, 2.2, 5) + arch(0, -87, 2.6, 5) };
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

const far = ridge(11, 128, 96, 380);
const mid = ridge(29, 224, 74, 470);
const near = ridge(47, 308, 46, 560);
const foot = ridge(83, 376, 13, 700);
seedWith(7);
const TOWER_X = 1500;
const farTrees = [[70, "pPp pp"], [560, "plp"], [980, "pPPp l"], [1236, "lp"], [2210, "ppPp pPpl"]].map(([a, plan]) => stand(far, a, 36, plan)).join("");
const midTrees = [[20, "pPOp l"], [392, "TpPp"], [742, "pPPl o"], [1130, "AplP"], [1350, "pl"], [2076, "pPlpP o p"], [2440, "oPp Tt"]].map(([a, plan]) => stand(mid, a, 64, plan)).join("");
const nearTrees = [[140, "pPlPp"], [540, "Op P"], [980, "lPPp"], [2098, "PpO"], [2480, "pPPl"]].map(([a, plan]) => stand(near, a, 98, plan)).join("");
const t = tower(TOWER_X, mid(TOWER_X));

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
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="105" height="160" viewBox="0 0 210 320">${moved}<path d="${t.body}" fill="#050720" transform="translate(9 13)"/></g></svg>`;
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
  shadow("far", ground(far) + farTrees, W, H, 0, 0.2),
  shadow("mid", ground(mid) + midTrees, W, H, 0, 0.25),
  shadow("near", ground(near) + nearTrees, W, H, 0, 0.25),
  towerShadow(),
  ...rounds.map((d, i) =>
    roundShadow(`round-${i}`, d, [1950, 1600, 1250, 970, 665, 540, 418][i], i < 5 ? "#050720" : i === 5 ? "#5C2417" : "#5E3F1A")
  ),
  ...clouds.map(([w, h, d], i) => shadow(`cloud-${i}`, d, w, h, 40, 0.4, { blur: 8 })),
]);

const out = `/* Drawn by scripts/draw-scenery.mjs: change it there. */

/** The strip every outline below is drawn on; its middle is the middle of the window. */
export const STRIP = { w: ${W}, h: ${H} } as const;

/** Hills with their trees, far to near, and the ground they stand on. */
export const FAR = "${small(`${ground(far)}${farTrees}`)}";
export const MID = "${small(`${ground(mid)}${midTrees}`)}";
export const NEAR = "${small(`${ground(near)}${nearTrees}`)}";
export const GROUND = "${small(ground(foot))}";
/** The wizard's tower on the middle hill, and its lit windows. */
export const TOWER = "${t.body}";
export const TOWER_LIGHTS = "${t.lights}";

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
