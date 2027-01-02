"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Crown, Loader2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { drawCover, forgetCover, keptCover, MAX_COVER_BYTES, type Cover } from "@/lib/covers";
import { pageCountToStore } from "@/lib/pdf/operations";
import { formatBytes, formatDate, uuid } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Dropzone } from "@/components/ui/dropzone";
import { AnimatePresence } from "motion/react";
import { InlineError, Reveal, staggerDelay } from "@/components/motion/primitives";
import { UpgradeDialog } from "@/components/upsell/Upsell";
import { formatLimitBytes, limitsFor } from "@/lib/limits";
import { LIBRARY_LOAD_FAILED, LIBRARY_OFFLINE, libraryError } from "@/lib/library-error";
import { PLANS } from "@/lib/plans";
import { getTool } from "@/lib/tools";
import { cn } from "@/lib/utils";
import { focusAfterRemove } from "@/components/list-focus";
import type { DocumentRecord, PlanId } from "@/lib/types";
import { YourTools } from "@/components/YourTools";
import { ContinueEditing } from "@/components/ContinueEditing";
import { Morning } from "@/components/scene/Landscape";

/** The part of the hills behind this page: its trees stand beside the cards, not behind the button. */
const STRETCH = 250;

const QUICK = ["merge-pdf", "compress-pdf", "pdf-to-word", "ocr-pdf", "protect-pdf", "chat-with-pdf", "split-pdf", "pdf-to-excel"];

/** Where the writing on a drawn page stops: long and short lines, the same on server and client. */
const LINES = ["w-full", "w-11/12", "w-full", "w-3/5", "w-full", "w-10/12"];

/** The document's first page, once it is near the screen and has been drawn. */
function useCover(doc: DocumentRecord, read: () => Promise<ArrayBuffer | null>) {
  const ref = useRef<HTMLDivElement>(null);
  const [cover, setCover] = useState<Cover | null>(null);
  const latest = useRef(read);
  latest.current = read;
  const { id, updated_at: updatedAt, size_bytes: size } = doc;
  useEffect(() => {
    const kept = keptCover(id, updatedAt);
    if (kept) return setCover(kept);
    const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (size > MAX_COVER_BYTES || connection?.saveData || !ref.current) return;
    let live = true;
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        near.disconnect();
        void drawCover(id, () => latest.current(), () => live).then((drawn) => live && drawn && setCover(drawn));
      },
      { rootMargin: "200px" }
    );
    near.observe(ref.current);
    return () => {
      live = false;
      near.disconnect();
    };
  }, [id, updatedAt, size]);
  return { ref, cover };
}

/**
 * The document on its mat: its own first page, or until that is drawn (or
 * when it can't be) a sheet with its name typed at the top. One sheet for
 * one page, a second behind it for a few, a third for many. On phones it
 * stands small beside the name, so the list stays short.
 */
