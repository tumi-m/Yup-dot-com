/**
 * The word-level difference between two documents, taken over the whole
 * document rather than page by page, so text that moved to another page (a
 * paragraph added above it, a page taken out) still lines up. Runs of words
 * taken out in one place and put back in another are reported as moved.
 *
 * jsdiff's Myers diff does the work. On two long and very different files
 * it gives up after a time limit; the lines are then lined up first and the
 * words compared within the lines that differ, which is far quicker.
 */
import { diffArrays } from "diff";
import { joinWords, sameWord, type Word } from "./words";

/** `start` to one before `end`, in one document's words; empty where nothing was there. */
export interface Range {
  start: number;
  end: number;
}

export type ChangeKind = "changed" | "added" | "removed" | "moved" | "picture";

export interface Change {
  kind: ChangeKind;
  /** Words in the original: taken out, changed or moved from. Empty (where it would be) for an addition. */
  a: Range;
  /** Words in the changed version: put in, changed or moved to. Empty for a removal. */
  b: Range;
  /** The words as read, for the list and the report. */
  oldText: string;
  newText: string;
  /** Pages, 0-indexed, where it shows in each file: null where the file has no page for it. */
  oldPage: number | null;
  newPage: number | null;
  /** A picture or drawing that looks different: the areas, in displayed points. */
  areas?: { a: AreaBox[]; b: AreaBox[] };
}

export interface AreaBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WordDiff {
  changes: Change[];
  /** Words left as they were, by page pair: "pageA:pageB" → how many. */
  shared: Map<string, number>;
  /** Words lined up through their lines, after the word diff ran out of time. */
  coarse: boolean;
}

/** A run of one kind of step through both word lists. */
interface Step {
  kind: "same" | "removed" | "added";
  count: number;
}

/** Moved: at least this many words alike, so a repeated "the" or "1" isn't a move. */
const MOVE_WORDS = 3;
const MOVE_CHARS = 12;

/** How long the word diff may take before the lines are lined up first. */
export const WORD_DIFF_MS = 4000;

/** A diff of two long files that have little in common is not worth refining word by word beyond this. */
const REFINE_LIMIT = 4_000_000;

function steps<T>(a: T[], b: T[], same: (x: T, y: T) => boolean, timeout: number): Step[] | null {
  const parts = diffArrays(a, b, { comparator: same, timeout });
  if (!parts) return null;
  return parts.map((p) => ({ kind: p.added ? "added" : p.removed ? "removed" : "same", count: p.count }));
}

/** Lines of words, for lining up whole lines first. */
function linesOf(words: Word[]): { key: string; start: number; end: number }[] {
  const out: { key: string; start: number; end: number }[] = [];
  words.forEach((w, i) => {
    const last = out[out.length - 1];
    if (last && words[last.start].line === w.line) {
      last.key += ` ${w.key.replace(/-/g, "")}`;
      last.end = i + 1;
    } else {
      out.push({ key: w.key.replace(/-/g, ""), start: i, end: i + 1 });
    }
  });
  return out;
}

/**
 * Lines lined up first, then the words within each run of lines that
 * differ: a word added in a paragraph rewraps every line after it, and
 * those lines then line up word by word.
 */
