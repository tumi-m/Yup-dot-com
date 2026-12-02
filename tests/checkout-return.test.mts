// Back from Paystack's checkout, a browser may show the pricing or billing
// page from its back-forward cache, exactly as it was left: the pressed
// button still spinning and every other button switched off, with no way
// to try again short of a reload. The pages clear that when they return.
import { readFileSync } from "node:fs";

let failed = 0;
function check(name: string, ok: boolean) {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
  if (!ok) failed++;
}
const src = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const billing = src("components/BillingClient.tsx");
check("a page shown again from the back-forward cache resets (pageshow, persisted)",
  /export function useResetOnReturn\(reset: \(\) => void\)[\s\S]*?if \(e\.persisted\) latest\.current\(\);[\s\S]*?addEventListener\("pageshow", onShow\)/.test(billing));
check("Manage subscription stops spinning", /useResetOnReturn\(\(\) => setLoading\(false\)\)/.test(billing));
check("Extend stops spinning", /useResetOnReturn\(\(\) => setLoading\(null\)\)/.test(billing));
check("the pricing cards' buttons come back", /useResetOnReturn\(\(\) => setLoading\(null\)\)/.test(src("components/PricingCards.tsx")));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed.");
