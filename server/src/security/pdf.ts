import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { config } from '../config.js';
import { sha256Buffer } from './crypto.js';

export class PdfValidationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = 'INVALID_PDF', statusCode = 400) {
    super(message);
    this.name = 'PdfValidationError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface ParsedPdfResult {
  sha256: string;
  sizeBytes: number;
  pageCount: number;
  extractedText: string;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new PdfValidationError(message, 'PDF_PARSE_TIMEOUT', 408));
    }, timeoutMs);

    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Validates actual PDF binary content (magic header, size <= 5MB, valid structure, pages <= 10),
 * parses text under a strict timeout, and computes the exact SHA-256 hash of the original bytes.
 */
export async function inspectAndHashPdf(
  buffer: Buffer,
  options?: { timeoutMs?: number; maxBytes?: number; maxPages?: number }
): Promise<ParsedPdfResult> {
  const maxBytes = options?.maxBytes ?? config.maxPdfBytes;
  const maxPages = options?.maxPages ?? config.maxPdfPages;
  const timeoutMs = options?.timeoutMs ?? config.pdfParseTimeoutMs;

  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new PdfValidationError('Uploaded file is empty.', 'EMPTY_FILE', 400);
  }

  if (buffer.length > maxBytes) {
    throw new PdfValidationError(
      `PDF exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      'FILE_TOO_LARGE',
      413
    );
  }

  // Verify actual PDF magic header (%PDF- within first 1024 bytes per PDF spec)
  const headerSlice = buffer.subarray(0, Math.min(buffer.length, 1024)).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw new PdfValidationError(
      'Uploaded file is not a valid PDF document (missing %PDF- signature).',
      'INVALID_PDF_SIGNATURE',
      400
    );
  }

  // Compute exact SHA-256 of original uploaded bytes before any parsing
  const sha256 = sha256Buffer(buffer);

  // Structural validation and page count check via pdf-lib
  let pageCount = 0;
  try {
    const pdfDoc = await withTimeout(
      PDFDocument.load(buffer, { ignoreEncryption: false, throwOnInvalidObject: true }),
      timeoutMs,
      'PDF structural inspection timed out.'
    );
    pageCount = pdfDoc.getPageCount();
  } catch (err) {
    if (err instanceof PdfValidationError) throw err;
    throw new PdfValidationError(
      'Uploaded PDF is malformed, encrypted, or cannot be parsed safely.',
      'MALFORMED_PDF',
      400
    );
  }

  if (pageCount < 1 || pageCount > maxPages) {
    throw new PdfValidationError(
      `PDF must contain between 1 and ${maxPages} pages (found ${pageCount}).`,
      'PAGE_LIMIT_EXCEEDED',
      400
    );
  }

  // Extract text safely with timeout using pdfjs-dist
  let extractedText = '';
  try {
    const extractPromise = (async () => {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        useWorkerFetch: false,
        verbosity: 0,
      });
      const doc = await loadingTask.promise;
      try {
        const parts: string[] = [];
        const limit = Math.min(doc.numPages, maxPages);
        for (let i = 1; i <= limit; i++) {
          const page = await doc.getPage(i);
          const content = await page.getTextContent();
          const pageStr = content.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ');
          parts.push(pageStr);
        }
        return parts.join('\n').trim();
      } finally {
        await loadingTask.destroy();
      }
    })();

    extractedText = await withTimeout(
      extractPromise,
      timeoutMs,
      'PDF text extraction timed out.'
    );
  } catch (err) {
    if (err instanceof PdfValidationError) throw err;
    throw new PdfValidationError(
      'Failed to extract text from PDF safely.',
      'PDF_TEXT_EXTRACTION_FAILED',
      400
    );
  }

  return {
    sha256,
    sizeBytes: buffer.length,
    pageCount,
    extractedText,
  };
}

/**
 * Generates a real, deterministic-layout PDF document for demos and automated tests.
 */
export async function generateSampleOfferPdf(params: {
  companyName: string;
  companyDomain: string;
  offerReference: string;
  candidateName: string;
  candidateEmail: string;
  roleTitle: string;
  baseSalary: string;
  bonus: string;
  ctc: string;
  joiningDate: string;
  issuanceDate: string;
  expiryDate: string;
  hrEmail: string;
  extraNote?: string;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Offer Letter - ${params.offerReference}`);
  doc.setAuthor(params.companyName);
  doc.setCreator('OfferTrust Demo Generator');
  doc.setCreationDate(new Date('2026-01-15T10:00:00Z'));
  doc.setModificationDate(new Date('2026-01-15T10:00:00Z'));

  const page = doc.addPage([612, 792]);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  let y = 730;
  const draw = (text: string, bold = false, size = 11, gap = 20) => {
    const words = text.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length > 82) {
        lines.push(current.trim());
        current = w;
      } else {
        current = current ? `${current} ${w}` : w;
      }
    }
    if (current.trim()) lines.push(current.trim());

    for (let i = 0; i < lines.length; i++) {
      page.drawText(lines[i], {
        x: 56,
        y,
        size,
        font: bold ? fontBold : fontRegular,
        color: rgb(0.08, 0.12, 0.22),
      });
      y -= i === lines.length - 1 ? gap : 15;
    }
  };

  draw(params.companyName.toUpperCase(), true, 16, 22);
  draw(`Official Employment Offer Letter | Domain: ${params.companyDomain}`, false, 10, 28);
  draw(`Offer Reference: ${params.offerReference}`, true, 11, 18);
  draw(`Issuance Date: ${params.issuanceDate}   |   Expiry Date: ${params.expiryDate}`, false, 10, 28);

  draw(`Dear ${params.candidateName},`, true, 12, 20);
  draw(
    `We are pleased to extend an offer of employment for the position of ${params.roleTitle}`,
    false,
    11,
    16
  );
  draw(`at ${params.companyName}.`, false, 11, 26);

  draw('Compensation & Key Terms:', true, 12, 20);
  draw(`- Candidate Email: ${params.candidateEmail}`, false, 11, 18);
  draw(`- Base Salary: ${params.baseSalary}`, false, 11, 18);
  draw(`- Performance Bonus: ${params.bonus}`, false, 11, 18);
  draw(`- Total CTC: ${params.ctc}`, false, 11, 18);
  draw(`- Target Joining Date: ${params.joiningDate}`, false, 11, 28);

  if (params.extraNote) {
    draw(params.extraNote, false, 10, 24);
  }

  draw(`Issued by: ${params.hrEmail}`, false, 10, 16);
  draw(
    'Note: Verify this offer using its exact PDF SHA-256 hash on OfferTrust.',
    false,
    9,
    16
  );

  const bytes = await doc.save({ useObjectStreams: false });
  return Buffer.from(bytes);
}