function coarseSteps(a: Word[], b: Word[], timeout: number): Step[] {
  const la = linesOf(a);
  const lb = linesOf(b);
  const lineSteps = steps(la, lb, (x, y) => x.key === y.key, timeout) ?? [
    { kind: "removed", count: la.length },
    { kind: "added", count: lb.length },
  ];
  const out: Step[] = [];
  const add = (kind: Step["kind"], count: number) => {
    if (!count) return;
    const last = out[out.length - 1];
    if (last?.kind === kind) last.count += count;
    else out.push({ kind, count });
  };
  let i = 0;
  let j = 0;
  for (let k = 0; k < lineSteps.length; k++) {
    const s = lineSteps[k];
    if (s.kind === "same") {
      const words = la[i + s.count - 1].end - la[i].start;
      add("same", words);
      i += s.count;
      j += s.count;
      continue;
    }
    // A run of differing lines on both sides, refined word by word.
    let removed = 0;
    let added = 0;
    while (k < lineSteps.length && lineSteps[k].kind !== "same") {
      if (lineSteps[k].kind === "removed") removed += lineSteps[k].count;
      else added += lineSteps[k].count;
      k++;
    }
    k--;
    const wa = removed ? a.slice(la[i].start, la[i + removed - 1].end) : [];
    const wb = added ? b.slice(lb[j].start, lb[j + added - 1].end) : [];
    const inner = wa.length && wb.length && wa.length * wb.length <= REFINE_LIMIT ? steps(wa, wb, sameWord, timeout) : null;
    if (inner) for (const st of inner) add(st.kind, st.count);
    else {
      add("removed", wa.length);
      add("added", wb.length);
    }
    i += removed;
    j += added;
  }
  return out;
}

/** A stray match: at most this many words and letters, with at least STRAY_BESIDE changed words on each side. */
const STRAY_WORDS = 2;
const STRAY_CHARS = 6;
const STRAY_BESIDE = 4;

/**
 * A short word both files happen to have ("is", "of the") in the middle of
 * text that was rewritten is not something left as it was: lining up on it
 * cuts one change into pieces, and a paragraph that moved next to another
 * change no longer reads as one run. Such matches count as taken out and put
 * in with the changes round them.
 */
function mergeStrayMatches(path: Step[], a: Word[]): Step[] {
  /** Changed words in the run of changes next to step `k`, going `dir`. */
  const beside = (k: number, dir: 1 | -1) => {
    let n = 0;
    for (let m = k + dir; m >= 0 && m < path.length && path[m].kind !== "same"; m += dir) n += path[m].count;
    return n;
  };
  const out: Step[] = [];
  let i = 0;
  path.forEach((s, k) => {
    const stray =
      s.kind === "same" &&
      s.count <= STRAY_WORDS &&
      a.slice(i, i + s.count).reduce((n, w) => n + w.key.length, 0) <= STRAY_CHARS &&
      beside(k, -1) >= STRAY_BESIDE &&
      beside(k, 1) >= STRAY_BESIDE;
    if (stray) out.push({ kind: "removed", count: s.count }, { kind: "added", count: s.count });
    else out.push(s);
    if (s.kind !== "added") i += s.count;
  });
  return out;
}

/** The page a range shows on: its first word's, or the word it would come before. */
export function pageAt(words: Word[], r: Range): number | null {
  if (!words.length) return null;
  if (r.start < r.end) return words[r.start].page;
  return words[Math.min(r.start, words.length - 1)].page;
}

const keyOf = (words: Word[], r: Range) => words.slice(r.start, r.end).map((w) => w.key.replace(/-/g, "")).join(" ");

/** What changed between the words of the original (`a`) and the changed version (`b`). */
export function diffWords(a: Word[], b: Word[], opts: { timeout?: number } = {}): WordDiff {
  const timeout = opts.timeout ?? WORD_DIFF_MS;
  let coarse = false;
  let path = steps(a, b, sameWord, timeout);
  if (!path) {
    coarse = true;
    path = coarseSteps(a, b, timeout);
  }

  path = mergeStrayMatches(path, a);

  const shared = new Map<string, number>();
  const changes: Change[] = [];
  let i = 0;
  let j = 0;
  let k = 0;
  while (k < path.length) {
    const s = path[k];
    if (s.kind === "same") {
      for (let n = 0; n < s.count; n++) {
        const key = `${a[i + n].page}:${b[j + n].page}`;
        shared.set(key, (shared.get(key) ?? 0) + 1);
      }
      i += s.count;
      j += s.count;
      k++;
      continue;
    }
    // Removals and additions next to each other are one change.
    const ra: Range = { start: i, end: i };
    const rb: Range = { start: j, end: j };
    while (k < path.length && path[k].kind !== "same") {
      if (path[k].kind === "removed") ra.end = i += path[k].count;
      else rb.end = j += path[k].count;
      k++;
    }
    const kind = ra.start === ra.end ? "added" : rb.start === rb.end ? "removed" : "changed";
    changes.push({
      kind,
      a: ra,
      b: rb,
      oldText: joinWords(a.slice(ra.start, ra.end)),
      newText: joinWords(b.slice(rb.start, rb.end)),
      oldPage: pageAt(a, ra),
      newPage: pageAt(b, rb),
    });
  }
  return { changes: findMoves(changes, a, b, shared), shared, coarse };
}

