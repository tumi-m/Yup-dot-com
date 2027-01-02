/**
 * The first page of each document in the library, as the dashboard shows it.
 * Drawn here, in the browser, from the document itself, and kept for this
 * tab only: nothing new is stored anywhere, and signing out or closing the
 * tab forgets them.
 */
import type { LoadedPdf } from "@/lib/pdf/render";
import { taskLimiter } from "@/lib/editor/thumbnails";

export interface Cover {
  /** A data: URL. */
  url: string;
  /** Width over height. */
  ratio: number;
}

interface Kept extends Cover {
  /** When it was drawn: an older one than the document's last change isn't it any more. */
  at: number;
}

const PREFIX = "pdf-wizard-cover:";
/** Drawn this wide, in pixels: sharp on a doubled screen at the size shown. */
const WIDTH = 440;
/** Bigger documents keep their drawn sheet until they are opened: fetching them just to look at is a waste. */
export const MAX_COVER_BYTES = 5 * 1024 * 1024;

/** One at a time, so a full library doesn't hold the page up. */
const inTurn = taskLimiter(1);

/** The cover kept for a document last changed at `updatedAt`, if it is still true. */
export function keptCover(id: string, updatedAt: string): Cover | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(PREFIX + id) ?? "null") as Kept | null;
    return kept && kept.at >= Date.parse(updatedAt) ? { url: kept.url, ratio: kept.ratio } : null;
  } catch {
    return null;
  }
}

/** Draws page one of an open document and keeps it. */
export async function coverFrom(id: string, loaded: LoadedPdf): Promise<Cover | null> {
  const { baseWidth, baseHeight } = await loaded.getPageViewport(1, 1);
  const canvas = document.createElement("canvas");
  // A very long page is drawn whole, but no larger than it can be seen.
  await loaded.renderPage(1, canvas, Math.min(WIDTH / baseWidth, (WIDTH * 3) / baseHeight), { pixelRatio: 1 });
  const url = canvas.toDataURL("image/webp", 0.82);
  canvas.width = canvas.height = 0;
  if (!url.startsWith("data:image/")) return null;
  const cover = { url, ratio: baseWidth / baseHeight };
  try {
    sessionStorage.setItem(PREFIX + id, JSON.stringify({ ...cover, at: Date.now() } satisfies Kept));
  } catch {
    // Full, or storage is off: shown now, drawn again next time.
  }
  return cover;
}

/** Fetches a document's bytes, when its turn comes, and draws its cover. Null when it can't be drawn. */
export function drawCover(id: string, read: () => Promise<Uint8Array | ArrayBuffer | null>, stillWanted: () => boolean = () => true): Promise<Cover | null> {
  return inTurn(async () => {
    if (!stillWanted()) return null;
    let loaded: LoadedPdf | null = null;
    try {
      const bytes = await read();
      if (!bytes || !stillWanted()) return null;
      const { loadForRender } = await import("@/lib/pdf/render");
      loaded = await loadForRender(bytes);
      return await coverFrom(id, loaded);
    } catch {
      // Locked or damaged: the drawn sheet stays.
      return null;
    } finally {
      loaded?.destroy();
    }
  });
}

export function forgetCover(id: string) {
  try {
    sessionStorage.removeItem(PREFIX + id);
  } catch {}
}

/** Signing out: the next person at this screen sees none of them. */
export function forgetCovers() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch {}
}
