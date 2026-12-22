import { PALETTE } from "@/lib/palette";

/*
 * The hero's invoice, as a list of marks. The page draws them as HTML and the
 * lens paints the same list onto a canvas, so the two always line up. Every
 * measure is in hundredths of the sheet's width. The names on it are made up.
 */

/** The sheet's height, in hundredths of its width. */
export const TALL = 126;

export type Look = "page" | "photo" | "excel" | "signed" | "redacted" | "french";

export type Mark =
  | { kind: "text"; text: string; x?: number; right?: number; y: number; size: number; weight?: 400 | 600 | 700; color?: string; display?: boolean; spacing?: number }
  | { kind: "box"; x: number; y: number; w: number; h: number; color: string; alpha?: number; line?: number };

const EN = {
  invoice: "INVOICE",
  to: "Billed to",
  item: "Item",
  qty: "Qty",
  amount: "Amount",
  rows: [["Oak shelves", "2", "3 700"], ["Door repair", "1", "640"], ["Fitting, hours", "3", "960"]],
  total: "Total",
  pay: "Pay to account",
  sign: "Approved by",
};
const FR: typeof EN = {
  invoice: "FACTURE",
  to: "Facturé à",
  item: "Article",
  qty: "Qté",
  amount: "Montant",
  rows: [["Étagères en chêne", "2", "3 700"], ["Réparation de porte", "1", "640"], ["Pose, heures", "3", "960"]],
  total: "Total",
  pay: "Compte bancaire",
  sign: "Approuvé par",
};

const INK = PALETTE.graphite[900];
const SOFT = PALETTE.slate[700];

/** The signature, on a box 140 by 56 placed over the line. */
export const SIGNATURE = {
  x: 54.5, y: 98.4, w: 34, box: 140, color: PALETTE.indigo[700], width: 3,
  d: "M8 44C14 26 20 10 25 7c4 0 1 22 0 34 5-14 14-32 20-33 4 1-4 25-2 33 2 6 9-8 13-13 3-3 7-2 6 3-1 6-8 11-10 7-1-6 8-13 13-9-2 5-4 13 1 12 6-3 13-30 17-34 5 0-9 27-7 33 3 4 9-11 14-11 3 2-6 10-1 12 6 0 9-11 14-11 2 3-4 10 1 11 6-1 12-8 24-12",
} as const;

/** The invoice as it is, or as a spell leaves it, in painting order. */
export function invoice(look: Look): Mark[] {
  const t = look === "french" ? FR : EN;
  const excel = look === "excel";
  // Translated words are inked blue, so it shows what changed.
  const word = look === "french" ? PALETTE.indigo[700] : INK;
  const soft = look === "french" ? PALETTE.indigo[700] : SOFT;
  const m: Mark[] = [];
  const text = (at: { x?: number; right?: number; y: number }, s: string, size: number, more: Partial<Extract<Mark, { kind: "text" }>> = {}) =>
    m.push({ kind: "text", text: s, size, color: INK, ...at, ...more });
  const box = (x: number, y: number, w: number, h: number, color: string, more: { alpha?: number; line?: number } = {}) =>
    m.push({ kind: "box", x, y, w, h, color, ...more });

  if (excel) for (let y = 7; y < TALL; y += 8) box(0, y - 0.3, 100, 0.3, PALETTE.sage[200]);

  text({ x: 12, y: 13 }, "Karoo Joinery", 6.6, { display: true, weight: 700 });
  text({ right: 14, y: 10 }, t.invoice, 3.6, { weight: 600, spacing: 0.12, color: look === "french" ? word : PALETTE.coral[700] });
  text({ right: 14, y: 16 }, "No. 0231", 3.2, { color: SOFT });
  text({ x: 12, y: 28 }, t.to, 3, { color: soft });
  text({ x: 12, y: 33 }, "Naledi Mokoena", 4.2, { weight: 600 });
  text({ x: 12, y: 39.5 }, "14 Protea Street", 3.3);
  text({ x: 12, y: 44.5 }, "082 555 0147", 3.3);

  if (excel) {
    box(0, 50, 100, 5, PALETTE.graphite[100]);
    [["A", 30], ["B", 60.5], ["C", 78]].forEach(([c, x]) => text({ x: x as number, y: 51.2 }, c as string, 2.7, { color: SOFT }));
    box(0, 55, 100, 8, PALETTE.sage[700]);
    for (const x of [8, 55, 68]) box(x, 50, 0.3, 45, PALETTE.sage[200]);
    [1, 2, 3, 4, 5].forEach((n) => text({ x: 3.4, y: 49.7 + n * 8 }, String(n), 2.5, { color: n === 1 ? "#FFFFFF" : SOFT }));
    box(68, 87, 21, 8, PALETTE.sage[100], { alpha: 0.8 });
    box(68, 87, 21, 8, PALETTE.sage[600], { line: 0.6 });
    box(88.1, 94.1, 1.8, 1.8, PALETTE.sage[600]);
  } else {
    box(12, 62.5, 76, 0.4, INK, { alpha: 0.7 });
    for (const y of [70.8, 78.8]) box(12, y, 76, 0.25, INK, { alpha: 0.15 });
    box(12, 86.8, 76, 0.4, INK, { alpha: 0.7 });
  }
  const head = { weight: 600 as const, color: excel ? "#FFFFFF" : word };
  text({ x: 12, y: 57.4 }, t.item, 3, head);
  text({ x: 59, y: 57.4 }, t.qty, 3, head);
  text({ right: 14, y: 57.4 }, t.amount, 3, head);
  t.rows.forEach(([item, qty, amount], i) => {
    const y = 65.4 + i * 8;
    text({ x: 12, y }, item, 3.6, { color: word });
    text({ x: 60.4, y }, qty, 3.6);
    text({ right: 14, y }, excel ? amount : `R${amount}`, 3.6);
  });
  text({ x: 12, y: 89.4 }, t.total, 4, { weight: 700, color: word });
  text({ right: 14, y: 89.4 }, excel ? "5 300" : "R5 300", 4, { weight: 700 });
  text({ x: 12, y: 102.5 }, t.pay, 3, { color: soft });
  text({ x: 12, y: 107.5 }, "62 0418 7735", 3.3);
  text({ x: 55, y: 114.5 }, t.sign, 3, { color: soft });
  box(55, 112, 31, 0.35, INK, { alpha: 0.6 });

  if (look === "redacted") {
    // Marker bars, over the ink.
    box(11, 32, 36, 6, INK);
    box(11, 38.8, 29, 4.6, INK);
    box(11, 44, 24, 4.6, INK);
    box(11, 106.5, 29, 5, INK);
  }
  return m;
}

