"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Crown, Loader2, Pencil, Trash2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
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

const QUICK = ["merge-pdf", "compress-pdf", "pdf-to-word", "ocr-pdf", "protect-pdf", "chat-with-pdf", "split-pdf", "pdf-to-excel"];

/** A tinted page with its page count, in place of a real preview. */
function PageThumb({ pages }: { pages: number }) {
  return (
    <div className="relative flex h-28 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-violet-50 via-fuchsia-50 to-amber-50">
      {pages > 1 && <div aria-hidden className="absolute h-20 w-16 translate-x-1.5 translate-y-1 rotate-6 rounded-md bg-white/70 shadow-sm" />}
      <div aria-hidden className="relative h-20 w-16 rounded-md bg-white p-2 shadow-md shadow-primary/10 transition-transform duration-200 ease-out group-hover:-rotate-3 group-hover:duration-150 motion-reduce:transform-none">
        <div className="h-1 w-3/4 rounded bg-primary/40" />
        <div className="mt-1.5 space-y-1">
          <div className="h-0.5 w-full rounded bg-secondary-foreground/15" />
          <div className="h-0.5 w-full rounded bg-secondary-foreground/15" />
          <div className="h-0.5 w-4/5 rounded bg-secondary-foreground/15" />
          <div className="h-0.5 w-full rounded bg-secondary-foreground/15" />
          <div className="h-0.5 w-3/5 rounded bg-secondary-foreground/15" />
        </div>
      </div>
      <span className="absolute bottom-2 right-2 rounded-full bg-background/90 px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
        {pages}
      </span>
    </div>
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
      className="container py-10"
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Your documents</h1>
          <p className="mt-1 text-sm text-muted-foreground">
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
        </div>
        <div className="flex items-center gap-2">
          {atLimit && (
            <Button asChild variant="outline" className="h-11">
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
          {docs.length > 0 && (
            <Button className="h-11" onClick={() => fileInput.current?.click()} disabled={uploading || atLimit}>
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
          className="mt-10 py-20"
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
            "relative mt-8 grid gap-4 rounded-3xl transition-shadow sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4",
            dragging && "ring-2 ring-primary ring-offset-8 ring-offset-background"
          )}
        >
          <h2 className="sr-only">Documents</h2>
          {docs.map((doc, i) => (
            <div
              key={doc.id}
              className="group flex min-w-0 flex-col rounded-2xl border border-border bg-card p-5 transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg hover:duration-150 motion-safe:animate-rise motion-reduce:transform-none"
              style={{ animationDelay: `${staggerDelay(i)}s` }}
            >
              <PageThumb pages={doc.page_count} />
              <h3 className="mt-4 truncate font-semibold" title={doc.name}>
                {doc.name}
              </h3>
              <p className="text-xs text-muted-foreground">
                {doc.page_count} {doc.page_count === 1 ? "page" : "pages"} · {formatBytes(doc.size_bytes)}
              </p>
              <p className="text-xs text-muted-foreground">Updated {formatDate(doc.updated_at)}</p>
              <div className="mt-4 flex gap-2">
                <Button asChild className="h-11 flex-1">
                  <Link href={`/editor/${doc.id}`}>
                    {/* Named by its document, like Delete, so a list of links reads Edit report.pdf, not Edit, Edit. */}
                    <Pencil /> Edit<span className="sr-only"> {doc.name}</span>
                  </Link>
                </Button>
                <Button
                  variant="outline"
                  className="h-11 w-11 p-0"
                  data-delete={doc.id}
                  onClick={() => setPendingDelete(doc)}
                  aria-label={`Delete ${doc.name}`}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          ))}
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
        <h2 className="mb-4 text-lg font-semibold">Tools</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {QUICK.map((slug) => {
            const tool = getTool(slug);
            if (!tool) return null;
            return (
              <Reveal key={slug}>
                <Link
                  href={`/tools/${slug}`}
                  className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card p-3 transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md hover:duration-150 motion-reduce:transform-none"
                >
                  <span className={cn("flex h-9 w-9 items-center justify-center rounded-lg", tool.tint)}>
                    <tool.icon className="h-4 w-4" />
                  </span>
                  <span className="text-sm font-medium">{tool.name}</span>
                </Link>
              </Reveal>
            );
          })}
        </div>
      </section>
    </main>
  );
}
