export const OCR_MAX_ORIGINAL_BYTES = 10 * 1024 * 1024;
export const OCR_COMPRESS_TARGET_BYTES = 4 * 1024 * 1024;
export const OCR_MAX_EDGE_PX = 2048;

export type OcrFileKind = "image" | "pdf" | "docx";

export const OCR_ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export const OCR_ALLOWED_EXT = new Set(["jpg", "jpeg", "png", "webp"]);

const PDF_MIME = new Set(["application/pdf", "application/x-pdf"]);
const DOCX_MIME = new Set([
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const OCR_MESSAGES = {
  unsupported:
    "Unsupported file format. Please upload JPG, PNG, WEBP, PDF, or Word (.docx).",
  tooLarge: "File is too large. Please upload a file smaller than 10 MB.",
  empty: "The selected file is empty.",
  noText:
    "No readable text was found in this file. Please upload a clearer image or document containing text.",
  unavailable:
    "OCR service is currently unavailable. Please try again in a moment.",
  timeout: "OCR took too long. Please try again with a smaller file.",
  auth: "Sign in or continue as a guest to extract text.",
  network: "Could not reach the OCR service. Check your connection and try again.",
  failed: "We couldn't process this file. Please try again with a clearer file.",
  pdfOnly: "A PDF must be uploaded alone. Remove other files first.",
  docOnly: "A Word document must be uploaded alone. Remove other files first.",
  imagesOnly: "Images can be added together, but not with a PDF or Word file.",
  oneDocument: "Please upload only one PDF or Word document.",
} as const;

export function extensionOf(filename: string): string {
  const parts = filename.toLowerCase().split(".");
  return parts.length > 1 ? (parts.pop() ?? "") : "";
}

export function ocrFileKind(file: File): OcrFileKind | null {
  const mime = (file.type || "").toLowerCase();
  const ext = extensionOf(file.name);
  if (OCR_ALLOWED_MIME.has(mime) || OCR_ALLOWED_EXT.has(ext)) return "image";
  if (PDF_MIME.has(mime) || ext === "pdf") return "pdf";
  if (DOCX_MIME.has(mime) || ext === "docx") return "docx";
  return null;
}

export function validateOcrFile(file: File): string | null {
  if (!ocrFileKind(file)) return OCR_MESSAGES.unsupported;
  if (file.size <= 0) return OCR_MESSAGES.empty;
  if (file.size > OCR_MAX_ORIGINAL_BYTES) return OCR_MESSAGES.tooLarge;
  return null;
}

/** @deprecated Use validateOcrFile. Kept for existing image-only callers. */
export function validateOcrImageFile(file: File): string | null {
  return validateOcrFile(file);
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(OCR_MESSAGES.failed));
    };
    image.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error(OCR_MESSAGES.failed));
          return;
        }
        resolve(blob);
      },
      type,
      quality,
    );
  });
}

/** Compress large photos so the callable payload stays within infrastructure limits. */
export async function prepareOcrImage(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  filename: string;
}> {
  const validationError = validateOcrFile(file);
  if (validationError) throw new Error(validationError);

  if (file.size <= OCR_COMPRESS_TARGET_BYTES) {
    return {
      blob: file,
      mimeType: file.type === "image/jpg" ? "image/jpeg" : file.type || "image/jpeg",
      filename: file.name,
    };
  }

  const image = await loadImage(file);
  const scale = Math.min(1, OCR_MAX_EDGE_PX / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(OCR_MESSAGES.failed);
  ctx.drawImage(image, 0, 0, width, height);

  let quality = 0.86;
  let blob = await canvasToBlob(canvas, "image/jpeg", quality);
  while (blob.size > OCR_COMPRESS_TARGET_BYTES && quality > 0.55) {
    quality -= 0.1;
    blob = await canvasToBlob(canvas, "image/jpeg", quality);
  }
  if (blob.size > OCR_MAX_ORIGINAL_BYTES) {
    throw new Error(OCR_MESSAGES.tooLarge);
  }

  const base = file.name.replace(/\.[^.]+$/, "") || "upload";
  return {
    blob,
    mimeType: "image/jpeg",
    filename: `${base}.jpg`,
  };
}

export async function prepareOcrFile(file: File): Promise<{
  blob: Blob;
  mimeType: string;
  filename: string;
  kind: OcrFileKind;
}> {
  const validationError = validateOcrFile(file);
  if (validationError) throw new Error(validationError);
  const kind = ocrFileKind(file);
  if (!kind) throw new Error(OCR_MESSAGES.unsupported);

  if (kind === "image") {
    const prepared = await prepareOcrImage(file);
    return { ...prepared, kind };
  }

  return {
    blob: file,
    mimeType: kind === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    filename: file.name,
    kind,
  };
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error(OCR_MESSAGES.failed));
    reader.readAsDataURL(blob);
  });
}

export function friendlyOcrError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/unsupported|jpg|png|webp|pdf|docx|word/i.test(message)) {
    return message.trim() || OCR_MESSAGES.unsupported;
  }
  if (/too large|10 MB/i.test(message)) return OCR_MESSAGES.tooLarge;
  if (/no readable text|NO_TEXT_FOUND/i.test(message)) return OCR_MESSAGES.noText;
  if (/too long|deadline|timeout/i.test(message)) return OCR_MESSAGES.timeout;
  if (/unavailable|503/i.test(message)) return OCR_MESSAGES.unavailable;
  if (/sign in|unauthenticated|guest/i.test(message)) return OCR_MESSAGES.auth;
  if (/network|failed to fetch|could not reach/i.test(message)) return OCR_MESSAGES.network;
  return message.trim() || OCR_MESSAGES.failed;
}
