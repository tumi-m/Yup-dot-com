// The dashboard shows each document's own first page (lib/covers.ts), drawn
// in the browser and kept for the tab only. One from before the document's
// last change is never shown, and signing out forgets them all.
import { readFileSync } from "node:fs";
import { coverFrom, drawCover, forgetCover, forgetCovers, keptCover } from "../lib/covers.ts";
import type { LoadedPdf } from "../lib/pdf/render.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}

// Just enough of a browser: session storage whose keys are its own, and a canvas.
let full = false;
class Storage {
  setItem(k: string, v: string) { if (full) throw new Error("QuotaExceededError"); (this as Record<string, unknown>)[k] = v; }
  getItem(k: string) { return Object.hasOwn(this, k) ? (this as Record<string, unknown>)[k] as string : null; }
  removeItem(k: string) { delete (this as Record<string, unknown>)[k]; }
}
const g = globalThis as Record<string, unknown>;
g.sessionStorage = new Storage();
g.document = { createElement: () => ({ width: 0, height: 0, toDataURL: () => "data:image/webp;base64,AA" }) };

const scales: number[] = [];
const pdf = (baseWidth: number, baseHeight: number) => ({
  getPageViewport: async () => ({ width: 0, height: 0, scale: 1, baseWidth, baseHeight }),
  renderPage: async (_n: number, _c: unknown, scale: number) => void scales.push(scale),
}) as unknown as LoadedPdf;
const before = new Date(Date.now() - 60_000).toISOString();
const after = new Date(Date.now() + 60_000).toISOString();

check("nothing kept yet", keptCover("a", before) === null);
const made = await coverFrom("a", pdf(842, 595));
check("drawn, with the page's own shape", made?.url.startsWith("data:image/") === true && made.ratio > 1.4, made);
check("kept for this tab", keptCover("a", before)?.url === made?.url);
check("not shown once the document has changed since", keptCover("a", after) === null);
await coverFrom("long", pdf(600, 60_000));
check("a page a hundred times longer than wide isn't drawn huge", 60_000 * scales.at(-1)! <= 1400, scales.at(-1));

sessionStorage.setItem("something-else", "1");
forgetCover("long");
check("a deleted document's goes", keptCover("long", before) === null && keptCover("a", before) !== null);
forgetCovers();
check("signing out forgets them all, and nothing else", keptCover("a", before) === null && sessionStorage.getItem("something-else") === "1");
full = true;
check("storage full: still shown now", (await coverFrom("b", pdf(595, 842)))?.ratio !== undefined && keptCover("b", before) === null);
full = false;
sessionStorage.setItem("pdf-wizard-cover:c", "{broken");
check("a broken entry is no cover", keptCover("c", before) === null);

let reads = 0;
check("a card that has gone fetches nothing", (await drawCover("d", async () => { reads++; return null; }, () => false)) === null && reads === 0);
check("a document that can't be fetched keeps its drawn sheet", (await drawCover("d", async () => { throw new Error("offline"); })) === null);

check("the sign-out button forgets them", /action="\/auth\/signout"[^>]*onSubmit=\{forgetCovers\}/.test(readFileSync(new URL("../components/AppNav.tsx", import.meta.url), "utf8")));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll cover checks passed.");
