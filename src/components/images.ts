import type { Attachment } from "../claude/useClaude";

/** Types the Claude API takes. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** The API refuses images over 5 MB. */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** Images per message. */
export const IMAGE_MAX_COUNT = 10;

/** Why a file can't be attached, or null when it can. */
export function imageProblem(file: { type: string; size: number; name: string }): string | null {
  if (!IMAGE_TYPES.includes(file.type)) return `${file.name || "This file"} is not a PNG, JPEG, GIF or WebP image.`;
  if (file.size > IMAGE_MAX_BYTES) return `${file.name || "This image"} is larger than 5 MB.`;
  return null;
}

/** "data:image/png;base64,AAAA" -> its media type and data. */
export function splitDataUrl(url: string): { mediaType: string; data: string } | null {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(url);
  return m ? { mediaType: m[1], data: m[2] } : null;
}

/** Read a file into an attachment. Pasted images have no name, so they are numbered. */
export function readImage(file: File, fallbackName: string): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error(`Could not read ${file.name || "the image"}`));
    r.onload = () => {
      const url = String(r.result);
      const parts = splitDataUrl(url);
      if (!parts) return reject(new Error(`Could not read ${file.name || "the image"}`));
      resolve({ ...parts, url, name: file.name || fallbackName });
    };
    r.readAsDataURL(file);
  });
}