function Sheet({ doc, read }: { doc: DocumentRecord; read: () => Promise<ArrayBuffer | null> }) {
  const { ref, cover } = useCover(doc, read);
  const pages = doc.page_count;
  const paper =
    "absolute inset-x-0 top-0 overflow-hidden rounded-[3px] bg-white shadow-[1px_1.5px_2px_rgb(23_32_110/0.2),5px_8px_14px_-3px_rgb(23_32_110/0.3)] transition-transform duration-slow ease-out motion-reduce:transform-none";
  // As tall as its page is: a landscape page lies wide on the mat.
  const wide = !!cover && cover.ratio > 1.1;
  const shape = { aspectRatio: cover?.ratio ?? 595 / 842 };
  return (
    <div
      ref={ref}
      aria-hidden
      className="relative w-24 shrink-0 overflow-hidden rounded-l-2xl bg-gradient-to-br from-indigo-200 to-[#B4C4FB] sm:h-44 sm:w-auto sm:rounded-l-none sm:rounded-t-2xl"
    >
      <div className={cn("absolute inset-x-0 top-5 mx-auto sm:top-6", wide ? "w-[4.5rem] sm:top-9 sm:w-48" : "w-14 sm:w-36")}>
        {pages > 9 && <div style={shape} className={cn(paper, "rotate-[5deg] bg-stone-100 group-hover:rotate-[8deg]")} />}
        {pages > 1 && <div style={shape} className={cn(paper, "-rotate-[3deg] bg-stone-50 group-hover:-rotate-[5deg]")} />}
        <div style={shape} className={cn(paper, "group-hover:-translate-y-2")}>
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={cover.url} alt="" draggable={false} className="block h-full w-full motion-safe:animate-fade-in" />
          ) : (
            <div className="p-2 sm:p-3.5">
              <p className="hidden break-words font-display sm:line-clamp-2 text-[0.8125rem] font-bold leading-[1.15] text-graphite-900">{doc.name}</p>
              <div className="space-y-1 sm:mt-2.5 sm:space-y-1.5">
                {LINES.map((w, i) => (
                  <span key={i} className={cn("block h-[3px] rounded-full bg-graphite-200", w)} />
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {/* The pages go down behind the card's edge: a white page doesn't run on into white. */}
      <div className="pointer-events-none absolute inset-0 shadow-[inset_-9px_0_9px_-9px_rgb(23_32_110/0.35)] sm:shadow-[inset_0_-10px_10px_-9px_rgb(23_32_110/0.38)]" />
    </div>
  );
}

/** How full a limited library is: one small sheet per document it can keep. */
function Room({ used, max }: { used: number; max: number }) {
  if (max < 1 || max > 12) return null;
  return (
    <span aria-hidden className="flex gap-1">
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={cn("h-4 w-3 rounded-[3px] border", i < used ? "border-primary bg-primary" : "border-dashed border-foreground/40")} />
      ))}
    </span>
  );
}