/** Paints a look onto a canvas `unit` pixels per hundredth. `ink` is how much of the signature is written. */
export function paintInvoice(g: CanvasRenderingContext2D, look: Look, unit: number, fonts: { sans: string; display: string }, ink = 1) {
  g.save();
  g.scale(unit, unit);
  g.fillStyle = "#FFFFFF";
  g.fillRect(0, 0, 100, TALL);
  g.textBaseline = "alphabetic";
  for (const m of invoice(look)) {
    if (m.kind === "box") {
      g.globalAlpha = m.alpha ?? 1;
      if (m.line) {
        g.strokeStyle = m.color;
        g.lineWidth = m.line;
        g.strokeRect(m.x + m.line / 2, m.y + m.line / 2, m.w - m.line, m.h - m.line);
      } else {
        g.fillStyle = m.color;
        g.fillRect(m.x, m.y, m.w, m.h);
      }
      g.globalAlpha = 1;
      continue;
    }
    // Set at 100 times the size and scaled down: small canvas text is spaced in whole pixels in some browsers.
    const k = 100;
    g.font = `${m.weight ?? 400} ${m.size * k}px ${m.display ? fonts.display : fonts.sans}`;
    const box = g.measureText(m.text);
    const up = box.fontBoundingBoxAscent ?? m.size * k * 0.95;
    const down = box.fontBoundingBoxDescent ?? m.size * k * 0.25;
    const gap = (m.display ? -0.015 : (m.spacing ?? 0)) * m.size * k;
    const letters = gap ? [...m.text] : [m.text];
    const widths = letters.map((c) => g.measureText(c).width + gap);
    const wide = widths.reduce((a, b) => a + b, 0);
    g.save();
    g.translate(m.x ?? 100 - m.right!, m.y + (m.size + (up - down) / k) / 2);
    g.scale(1 / k, 1 / k);
    g.fillStyle = m.color ?? INK;
    let x = m.x === undefined ? -wide : 0;
    letters.forEach((c, i) => {
      g.fillText(c, x, 0);
      x += widths[i];
    });
    g.restore();
  }
  if (look === "signed" && ink > 0) {
    const s = SIGNATURE;
    g.translate(s.x, s.y);
    g.scale(s.w / s.box, s.w / s.box);
    g.strokeStyle = s.color;
    g.lineWidth = s.width;
    g.lineCap = g.lineJoin = "round";
    // The path is under 480 long; a dash that long uncovers it from the start.
    g.setLineDash([480 * ink, 1000]);
    g.stroke(new Path2D(s.d));
  }
  g.restore();
}
