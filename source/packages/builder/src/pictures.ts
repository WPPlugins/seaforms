/**
 * Pictures for answers and picture blocks, made ready in the browser before they're sent: drawn again
 * at the size a form needs, the right way up, as WebP (JPEG or PNG where the browser can't write
 * WebP), which also leaves behind where a photo was taken. Or one that's already on the web, loaded
 * once to prove it's a picture and to measure it, so the page can hold its room.
 */
import type { Picture } from "./model.ts";

/** Said to the person, beside the picture. */
export class PictureError extends Error {}

/** What the file box takes. */
export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const WRONG_KIND = "Use a PNG, JPEG or WebP.";
/** The longest side it's kept at, in pixels: across the form, and beside an answer. */
export const LONGEST = { block: 1600, answer: 800 } as const;
/** The most the server takes. */
export const MAX_BYTES = 2 * 1024 * 1024;

export interface Pictures {
  /** Makes it ready and sends it. `still`: it was moving, and now isn't. */
  add(file: File, longest: number): Promise<Picture & { still?: boolean }>;
  /** Loads a picture that's on the web, and measures it. */
  measure(url: string): Promise<Picture>;
}

/** The size it's drawn at: never bigger than it is, its longest side at most `longest`. */
export function fitted(width: number, height: number, longest: number): { width: number; height: number } {
  const by = Math.min(1, longest / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)) };
}

/** Whether these bytes are a picture that moves: more than one frame in a GIF, or an animated WebP or PNG. */
export function moves(b: Uint8Array): boolean {
  const at = (i: number, text: string) => [...text].every((c, j) => b[i + j] === c.charCodeAt(0));
  if (at(0, "GIF8")) {
    let frames = 0;
    for (let i = 0; i + 2 < b.length && frames < 2; i++) if (b[i] === 0x21 && b[i + 1] === 0xf9 && b[i + 2] === 4) frames++;
    return frames > 1;
  }
  const name = at(0, "RIFF") ? "ANIM" : b[0] === 0x89 ? "acTL" : null;
  if (!name) return false;
  for (let i = 12; i < Math.min(b.length, 4096); i++) if (at(i, name)) return true;
  return false;
}

const toBlob = (c: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((done) => { c.toBlob(done, type, quality); });

/** The picture as it's sent: base64, small enough for the server. */
export async function shrink(file: File, longest: number): Promise<{ data: string; still: boolean }> {
  if (!PICTURE_TYPES.includes(file.type)) throw new PictureError(WRONG_KIND);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new PictureError(`That picture can't be opened. ${WRONG_KIND}`); }
  try {
    // A photo has nothing see-through, so it can be a JPEG; anything else keeps its see-through parts.
    const other = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
    for (const size of [longest, longest * 0.75, longest * 0.5]) {
      const { width, height } = fitted(bitmap.width, bitmap.height, size);
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const draw = canvas.getContext("2d");
      if (!draw) throw new PictureError("This browser can't get the picture ready. Use a web address instead.");
      draw.imageSmoothingQuality = "high";
      draw.drawImage(bitmap, 0, 0, width, height);
      for (const quality of [0.86, 0.75, 0.6, 0.45]) {
        let made = await toBlob(canvas, "image/webp", quality);
        // A browser that can't write WebP hands back a PNG.
        if (made?.type !== "image/webp") made = await toBlob(canvas, other, quality);
        if (made && made.size <= MAX_BYTES) return { data: base64(new Uint8Array(await made.arrayBuffer())), still: moves(bytes) };
      }
    }
  } finally { bitmap.close(); }
  throw new PictureError("That picture is still over 2 MB after making it smaller. Try another one.");
}

export function base64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** A picture at a web address, loaded to see that it is one. */
export function measure(url: string): Promise<Picture> {
  return new Promise((done, fail) => {
    const img = new Image();
    const stop = (why: string) => { clearTimeout(timer); img.onload = img.onerror = null; fail(new PictureError(why)); };
    const timer = setTimeout(() => stop("That address took too long to answer. Check it, or choose a picture from your computer."), 15_000);
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) return stop(`That picture has no size of its own. ${WRONG_KIND}`);
      clearTimeout(timer);
      done({ url, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => stop("There's no picture at that address, or the site it's on doesn't share it.");
    img.src = url;
  });
}

/** A web address a picture can be at, or why not. Only https: a page that's https can't show anything else. */
export function pictureAddress(text: string): { url: string } | { why: string } {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return { why: "Write the whole address, starting with https://." }; }
  return url.protocol === "https:" ? { url: url.href } : { why: "The address has to start with https://." };
}