/**
 * A run taken out in one place and the same run put in elsewhere is a move:
 * one change, kept where it was in the original, that says where it went.
 * The run may also start or end a change at the other place (a paragraph
 * moved to just before a sentence that was rewritten): that change keeps
 * the rest.
 */
function findMoves(changes: Change[], a: Word[], b: Word[], shared: Map<string, number>): Change[] {
  const added = new Map<string, number[]>();
  changes.forEach((c, n) => {
    if (c.kind !== "added") return;
    const key = keyOf(b, c.b);
    added.set(key, [...(added.get(key) ?? []), n]);
  });
  const gone = new Set<number>();
  const long = (words: Word[], r: Range) => r.end - r.start >= MOVE_WORDS && keyOf(words, r).length >= MOVE_CHARS;
  for (const c of changes) {
    if (c.kind !== "removed" || !long(a, c.a)) continue;
    const key = keyOf(a, c.a);
    const match = added.get(key)?.find((n) => !gone.has(n));
    if (match === undefined) continue;
    gone.add(match);
    const to = changes[match];
    c.kind = "moved";
    c.b = to.b;
    c.newText = to.newText;
    c.newPage = to.newPage;
  }

  /** What is left of a change once part of one side has gone to a move. */
  const settle = (c: Change) => {
    c.kind = c.a.start === c.a.end ? "added" : c.b.start === c.b.end ? "removed" : "changed";
    c.oldText = joinWords(a.slice(c.a.start, c.a.end));
    c.newText = joinWords(b.slice(c.b.start, c.b.end));
    c.oldPage = pageAt(a, c.a);
    c.newPage = pageAt(b, c.b);
  };
  /** Where `run` (of `from`) starts or ends `inside` (of `words`): that part of it, or null. */
  const atEdge = (from: Word[], run: Range, words: Word[], inside: Range): Range | null => {
    const n = run.end - run.start;
    if (inside.end - inside.start < n) return null;
    const key = keyOf(from, run);
    const head = { start: inside.start, end: inside.start + n };
    if (keyOf(words, head) === key) return head;
    const tail = { start: inside.end - n, end: inside.end };
    return keyOf(words, tail) === key ? tail : null;
  };
  const cut = (r: Range, part: Range): Range => (part.start === r.start ? { start: part.end, end: r.end } : { start: r.start, end: part.start });

  /**
   * A change as it is, and with one or two of the unchanged words after or
   * before it taken in on both sides: the full stop that ends a moved
   * sentence lines up with the one that ended the sentence it replaced, and
   * the move is found only with it.
   */
  const reach = changes.map((c) => ({ a: { ...c.a }, b: { ...c.b } }));
  const reaches = (m: number): { a: Range; b: Range }[] => {
    const x = changes[m];
    const out = [{ a: x.a, b: x.b }];
    if (x.a.end === reach[m].a.end && x.b.end === reach[m].b.end) {
      const room = Math.min((reach[m + 1]?.a.start ?? a.length) - x.a.end, (reach[m + 1]?.b.start ?? b.length) - x.b.end, 2);
      for (let k = 1; k <= room; k++) out.push({ a: { start: x.a.start, end: x.a.end + k }, b: { start: x.b.start, end: x.b.end + k } });
    }
    if (x.a.start === reach[m].a.start && x.b.start === reach[m].b.start) {
      const room = Math.min(x.a.start - (reach[m - 1]?.a.end ?? 0), x.b.start - (reach[m - 1]?.b.end ?? 0), 2);
      for (let k = 1; k <= room; k++) out.push({ a: { start: x.a.start - k, end: x.a.end }, b: { start: x.b.start - k, end: x.b.end } });
    }
    return out;
  };
  /** Takes the words of `r` into change `m`: they no longer count as left as they were. */
  const grow = (m: number, r: { a: Range; b: Range }) => {
    const x = changes[m];
    const lead = x.a.start - r.a.start;
    const trail = r.a.end - x.a.end;
    for (let k = 0; k < lead; k++) unshare(r.a.start + k, r.b.start + k);
    for (let k = 0; k < trail; k++) unshare(x.a.end + k, x.b.end + k);
    x.a = { ...r.a };
    x.b = { ...r.b };
    reach[m] = { a: { ...r.a }, b: { ...r.b } };
  };
  const unshare = (i: number, j: number) => {
    const key = `${a[i].page}:${b[j].page}`;
    shared.set(key, (shared.get(key) ?? 1) - 1);
  };

  /** Moves found in a change's own side, listed with it: before it, or after. */
  const before = new Map<Change, Change[]>();
  const after = new Map<Change, Change[]>();
  changes.forEach((c, n) => {
    if (gone.has(n)) return;
    if (c.kind === "removed" && long(a, c.a)) {
      // Taken out here; put in at the start or end of a change elsewhere.
      for (const [m, x] of changes.entries()) {
        if (x.kind !== "changed") continue;
        const r = reaches(m).find((r) => atEdge(a, c.a, b, r.b));
        if (!r) continue;
        grow(m, r);
        const part = atEdge(a, c.a, b, x.b)!;
        c.kind = "moved";
        c.b = part;
        c.newText = joinWords(b.slice(part.start, part.end));
        c.newPage = pageAt(b, part);
        x.b = cut(x.b, part);
        settle(x);
        break;
      }
    } else if (c.kind === "added" && long(b, c.b)) {
      // Put in here; taken out of the start or end of a change elsewhere. Listed where it was.
      for (const [m, x] of changes.entries()) {
        if (x.kind !== "changed") continue;
        const r = reaches(m).find((r) => atEdge(b, c.b, a, r.a));
        if (!r) continue;
        grow(m, r);
        const part = atEdge(b, c.b, a, x.a)!;
        const moved: Change = { kind: "moved", a: part, b: c.b, oldText: joinWords(a.slice(part.start, part.end)), newText: c.newText, oldPage: pageAt(a, part), newPage: c.newPage };
        if (part.start === x.a.start) before.set(x, [...(before.get(x) ?? []), moved]);
        else after.set(x, [moved, ...(after.get(x) ?? [])]);
        x.a = cut(x.a, part);
        settle(x);
        gone.add(n);
        break;
      }
    }
  });
  // What a change still starts or ends with on both sides was left as it was.
  const keep = (i: number, j: number) => {
    const key = `${a[i].page}:${b[j].page}`;
    shared.set(key, (shared.get(key) ?? 0) + 1);
  };
  for (const c of changes) {
    if (c.kind !== "changed") continue;
    const from = { a: c.a.start, b: c.b.start };
    while (c.a.start < c.a.end && c.b.start < c.b.end && sameWord(a[c.a.start], b[c.b.start])) keep(c.a.start++, c.b.start++);
    while (c.a.start < c.a.end && c.b.start < c.b.end && sameWord(a[c.a.end - 1], b[c.b.end - 1])) keep(--c.a.end, --c.b.end);
    if (from.a !== c.a.start || from.b !== c.b.start || c.oldText !== joinWords(a.slice(c.a.start, c.a.end))) settle(c);
  }
  const empty = (c: Change) => c.a.start === c.a.end && c.b.start === c.b.end;
  return changes.flatMap((c, n) => (gone.has(n) ? [] : [...(before.get(c) ?? []), ...(empty(c) ? [] : [c]), ...(after.get(c) ?? [])]));
}
