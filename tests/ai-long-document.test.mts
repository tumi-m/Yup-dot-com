// Chat with PDF on a long document: the browser used to send the whole text
// with every question. Over 10 MB (about 1,100 pages of CJK text) the body
// was cut, the route couldn't parse it, and every question failed with
// "Couldn't send that question.". The server only ever reads up to the
// plan's budget, so the browser now sends no more than that, and says how
// many pages the PDF has so the model still knows what it's missing.
import { z } from "zod";
import { LIMITS } from "../lib/limits.ts";
import { documentToSend, fitDocument, fitSentDocument, MAX_DOCUMENT_CHARS, pageList, questionsIn } from "../lib/ai/document.ts";

let failed = 0;
function check(name: string, ok: boolean, detail: unknown = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail !== "" ? ` (${JSON.stringify(detail)})` : ""}`);
  if (!ok) failed++;
}

/** Page-tagged text like toPagedText() makes. */
const paged = (pages: number, page: (n: number) => string) =>
  Array.from({ length: pages }, (_, i) => `[Page ${i + 1}]\n${page(i + 1)}`).join("\n\n");

// Vercel caps a function's request body at 4.5 MB, and the proxy at 10 MB.
const BODY_LIMIT = 4.5 * 1024 * 1024;
const bodyBytes = (sent: object) =>
  Buffer.byteLength(JSON.stringify({ documentName: "book.pdf", ...sent, messages: [{ role: "user", content: "Summarize" }] }));

check("the browser's budget is the largest plan's", MAX_DOCUMENT_CHARS === Math.max(...Object.values(LIMITS).map((l) => l.aiDocumentChars)));

// 2,000 pages of English (about 12.5 MB of text).
{
  const text = paged(2000, (n) => `Chapter ${n}. ` + "The quick brown fox jumps over the lazy dog. ".repeat(140));
  check("the whole book is over the proxy's 10 MB", Buffer.byteLength(text) > 10 * 1024 * 1024);
  const sent = documentToSend(text, 2000);
  check("sends at most the largest budget", sent.documentText.length <= MAX_DOCUMENT_CHARS, sent.documentText.length);
  check("sends whole pages from the start", sent.documentText.startsWith("[Page 1]\n") && /\.$/.test(sent.documentText));
  check("says how many pages the PDF has", sent.totalPages === 2000);
  check("the request fits under 4.5 MB", bodyBytes(sent) < BODY_LIMIT, bodyBytes(sent));

  // The server cuts again to each plan's budget and keeps the coverage note.
  for (const tier of ["guest", "free", "pro"] as const) {
    const fitted = fitSentDocument(sent.documentText, LIMITS[tier].aiDocumentChars, sent.totalPages);
    check(`${tier}: the model is told it has pages 1-${fitted.lastPage} of 2000`,
      fitted.truncated && fitted.totalPages === 2000 && fitted.lastPage !== null && fitted.lastPage < 2000 &&
        fitted.text.length <= LIMITS[tier].aiDocumentChars,
      { truncated: fitted.truncated, lastPage: fitted.lastPage, totalPages: fitted.totalPages });
  }
  // Same pages as when the server cut the whole text itself.
  for (const tier of ["guest", "free", "pro"] as const) {
    const before = fitDocument(text, LIMITS[tier].aiDocumentChars);
    const now = fitSentDocument(sent.documentText, LIMITS[tier].aiDocumentChars, sent.totalPages);
    check(`${tier}: reads the same pages as before`, before.text === now.text && before.lastPage === now.lastPage && before.totalPages === now.totalPages);
  }
}

// 1,100 pages of Chinese: 3 bytes a character.
{
  const text = paged(1100, () => "这是一份很长的报告，包含许多页面和数字。".repeat(160));
  check("1,100 pages of CJK text are over 10 MB", Buffer.byteLength(text) > 10 * 1024 * 1024);
  const sent = documentToSend(text, 1100);
  check("CJK: the request fits under 4.5 MB", bodyBytes(sent) < BODY_LIMIT, bodyBytes(sent));
  check("CJK: says how many pages the PDF has", sent.totalPages === 1100);
}

// Pages without text have no marker, so the count comes from the PDF itself.
{
  const text = paged(400, (n) => (n % 2 ? "Text ".repeat(800) : "Words ".repeat(800)));
  const sent = documentToSend(text, 450);
  const fitted = fitSentDocument(sent.documentText, LIMITS.pro.aiDocumentChars, sent.totalPages);
  check("the PDF's page count is used, not the last marker", fitted.totalPages === 450);
}

// Short documents go as they are, with no page count, and aren't marked cut.
{
  const text = paged(12, (n) => `Page ${n} text.`);
  const sent = documentToSend(text, 12);
  check("a short document is sent unchanged", sent.documentText === text && sent.totalPages === undefined);
  const fitted = fitSentDocument(sent.documentText, LIMITS.guest.aiDocumentChars, sent.totalPages);
  check("and is not marked as cut", !fitted.truncated && fitted.lastPage === 12 && fitted.totalPages === 12);
}

// The route accepts the page count.
{
  const schema = z.object({ documentText: z.string().min(1), totalPages: z.number().int().positive().optional() });
  const sent = documentToSend(paged(2000, () => "x".repeat(400)), 2000);
  check("the body with a page count parses", schema.safeParse(JSON.parse(JSON.stringify(sent))).success);
  const route = await import("node:fs").then((fs) => fs.readFileSync(new URL("../app/api/ai/chat/route.ts", import.meta.url), "utf8"));
  check("the route reads totalPages", /totalPages: z\.number\(\)\.int\(\)\.positive\(\)\.optional\(\)/.test(route) &&
    /fitSentDocument\(documentText, .+, totalPages, questionsIn\(messages\)\)/.test(route));
}

// A question about a page far past the budget: that page is read.
{
  const filler = "The quick brown fox jumps over the lazy dog. ".repeat(60);
  const facts: Record<number, string> = {
    700: "Early repayment: the borrower may settle the loan with a penalty of two instalments.",
    1400: "La résiliation du contrat exige un préavis de trente jours.",
    1500: "违约金为合同总额的百分之十。",
    1777: "Annexure F lists the generators at the Upington depot.",
  };
  const text = paged(2000, (n) => `Section ${n}. ${facts[n] ?? ""} ${filler}`);
  const read = (tier: "guest" | "pro", ...questions: string[]) => {
    const sent = documentToSend(text, 2000, questions);
    const fitted = fitSentDocument(sent.documentText, LIMITS[tier].aiDocumentChars, sent.totalPages, questions);
    const has = (p: number) => fitted.runs.some(([a, b]) => p >= a && p <= b) && fitted.text.includes(`[Page ${p}]\n`);
    return { sent, fitted, has };
  };
  const loan = read("guest", "What is the penalty for early repayments?");
  check("a guest's question finds page 700 of 2000", loan.has(700) && loan.fitted.text.includes(facts[700]), loan.fitted.runs);
  check("with the pages either side, and the opening ones", loan.has(699) && loan.has(701) && loan.has(1), loan.fitted.runs);
  check("within the budget, in order, whole pages", loan.fitted.text.length <= LIMITS.guest.aiDocumentChars &&
    loan.sent.documentText.length <= MAX_DOCUMENT_CHARS && loan.fitted.text.endsWith(".") &&
    [...loan.fitted.text.matchAll(/^\[Page (\d+)\]$/gm)].every((m, i, all) => i === 0 || Number(m[1]) > Number(all[i - 1][1])));
  check("the runs say exactly which pages are in the text", [...loan.fitted.text.matchAll(/^\[Page (\d+)\]$/gm)].length === loan.fitted.runs.reduce((n, [a, b]) => n + b - a + 1, 0));
  check("accents left out still match", read("guest", "preavis de resiliation ?").has(1400));
  check("Chinese is matched without spaces", read("guest", "违约金是多少？").has(1500));
  check("a page named by number is read", read("guest", "What does page 1234 say?").has(1234) && [40, 41, 42, 900].every((p) => read("guest", "Compare pp. 40-42 and 900").has(p)));
  check("a follow-up keeps the last question's pages", read("guest", "And how many are there?", "Which generators are in Upington?").has(1777));
  const summary = read("guest", "Summarise");
  check("a question that points nowhere reads from the start", summary.fitted.runs.length === 1 && summary.fitted.runs[0][0] === 1, summary.fitted.runs);
  check("so does one whose words aren't in it", read("guest", "zebra crossings?").fitted.runs.length === 1);
  const started = performance.now();
  read("pro", "What is the penalty for early repayments, and which generators are at the depot?");
  check("fast enough to run on every question", performance.now() - started < 3000, performance.now() - started);
}

// What the model and the visitor are told.
{
  check("page list", pageList([[1, 12], [340, 340], [352, 353]]) === "1-12, 340, 352-353");
  check("page list, shortened", pageList([[1, 12], [340, 340], [352, 353], [400, 401], [9, 9]], 3) === "1-12, 340, 352-353 and 3 more");
  check("the last two questions, newest first",
    questionsIn([{ role: "user", content: "a" }, { role: "assistant", content: "x" }, { role: "user", content: "b" }, { role: "assistant", content: "y" }, { role: "user", content: "c" }]).join() === "c,b");
}

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll long document checks passed.");
