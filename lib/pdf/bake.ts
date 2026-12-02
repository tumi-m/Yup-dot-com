import {
  LineCapStyle,
  LineJoinStyle,
  PDFDocument,
  PDFField,
  PDFFont,
  PDFName,
  PDFPage,
  PDFString,
  StandardFonts,
  concatTransformationMatrix,
  degrees,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setLineCap,
  setLineJoin,
  setLineWidth,
  setStrokingColor,
  stroke,
  type PDFRef,
} from "pdf-lib";
import type { Annotation, TextEditAnnotation } from "@/lib/editor/types";
import type { TextEditReport } from "./edit-text/apply";
import type { FontFiles } from "./text-to-pdf/fonts";
import { embedImage } from "./embed-image";
import { drawFields } from "./forms";
import { drawOrientedImage, imageSize, jpegOrientation, orientedSize, sniffImage } from "./images";
import { openPdf } from "./open";
import { pageFrame } from "./page-frame";
import { renderTextImage } from "./text-image";
import { stampWatermark } from "./watermark";

function dataUrlBytes(url: string): Uint8Array | null {
  const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
  if (!m) return null;
  const bin = atob(m[1]);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** An embedded picture, its size as shown (for its proportions) and its EXIF orientation. */
interface Picture {
  ref: PDFRef;
  width: number;
  height: number;
  orientation: number;
}

/** Scale that fits `size` inside `box`, keeping its proportions (CSS object-contain). */
const containScale = (size: { width: number; height: number }, box: { width: number; height: number }) =>
  Math.min(box.width / size.width, box.height / size.height);

/**
 * A picture placed in `boxes`, right-sized for the largest of them; null
 * when it can't be read.
 */
async function embedPicture(
  doc: PDFDocument,
  dataUrl: string,
  boxes: { width: number; height: number }[]
): Promise<Picture | null> {
  try {
    const bytes = dataUrlBytes(dataUrl);
    const kind = bytes && sniffImage(bytes);
    const size = kind && imageSize(bytes, kind);
    if (bytes && kind && size) {
      // Phone photos are stored sideways with an EXIF tag; the editor shows them upright.
      const orientation = kind === "jpeg" ? jpegOrientation(bytes) : 1;
      const shown = orientedSize(size, orientation);
      const scale = Math.max(...boxes.map((box) => containScale(shown, box)));
      // Right-sized in the stored orientation.
      const { ref } = await embedImage(doc, bytes, kind, size, { widthPt: size.width * scale, heightPt: size.height * scale });
      return { ref, ...shown, orientation };
    }
  } catch {
    // Try pdf-lib directly below.
  }
  try {
    const img = dataUrl.startsWith("data:image/jpeg") ? await doc.embedJpg(dataUrl) : await doc.embedPng(dataUrl);
    return { ref: img.ref, width: img.width, height: img.height, orientation: 1 };
  } catch {
    return null;
  }
}

/** Convert #rrggbb to a pdf-lib colour. */
function hex(color: string) {
  const c = color.replace("#", "");
  const v = (i: number) => parseInt(c.slice(i, i + 2), 16) / 255;
  const [r, g, b] = [v(0), v(2), v(4)];
  return rgb(
    Number.isFinite(r) ? r : 0,
    Number.isFinite(g) ? g : 0,
    Number.isFinite(b) ? b : 0
  );
}

/**
 * The standard fonts are WinAnsi-encoded (Latin-1 and ’ “ ” – — €) and throw
 * on characters they cannot represent, so replace those rather than failing
 * an export. Line breaks and spaces stay for wrapping; a tab is four spaces.
 */
function safeText(text: string, font: PDFFont): string {
  const drawable = (ch: string) => {
    try {
      font.encodeText(ch);
      return true;
    } catch {
      return false;
    }
  };
  const plain = text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ");
  return Array.from(plain, (ch) => (ch === "\n" || ch === " " ? ch : /\s/.test(ch) ? " " : drawable(ch) ? ch : "?")).join("");
}

/**
 * Wraps as the editor's text box does: runs of spaces and a line's
 * indentation are kept, and only the spaces a line breaks at are dropped.
 */
function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  const fits = (s: string) => font.widthOfTextAtSize(s.trimEnd(), size) <= maxWidth;
  for (const paragraph of safeText(text, font).split("\n")) {
    let line = "";
    // Each word with the spaces after it; spaces that start a line on their own.
    for (const word of paragraph.match(/\S+\s*|\s+/g) ?? [""]) {
      if (!line || fits(line + word)) {
        line += word;
      } else {
        lines.push(line.trimEnd());
        line = word;
      }
      // A word wider than the box (a long link) breaks between letters, as
      // the editor shows it, instead of running off the page.
      let chars = Array.from(line);
      while (chars.length > 1 && !fits(line)) {
        let cut = chars.length - 1;
        while (cut > 1 && !fits(chars.slice(0, cut).join(""))) cut--;
        lines.push(chars.slice(0, cut).join(""));
        chars = chars.slice(cut);
        line = chars.join("");
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/**
 * The address a link box opens, from what was typed: "example.org" gets
 * https:// (without a scheme a reader takes it for a file next to the PDF and
 * the link does nothing), an email address gets mailto:. Null when nothing
 * was typed, or it would run a script: no link is made then.
 */
export function linkAddress(typed: string): string | null {
  const url = typed.trim();
  if (!url) return null;
  if (/^(javascript|vbscript|data):/i.test(url)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^[^/@\s:]+:\d+(\/|$)/.test(url)) return url;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(url)) return `mailto:${url}`;
  return `https://${url.replace(/^\/\//, "")}`;
}

/** Append a raw annotation dictionary to a page's /Annots array. */
function addRawAnnotation(
  doc: PDFDocument,
  page: PDFPage,
  dict: Record<string, unknown>
) {
  const ref = doc.context.register(doc.context.obj(dict as never));
  const annots = page.node.Annots();
  if (annots) {
    annots.push(ref);
  } else {
    page.node.set(PDFName.of("Annots"), doc.context.obj([ref]));
  }
}

export interface BakeOptions {
  /** Adds the "Made with PDF Wizard" mark (Free edits; lib/pdf/watermark.ts). */
  watermark?: boolean;
  /** Told what text edits did: which old words were taken out, which only covered, and the fonts used. */
  onTextEdits?: (report: TextEditReport) => void;
  /** Where Noto Sans comes from for letters the standard fonts lack (the browser fetches /vendor). */
  fonts?: FontFiles;
}

/**
 * Flattens editor annotations into the PDF and returns the new bytes.
 *
 * Annotations use a top-left origin in PDF points; pdf-lib uses bottom-left,
 * so the y-axis is flipped here — the single place that conversion happens.
 *
 * Links become real clickable link annotations and form fields become real
 * AcroForm fields, so both stay interactive in the exported document.
 */
export async function bakeAnnotations(
  bytes: ArrayBuffer | Uint8Array,
  annotations: Annotation[],
  options: BakeOptions = {}
): Promise<Uint8Array> {
  const doc = await openPdf(bytes);
  // Existing text first: it changes the page's own content, which the rest is drawn over.
  const edits = annotations.filter((a): a is TextEditAnnotation => a.type === "edit");
  if (edits.length) {
    const { applyTextEdits } = await import("./edit-text/apply");
    const report = await applyTextEdits(doc, edits, { fonts: options.fonts });
    options.onTextEdits?.(report);
  }
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages = doc.getPages();

  const form = doc.getForm();
  const usedNames = new Set(form.getFields().map((f) => f.getName()));
  const radioGroups = new Map<string, ReturnType<typeof form.createRadioGroup>>();

  const uniqueName = (base: string) => {
    const clean = base.trim().replace(/[^\w.-]/g, "_") || "field";
    let name = clean;
    let n = 2;
    while (usedNames.has(name)) name = `${clean}_${n++}`;
    usedNames.add(name);
    return name;
  };

  // Annotations are placed on the page as the reader sees it (pdf.js
  // viewport: crop box with /Rotate applied). Draw each page's annotations in
  // that frame by prefixing a matrix that maps it back to user space;
  // otherwise they land shifted on offset boxes and sideways on rotated pages.
  const byPage = new Map<number, Annotation[]>();
  for (const ann of annotations) {
    if (!pages[ann.page] || ann.type === "edit") continue;
    byPage.set(ann.page, [...(byPage.get(ann.page) ?? []), ann]);
  }

  // Each picture is embedded once however often it is placed (a signature on
  // every page), sized for its largest placement: a phone photo shown a few
  // inches wide is scaled down to 300 DPI instead of carried at full size.
  const pictures = new Map<string, { boxes: { width: number; height: number }[]; embedded?: Promise<Picture | null> }>();
  for (const ann of annotations) {
    if (ann.type !== "image") continue;
    const entry = pictures.get(ann.dataUrl) ?? { boxes: [] };
    entry.boxes.push({ width: ann.width, height: ann.height });
    pictures.set(ann.dataUrl, entry);
  }
  const picture = (dataUrl: string) => {
    const entry = pictures.get(dataUrl)!;
    entry.embedded ??= embedPicture(doc, dataUrl, entry.boxes);
    return entry.embedded;
  };

  for (const [pageIndex, pageAnnotations] of byPage) {
    const page = pages[pageIndex];
    const frame = pageFrame(page);
    const ph = frame.height;
    const { matrix } = frame;
    const transformed = matrix.join() !== "1,0,0,1,0,0";
    if (transformed) page.pushOperators(pushGraphicsState(), concatTransformationMatrix(...matrix));
    /** A display-space rectangle (bottom-left origin) in user space, for annotation dictionaries. */
    const userRect = (x: number, y: number, w: number, h: number) => {
      const a = frame.toPdf(x, y);
      const b = frame.toPdf(x + w, y + h);
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
    };

    for (const ann of pageAnnotations) {
      // Top-left origin -> bottom-left origin.
      const bottom = ph - ann.y - ann.height;

      switch (ann.type) {
        case "text": {
          // The standard fonts are Latin-1 only; in the browser, draw other
          // scripts as a crisp image instead of turning them into "?".
          if (/[^\x00-\xFF]/.test(ann.text) && typeof document !== "undefined") {
            const img = await renderTextImage(ann.text, ann.fontSize, ann.color, ann.bold, ann.width);
            if (img) {
              const embedded = await doc.embedPng(img.png);
              page.drawImage(embedded, { x: ann.x, y: ph - ann.y - img.height, width: img.width, height: img.height });
              break;
            }
          }
          const font = ann.bold ? helveticaBold : helvetica;
          const lines = wrapText(ann.text, font, ann.fontSize, ann.width);
          const lineHeight = ann.fontSize * 1.2;
          lines.forEach((line, i) => {
            page.drawText(line, {
              x: ann.x,
              y: ph - ann.y - ann.fontSize - i * lineHeight,
              size: ann.fontSize,
              font,
              color: hex(ann.color),
            });
          });
          break;
        }

        case "draw": {
          if (ann.points.length < 2) break;
          // One path with round ends and corners, as the editor draws it:
          // separate segments leave notches at every turn of a thick stroke.
          const [first, ...rest] = ann.points;
          page.pushOperators(
            pushGraphicsState(),
            setStrokingColor(hex(ann.color)),
            setLineWidth(ann.strokeWidth),
            setLineCap(LineCapStyle.Round),
            setLineJoin(LineJoinStyle.Round),
            moveTo(ann.x + first.x, ph - (ann.y + first.y)),
            ...rest.map((p) => lineTo(ann.x + p.x, ph - (ann.y + p.y))),
            stroke(),
            popGraphicsState()
          );
          break;
        }

        case "image": {
          const embed = await picture(ann.dataUrl);
          // Stop and say so: left out, the file would lack what the page showed.
          if (!embed) throw new Error(`Couldn't add the image on page ${pageIndex + 1}. Use a JPG or PNG image.`);
          // Fit inside the box, centred, as the editor shows it (object-contain).
          const fit = containScale(embed, ann);
          const width = embed.width * fit;
          const height = embed.height * fit;
          drawOrientedImage(page, embed, embed.orientation, {
            x: ann.x + (ann.width - width) / 2,
            y: bottom + (ann.height - height) / 2,
            width,
            height,
          });
          break;
        }

        case "note": {
          // Flattened sticky note: coloured panel, header strip, wrapped body.
          const headerHeight = 14;
          // Other scripts as a picture of the text, as for text boxes.
          const img =
            /[^\x00-\xFF]/.test(ann.text) && typeof document !== "undefined"
              ? await renderTextImage(ann.text, 9, "#1a1a1a", false, ann.width - 10)
              : null;
          const lines = img ? [] : wrapText(ann.text, helvetica, 9, ann.width - 10);
          // Tall enough for every line: a note made narrower after it was
          // written would otherwise lose its last lines.
          const height = Math.max(ann.height, headerHeight + (img ? img.height + 6 : lines.length * 11 + 6));
          const low = ph - ann.y - height;
          page.drawRectangle({
            x: ann.x,
            y: low,
            width: ann.width,
            height,
            color: hex(ann.color),
            opacity: 0.22,
            borderColor: hex(ann.color),
            borderWidth: 1,
          });
          page.drawRectangle({
            x: ann.x,
            y: low + height - headerHeight,
            width: ann.width,
            height: headerHeight,
            color: hex(ann.color),
            opacity: 0.85,
          });
          page.drawText("Note", {
            x: ann.x + 5,
            y: low + height - headerHeight + 4,
            size: 8,
            font: helveticaBold,
            color: rgb(0.15, 0.12, 0.05),
          });
          if (img) {
            const embedded = await doc.embedPng(img.png);
            // Its first baseline where Helvetica's would be.
            page.drawImage(embedded, {
              x: ann.x + 5,
              y: low + height - headerHeight - 3 - img.height,
              width: img.width,
              height: img.height,
            });
            break;
          }
          lines.forEach((line, i) => {
            page.drawText(line, {
              x: ann.x + 5,
              y: low + height - headerHeight - 12 - i * 11,
              size: 9,
              font: helvetica,
              color: rgb(0.1, 0.1, 0.1),
            });
          });
          break;
        }

        case "shape": {
          const stroke = hex(ann.stroke);
          const fill = ann.fill ? hex(ann.fill) : undefined;

          if (ann.shape === "whiteout") {
            page.drawRectangle({
              x: ann.x,
              y: bottom,
              width: ann.width,
              height: ann.height,
              color: rgb(1, 1, 1),
            });
            break;
          }

          // The editor draws the outline inside the box; pdf-lib centres it on
          // the edge, so the saved shape would be a stroke width bigger.
          const inset = Math.min(ann.strokeWidth, ann.width, ann.height) / 2;

          if (ann.shape === "rect") {
            page.drawRectangle({
              x: ann.x + inset,
              y: bottom + inset,
              width: ann.width - 2 * inset,
              height: ann.height - 2 * inset,
              borderColor: stroke,
              borderWidth: ann.strokeWidth,
              color: fill,
              opacity: fill ? ann.opacity : undefined,
              borderOpacity: ann.opacity,
            });
            break;
          }

          if (ann.shape === "ellipse") {
            page.drawEllipse({
              x: ann.x + ann.width / 2,
              y: bottom + ann.height / 2,
              xScale: Math.max(0.5, ann.width / 2 - inset),
              yScale: Math.max(0.5, ann.height / 2 - inset),
              borderColor: stroke,
              borderWidth: ann.strokeWidth,
              color: fill,
              opacity: fill ? ann.opacity : undefined,
              borderOpacity: ann.opacity,
            });
            break;
          }

          // line + arrow
          const x1 = ann.x1 ?? ann.x;
          const y1 = ann.y1 ?? ann.y;
          const x2 = ann.x2 ?? ann.x + ann.width;
          const y2 = ann.y2 ?? ann.y + ann.height;
          const start = { x: x1, y: ph - y1 };
          const end = { x: x2, y: ph - y2 };
          page.drawLine({
            start,
            end,
            thickness: ann.strokeWidth,
            color: stroke,
            opacity: ann.opacity,
            // Round ends, as the editor draws them.
            lineCap: LineCapStyle.Round,
          });

          if (ann.shape === "arrow") {
            const angle = Math.atan2(end.y - start.y, end.x - start.x);
            const head = Math.max(8, ann.strokeWidth * 4);
            for (const spread of [Math.PI * 0.82, -Math.PI * 0.82]) {
              page.drawLine({
                start: end,
                end: {
                  x: end.x + head * Math.cos(angle + spread),
                  y: end.y + head * Math.sin(angle + spread),
                },
                thickness: ann.strokeWidth,
                color: stroke,
                opacity: ann.opacity,
                lineCap: LineCapStyle.Round,
              });
            }
          }
          break;
        }

        case "markup": {
          const color = hex(ann.color);
          if (ann.markup === "highlight") {
            page.drawRectangle({
              x: ann.x,
              y: bottom,
              width: ann.width,
              height: ann.height,
              color,
              opacity: ann.opacity,
            });
          } else {
            // Underline sits at the baseline, strikeout through the middle.
            const y =
              ann.markup === "underline" ? bottom + 1 : bottom + ann.height / 2;
            page.drawLine({
              start: { x: ann.x, y },
              end: { x: ann.x + ann.width, y },
              thickness: Math.max(1, ann.height * 0.08),
              color,
              opacity: ann.opacity,
            });
          }
          break;
        }

        case "link": {
          const r = userRect(ann.x, bottom, ann.width, ann.height);
          const rect = [r.x, r.y, r.x + r.width, r.y + r.height];
          const address = linkAddress(ann.url);
          // A box left without an address is not a link to anywhere.
          if (!address && !(ann.targetPage !== null && pages[ann.targetPage])) break;
          const action =
            ann.targetPage !== null && pages[ann.targetPage]
              ? {
                  Type: "Action",
                  S: "GoTo",
                  D: [pages[ann.targetPage].ref, PDFName.of("Fit")],
                }
              : {
                  Type: "Action",
                  S: "URI",
                  // pdf-lib writes the text as it is: escaped so a ")" or a backslash in the address can't end the string early.
                  URI: PDFString.of((address ?? "").replace(/[\\()]/g, (c) => `\\${c}`)),
                };
          addRawAnnotation(doc, page, {
            Type: "Annot",
            Subtype: "Link",
            Rect: rect,
            Border: [0, 0, 0],
            A: action,
          });
          // A faint underline so the link is discoverable in print too.
          page.drawLine({
            start: { x: ann.x, y: bottom },
            end: { x: ann.x + ann.width, y: bottom },
            thickness: 0.75,
            color: rgb(0.23, 0.35, 0.9),
            opacity: 0.7,
          });
          break;
        }

        case "field": {
          const opts = userRect(ann.x, bottom, ann.width, ann.height);
          // On rotated pages the widget's contents must turn with the page
          // (/MK /R). pdf-lib's own `rotate` option also turns the rectangle,
          // which would move the field, so set it on the widget instead.
          const upright = (f: PDFField) => {
            if (!frame.rotation) return;
            for (const w of f.acroField.getWidgets()) {
              if (w.P() === page.ref || !w.P()) w.getOrCreateAppearanceCharacteristics().setRotation(frame.rotation);
            }
            form.markFieldAsDirty(f.ref);
          };
          try {
            // Values are set once the widget is on the page: addToPage draws
            // the field, and fails on letters Helvetica lacks (drawFields
            // below leaves those to the reader).
            if (ann.field === "text") {
              const f = form.createTextField(uniqueName(ann.name));
              // The widget must exist before the font size is applied — setting
              // it first makes pdf-lib throw and leaves a field with no widget.
              f.addToPage(page, { ...opts, font: helvetica });
              try {
                f.setFontSize(ann.fontSize);
              } catch {
                // Keep the default size rather than losing the field.
              }
              if (ann.value) f.setText(ann.value);
              upright(f);
            } else if (ann.field === "checkbox") {
              const f = form.createCheckBox(uniqueName(ann.name));
              f.addToPage(page, opts);
              if (ann.value === "true") f.check();
              upright(f);
            } else if (ann.field === "dropdown") {
              const f = form.createDropdown(uniqueName(ann.name));
              f.setOptions(ann.options.length ? ann.options : ["Option 1"]);
              f.addToPage(page, { ...opts, font: helvetica });
              if (ann.value) f.select(ann.value);
              upright(f);
            } else {
              // Radio buttons sharing a name belong to one group.
              let group = radioGroups.get(ann.name);
              if (!group) {
                group = form.createRadioGroup(uniqueName(ann.name));
                radioGroups.set(ann.name, group);
              }
              const option = ann.value || `Option ${group.getOptions().length + 1}`;
              group.addOptionToPage(option, page, opts);
              upright(group);
            }
          } catch {
            // A field name collision or malformed form should not kill the export.
          }
          break;
        }
      }
    }

    if (transformed) page.pushOperators(popGraphicsState());
  }

  await drawFields(form, helvetica);

  if (options.watermark) await stampWatermark(doc, helvetica);

  return doc.save({ updateFieldAppearances: false });
}

/** Rotate a set of pages by a relative angle. */
export async function rotatePagesBy(
  bytes: ArrayBuffer | Uint8Array,
  pageIndices: number[],
  delta: number
): Promise<Uint8Array> {
  const doc = await openPdf(bytes);
  const targets = new Set(pageIndices);
  doc.getPages().forEach((page, i) => {
    if (targets.has(i)) {
      page.setRotation(degrees((page.getRotation().angle + delta + 360) % 360));
    }
  });
  return doc.save();
}

/** Insert a blank page of the same size after the given index. */
export async function insertBlankPage(
  bytes: ArrayBuffer | Uint8Array,
  afterIndex: number
): Promise<Uint8Array> {
  const doc = await openPdf(bytes);
  const reference = doc.getPages()[afterIndex] ?? doc.getPages()[0];
  // Match the page as displayed: a portrait page shown landscape via /Rotate
  // gets a landscape blank.
  const { width, height } = reference
    ? pageFrame(reference)
    : { width: 595.28, height: 841.89 };
  doc.insertPage(afterIndex + 1, [width, height]);
  return doc.save();
}
