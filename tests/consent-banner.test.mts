// The cookie banner: a control that took keyboard focus under it stayed
// hidden there (browsers count it as in view), and a choice made in one tab
// didn't reach the others: declining left analytics on in every other open
// tab until it was reloaded, and each still asked.
import { readFileSync } from "node:fs";
import { hiddenUnderBanner } from "../lib/analytics.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}

const banner = { top: 700, bottom: 832, left: 12, right: 378 };
check("a control above the banner stays where it is", hiddenUnderBanner({ top: 600, bottom: 644, left: 40, right: 200 }, banner) === 0);
check("one under it is scrolled clear, with a little air", hiddenUnderBanner({ top: 720, bottom: 764, left: 40, right: 200 }, banner) === 76);
check("one only partly under it too", hiddenUnderBanner({ top: 680, bottom: 724, left: 40, right: 200 }, banner) === 36);
check("one beside the banner on a wide screen isn't covered", hiddenUnderBanner({ top: 720, bottom: 764, left: 400, right: 520 }, banner) === 0);

const ui = readFileSync(new URL("../components/analytics/Analytics.tsx", import.meta.url), "utf8");
check("focus moving under the banner scrolls the page", /addEventListener\("focusin", onFocus\)/.test(ui) && /hiddenUnderBanner\(target\.getBoundingClientRect\(\), el\.getBoundingClientRect\(\)\)/.test(ui));
check("…but not for the banner's own buttons, dialogs or the header", /el\.contains\(target\)\) return;/.test(ui) && /closest\('\[role="dialog"\], \[role="alertdialog"\], header'\)/.test(ui));
check("a choice in another tab is applied here", /addEventListener\("storage", fromOtherTab\)/.test(ui) && /fromOtherTab = \(e: StorageEvent\) => \{[\s\S]*?applyConsent\(choice, gaId\)[\s\S]*?else clearGaCookies\(\);[\s\S]*?setOpen\(false\);/.test(ui));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
