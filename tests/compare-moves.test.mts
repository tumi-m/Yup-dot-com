// Compare PDFs: a paragraph that moved next to another change is still one
// move. A short word both versions happened to share ("is") used to line up
// in the middle of the moved text, so the move came out as a removal, two
// unrelated "changes" and an addition.
const { diffWords } = await import("../lib/pdf/compare/diff.ts");
import type { Word } from "../lib/pdf/compare/words.ts";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}

/** Paragraphs as words, each paragraph a line of its own. */
function words(paragraphs: string[]): Word[] {
  return paragraphs.flatMap((p, line) => p.split(" ").map((text) => ({ text, key: text.toLowerCase(), page: 0, line, boxes: [] })));
}
const describe = (d: ReturnType<typeof diffWords>) => d.changes.map((c) => `${c.kind}:${c.oldText}>${c.newText}`);

const A = "The agreement starts on 1 March 2024 and runs for twelve months unless either party ends it earlier by written notice.";
const B = "Payment of 5,000 rand is due within 30 days of each invoice. Late payment carries interest at two percent a month.";
const C = "Either party may end this agreement with 60 days notice. Notice must be given in writing to the address above.";
const R = "This clause is repeated.";

{
  // B moves below C, and one of the three repeated sentences after it goes.
  const d = diffWords(words([A, B, C, R, R, R]), words([A.replace("twelve", "eighteen"), C, B, R, R]));
  const got = describe(d);
  check("a paragraph moved to just before a removal is one move", got.includes(`moved:${B}>${B}`) || got.includes(`moved:${C}>${C}`), got);
  check("the sentence taken out next to it is a removal of its own", got.includes(`removed:${R}>`), got);
  check("the changed word is still a change", got.includes("changed:twelve>eighteen"), got);
  check("and nothing else is reported", got.length === 3, got);
  const kept = [...d.shared.values()].reduce((n, c) => n + c, 0);
  const out = d.changes.reduce((n, c) => n + c.a.end - c.a.start, 0);
  check("every word of the original is kept, moved or taken out once", kept + out === words([A, B, C, R, R, R]).length, { kept, out });
}

{
  // The other way round: B moves up, away from a sentence that is rewritten where it was.
  const d = diffWords(words([A, C, B, R, R]), words([A, B, C, "A different closing sentence stands here now.", R]));
  const got = describe(d);
  check("a paragraph moved up from beside a rewrite is one move", got.some((x) => x.startsWith(`moved:${B}>`) || x.startsWith(`moved:${C}>`)), got);
  check("with no leftovers of it listed as changes", !got.some((x) => !x.startsWith("moved:") && /Payment|Either party/.test(x)), got);
}

{
  // A paragraph moved to the start of a rewritten one, with a word in common inside.
  const d = diffWords(words([B, A, "Old words here that is all."]), words([A, B, "New text is short."]));
  const moved = d.changes.filter((c) => c.kind === "moved");
  check("a move that lands at the start of a rewrite", moved.length === 1 && moved[0].oldText === B && moved[0].newText === B, describe(d));
}

{
  // As a PDF is read, a full stop is a word of its own, and the one that ends
  // the moved paragraph lines up with the one that ended the sentence it replaced.
  const dots = (ps: string[]) => words(ps.map((p) => p.replace(/\./g, " .")));
  const d = diffWords(dots([A, B, C, R, R, R]), dots([A, C, B, R, R]));
  const got = describe(d);
  const moved = d.changes.filter((c) => c.kind === "moved");
  check("a moved paragraph is one move when full stops are words of their own", moved.length === 1 && /^(Payment|Either)/.test(moved[0].oldText) && moved[0].oldText === moved[0].newText, got);
  check("and the sentence taken out is the only other change", got.length === 2 && d.changes.some((c) => c.kind === "removed" && c.oldText.replace(/\s/g, "") === R.replace(/\s/g, "")), got);
  const kept = [...d.shared.values()].reduce((n, c) => n + c, 0);
  const out = d.changes.reduce((n, c) => n + c.a.end - c.a.start, 0);
  check("with every word of the original still counted once", kept + out === dots([A, B, C, R, R, R]).length, { kept, out });
}

{
  const d = diffWords(words(["The cat sat on the mat today"]), words(["A cat ran on the mat today"]));
  check("a word kept between two small changes stays kept", describe(d).join("|") === "changed:The>A|changed:sat>ran", describe(d));
}

{
  const d = diffWords(words([A, B, C]), words([A, C, B]));
  check("a plain swap is still one move", d.changes.length === 1 && d.changes[0].kind === "moved", describe(d));
}

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
