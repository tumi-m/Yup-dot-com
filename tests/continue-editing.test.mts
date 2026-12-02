// "Continue editing": documents edited without an account are listed so a
// visitor can find them again. The list reads their details without their
// bytes, newest first, and says plainly when each was last changed.
import { docTitle, editedLabel, localDocHref, pagesLabel, recentDocs } from "../lib/local-docs.ts";
import { listLocalDocSummaries } from "../lib/local-store.ts";

let pass = 0;
let total = 0;
function check(name: string, ok: boolean, extra?: unknown) {
  total++;
  if (ok) pass++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && extra !== undefined ? `  → ${JSON.stringify(extra)}` : ""}`);
}

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

check("just now", editedLabel(NOW - 20_000, NOW) === "Edited just now");
check("a clock a little ahead reads as just now", editedLabel(NOW + 5_000, NOW) === "Edited just now");
check("minutes", editedLabel(NOW - 5 * MIN, NOW) === "Edited 5 min ago");
check("one hour", editedLabel(NOW - HOUR, NOW) === "Edited 1 hour ago");
check("hours", editedLabel(NOW - 3 * HOUR - 10 * MIN, NOW) === "Edited 3 hours ago");
check("yesterday", editedLabel(NOW - DAY - HOUR, NOW) === "Edited yesterday");
check("days", editedLabel(NOW - 4 * DAY, NOW) === "Edited 4 days ago");
{
  const label = editedLabel(NOW - 30 * DAY, NOW, "en-GB");
  check("older: the date", label === "Edited 31 Oct 2026", label);
}

// From a day on, the calendar counts (in this device's time), not blocks of 24 hours.
{
  const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m).getTime();
  const wed = at(25, 9);
  check("Monday morning's edit is 2 days ago on Wednesday morning, not yesterday", editedLabel(at(23, 10), wed) === "Edited 2 days ago", editedLabel(at(23, 10), wed));
  check("…and Tuesday's, a full day back, is yesterday", editedLabel(at(24, 8), wed) === "Edited yesterday", editedLabel(at(24, 8), wed));
  check("late last night, just after midnight: still hours", editedLabel(at(24, 23, 30), at(25, 0, 30)) === "Edited 1 hour ago");
  check("six calendar days back is days, seven is the date", editedLabel(at(19, 23), wed) === "Edited 6 days ago" && /^Edited .*2026$/.test(editedLabel(at(18, 23), wed)), [editedLabel(at(19, 23), wed), editedLabel(at(18, 23), wed)]);
}

check("pages", pagesLabel(1) === "1 page" && pagesLabel(12) === "12 pages");
check("the title drops .pdf", docTitle("Lease.PDF") === "Lease");
check("…and is never empty", docTitle(".pdf") === "Untitled" && docTitle("  ") === "Untitled");
check("the link opens the on-device editor", localDocHref("ab-12") === "/edit/ab-12");
check("…with an odd id kept to one path part", localDocHref("a/b") === "/edit/a%2Fb");

{
  const docs = [
    { id: "old", name: "a.pdf", pageCount: 1, size: 10, updatedAt: NOW - DAY },
    { id: "new", name: "b.pdf", pageCount: 2, size: 10, updatedAt: NOW },
    { id: "", name: "c.pdf", pageCount: 1, size: 10, updatedAt: NOW },
    { id: "mid", name: "d.pdf", pageCount: 3, size: 10, updatedAt: NOW - HOUR },
    { id: "nan", name: "e.pdf", pageCount: 3, size: 10, updatedAt: Number.NaN },
  ];
  const list = recentDocs(docs, 2);
  check("newest first, cut to the limit, broken entries skipped", JSON.stringify(list.map((d) => d.id)) === JSON.stringify(["new", "mid"]), list);
}

// Reading the list from IndexedDB: a cursor over the documents.
const g = globalThis as { indexedDB?: unknown };
function fakeDb(values: unknown[]) {
  return {
    open() {
      const req: { result?: unknown; onsuccess?: () => void; onupgradeneeded?: () => void; onerror?: () => void } = {};
      req.result = {
        objectStoreNames: { contains: () => true },
        close() {},
        transaction() {
          const t: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; error: unknown; objectStore: () => unknown } = {
            error: null,
            objectStore: () => ({
              openCursor() {
                const r: { result: unknown; onsuccess?: () => void } = { result: null };
                let i = 0;
                const step = () => {
                  if (i < values.length) {
                    r.result = { value: values[i], continue: () => setTimeout(step, 0) };
                    i++;
                    r.onsuccess?.();
                  } else {
                    r.result = null;
                    r.onsuccess?.();
                    setTimeout(() => t.oncomplete?.(), 0);
                  }
                };
                setTimeout(step, 0);
                return r;
              },
            }),
          };
          return t;
        },
      };
      setTimeout(() => req.onsuccess?.(), 0);
      return req;
    },
  };
}
g.indexedDB = fakeDb([
  { id: "1", name: "Old.pdf", pageCount: 1, bytes: new Uint8Array(100), updatedAt: NOW - DAY },
  { id: "2", name: "New.pdf", pageCount: 4, bytes: new Uint8Array(2048), updatedAt: NOW },
]);
{
  const list = await listLocalDocSummaries();
  check("the list comes back newest first", JSON.stringify(list.map((d) => d.id)) === JSON.stringify(["2", "1"]), list);
  check("…with each file's size, not its bytes", list[0].size === 2048 && !("bytes" in list[0]), list[0]);
}
g.indexedDB = {
  open() {
    throw new DOMException("The operation is insecure.", "SecurityError");
  },
};
{
  let threw = false;
  await listLocalDocSummaries().catch(() => (threw = true));
  check("site data blocked: the promise rejects (the list then shows nothing)", threw);
}

// A long file name is cut short; it must not widen the page on a phone.
{
  const { readFileSync } = await import("node:fs");
  const pickUp = readFileSync(new URL("../components/landing/PickUp.tsx", import.meta.url), "utf8");
  const list = readFileSync(new URL("../components/ContinueEditing.tsx", import.meta.url), "utf8");
  check("the home page's columns can shrink below their content", /grid grid-cols-1 /.test(pickUp) && pickUp.includes("lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]"));
  check("the document's name truncates inside a shrinkable link", /min-w-0 flex-1[^"]*"[\s\S]*block truncate/.test(list));
}

console.log(`\n${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
