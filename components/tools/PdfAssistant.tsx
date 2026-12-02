"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, FileText, RotateCcw, Sparkles, Square, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToolDropzone } from "@/components/ui/dropzone";
import { ENTER, ENTER_T, InlineError, SUCCESS, staggerDelay } from "@/components/motion/primitives";
import { scrollBehavior, useFocusNext } from "@/components/motion/focus";
import { cn, formatBytes } from "@/lib/utils";
import { friendlyPdfError } from "@/lib/pdf/errors";
import { useSearchParams } from "next/navigation";
import { formatLimitBytes, limitsFor, type Tier } from "@/lib/limits";
import { handoffToFile, takeHandoff } from "@/lib/local-store";
import { UpgradeDialog } from "@/components/upsell/Upsell";
import { trackToolUsed } from "@/lib/analytics";
import { fitHistory, MAX_MESSAGE_CHARS } from "@/lib/ai/history";
import { documentToSend, fitSentDocument } from "@/lib/ai/document";
import { parseMarkdown, type MdBlock } from "@/lib/ai/markdown";
import { emptyMessage } from "./file-pick";
import { ErrorHelp } from "./ErrorHelp";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

interface LoadedDoc {
  name: string;
  size: number;
  pages: number;
  /** What each question sends: whole pages, up to what any plan reads. */
  text: string;
  /** The page count, sent when `text` leaves pages out. */
  totalPages?: number;
}

const SUGGESTIONS = [
  "Summarise",
  "Key numbers and dates",
  "Action items",
];

