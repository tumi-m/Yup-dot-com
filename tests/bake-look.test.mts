// The saved file shows what the editor showed: a text box keeps its runs of
// spaces and indentation (they used to collapse to one space), a freehand
// stroke is one path with round ends and corners (it was separate segments,
// notched at every turn), and a shape's outline sits inside its box (it was
// centred on the edge, so the shape came out a stroke width bigger).
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { bakeAnnotations } from "../lib/pdf/bake.ts";
import type { Annotation } from "../lib/editor/types.ts";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}

/** The page's drawing operators, as text. */
async function content(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPages()[0];
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
  return streams
    .map((s) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : s ? Buffer.from((s as { getContents(): Uint8Array }).getContents()).toString("latin1") : ""))
    .join("\n");
}

async function bake(anns: unknown[]): Promise<string> {
  const blank = await PDFDocument.create();
  blank.addPage([400, 400]);
  const out = await bakeAnnotations(await blank.save({ useObjectStreams: false }), anns as Annotation[]);
  return content(out);
}

/** The text shown, line by line: the hex strings before each Tj. */
const shown = (ops: string) =>
  [...ops.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((m) => Buffer.from(m[1], "hex").toString("latin1"));

const text = await bake([
  { id: "t", type: "text", page: 0, x: 30, y: 30, width: 300, height: 80, text: "Name:      John\n    indented line\na\tb\n\nlast", fontSize: 14, color: "#000000", bold: false },
]);
const lines = shown(text);
check("runs of spaces are kept", lines[0] === "Name:      John", lines);
check("a line keeps its indentation", lines[1] === "    indented line", lines);
check("a tab is drawn as spaces", lines[2] === "a    b", lines);
check("the line after an empty one is still drawn", lines.includes("last"), lines);

const wrapped = shown(await bake([
  { id: "t", type: "text", page: 0, x: 30, y: 30, width: 60, height: 80, text: "one two   three", fontSize: 14, color: "#000000", bold: false },
]));
check("the spaces a line breaks at are dropped", wrapped.join("|") === "one two|three", wrapped);

const stroke = await bake([
  { id: "d", type: "draw", page: 0, x: 30, y: 30, width: 60, height: 80, points: [{ x: 0, y: 0 }, { x: 20, y: 80 }, { x: 40, y: 0 }, { x: 60, y: 80 }], color: "#dc2626", strokeWidth: 8 },
]);
check("a freehand stroke is one path", (stroke.match(/\bS\b/g) ?? []).length === 1 && (stroke.match(/\bm\b/g) ?? []).length === 1, stroke);
check("with round ends", /\b1 J\b/.test(stroke), stroke);
check("and round corners", /\b1 j\b/.test(stroke), stroke);
check("through every point", (stroke.match(/\bl\b/g) ?? []).length === 3, stroke);

const rect = await bake([
  { id: "r", type: "shape", shape: "rect", page: 0, x: 100, y: 100, width: 100, height: 60, stroke: "#2563eb", fill: null, strokeWidth: 8, opacity: 1 },
]);
// pdf-lib draws a rectangle as a path from its bottom-left corner, in a matrix that moves there.
const at = /1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm/.exec(rect);
check("a rectangle's outline stays inside its box", !!at && Number(at[1]) === 104 && Number(at[2]) === 400 - 160 + 4, at?.slice(1));
check("on every side", /\b92 0 l\b/.test(rect) && /\b92 52 l\b/.test(rect), rect);

const line = await bake([
  { id: "l", type: "shape", shape: "line", page: 0, x: 30, y: 300, width: 100, height: 0, stroke: "#000000", fill: null, strokeWidth: 5, opacity: 1, x1: 30, y1: 300, x2: 130, y2: 300 },
]);
check("a line has round ends", /\b1 J\b/.test(line), line);

// A note shorter than its words (made narrower after it was written) used to
// lose the lines below its box.
const long = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty";
const note = await bake([{ id: "n", type: "note", page: 0, x: 40, y: 40, width: 80, height: 40, text: long, color: "#fde047" }]);
const noteWords = shown(note).filter((l) => l !== "Note").join(" ");
check("a note keeps every line of its words", noteWords === long, noteWords);
const panel = /\b0 (-?[\d.]+) l\s+80 \1 l/.exec(note);
check("and its panel grows to hold them", !!panel && Number(panel[1]) > 40, panel?.[1]);

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
