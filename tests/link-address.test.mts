// A link box's address as it is saved: "example.org" used to be written as
// typed, which a PDF reader takes for a file next to the document, so the
// link did nothing; a box left empty linked to https://example.com.
import { PDFDict, PDFDocument, PDFName, PDFString } from "pdf-lib";
import { bakeAnnotations, linkAddress } from "../lib/pdf/bake.ts";
import type { Annotation } from "../lib/editor/types.ts";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}

check("an address without a scheme gets https://", linkAddress("example.org/a") === "https://example.org/a");
check("www too", linkAddress(" www.example.org ") === "https://www.example.org");
check("a host and port is not taken for a scheme", linkAddress("localhost:3000/x") === "https://localhost:3000/x");
check("a full address stays as typed", linkAddress("http://example.org/?q=1") === "http://example.org/?q=1");
check("mailto and tel stay", linkAddress("mailto:a@example.org") === "mailto:a@example.org" && linkAddress("tel:+27820000000") === "tel:+27820000000");
check("an email address gets mailto:", linkAddress("someone@example.org") === "mailto:someone@example.org");
check("nothing typed is no address", linkAddress("   ") === null);
check("a script is no address", linkAddress("javascript:alert(1)") === null);

const blank = await PDFDocument.create();
blank.addPage([400, 400]);
blank.addPage([400, 400]);
const link = (id: string, y: number, url: string, targetPage: number | null = null) => ({ id, type: "link", page: 0, x: 40, y, width: 120, height: 18, url, targetPage });
const out = await bakeAnnotations(await blank.save(), [link("a", 40, "example.org/a(b)"), link("b", 80, ""), link("c", 120, "", 1)] as Annotation[]);
const doc = await PDFDocument.load(out);
const annots = doc.getPages()[0].node.Annots();
const actions = Array.from({ length: annots?.size() ?? 0 }, (_, i) => (annots!.lookup(i) as PDFDict).lookup(PDFName.of("A")) as PDFDict);
const uris = actions.map((a) => a.lookup(PDFName.of("URI"))).filter((u): u is PDFString => u instanceof PDFString).map((u) => u.decodeText());
check("the saved link opens the https address", uris.length === 1 && uris[0] === "https://example.org/a(b)", uris);
check("an empty box makes no link; a link to a page stays", actions.length === 2 && actions.some((a) => a.lookup(PDFName.of("S")) === PDFName.of("GoTo")), actions.length);

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
