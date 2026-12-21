import { readFileSync } from "node:fs";
import { PDFDocument, PDFHexString, PDFName, PDFString } from "pdf-lib";
import { detectFormFields } from "../lib/pdf/forms.ts";
import { createCentred } from "../lib/editor/factory.ts";
import { annotationName, nudgeAnnotation, pageActionFocus, toolShortcut } from "../lib/editor/keyboard.ts";
import { DEFAULT_SETTINGS, type Annotation } from "../lib/editor/types.ts";
import { focusAfterRemove, movedMessage } from "../components/list-focus.ts";
import { slideProgressNote } from "../components/tools/progress-note.ts";
import { TOAST_MS, holdClock, releaseClock, startClock, toastsToSay } from "../components/ui/toast-timer.ts";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}

// Form fields are named by their /TU tooltip, as tax and government forms are built.
{
  const doc = await PDFDocument.create();
  const page = doc.addPage([612, 792]);
  const form = doc.getForm();
  const first = form.createTextField("topmostSubform[0].Page1[0].f1_01[0]");
  first.addToPage(page, { x: 50, y: 680, width: 250, height: 22 });
  first.acroField.dict.set(PDFName.of("TU"), PDFString.of("Your first name and middle initial"));
  const agree = form.createCheckBox("c1_1[0]");
  agree.addToPage(page, { x: 50, y: 640, width: 16, height: 16 });
  agree.acroField.dict.set(PDFName.of("TU"), PDFHexString.fromText("I agree to the terms"));
  const child = form.createTextField("address.street");
  child.addToPage(page, { x: 50, y: 600, width: 250, height: 22 });
  child.acroField.getParent()!.dict.set(PDFName.of("TU"), PDFString.of("Home address"));
  const plain = form.createTextField("zip");
  plain.addToPage(page, { x: 50, y: 560, width: 80, height: 22 });
  const blank = form.createTextField("blank");
  blank.addToPage(page, { x: 50, y: 520, width: 80, height: 22 });
  blank.acroField.dict.set(PDFName.of("TU"), PDFString.of("   "));
  const fields = await detectFormFields(await doc.save());
  const by = (name: string) => fields.find((f) => f.name === name);
  check("a text field takes its /TU as its label", by("topmostSubform[0].Page1[0].f1_01[0]")?.label === "Your first name and middle initial", by("topmostSubform[0].Page1[0].f1_01[0]"));
  check("a hex-string /TU is decoded", by("c1_1[0]")?.label === "I agree to the terms", by("c1_1[0]"));
  check("a field without /TU uses its parent's", by("address.street")?.label === "Home address", by("address.street"));
  check("no /TU leaves the label empty (the name is used)", by("zip")?.label === undefined, by("zip"));
  check("a blank /TU is ignored", by("blank")?.label === undefined, by("blank"));
}

