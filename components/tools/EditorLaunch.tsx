"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence } from "motion/react";
import { FilePlus2 } from "lucide-react";
import { saveLocalDoc, takeHandoff, handoffToFile, STORE_FAILED } from "@/lib/local-store";
import { friendlyPdfError } from "@/lib/pdf/errors";
import { limitsFor, type Tier } from "@/lib/limits";
import { uuid } from "@/lib/utils";
import { isLoadError, loadErrorMessage } from "@/lib/load-error";
import { Button } from "@/components/ui/button";
import { ToolDropzone } from "@/components/ui/dropzone";
import { InlineError } from "@/components/motion/primitives";
import { UpgradeDialog } from "@/components/upsell/Upsell";
import { ErrorHelp } from "./ErrorHelp";
import { emptyMessage } from "./file-pick";
import { ContinueEditing } from "@/components/ContinueEditing";

/**
 * Opens a PDF in the editor with no account required.
 * Signed-in users get the document in their cloud library; everyone else
 * edits on-device (IndexedDB), exactly like PDFescape's free online editor.
 * Fill & Sign PDF (`mode: "sign"`) opens the same editor, pointed at signing;
 * Edit PDF text (`mode: "text"`) opens it in Edit text.
 */
export function EditorLaunch({ tier, mode }: { tier: Tier; mode?: "sign" | "text" }) {
  const router = useRouter();
  const params = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [upsell, setUpsell] = useState(false);
  /** The file the error is about, so the fix (Unlock or Repair PDF) opens with it. */
  const [failed, setFailed] = useState<File | null>(null);
  const limits = limitsFor(tier);
  const sign = mode === "sign";
  const text = mode === "text";
  const query = sign ? "?sign=1" : text ? "?mode=text" : "";

  async function openLocal(bytes: Uint8Array, name: string, pageCount: number) {
    const id = uuid();
    await saveLocalDoc({ id, name, bytes, pageCount, updatedAt: Date.now() });
    router.push(`/edit/${id}${query}`);
  }

  async function openFile(file: File) {
    setError(null);
    setFailed(null);
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setError("Please choose a PDF file.");
      return;
    }
    const empty = emptyMessage([file]);
    if (empty) {
      setError(empty);
      return;
    }
    if (file.size > limits.maxFileBytes) {
      setUpsell(true);
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let pageCount: number;
      try {
        const { getPageCount } = await import("@/lib/pdf/operations");
        pageCount = await getPageCount(bytes);
      } catch (err) {
        if (isLoadError(err)) throw err;
        // Says which: locked (Unlock PDF opens it) or not a readable PDF (Repair PDF).
        throw friendlyPdfError(err, file.name);
      }

      const { tryCreateClient } = await import("@/lib/supabase/client");
      const supabase = tryCreateClient();
      const user = supabase ? (await supabase.auth.getUser()).data.user : null;

      if (!supabase || !user) {
        await openLocal(bytes, file.name, pageCount);
        return;
      }

      const docId = uuid();
      const storagePath = `${user.id}/${docId}.pdf`;
      // The row comes first: storage only accepts files that belong to a
      // document. If the cloud library is full (Free keeps 5), edit on-device.
      const { error: insErr } = await supabase.from("documents").insert({
        id: docId,
        owner_id: user.id,
        name: file.name.replace(/\.pdf$/i, ""),
        storage_path: storagePath,
        size_bytes: file.size,
        page_count: pageCount,
      });
      if (insErr) {
        await openLocal(bytes, file.name, pageCount);
        return;
      }
      const { error: upErr } = await supabase.storage
        .from("documents")
        .upload(storagePath, file, { contentType: "application/pdf" });
      if (upErr) {
        await supabase.from("documents").delete().eq("id", docId);
        throw upErr;
      }
      router.push(`/editor/${docId}${query}`);
    } catch (err) {
      // The editor's code didn't arrive (offline): the file is fine.
      const message = isLoadError(err) ? loadErrorMessage("the editor") : err instanceof Error ? err.message : "Could not open the editor.";
      setError(message);
      setFailed(file);
      setBusy(false);
    }
  }

  async function blankDocument() {
    setError(null);
    setFailed(null);
    setBusy(true);
    try {
      const { PDFDocument } = await import("pdf-lib");
      const doc = await PDFDocument.create();
      doc.addPage([595.28, 841.89]); // A4
      await openLocal(await doc.save(), "Untitled.pdf", 1);
    } catch (err) {
      setError(isLoadError(err) ? loadErrorMessage("the editor") : STORE_FAILED);
      setBusy(false);
    }
  }

  // A file handed over from the homepage or another tool opens immediately.
  useEffect(() => {
    if (params.get("handoff") !== "1") return;
    takeHandoff()
      .then((files) => files[0] && openFile(handoffToFile(files[0])))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-4">
      <ToolDropzone
        label={busy ? "Opening the editor…" : sign ? "Drop a PDF to fill and sign" : text ? "Drop a PDF to change its text" : "Drop a PDF to start editing"}
        dragLabel="Release to open"
        busy={busy}
        onFiles={(files) => files[0] && openFile(files[0])}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) openFile(f);
            e.target.value = "";
          }}
        />
        <div className="mt-4 flex flex-col items-center justify-center gap-2 sm:flex-row">
          <Button className="h-11" onClick={() => inputRef.current?.click()} disabled={busy}>
            Choose PDF
          </Button>
          {/* A blank page has nothing to fill in, sign or change. */}
          {!mode && (
            <Button variant="outline" className="h-11" onClick={blankDocument} disabled={busy}>
              <FilePlus2 /> Blank page
            </Button>
          )}
        </div>
      </ToolDropzone>
      <AnimatePresence>
        {error && (
          <InlineError
            key="error"
            message={<ErrorHelp message={error} slug={sign ? "sign-pdf" : text ? "edit-pdf-text" : "edit-pdf"} files={failed ? [failed] : []} />}
          />
        )}
      </AnimatePresence>
      <UpgradeDialog open={upsell} onOpenChange={setUpsell} reason="file-size" tier={tier} />
      <div id="continue" className="scroll-mt-24">
        <ContinueEditing className="pt-6" max={20} />
      </div>
    </div>
  );
}
