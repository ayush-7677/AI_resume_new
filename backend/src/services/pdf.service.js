import pdfParse from "pdf-parse/lib/pdf-parse.js";
import { AppError } from "../utils/AppError.js";

export async function extractTextFromPdf(buffer) {
  if (!buffer || buffer.length === 0) {
    throw new AppError("The uploaded PDF is empty.", 422);
  }

  const source = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  // PDF files begin with a "%PDF-" signature (it may be preceded by a few
  // bytes of whitespace/BOM, so inspect the first 1 KB rather than offsets 0-4).
  const header = source.subarray(0, 1024).toString("latin1");
  if (!header.includes("%PDF-")) {
    throw new AppError(
      "That file does not look like a valid PDF. Please upload a text-based .pdf resume.",
      400,
    );
  }

  // pdf-parse bundles a legacy pdf.js build that can misread Node `Buffer`
  // views (Multer returns pool-backed Buffers). Hand it a standalone
  // Uint8Array copy instead: same bytes, exact ArrayBuffer, no pooled offset.
  const pdfBytes = Uint8Array.from(source);

  let text = "";
  try {
    const result = await pdfParse(pdfBytes);
    text = result.text || "";
  } catch (error) {
    console.warn(`[pdf] extraction failed: ${error?.message || "unknown error"}`);
    throw new AppError(
      "We could not read this PDF. It may be corrupted or password protected.",
      422,
    );
  }

  const normalized = text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const wordCount = normalized.split(/\s+/).filter(Boolean).length;

  if (normalized.length < 100 || wordCount < 15) {
    throw new AppError(
      "Could not extract readable text. Please upload a text-based PDF rather than a scanned image.",
      422,
    );
  }

  return normalized;
}