// The editor works without a pointer: tools place their item in the middle of
// the view, and the arrow keys move and resize it.
{
  const page = { width: 612, height: 792 };
  const key = (k: string, mods: { shiftKey?: boolean; altKey?: boolean } = {}) => ({ key: k, shiftKey: false, altKey: false, ...mods });
  const sig = createCentred("signature", DEFAULT_SETTINGS, 306, 396, page, { dataUrl: "data:image/png;base64,x" })!;
  check("a signature is placed centred on the point", sig?.x === 306 - sig.width / 2 && sig.y === 396 - sig.height / 2, sig);
  check("an image tool without an image places nothing", createCentred("signature", DEFAULT_SETTINGS, 306, 396, page) === null);
  check("freehand needs a pointer", createCentred("draw", DEFAULT_SETTINGS, 306, 396, page) === null);
  const rect = createCentred("rect", DEFAULT_SETTINGS, 306, 396, page)!;
  check("a drag tool gets a box to work with", rect.width >= 40 && rect.height >= 40, rect);
  const corner = createCentred("rect", DEFAULT_SETTINGS, 600, 5, page)!;
  check("a box placed near the edge stays on the page", corner.x + corner.width <= 612 && corner.y >= 0, corner);
  const line = createCentred("arrow", DEFAULT_SETTINGS, 306, 396, page)! as Extract<Annotation, { type: "shape" }>;
  check("a line placed from the keyboard has its end points", line.x1 === line.x && line.x2 === line.x + line.width && line.y1 === line.y2, line);
  check("every placeable tool gets a usable size", (["text", "note", "rect", "ellipse", "whiteout", "highlight", "underline", "strikeout", "link", "field-text", "field-checkbox", "field-radio", "field-dropdown"] as const).every((t) => {
    const a = createCentred(t, DEFAULT_SETTINGS, 306, 396, page);
    return !!a && a.width >= 4 && a.height >= 4;
  }));

  const right = nudgeAnnotation(sig, key("ArrowRight"), page)!;
  check("ArrowRight moves 1pt", right.x === sig.x + 1 && right.y === sig.y && right.width === sig.width, right);
  const down = nudgeAnnotation(sig, key("ArrowDown", { shiftKey: true }), page)!;
  check("Shift+ArrowDown moves 10pt", down.y === sig.y + 10 && down.x === sig.x, down);
  const wider = nudgeAnnotation(sig, key("ArrowRight", { altKey: true }), page)!;
  check("Alt+ArrowRight makes it wider and keeps it in place", wider.width === sig.width + 1 && wider.x === sig.x, wider);
  const shorter = nudgeAnnotation(sig, key("ArrowUp", { altKey: true, shiftKey: true }), page)!;
  check("Alt+Shift+ArrowUp makes it 10pt shorter", shorter.height === sig.height - 10, shorter);
  check("other keys are left alone", nudgeAnnotation(sig, key("a"), page) === null && nudgeAnnotation(sig, key("Enter"), page) === null);
  const atLeft = nudgeAnnotation({ ...sig, x: 0 }, key("ArrowLeft", { shiftKey: true }), page)!;
  check("it stops at the page edge", atLeft.x === 0, atLeft);
  const off = nudgeAnnotation({ ...sig, x: -30 }, key("ArrowLeft"), page)!;
  check("one already over the edge doesn't jump back", off.x === -30, off);
  let tiny = sig;
  for (let i = 0; i < 40; i++) tiny = nudgeAnnotation(tiny, key("ArrowLeft", { altKey: true, shiftKey: true }), page)!;
  check("resizing stops at the smallest size", tiny.width === 6, tiny.width);
  const moved = nudgeAnnotation(line, key("ArrowDown"), page)! as typeof line;
  check("a line moves with its end points", moved.y === line.y + 1 && moved.y1 === line.y1! + 1 && moved.y2 === line.y2! + 1, moved);
  const longer = nudgeAnnotation(line, key("ArrowRight", { altKey: true }), page)! as typeof line;
  check("Alt+arrow moves a line's end point", longer.x2 === line.x2! + 1 && longer.x1 === line.x1 && longer.width === line.width + 1, longer);

  check("annotations are named by kind and page", annotationName({ ...sig, page: 0 }) === "Signature, page 1", annotationName(sig));
  check("a rectangle reads as one", annotationName({ ...rect, page: 2 }) === "Rectangle, page 3", annotationName(rect));
  const text = createCentred("text", DEFAULT_SETTINGS, 306, 396, page)!;
  check("a text box is named by its text", annotationName({ ...text, text: "Hello  world" } as Annotation) === "Text: Hello world, page 1");
}

// Page panel actions hand focus back instead of dropping it to the page.
{
  check("after Rotate, focus is on Rotate again", JSON.stringify(pageActionFocus("rotate", 1, true, 12)) === JSON.stringify({ index: 1, action: "rotate", pages: 12 }));
  check("after an insert, focus is on the new page once it shows", JSON.stringify(pageActionFocus("insert", 1, true, 12)) === JSON.stringify({ index: 2, pages: 13 }));
  check("after a delete, focus is on the page now in its place", JSON.stringify(pageActionFocus("delete", 1, true, 12)) === JSON.stringify({ index: 1, pages: 11 }));
  check("after deleting the last page, focus is on the new last page", pageActionFocus("delete", 11, true, 12).index === 10);
  check("a failed action leaves focus on its button", JSON.stringify(pageActionFocus("delete", 3, false, 12)) === JSON.stringify({ index: 3, action: "delete", pages: 12 }));
}

