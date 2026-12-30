"use client";

import { useEffect, useRef, useState } from "react";

import { TextArea } from "@/components/ui/auth-form";
import { extractTextFromImageFile } from "@/lib/ocr/extract";
import {
  OCR_MESSAGES,
  ocrFileKind,
  validateOcrFile,
  type OcrFileKind,
} from "@/lib/ocr/image";

const MAX_OCR_PAGES = 8;

type OcrPage = {
  id: string;
  file: File;
  previewUrl: string;
  extracted: boolean;
  kind: OcrFileKind;
};

type OcrExtractPanelProps = {
  guest: boolean;
  disabled?: boolean;
  sourceText: string;
  onSourceTextChange: (value: string) => void;
};

function createPageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function appendPageText(existing: string, next: string, pageNumber: number) {
  const block = `Page ${pageNumber}\n${next.trim()}`;
  return existing.trim() ? `${existing.trim()}\n\n${block}` : block;
}

export function OcrExtractPanel({
  guest,
  disabled = false,
  sourceText,
  onSourceTextChange,
}: OcrExtractPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pagesRef = useRef<OcrPage[]>([]);
  const [pages, setPages] = useState<OcrPage[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [extractingPageId, setExtractingPageId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showSourceHelp, setShowSourceHelp] = useState(false);

  const pendingPages = pages.filter((page) => !page.extracted);
  const extractedCount = pages.filter((page) => page.extracted).length;
  const locked = disabled || extracting;
  const remainingSlots = Math.max(0, MAX_OCR_PAGES - pages.length);
  const hasDocument = pages.some((page) => page.kind === "pdf" || page.kind === "docx");
  const canAddMore = remainingSlots > 0 && !hasDocument;

  useEffect(() => {
    pagesRef.current = pages;
  }, [pages]);

  useEffect(() => {
    return () => {
      for (const page of pagesRef.current) URL.revokeObjectURL(page.previewUrl);
    };
  }, []);

  function openPicker() {
    if (locked) return;
    if (!canAddMore) {
      setError(
        hasDocument
          ? OCR_MESSAGES.oneDocument
          : `You can extract up to ${MAX_OCR_PAGES} pages at a time.`,
      );
      return;
    }
    inputRef.current?.click();
  }

  function addFiles(fileList: FileList | File[] | null) {
    const files = fileList ? Array.from(fileList) : [];
    if (!files.length) return;

    const accepted: OcrPage[] = [];
    let firstError: string | null = null;
    const kinds = files.map((file) => ocrFileKind(file));
    const documentFiles = files.filter(
      (_file, index) => kinds[index] === "pdf" || kinds[index] === "docx",
    );
    const imageFiles = files.filter((_file, index) => kinds[index] === "image");

    if (hasDocument) {
      setError(OCR_MESSAGES.imagesOnly);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    if (documentFiles.length) {
      if (pages.length || files.length > 1 || documentFiles.length > 1) {
        setError(
          documentFiles.some((file) => ocrFileKind(file) === "pdf")
            ? OCR_MESSAGES.pdfOnly
            : OCR_MESSAGES.docOnly,
        );
        if (inputRef.current) inputRef.current.value = "";
        return;
      }
      const file = documentFiles[0];
      const validationError = validateOcrFile(file);
      if (validationError) {
        setError(validationError);
        if (inputRef.current) inputRef.current.value = "";
        return;
      }
      const kind = ocrFileKind(file);
      if (!kind) {
        setError(OCR_MESSAGES.unsupported);
        return;
      }
      setPages([
        {
          id: createPageId(),
          file,
          previewUrl: URL.createObjectURL(file),
          extracted: false,
          kind,
        },
      ]);
      setError(null);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    if (imageFiles.length !== files.length) {
      firstError = OCR_MESSAGES.unsupported;
    }

    for (const file of imageFiles) {
      if (accepted.length >= remainingSlots) {
        firstError = `You can extract up to ${MAX_OCR_PAGES} pages at a time.`;
        break;
      }
      const validationError = validateOcrFile(file);
      if (validationError) {
        firstError = firstError ?? validationError;
        continue;
      }
      accepted.push({
        id: createPageId(),
        file,
        previewUrl: URL.createObjectURL(file),
        extracted: false,
        kind: "image",
      });
    }

    if (accepted.length) {
      setPages((current) => [...current, ...accepted]);
    }
    setError(
      accepted.length
        ? firstError
        : firstError ?? OCR_MESSAGES.unsupported,
    );
    if (inputRef.current) inputRef.current.value = "";
  }

  function removePage(pageId: string) {
    setPages((current) => {
      const target = current.find((page) => page.id === pageId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return current.filter((page) => page.id !== pageId);
    });
    setError(null);
  }

  function clearAllPages() {
    for (const page of pages) URL.revokeObjectURL(page.previewUrl);
    setPages([]);
    setError(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function onExtract() {
    if (!pendingPages.length || extracting || disabled) return;
    setExtracting(true);
    setError(null);

    let combined = sourceText;
    let extractedNow = 0;
    try {
      for (const page of pendingPages) {
        setExtractingPageId(page.id);
        const text = await extractTextFromImageFile(page.file, { guest });
        const pageNumber = extractedCount + extractedNow + 1;
        combined = appendPageText(combined, text, pageNumber);
        extractedNow += 1;
        onSourceTextChange(combined);
        setPages((current) =>
          current.map((item) =>
            item.id === page.id ? { ...item, extracted: true } : item,
          ),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : OCR_MESSAGES.failed);
    } finally {
      setExtracting(false);
      setExtractingPageId(null);
    }
  }

  return (
    <section className="ocr-panel overflow-hidden rounded-[28px]">
      <p className="ocr-new-banner">
        <span aria-hidden>✨</span>
        New feature added. Use this to turn your notes, PDF, or Word file into study material.
      </p>
      <div className="p-5 sm:p-6">
      <div className="mb-1 flex items-start gap-3">
        <span className="flex size-9 items-center justify-center rounded-2xl bg-[var(--color-indigo-soft)] text-[var(--brand-indigo)]">
          <ImageScanIcon />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-heading text-xl font-extrabold text-[var(--color-text)]">
            Extract Text from Image
          </h2>
          <p className="mt-0.5 text-xs text-[var(--color-text-muted)] sm:text-[13px]">
            Upload one or more images, or one PDF or Word file, then review the
            text before generating.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowSourceHelp((open) => !open)}
          className="ocr-help-btn"
          aria-label="Why extracted text helps generate the summary"
          aria-expanded={showSourceHelp}
        >
          ?
        </button>
      </div>
      {showSourceHelp ? (
        <p className="ocr-help-note mt-3">
          This extracted text is the study material for your summary.
          When you generate Summary Notes or Flashcards, Studiely uses
          this text as the main content, so the notes follow your own
          page, PDF, or Word file. You can edit the text first, then
          keep your topic and generate.
        </p>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp,application/pdf,.pdf,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        multiple
        disabled={locked}
        onChange={(event) => addFiles(event.target.files)}
      />

      <div className="ocr-stage mt-4">
        <div className="ocr-page-row">
          {pages.length ? (
            pages.map((page, index) => (
              <div
                key={page.id}
                className={`ocr-extracted-thumb ${
                  page.kind !== "image" ? "ocr-extracted-thumb-document" : ""
                } ${
                  extractingPageId === page.id ? "ocr-extracted-thumb-busy" : ""
                }`}
              >
                {page.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={page.previewUrl}
                    alt={`${page.extracted ? "Extracted" : "Selected"} page ${index + 1}`}
                  />
                ) : page.kind === "pdf" ? (
                  <object
                    data={`${page.previewUrl}#toolbar=0&navpanes=0&view=FitH`}
                    type="application/pdf"
                    className="ocr-pdf-preview"
                    aria-label={page.file.name}
                  >
                    <div className="ocr-file-preview ocr-file-preview-full">
                      <strong>PDF</strong>
                      <span>{page.file.name}</span>
                    </div>
                  </object>
                ) : (
                  <div className="ocr-file-preview ocr-file-preview-full">
                    <strong>WORD</strong>
                    <span>{page.file.name}</span>
                  </div>
                )}
                {extractingPageId === page.id ? (
                  <div
                    className="ocr-scan-overlay absolute inset-0"
                    role="status"
                    aria-live="polite"
                    aria-label="Extracting text from file"
                  >
                    <div className="ocr-scan-grid" />
                    <div className="ocr-scan-line" />
                  </div>
                ) : page.kind === "image" ? (
                  page.extracted ? (
                    <span className="ocr-extracted-overlay">Extracted</span>
                  ) : (
                    <span className="ocr-pending-overlay">Ready</span>
                  )
                ) : (
                  <span
                    className={`ocr-doc-status ${
                      page.extracted ? "ocr-doc-status-extracted" : ""
                    }`}
                  >
                    {page.extracted ? "Extracted" : "Ready"}
                  </span>
                )}
                <em title={page.file.name}>
                  {page.kind === "image" ? `Page ${index + 1}` : page.file.name}
                </em>
                {!page.extracted && !locked ? (
                  <button
                    type="button"
                    className="ocr-thumb-remove"
                    onClick={() => removePage(page.id)}
                    aria-label={`Remove ${page.kind === "image" ? `page ${index + 1}` : page.file.name}`}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            ))
          ) : (
            <div className="ocr-page-empty">
              Selected pages will appear here in a row.
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={locked || !canAddMore}
          onClick={openPicker}
          onDragEnter={(event) => {
            event.preventDefault();
            if (!locked) setDragOver(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            if (!locked) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            if (locked) return;
            addFiles(event.dataTransfer.files);
          }}
          className={`ocr-dropzone ocr-dropzone-side ${
            dragOver ? "border-[var(--brand-indigo)]" : ""
          }`}
        >
          <span className="mb-2 flex size-10 items-center justify-center rounded-2xl bg-[var(--color-card)] text-[var(--brand-indigo)] shadow-[0_8px_20px_rgba(79,53,242,0.12)]">
            <UploadIcon />
          </span>
          <span className="text-sm font-extrabold text-[var(--brand-indigo)]">
            {hasDocument
              ? "One file only"
              : pages.length
                ? "Extract more"
                : "Select files"}
          </span>
          <span className="mt-1 px-2 text-[11px] leading-4 text-[var(--color-text-muted)]">
            {hasDocument ? (
              <>
                PDF or Word is one file
                <br />
                Clear it to add images
              </>
            ) : (
              <>
                JPG, PNG, WEBP, PDF, Word
                <br />
                one or more at a time
              </>
            )}
          </span>
        </button>
      </div>

      {pendingPages.length ? (
        <button
          type="button"
          disabled={locked}
          onClick={() => void onExtract()}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#4F35F2] px-4 py-3 text-sm font-extrabold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {extracting ? (
            <>
              <span className="ocr-spinner" aria-hidden />
              Extracting text…
            </>
          ) : pendingPages.length > 1 ? (
            `Extract Text from ${pendingPages.length} pages`
          ) : (
            "Extract Text"
          )}
        </button>
      ) : extractedCount ? (
        <p className="mt-3 text-xs text-[var(--color-text-muted)]">
          {hasDocument
            ? "This document is extracted. Clear it if you want to upload images instead."
            : extractedCount === 1
              ? "Page 1 is extracted. Use Extract more to add more pages."
              : `${extractedCount} pages extracted. Use Extract more to add more pages.`}
        </p>
      ) : null}

      {pages.length ? (
        <button
          type="button"
          disabled={locked}
          onClick={clearAllPages}
          className="mt-3 text-xs font-bold text-[var(--color-text-muted)] hover:text-[var(--color-text)] disabled:opacity-60"
        >
          Clear all pages
        </button>
      ) : null}

      {error ? (
        <p
          className="mt-3 rounded-2xl bg-[var(--color-error-light)] px-3 py-2 text-sm font-medium text-[var(--color-error)]"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      {sourceText ? (
        <div className="ocr-result-card mt-4 rounded-[22px] p-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <label className="text-sm font-extrabold text-[var(--color-text)]">
              Extracted text
            </label>
            <span className="rounded-full bg-[var(--color-indigo-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--brand-indigo)]">
              {extractedCount || pages.length || 1} page
              {(extractedCount || pages.length || 1) === 1 ? "" : "s"} ·{" "}
              {sourceText.trim().length} characters
            </span>
          </div>
          <TextArea
            value={sourceText}
            onChange={(event) => onSourceTextChange(event.target.value)}
            disabled={locked}
            rows={8}
            className="ocr-extracted-editor min-h-40 bg-[var(--color-input-bg)]"
          />
          <p className="mt-2 text-xs text-[var(--color-text-muted)]">
            Edit the text if needed, keep your topic, then generate notes or
            flashcards with the button below.
          </p>
        </div>
      ) : null}
      </div>
    </section>
  );
}

function ImageScanIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect
        x="3.5"
        y="5"
        width="17"
        height="14"
        rx="3"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M7 15.5 10.2 12l2.3 2.4L16.8 10"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M4 9.5h16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 16V5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M8 8.5 12 4.5 16 8.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5 16.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-1.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}