export function DashboardClient({
  initialDocuments,
  plan,
  maxDocuments,
  loadFailed = false,
}: {
  initialDocuments: DocumentRecord[];
  plan: PlanId;
  maxDocuments: number;
  /** The library couldn't be read: say so, rather than show it as empty. */
  loadFailed?: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const fileInput = useRef<HTMLInputElement>(null);

  const [docs, setDocs] = useState<DocumentRecord[]>(initialDocuments);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(loadFailed ? LIBRARY_LOAD_FAILED : null);
  const [pendingDelete, setPendingDelete] = useState<DocumentRecord | null>(null);
  const [dragging, setDragging] = useState(false);
  const [upsell, setUpsell] = useState(false);
  const dragDepth = useRef(0);
  const maxFileBytes = limitsFor(plan).maxFileBytes;
  const mainRef = useRef<HTMLElement>(null);
  /** After a delete, the dialog hands focus here: a document's id, or "upload". */
  const focusAfterDelete = useRef<string | null>(null);

  const atLimit = maxDocuments !== -1 && docs.length >= maxDocuments;

  /** A document's file, for its cover. */
  async function readDocument(doc: DocumentRecord) {
    const { data } = await supabase.storage.from("documents").download(doc.storage_path);
    return data ? data.arrayBuffer() : null;
  }

  async function handleFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setError(null);

    if (atLimit) {
      // As the database says it.
      setError(`The ${PLANS[plan].name} plan keeps ${maxDocuments} documents. Upgrade for more.`);
      return;
    }

    const file = files[0];
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Please choose a PDF file.");
      return;
    }
    if (file.size > maxFileBytes) {
      setError(`Files up to ${formatLimitBytes(maxFileBytes)} on your plan.`);
      if (plan === "free") setUpsell(true);
      return;
    }

    setUploading(true);
    try {
      // Supabase's failures are said in plain words where they happen; the
      // PDF check below already speaks plainly.
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (!user) throw new Error(libraryError(authError));

      const bytes = new Uint8Array(await file.arrayBuffer());
      const pageCount = await pageCountToStore(bytes);

      const docId = uuid();
      const storagePath = `${user.id}/${docId}.pdf`;

      // The row comes first: storage only accepts files that belong to a
      // document, and the database enforces the plan's document limit.
      const { data: row, error: insertError } = await supabase
        .from("documents")
        .insert({
          id: docId,
          owner_id: user.id,
          name: file.name.replace(/\.pdf$/i, ""),
          storage_path: storagePath,
          size_bytes: file.size,
          page_count: pageCount,
        })
        .select("*")
        .single();
      if (insertError) throw new Error(libraryError(insertError));

      const { error: uploadError } = await supabase.storage
        .from("documents")
        .upload(storagePath, file, {
          contentType: "application/pdf",
          upsert: false,
        });
      if (uploadError) {
        await supabase.from("documents").delete().eq("id", docId);
        throw new Error(libraryError(uploadError));
      }

      // Its cover from the file in hand, so it needn't be fetched again.
      await drawCover(docId, async () => bytes);
      setDocs((prev) => [row as DocumentRecord, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function handleDelete(doc: DocumentRecord) {
    // The card that opened the dialog is going: focus the next card's Delete
    // (or the one before), or Upload PDF when none is left.
    focusAfterDelete.current = focusAfterRemove(docs.map((d) => d.id), doc.id) ?? "upload";
    setPendingDelete(null);
    const prev = docs;
    setDocs((d) => d.filter((x) => x.id !== doc.id));
    forgetCover(doc.id);
    // The file goes first: the database refuses to delete a document whose
    // file is still stored, so files are never left behind.
    const { error: fileError } = await supabase.storage.from("documents").remove([doc.storage_path]);
    const { error } = fileError
      ? { error: fileError }
      : await supabase.from("documents").delete().eq("id", doc.id);
    if (error) {
      setError(libraryError(error) === LIBRARY_OFFLINE ? LIBRARY_OFFLINE : "Couldn't delete it. Try again.");
      setDocs(prev);
    }
    router.refresh();
  }

  return (
    <main id="main"
      ref={mainRef}
      className="relative -mt-[65px] pb-20 pt-[65px]"
      // Drop a PDF anywhere on the page.
      onDragEnter={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        dragDepth.current++;
        setDragging(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDragLeave={() => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        dragDepth.current = 0;
        setDragging(false);
        if (e.isDefaultPrevented() || e.nativeEvent.defaultPrevented) return; // the drop zone took it
        e.preventDefault();
        handleFiles(e.dataTransfer.files);
      }}
    >
      <Morning hue="indigo" low stretch={STRETCH} className="h-[420px] sm:h-[400px]" />
      <div className="container relative">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5 pt-8 sm:pt-12">
        <div>
          <h1 className="font-display text-[2.5rem] font-bold leading-[1.02] sm:text-5xl">Your documents</h1>
          <div className="mt-3 flex items-center gap-3">
          <p className="text-sm font-medium text-muted-foreground">
            {/* Not "0 documents" when they couldn't be read. */}
            {loadFailed && docs.length === 0 ? (
              "Not loaded"
            ) : (
              <>
                {docs.length} {docs.length === 1 ? "document" : "documents"}
                {maxDocuments !== -1 && ` of ${maxDocuments}`}
              </>
            )}
          </p>
          {!(loadFailed && docs.length === 0) && <Room used={docs.length} max={maxDocuments} />}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {atLimit && (
            // Full: making room comes first. The line beside the title says why.
            <Button asChild size="lg" className="h-12 rounded-full px-6 font-semibold">
              <Link href="/settings/billing">
                <Crown /> Upgrade
              </Link>
            </Button>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="application/pdf"
            className="hidden"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => handleFiles(e.target.files)}
          />
          {docs.length > 0 && !atLimit && (
            <Button size="lg" className="h-12 rounded-full px-6 font-semibold" onClick={() => fileInput.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="motion-safe:animate-spin" /> : <Upload />}
              Upload PDF
            </Button>
          )}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {error && <InlineError key="error" message={error} className="mt-4" />}
      </AnimatePresence>

      {docs.length === 0 ? (
        <Dropzone
          className="mt-9 py-20"
          label="Drop a PDF"
          button="Upload PDF"
          accept="application/pdf"
          onFiles={handleFiles}
          dragging={dragging}
          busy={uploading}
          disabled={atLimit}
        />
      ) : (
        <div
          className={cn(
            "relative mt-9 grid gap-5 rounded-3xl transition-shadow sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
            dragging && "ring-2 ring-primary ring-offset-8 ring-offset-background"
          )}
        >
          <h2 className="sr-only">Documents</h2>
          {docs.map((doc, i) => (
            <div
              key={doc.id}
              // The whole sheet opens the document (Edit's link covers the card); Delete sits above it.
              className="paper-card group relative flex min-w-0 rounded-2xl sm:flex-col hover:-translate-y-0.5 motion-safe:animate-rise motion-reduce:transform-none"
              style={{ animationDelay: `${staggerDelay(i)}s` }}
            >
              <Sheet doc={doc} read={() => readDocument(doc)} />
              <div className="flex min-w-0 flex-1 flex-col p-4 pt-3.5">
                <h3 className="truncate font-semibold" title={doc.name}>
                  {doc.name}
                </h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {doc.page_count} {doc.page_count === 1 ? "page" : "pages"} · {formatBytes(doc.size_bytes)}
                </p>
                <p className="text-xs text-muted-foreground">Updated {formatDate(doc.updated_at)}</p>
                <div className="-mb-1.5 -ml-3 -mr-1.5 mt-1.5 flex items-center justify-between">
                  <Link
                    href={`/editor/${doc.id}`}
                    className="inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-primary after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-offset-2 [&_svg]:size-4"
                  >
                    {/* Named by its document, like Delete, so a list of links reads Edit report.pdf, not Edit, Edit. */}
                    <Pencil /> Edit<span className="sr-only"> {doc.name}</span>
                  </Link>
                  <Button
                    variant="ghost"
                    className="relative h-11 w-11 p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    data-delete={doc.id}
                    onClick={() => setPendingDelete(doc)}
                    aria-label={`Delete ${doc.name}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            </div>
          ))}
          {!atLimit && (
            // An empty place on the shelf. The button above does the same, so keyboards and screen readers skip this one.
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              disabled={uploading}
              onClick={() => fileInput.current?.click()}
              className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-foreground/25 bg-background text-sm font-medium text-muted-foreground transition-colors duration-200 hover:border-primary/60 hover:bg-indigo-50 hover:text-primary hover:duration-100 disabled:pointer-events-none max-sm:hidden"
            >
              {uploading ? <Loader2 className="h-6 w-6 motion-safe:animate-spin" /> : <Plus className="h-6 w-6" />}
              Drop a PDF here
            </button>
          )}
        </div>
      )}

      <Dialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <DialogContent
          className="max-w-sm"
          onCloseAutoFocus={(e) => {
            const target = focusAfterDelete.current;
            if (!target) return;
            focusAfterDelete.current = null;
            const buttons = Array.from(mainRef.current?.querySelectorAll<HTMLElement>("button") ?? []);
            const el =
              target === "upload"
                ? buttons.find((b) => b.textContent?.trim() === "Upload PDF")
                : buttons.find((b) => b.dataset.delete === target);
            if (!el) return;
            e.preventDefault();
            el.focus({ preventScroll: true });
          }}
        >
          <DialogHeader>
            <DialogTitle className="pr-8">Delete {pendingDelete ? `“${pendingDelete.name}”` : "document"}?</DialogTitle>
            <DialogDescription>This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-11" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" className="h-11" onClick={() => pendingDelete && handleDelete(pendingDelete)}>
              <Trash2 /> Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <UpgradeDialog open={upsell} onOpenChange={setUpsell} reason="file-size" tier={plan} returnTo="/dashboard" />

      {/* Documents edited on this device (when the library was full, or before
          signing in) and the tools pinned or opened lately, from this browser. */}
      <ContinueEditing className="mt-14" max={5} moreHref="/tools/edit-pdf#continue" />
      <YourTools className="mt-14" />

      <section className="mt-14">
        <h2 className="mb-4 font-display text-2xl font-bold">Tools</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {QUICK.map((slug) => {
            const tool = getTool(slug);
            if (!tool) return null;
            return (
              <Reveal key={slug}>
                <Link
                  href={`/tools/${slug}`}
                  className="paper-card flex h-full min-h-14 items-center gap-2.5 rounded-xl p-2.5 hover:-translate-y-0.5 motion-reduce:transform-none"
                >
                  <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", tool.tint)}>
                    <tool.icon className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-medium">{tool.name}</span>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </section>
      </div>
    </main>
  );
}