// Single-key tool shortcuts can be turned off (WCAG 2.1.4).
{
  const press = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, ...mods });
  check("T switches to Add text when shortcuts are on", toolShortcut(press("t"), true) === "text");
  check("Shift+T does too", toolShortcut(press("T"), true) === "text");
  check("nothing happens when they are off", toolShortcut(press("t"), false) === null && toolShortcut(press("s"), false) === null);
  check("a modifier key leaves the letter alone", toolShortcut(press("t", { ctrlKey: true }), true) === null && toolShortcut(press("t", { altKey: true }), true) === null && toolShortcut(press("t", { metaKey: true }), true) === null);
  check("unmapped keys do nothing", toolShortcut(press("q"), true) === null && toolShortcut(press("Enter"), true) === null);
}

// Chosen files: removing one keeps focus in the list; moving one says where it went.
{
  check("removing a file focuses the next row", focusAfterRemove(["a", "b", "c"], "a") === "b");
  check("removing the last row focuses the one before", focusAfterRemove(["a", "b", "c"], "c") === "b");
  check("removing the only file leaves no row (focus goes to Choose)", focusAfterRemove(["a"], "a") === null);
  check("moving a file says its new place", movedMessage("deck-text.pdf", 1, 3) === "deck-text.pdf moved to position 2 of 3");
}

// Converting a deck is announced at the start and each quarter, not per slide.
{
  const said: string[] = [];
  for (let done = 0; done <= 40; done++) {
    const note = slideProgressNote(done, 40, "Converting slides…");
    if (note !== said[said.length - 1]) said.push(note);
  }
  check("40 slides make at most 4 announcements", said.length <= 4, said);
  check("it starts by saying what is happening", said[0] === "Converting slides…", said);
  check("then counts quarters", said.slice(1).join(",") === "25% done,50% done,75% done", said);
  check("a one-slide deck says only the start", slideProgressNote(0, 1, "Exporting PDF…") === "Exporting PDF…" && slideProgressNote(1, 1, "Exporting PDF…") === "Exporting PDF…");
  check("finishing adds no announcement of its own", slideProgressNote(40, 40, "x") === slideProgressNote(39, 40, "x") && slideProgressNote(2, 2, "x") === slideProgressNote(1, 2, "x"));
}

// Toasts wait while pointed at or focused, then get their remaining time back (WCAG 2.2.1).
{
  const c = startClock(TOAST_MS.other, 1000);
  const held = holdClock(c, 2000);
  check("holding keeps the time left", held.startedAt === null && held.left === TOAST_MS.other - 1000, held);
  check("holding twice changes nothing", JSON.stringify(holdClock(held, 9000)) === JSON.stringify(held));
  const back = releaseClock(held, 60_000);
  check("letting go restarts the rest of the time", back.ms === TOAST_MS.other - 1000 && back.clock.startedAt === 60_000, back);
  const late = releaseClock(holdClock(c, 1000 + TOAST_MS.other + 50), 70_000);
  check("a toast held as it was closing still gets a second", late.ms === 1000, late);
  const running = releaseClock(c, 2000);
  check("letting go of a running toast leaves it running", running.ms === TOAST_MS.other - 1000 && running.clock === c, running);
  check("errors stay longer than other toasts", TOAST_MS.error > TOAST_MS.other);
  const t = (id: number, tone: "success" | "error" | "info" = "success") => ({ id, tone });
  const first = toastsToSay([t(1), t(2)], 0);
  check("a new toast is said", first?.polite?.id === 2 && first.urgent === undefined && first.last === 2, first);
  check("dismissing the newest says nothing again", toastsToSay([t(1)], 2) === null);
  check("an error goes to the urgent region", toastsToSay([t(1), t(3, "error")], 2)?.urgent?.id === 3);
  check("only toasts newer than the last said count", toastsToSay([t(1), t(4, "info")], 2)?.polite?.id === 4);
}

