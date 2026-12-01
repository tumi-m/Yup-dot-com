// "Clear recent" and removing the last document under "Continue editing"
// take the pressed button off the page (and, with nothing else to show, the
// whole list). Focus fell back to the top of the page; it now moves to what
// is left of the list, or on to the next control after it.
import { readFileSync } from "node:fs";
import { firstAfter } from "../components/list-focus.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Page order by number; the block holds 3 to 5.
const block = {
  contains: (n: number) => n >= 3 && n <= 5,
  compareDocumentPosition: (n: number) => (n > 3 ? 4 : 2),
};
check("the next control after the block, not one inside it", firstAfter([1, 2, 3, 4, 5, 6, 7], block) === 6);
check("controls before the block are passed over", firstAfter([1, 2], block) === null);
check("nothing after it: nowhere to go", firstAfter([4, 5], block) === null);

const tools = src("components/YourTools.tsx");
check("Clear recent: where focus goes is worked out before the button is gone",
  /function clearRecent\(\) \{[\s\S]*focusableAfter\(root\)[\s\S]*onClearRecent\(\);[\s\S]*\.focus\(\)/.test(tools) && /onClick=\{clearRecent\}/.test(tools));
const list = src("components/ContinueEditing.tsx");
check("Continue editing: the last document's removal moves focus on, not onto the row that is leaving",
  /const after = nextId \? null : focusableAfter\(rootRef\.current\);\s*await onRemove\(id\);/.test(list) && !/closest\("section"\)/.test(list));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
