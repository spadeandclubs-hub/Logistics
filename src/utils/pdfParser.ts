import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Configure worker using local bundled Vite asset with CDN fallback
if (typeof window !== 'undefined') {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
  } catch {
    pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
  }
}

export interface PdfPageImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string; // Base64 payload without data URI prefix
}

export interface PdfExtractionResult {
  text: string;
  pageImages: PdfPageImage[];
  isScanned: boolean;
  pageCount: number;
}

/**
 * Fallback binary text extractor for PDFs when worker fails
 */
function extractRawTextFromPdfBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let rawStr = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      rawStr += String.fromCharCode(b);
    } else if (b === 10 || b === 13) {
      rawStr += '\n';
    }
  }

  const matches = rawStr.match(/\(([^()]{2,120})\)/g);
  if (!matches || matches.length === 0) return '';

  const cleanMatches = matches
    .map((m) => m.slice(1, -1).trim())
    .filter((s) => s.length > 1 && !/^[0-9.]+\s+[0-9.]+$/.test(s));

  return cleanMatches.join(' , ');
}

/**
 * Render PDF pages onto offscreen canvas as JPEG base64 images for scanned PDF OCR/vision parsing
 */
export async function renderPdfPagesToImages(
  fileOrBuffer: File | ArrayBuffer,
  maxPages = 8
): Promise<PdfPageImage[]> {
  const arrayBuffer =
    fileOrBuffer instanceof ArrayBuffer ? fileOrBuffer : await fileOrBuffer.arrayBuffer();

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(arrayBuffer),
    useSystemFonts: true,
  });

  const pdf = await loadingTask.promise;
  const pageCount = Math.min(pdf.numPages, maxPages);
  const images: PdfPageImage[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const maxDim = Math.max(baseViewport.width, baseViewport.height, 1);
    const scale = Math.min(2.5, Math.max(1.5, 1800 / maxDim));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    await page.render({ canvas, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const base64 = dataUrl.split(',')[1] || '';
    if (base64) {
      images.push({ mimeType: 'image/jpeg', data: base64 });
    }
  }

  return images;
}

/**
 * Convert an uploaded image file (JPG/PNG/WebP) into a base64 image part
 */
export async function fileToImagePart(file: File): Promise<PdfPageImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
  if (match) {
    return {
      mimeType: match[1].toLowerCase() as PdfPageImage['mimeType'],
      data: match[2],
    };
  }

  // Fallback: re-encode via canvas as JPEG
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Unsupported image format.'));
    img.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 1200;
  canvas.height = img.naturalHeight || 900;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
  }
  const encoded = canvas.toDataURL('image/jpeg', 0.88);
  return {
    mimeType: 'image/jpeg',
    data: encoded.split(',')[1] || '',
  };
}

/**
 * Extract digital text rows AND automatically render scanned pages when no text layer exists
 */
export async function extractManifestFromPDF(file: File): Promise<PdfExtractionResult> {
  const arrayBuffer = await file.arrayBuffer();

  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useSystemFonts: true,
    });

    const pdf = await loadingTask.promise;
    let fullText = '';

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();

      const lineMap: Map<number, { x: number; text: string }[]> = new Map();

      for (const item of textContent.items as any[]) {
        if (!item.str || item.str.trim() === '') continue;
        const y = Math.round(item.transform[5] / 4) * 4;
        const x = item.transform[4];

        if (!lineMap.has(y)) {
          lineMap.set(y, []);
        }
        lineMap.get(y)!.push({ x, text: item.str });
      }

      const sortedY = Array.from(lineMap.keys()).sort((a, b) => b - a);
      const pageLines: string[] = [];
      for (const y of sortedY) {
        const items = lineMap.get(y)!;
        items.sort((a, b) => a.x - b.x);
        const lineStr = items.map((it) => it.text.trim()).join(' , ');
        pageLines.push(lineStr);
      }

      if (pageLines.length > 0) {
        fullText += pageLines.join('\n') + '\n\n';
      }
    }

    const meaningfulChars = fullText.replace(/[^a-zA-Z0-9]/g, '').length;
    if (meaningfulChars >= 25) {
      return {
        text: fullText.trim(),
        pageImages: [],
        isScanned: false,
        pageCount: pdf.numPages,
      };
    }

    // Scanned / image-based PDF detected — render pages to images for vision extraction
    const pageImages = await renderPdfPagesToImages(arrayBuffer);
    return {
      text: fullText.trim(),
      pageImages,
      isScanned: true,
      pageCount: pdf.numPages,
    };
  } catch (err) {
    console.warn('PDF.js standard extraction fallback triggered:', err);
    const rawFallback = extractRawTextFromPdfBuffer(arrayBuffer);
    if (rawFallback.trim().length > 0) {
      return {
        text: rawFallback.trim(),
        pageImages: [],
        isScanned: false,
        pageCount: 1,
      };
    }
    throw err;
  }
}

/**
 * Extract plain text and line items from a PDF File (ArrayBuffer)
 */
export async function extractTextFromPDF(file: File): Promise<string> {
  const result = await extractManifestFromPDF(file);
  if (result.text.trim().length > 0) {
    return result.text;
  }
  throw new Error('Empty PDF text content extracted.');
}