// Colours and high contrast, read from the stylesheet and the shared button.
{
  const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
  const token = (name: string) => {
    const m = css.match(new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`));
    if (!m) throw new Error(`--${name} not found`);
    const [h, s, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
  };
  const lum = (rgb: number[]) => { const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  check("form field edges have 3:1 contrast on the page (WCAG 1.4.11)", ratio(token("input"), token("background")) >= 3, ratio(token("input"), token("background")));
  check("and on muted panels", ratio(token("input"), token("muted")) >= 3, ratio(token("input"), token("muted")));
  check("muted text has 4.5:1 on the page", ratio(token("muted-foreground"), token("background")) >= 4.5);
  check("the focus ring has 3:1 on the page", ratio(token("ring"), token("background")) >= 3);
  // An error message is destructive text on a 10% tint of itself, over the page or a card.
  const tint = (fg: number[], bg: number[]) => fg.map((c, i) => c * 0.1 + bg[i] * 0.9);
  check("error text has 4.5:1 on its own tint, on the page and on cards", ["background", "card"].every((bg) => ratio(token("destructive"), tint(token("destructive"), token(bg))) >= 4.5), ratio(token("destructive"), tint(token("destructive"), token("background"))));
  check("white text has 4.5:1 on the destructive and primary fills", ratio([1, 1, 1], token("destructive")) >= 4.5 && ratio([1, 1, 1], token("primary")) >= 4.5);
  check("the scroll thread is empty until scrolling fills it", /\.scroll-thread \{[^}]*transform: scaleX\(0\)/.test(css));
  check("content waiting to scroll in shows at once when focus moves into it", /\[data-reveal\]:focus-within \{[^}]*opacity: 1;[^}]*filter: none;[^}]*animation: none;/.test(css));
  check("high contrast marks chosen pills, tabs and tools", /forced-colors: active[\s\S]*\[aria-pressed="true"\][\s\S]*\[role="tab"\]\[aria-selected="true"\]/.test(css));
  check("the cookie banner's room is kept below the page and focus", css.includes("var(--consent-space, 0px)"));
  const editor = readFileSync(new URL("../components/editor/PdfEditor.tsx", import.meta.url), "utf8");
  check("the full-height editor ends above the banner instead of scrolling the page", editor.includes("h-[calc(100dvh-var(--consent-space,0px))]") && !/className="flex h-dvh/.test(editor));
  // The same after dark (.on-night): the home page's sky, the footer and the recommended plan.
  const nightCss = css.slice(css.indexOf(".on-night {"));
  const night = (name: string) => {
    const m = nightCss.match(new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`));
    if (!m) throw new Error(`--${name} not found in .on-night`);
    const [h, sat, l] = [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
    const a = sat * Math.min(l, 1 - l);
    const f = (n: number) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
  };
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  check("night text has 4.5:1 on the sky, its cards and the sky's brightest blue", ["foreground", "muted-foreground"].every((t) => [night("background"), night("card"), hex("#4358DC")].every((bg) => ratio(night(t), bg) >= 4.5)), ratio(night("muted-foreground"), hex("#4358DC")));
  check("the night button's text has 4.5:1 on its fill, and its ring 3:1 on the sky", ratio(night("primary-foreground"), night("primary")) >= 4.5 && ratio(night("ring"), hex("#4358DC")) >= 3);
  const button = readFileSync(new URL("../components/ui/button.tsx", import.meta.url), "utf8");
  check("filled buttons keep an edge in high contrast, and only there", ["bg-primary", "bg-secondary", "bg-destructive"].every((bg) => new RegExp(`forced-colors:border ${bg}`).test(button)) && !button.includes("border-transparent"));
}

console.log(`\n${pass}/${total} passed`);
if (pass !== total) process.exit(1);
