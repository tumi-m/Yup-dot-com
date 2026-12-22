import { LIMITS } from "../limits";

/**
 * Fits page-tagged document text ("[Page N]" markers, see lib/pdf/parse.ts)
 * into a character budget by keeping whole pages, so the model can say
 * honestly which pages it read. A document over the budget keeps the pages
 * that bear on the question, wherever they are, with the opening pages for
 * context; without a question to go by, it is read from the start.
 */
export interface FittedDocument {
  text: string;
  /** Pages included, as runs of [first, last]; empty when the text has no page markers. */
  runs: [number, number][];
  /** Last page included, or null when the text has no page markers. */
  lastPage: number | null;
  totalPages: number | null;
  truncated: boolean;
}

interface Page {
  page: number;
  text: string;
}

function splitPages(text: string): Page[] {
  const starts: { index: number; page: number }[] = [];
  for (const m of text.matchAll(/^\[Page (\d+)\]$/gm)) starts.push({ index: m.index!, page: Number(m[1]) });
  return starts.map((s, i) => ({ page: s.page, text: text.slice(s.index, starts[i + 1]?.index ?? text.length) }));
}

function runsOf(pages: Page[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const { page } of pages) {
    const last = runs[runs.length - 1];
    if (last && page <= last[1] + 1) last[1] = Math.max(last[1], page);
    else runs.push([page, page]);
  }
  return runs;
}

/* ------------------------------------------------------------------ */
/* Which pages bear on a question                                      */
/* ------------------------------------------------------------------ */

// Words that say nothing about where to look, including what people call
// the document itself and what they ask to have done with it.
const EMPTY_WORDS = new Set(
  ("the and for are was were has have had does did can could should would will with from into about this that these those there their they them " +
    "what when where which who whom whose why how many much any all some not but you your our its his her him she let tell give show find list say says said " +
    "make please summary summarise summarize summarised summarized overview explain describe main key important points point action items item " +
    "numbers number dates date document pdf file page pages text section sections more also than then just get").split(" ")
);

// Scripts written without spaces between words are matched by pairs of characters.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu;

/** Lower case, without the accents people leave out when they type. */
function plain(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
}

interface Term {
  text: string;
  /** Counts only at the start of a word. */
  word: boolean;
}

/** The most terms one question looks for. */
const MAX_TERMS = 40;

function termsOf(question: string): Term[] {
  const terms = new Map<string, Term>();
  const spaced = plain(question).replace(UNSPACED, (run) => {
    const chars = [...run];
    if (chars.length === 1) terms.set(run, { text: run, word: false });
    for (let i = 0; i + 1 < chars.length; i++) terms.set(chars[i] + chars[i + 1], { text: chars[i] + chars[i + 1], word: false });
    return " ";
  });
  for (const word of spaced.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    if (EMPTY_WORDS.has(word) || (word.length < 3 && !/\d/.test(word))) continue;
    // "refunds", "refunded" and "refunding" all look for "refund".
    const stem = word.replace(/(?:ing|ies|ed|es|s|y)$/, "");
    const text = stem.length >= 4 ? stem : word;
    terms.set(text, { text, word: true });
  }
  return [...terms.values()].slice(0, MAX_TERMS);
}

const WORD_CHAR = /[\p{L}\p{M}\p{N}]/u;

function occurrences(page: string, { text, word }: Term): number {
  let n = 0;
  for (let at = page.indexOf(text); at >= 0; at = page.indexOf(text, at + text.length)) {
    if (!word || at === 0 || !WORD_CHAR.test(page[at - 1])) n++;
  }
  return n;
}

/** A question about more pages than this names a part of the document, not pages to fetch. */
const MAX_NAMED_PAGES = 60;

/** Pages the question names: "page 12", "pp. 40-44", "pages 3 and 9". */
function namedPages(question: string): Set<number> {
  const named = new Set<number>();
  for (const m of question.matchAll(/(?:^|[^\p{L}])(?:pages?|pp?|pg)\.?\s*(\d{1,6}(?:\s*(?:-|–|—|to|and|&|,)\s*\d{1,6})*)/giu)) {
    for (const part of m[1].split(/\s*(?:and|&|,)\s*/i)) {
      const [from, to = from] = part.split(/\s*(?:-|–|—|to)\s*/i).map(Number);
      for (let p = from; p <= to && named.size < MAX_NAMED_PAGES; p++) named.add(p);
    }
  }
  return named;
}

/** An earlier question counts for this much of the newest one ("and in 2024?"). */
const EARLIER = 0.4;

/**
 * How much each page bears on the questions (newest first): the words they
 * use, rarer ones counting for more, evened out for page length (BM25).
 * Null when nothing in them points anywhere.
 */
