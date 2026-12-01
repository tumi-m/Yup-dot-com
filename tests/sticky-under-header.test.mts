// Compare PDFs: "Original / Changed version" sticks to the top of the pages'
// scroll box. When the page scrolled that box under the site header, the
// labels sat behind the header's glass and showed through it. They now stop
// just below the header while the box has room.
import { readFileSync } from "node:fs";
import { stickyTopBelow } from "../components/tools/sticky-under-header.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}

check("box below the header: the labels stay at its top", stickyTopBelow(64, 300, 500, 28) === 0);
check("box touching the header: still its top", stickyTopBelow(64, 64, 500, 28) === 0);
check("box 44px under the header: the labels sit 44px down, just below it", stickyTopBelow(64, 20, 500, 28) === 44);
check("box almost gone: the labels never leave it", stickyTopBelow(64, -460, 500, 28) === 472);

const view = readFileSync(new URL("../components/tools/CompareView.tsx", import.meta.url), "utf8");
check("the side-by-side labels take that offset as the page scrolls", /label\.style\.top = `\$\{top\}px`/.test(view) && /addEventListener\("scroll", queue, \{ passive: true \}\)/.test(view) && /<div ref=\{labels\} className=\{cn\("sticky top-0/.test(view));

// Small text in the editor reaches 4.5:1 on what is behind it.
const hex = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const lum = (h: string) => { const [r, g, b] = hex(h); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const { PALETTE } = await import("../lib/palette.ts");
const c = (hue: keyof typeof PALETTE, step: number) => (PALETTE[hue] as Record<number, string>)[step].slice(1);
const editor = readFileSync(new URL("../components/editor/PdfEditor.tsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../components/editor/PageView.tsx", import.meta.url), "utf8");
check("editor: the Unsaved label is amber-800 on amber-100", /sm:bg-amber-100[^"]*sm:text-amber-800/.test(editor) && ratio(c("amber", 800), c("amber", 100)) >= 7, ratio(c("amber", 800), c("amber", 100)));
// A read-only field's value sits on the page itself, often a light grey box.
check("editor: a read-only field's value is slate-700, 4.5:1 on a light grey field too", /border-muted-foreground\/40 text-slate-700 /.test(page) && ratio(c("slate", 700), "D9D9D9") >= 4.5 && ratio(c("slate", 600), "D9D9D9") < 4.5, [ratio(c("slate", 700), "D9D9D9"), ratio(c("slate", 600), "D9D9D9")]);

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
