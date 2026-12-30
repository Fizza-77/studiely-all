import { guestIds } from "@/lib/auth/guest";
import { extractTextFromImage } from "@/lib/firebase/functions";
import {
  blobToBase64,
  friendlyOcrError,
  OCR_MESSAGES,
  prepareOcrFile,
} from "@/lib/ocr/image";

export async function extractTextFromImageFile(
  file: File,
  options?: { guest?: boolean },
): Promise<string> {
  try {
    const prepared = await prepareOcrFile(file);
    const imageBase64 = await blobToBase64(prepared.blob);
    const guest = options?.guest === true;
    const result = await extractTextFromImage({
      imageBase64,
      mimeType: prepared.mimeType,
      filename: prepared.filename,
      guest,
      ...(guest
        ? {
            deviceId: guestIds.getDeviceId(),
            sessionId: guestIds.getSessionId(),
          }
        : {}),
    });
    const text = (result.fullText || result.text || "").trim();
    if (!text) throw new Error(OCR_MESSAGES.noText);
    return text;
  } catch (error) {
    throw new Error(friendlyOcrError(error));
  }
}