function relevance(pages: Page[], questions: string[]): number[] | null {
  const scores = new Array<number>(pages.length).fill(0);
  const bodies = pages.map((p) => plain(p.text));
  const mean = bodies.reduce((n, b) => n + b.length, 0) / pages.length || 1;
  let any = false;
  questions.forEach((question, q) => {
    const weight = EARLIER ** q;
    for (const term of termsOf(question)) {
      const counts = bodies.map((b) => occurrences(b, term));
      const found = counts.reduce((n, c) => n + (c ? 1 : 0), 0);
      // On most pages, it says nothing about which one to read.
      if (!found || found > Math.max(3, pages.length * 0.6)) continue;
      any = true;
      const rarity = Math.log(1 + (pages.length - found + 0.5) / (found + 0.5));
      counts.forEach((c, i) => {
        if (c) scores[i] += (weight * rarity * c * 2.2) / (c + 1.2 * (0.4 + (0.6 * bodies[i].length) / mean));
      });
    }
  });
  const named = namedPages(questions[0] ?? "");
  pages.forEach((p, i) => {
    if (named.has(p.page)) {
      scores[i] += 1000;
      any = true;
    }
  });
  return any ? scores : null;
}

/** The share of the budget the opening pages may take before the relevant ones. */
const OPENING_SHARE = 0.1;

/** The pages to read, in document order, or null to read from the start. */
function pickPages(pages: Page[], maxChars: number, questions: string[]): Page[] | null {
  const scores = relevance(pages, questions);
  if (!scores) return null;
  const taken = new Set<number>();
  let left = maxChars;
  const take = (i: number) => {
    if (i < 0 || i >= pages.length || taken.has(i) || pages[i].text.length > left) return;
    taken.add(i);
    left -= pages[i].text.length;
  };
  // What the document is: its title, parties and contents.
  for (let i = 0, used = 0; i < pages.length; i++) {
    used += pages[i].text.length;
    if (used > maxChars * OPENING_SHARE) break;
    take(i);
  }
  const ranked = scores.map((score, i) => ({ score, i })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score || a.i - b.i);
  // Each with the page after it and before it: answers run over the edge of a page.
  for (const { i } of ranked) {
    take(i);
    if (taken.has(i)) {
      take(i + 1);
      take(i - 1);
    }
  }
  // Not one page that matters fits whole.
  if (!ranked.some((r) => taken.has(r.i))) return null;
  // Room left over goes to the document from its start.
  for (let i = 0; i < pages.length; i++) take(i);
  return [...taken].sort((a, b) => a - b).map((i) => pages[i]);
}

/* ------------------------------------------------------------------ */

/** `questions`: what was asked, newest first; decides which pages of a long document are kept. */
export function fitDocument(text: string, maxChars: number, questions: string[] = []): FittedDocument {
  const pages = splitPages(text);
  const totalPages = pages.length ? pages[pages.length - 1].page : null;

  if (text.length <= maxChars) return { text, runs: runsOf(pages), lastPage: totalPages, totalPages, truncated: false };
  if (!pages.length) return { text: text.slice(0, maxChars), runs: [], lastPage: null, totalPages: null, truncated: true };

  let kept = pickPages(pages, maxChars, questions);
  if (!kept) {
    kept = [];
    let used = 0;
    for (const p of pages) {
      used += p.text.length;
      if (used > maxChars) break;
      kept.push(p);
    }
  }
  // Even the first page is over budget: keep what fits of it.
  if (!kept.length) return { text: text.slice(0, maxChars), runs: [[pages[0].page, pages[0].page]], lastPage: pages[0].page, totalPages, truncated: true };
  return {
    text: kept.map((p) => p.text).join("").trimEnd(),
    runs: runsOf(kept),
    lastPage: kept[kept.length - 1].page,
    totalPages,
    truncated: true,
  };
}

/** The most document text any plan reads. The browser never sends more. */
export const MAX_DOCUMENT_CHARS = Math.max(...Object.values(LIMITS).map((l) => l.aiDocumentChars));

export interface SentDocument {
  documentText: string;
  /** The PDF's page count, set only when the text leaves pages out. */
  totalPages?: number;
}

/**
 * What the browser sends with each question: whole pages up to the largest
 * plan's budget. The server reads no more than that, and a long PDF's full
 * text went over the request size limit, so every question failed.
 */
export function documentToSend(text: string, pageCount: number, questions: string[] = []): SentDocument {
  const fitted = fitDocument(text, MAX_DOCUMENT_CHARS, questions);
  return fitted.truncated ? { documentText: fitted.text, totalPages: pageCount } : { documentText: text };
}

/**
 * Fits what the browser sent to the plan's budget. When the browser already
 * left pages out, the model is still told how many pages the PDF has.
 */
export function fitSentDocument(text: string, maxChars: number, totalPages?: number, questions: string[] = []): FittedDocument {
  const fitted = fitDocument(text, maxChars, questions);
  if (!totalPages) return fitted;
  return { ...fitted, totalPages: Math.max(totalPages, fitted.totalPages ?? 0), truncated: true };
}

/** The last two questions of a conversation, newest first: what a long document's pages are picked by. */
export function questionsIn(messages: { role: string; content: string }[]): string[] {
  return messages.filter((m) => m.role === "user").slice(-2).reverse().map((m) => m.content);
}

/** "1-12, 340-352", at most `most` runs and then how many pages more. */
export function pageList(runs: [number, number][], most = Infinity): string {
  const shown = runs.slice(0, most).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
  const more = runs.slice(most).reduce((n, [a, b]) => n + b - a + 1, 0);
  return more ? `${shown} and ${more} more` : shown;
}
