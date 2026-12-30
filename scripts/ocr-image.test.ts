import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  OCR_MAX_ORIGINAL_BYTES,
  OCR_MESSAGES,
  ocrFileKind,
  validateOcrFile,
} from "../lib/ocr/image.ts";

function fakeFile(name: string, type: string, size: number): File {
  const buffer = new Uint8Array(Math.min(size, 16));
  const file = new File([buffer], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("validateOcrFile", () => {
  it("accepts jpg png webp pdf and docx", () => {
    assert.equal(validateOcrFile(fakeFile("notes.jpg", "image/jpeg", 1200)), null);
    assert.equal(validateOcrFile(fakeFile("notes.png", "image/png", 1200)), null);
    assert.equal(validateOcrFile(fakeFile("notes.webp", "image/webp", 1200)), null);
    assert.equal(validateOcrFile(fakeFile("notes.pdf", "application/pdf", 1200)), null);
    assert.equal(
      validateOcrFile(
        fakeFile(
          "notes.docx",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          1200,
        ),
      ),
      null,
    );
    assert.equal(ocrFileKind(fakeFile("notes.pdf", "application/pdf", 1200)), "pdf");
    assert.equal(ocrFileKind(fakeFile("notes.docx", "", 1200)), "docx");
  });

  it("rejects unsupported types", () => {
    assert.equal(
      validateOcrFile(fakeFile("notes.gif", "image/gif", 1200)),
      OCR_MESSAGES.unsupported,
    );
    assert.equal(
      validateOcrFile(fakeFile("notes.doc", "application/msword", 1200)),
      OCR_MESSAGES.unsupported,
    );
  });

  it("rejects oversized and empty files", () => {
    assert.equal(
      validateOcrFile(fakeFile("big.jpg", "image/jpeg", OCR_MAX_ORIGINAL_BYTES + 1)),
      OCR_MESSAGES.tooLarge,
    );
    assert.equal(
      validateOcrFile(fakeFile("empty.jpg", "image/jpeg", 0)),
      OCR_MESSAGES.empty,
    );
  });
});