/** Minimal, safe Markdown (lib/ai/markdown.ts): headings, lists, tables, bold, inline code. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? (
          <strong key={i}>{p.slice(2, -2)}</strong>
        ) : p.startsWith("`") && p.endsWith("`") ? (
          <code key={i} className="rounded bg-secondary px-1 py-0.5 text-[0.85em]">{p.slice(1, -1)}</code>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        )
      )}
    </>
  );
}

function Markdown({ text }: { text: string }) {
  return <Blocks blocks={parseMarkdown(text)} />;
}

function Blocks({ blocks, nested = false }: { blocks: MdBlock[]; nested?: boolean }) {
  return (
    <>
      {blocks.map((b, i) => {
        if (b.type === "heading") return <p key={i} className="mt-3 font-semibold"><Inline text={b.text} /></p>;
        if (b.type === "paragraph") return <p key={i} className="my-1.5 leading-relaxed"><Inline text={b.text} /></p>;
        if (b.type === "table") {
          return (
            <div key={i} className="my-2 overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-border">
                    {b.head.map((c, j) => (
                      <th key={j} scope="col" className="px-2 py-1.5 font-semibold"><Inline text={c} /></th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {b.rows.map((row, j) => (
                    <tr key={j} className="border-b border-border/60 last:border-0">
                      {row.map((c, k) => (
                        <td key={k} className="px-2 py-1.5 align-top"><Inline text={c} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        const className = cn(nested ? "my-1" : "my-2", "space-y-1 pl-5", b.ordered ? "list-decimal" : "list-disc");
        const items = b.items.map((it, j) => (
          <li key={j}>
            <Inline text={it.text} />
            {it.children.length > 0 && <Blocks blocks={it.children} nested />}
          </li>
        ));
        // The model's own first number, so a list split by a paragraph keeps counting.
        return b.ordered ? (
          <ol key={i} start={b.start} className={className}>{items}</ol>
        ) : (
          <ul key={i} className={className}>{items}</ul>
        );
      })}
    </>
  );
}

export function PdfAssistant({ tier = "guest" }: { tier?: Tier }) {
  const params = useSearchParams();
  const [upsell, setUpsell] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [pagesRead, setPagesRead] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const questionRef = useRef<HTMLTextAreaElement | null>(null);
  /** Where focus goes when the view it was in is swapped out. */
  const { next: focusNext, focusRef } = useFocusNext<"question" | "choose">();

  const [doc, setDoc] = useState<LoadedDoc | null>(null);
  const [parsing, setParsing] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  /** The finished answer, read out once instead of word by word. */
  const [announce, setAnnounce] = useState("");
  const [error, setError] = useState<{ message: string; needsLogin?: boolean } | null>(null);

  useEffect(() => {
    if (params.get("handoff") !== "1") return;
    takeHandoff()
      .then((files) => files[0] && loadFile(handoffToFile(files[0])))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Answers left today, shown before the first question.
  const docLoaded = !!doc;
  useEffect(() => {
    if (!docLoaded) return;
    let live = true;
    fetch("/api/ai/chat", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (live && typeof d?.remaining === "number") setRemaining(d.remaining);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [docLoaded]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: scrollBehavior() });
  }, [messages]);

  /** The file an error is about, so the tool that fixes it (Unlock, OCR or Repair PDF) opens with it. */
  const [failed, setFailed] = useState<File | null>(null);

  /** `chosen`: picked or dropped here, so focus follows it into the chat. */
  async function loadFile(file: File | undefined, chosen = false) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setError({ message: "Please choose a PDF file." });
      return;
    }
    const empty = emptyMessage([file]);
    if (empty) {
      setError({ message: empty });
      return;
    }
    const limits = limitsFor(tier);
    if (file.size > limits.maxFileBytes) {
      setError({ message: `${file.name} is over ${formatLimitBytes(limits.maxFileBytes)}, the limit on your plan.` });
      return;
    }
    setError(null);
    setFailed(null);
    setParsing(true);
    // The Choose button steps aside while the file is read; it or the question box gets focus after.
    if (chosen) focusNext.current = "choose";
    try {
      const { parseDocument, toPagedText } = await import("@/lib/pdf/parse");
      const parsed = await parseDocument(new Uint8Array(await file.arrayBuffer()));
      if (parsed.likelyScanned) {
        setError({ message: "This looks like a scanned PDF. Run OCR PDF on it first." });
        setFailed(file);
        return;
      }
      if (chosen) focusNext.current = "question";
      const sent = documentToSend(toPagedText(parsed), parsed.pageCount);
      setDoc({ name: file.name, size: file.size, pages: parsed.pageCount, text: sent.documentText, totalPages: sent.totalPages });
      setMessages([]);
      // A long PDF says up front how much of it the plan reads; each answer's
      // own count (from the server) replaces this.
      const fitted = fitSentDocument(sent.documentText, limits.aiDocumentChars, sent.totalPages);
      setPagesRead(fitted.truncated && fitted.lastPage ? `${fitted.lastPage}/${fitted.totalPages}` : null);
    } catch (err) {
      // Locked, damaged, or the reader's code didn't load; anything else stays plain.
      const friendly = friendlyPdfError(err);
      setError({ message: friendly === err ? "Couldn't read that PDF. It may be damaged." : friendly.message });
      setFailed(file);
    } finally {
      setParsing(false);
    }
  }

  /**
   * Suggestions and Stop go away as an answer starts and ends (and Send,
   * which takes Stop's place, is disabled while the box is empty): the
   * question box takes focus from them instead of the page.
   */
  function keepFocus() {
    if (document.activeElement instanceof HTMLElement && document.activeElement.dataset.swap !== undefined) {
      questionRef.current?.focus({ preventScroll: true });
    }
  }

  async function ask(question: string) {
    if (!doc || !question.trim() || streaming) return;
    keepFocus();
    if (question.trim().length > MAX_MESSAGE_CHARS) {
      setError({ message: `Questions can be up to ${MAX_MESSAGE_CHARS.toLocaleString("en")} characters.` });
      return;
    }
    setError(null);
    const history: ChatMessage[] = [...messages, { role: "user", content: question.trim() }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setDraft("");
    setStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;
    setAnnounce("");
    let answer = "";

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Long chats are trimmed to the newest turns the server accepts.
        body: JSON.stringify({
          documentName: doc.name,
          documentText: doc.text,
          totalPages: doc.totalPages,
          messages: fitHistory(history),
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        if (res.status === 429 && data.reason === "ai") {
          setRemaining(0);
          if (data.upgrade) {
            setUpsell(true);
            return;
          }
        }
        setError({
          message:
            res.status === 400
              ? "Couldn't send that question. Try a shorter one."
              : data.error ?? "Something went wrong.",
          needsLogin: res.status === 401,
        });
        return;
      }
      // A turn counts once its answer starts: one that never arrives is refunded.
      const left = res.headers.get("x-ai-remaining");
      setPagesRead(res.headers.get("x-ai-pages"));
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          const event = JSON.parse(line) as { type: string; text?: string; message?: string };
          if (event.type === "text" && event.text) {
            if (!answer && left !== null) setRemaining(Number(left));
            answer += event.text;
            setMessages((m) => {
              const next = [...m];
              next[next.length - 1] = { role: "assistant", content: next[next.length - 1].content + event.text };
              return next;
            });
          } else if (event.type === "error") {
            setError({ message: event.message ?? "Something went wrong." });
          }
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError({ message: "Connection lost. Please try again." });
    } finally {
      keepFocus();
      setStreaming(false);
      // "New PDF" clears this while the answer comes in: that conversation is gone.
      const current = abortRef.current === controller;
      if (current) abortRef.current = null;
      if (answer) {
        setAnnounce(answer.replace(/[*_`#>]+/g, ""));
        trackToolUsed("chat-with-pdf");
      } else if (current) {
        // No answer came (refused, failed or stopped first), so the question
        // leaves the conversation, where it would be sent again with the next
        // one, and goes back in the box.
        setMessages(history.slice(0, -1));
        setDraft((d) => d || question);
      }
    }
  }

  if (!doc) {
    return (
      <div className="space-y-4">
        <ToolDropzone
          label={parsing ? "Reading your document…" : "Drop a PDF to start the conversation"}
          dragLabel="Release to open"
          busy={parsing}
          icon={Sparkles}
          tileClassName="bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-lg shadow-primary/30"
          onFiles={(files) => loadFile(files[0], true)}
        >
          <input ref={inputRef} type="file" accept="application/pdf" className="hidden" onChange={(e) => { loadFile(e.target.files?.[0], true); e.target.value = ""; }} />
          {!parsing && (
            <Button ref={focusRef("choose")} className="mt-4" onClick={() => inputRef.current?.click()}>
              <UploadCloud /> Choose PDF
            </Button>
          )}
          <p className="mt-4 text-xs text-muted-foreground">
            Only the PDF's text is sent to the AI.
          </p>
        </ToolDropzone>
        <AnimatePresence>{error && <InlineError key="error" message={<ErrorHelp message={error.message} slug="chat-with-pdf" files={failed ? [failed] : []} />} />}</AnimatePresence>
      </div>
    );
  }

  return (
    <motion.div
      initial={ENTER.initial}
      animate={ENTER.animate}
      className="overflow-hidden rounded-3xl border border-border bg-card shadow-xl shadow-primary/5"
    >
      {/* On a phone the count and New PDF go to a second row, so the name and pages keep the width. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-secondary/40 px-5 py-3">
        <FileText className="h-5 w-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 basis-40">
          <p className="truncate text-sm font-semibold">{doc.name}</p>
          <p className="text-xs text-muted-foreground">
            {doc.pages} page{doc.pages === 1 ? "" : "s"} · {formatBytes(doc.size)}
            {pagesRead && (
              <span className="text-amber-700 dark:text-amber-400"> · reads pages 1–{pagesRead.split("/")[0]}</span>
            )}
          </p>
        </div>
        {remaining !== null && (
          <span data-testid="ai-remaining" className="shrink-0 rounded-full bg-background px-2.5 py-1 text-[11px] text-muted-foreground">
            {remaining} left today
          </span>
        )}
        <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => { focusNext.current = "choose"; abortRef.current?.abort(); abortRef.current = null; setDoc(null); setMessages([]); setError(null); setPagesRead(null); }}>
          <RotateCcw /> New PDF
        </Button>
      </div>

      <p className="sr-only" aria-live="polite">{announce}</p>
      <div
        ref={scrollRef}
        // Focusable so the conversation scrolls from the keyboard too.
        tabIndex={0}
        role="region"
        aria-label="Conversation"
        className="h-[min(460px,55dvh)] space-y-4 overflow-y-auto px-5 py-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {messages.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <p className="font-semibold">What would you like to know?</p>
            <p className="mt-1 text-sm text-muted-foreground">Answers cite the pages they come from.</p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((s, i) => (
                <motion.button
                  key={s}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...ENTER_T, delay: SUCCESS.title + staggerDelay(i) }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => ask(s)}
                  data-swap
                  className="rounded-full border border-border bg-background px-3.5 py-1.5 text-sm transition-colors pointer-coarse:min-h-11 duration-200 hover:border-primary/50 hover:text-primary hover:duration-100"
                >
                  {s}
                </motion.button>
              ))}
            </div>
          </div>
        )}

        <AnimatePresence initial={false}>
          {messages.map((m, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={ENTER_T}
              className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}
            >
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm",
                  m.role === "user" ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-secondary"
                )}
              >
                <span className="sr-only">{m.role === "user" ? "You: " : "Assistant: "}</span>
                {m.role === "assistant" ? (
                  m.content ? (
                    <Markdown text={m.content} />
                  ) : (
                    <span className="flex gap-1 py-1.5" aria-label="Thinking">
                      {/* CSS, so the dots keep moving while the answer streams in. */}
                      {[0, 1, 2].map((d) => (
                        <span
                          key={d}
                          className="h-2 w-2 rounded-full bg-primary/60 motion-safe:animate-typing"
                          style={{ animationDelay: `${d * 0.15}s` }}
                        />
                      ))}
                    </span>
                  )
                ) : (
                  m.content
                )}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {error && (
          <InlineError key="error" message={error.message} className="mx-5 mb-3 py-2.5">
            {error.needsLogin && (
              <Link href="/login?redirect=/tools/chat-with-pdf" className="font-semibold underline">Log in</Link>
            )}
          </InlineError>
        )}
      </AnimatePresence>

      <form
        onSubmit={(e) => { e.preventDefault(); ask(draft); }}
        className="flex items-end gap-2 border-t border-border p-3"
      >
        <textarea
          ref={(el) => {
            questionRef.current = el;
            focusRef("question")(el);
          }}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter while an IME is composing (Japanese, Chinese, Korean) picks a candidate.
            const composing = e.nativeEvent.isComposing || e.keyCode === 229;
            if (e.key === "Enter" && !e.shiftKey && !composing) { e.preventDefault(); ask(draft); }
          }}
          rows={1}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder="Ask anything about this PDF…"
          aria-label="Your question"
          // Grows with the question (and a wrapped placeholder) to 8rem, about five lines, then scrolls.
          className="max-h-32 min-h-[44px] flex-1 resize-none rounded-xl [field-sizing:content] border border-input bg-background px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring"
        />
        {draft.length > MAX_MESSAGE_CHARS * 0.9 && (
          <span data-testid="ai-char-count" className="shrink-0 self-center text-[11px] tabular-nums text-muted-foreground">
            {draft.length.toLocaleString("en")}/{MAX_MESSAGE_CHARS.toLocaleString("en")}
          </span>
        )}
        {/* Separate buttons (keys): Stop puts the question back in the box at
            once, and the same element turned into Send would then submit it. */}
        {streaming ? (
          <Button key="stop" type="button" size="icon" variant="outline" className="h-11 w-11" onClick={() => { keepFocus(); abortRef.current?.abort(); }} aria-label="Stop" data-swap>
            <Square className="h-4 w-4" />
          </Button>
        ) : (
          <Button key="send" type="submit" size="icon" className="h-11 w-11" disabled={!draft.trim()} aria-label="Send">
            <ArrowUp />
          </Button>
        )}
      </form>
      <UpgradeDialog open={upsell} onOpenChange={setUpsell} reason="ai" tier={tier} returnTo="/tools/chat-with-pdf" />
    </motion.div>
  );
}
