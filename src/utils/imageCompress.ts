/**
 * Client-side image compression helpers to keep mobile camera photos and ID scans
 * fast to sync across devices and safely within Firestore document payload limits
 * without causing high-memory tab crashes/reloads on mobile devices.
 */

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file as data URL'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('File read error'));
    reader.readAsDataURL(file);
  });

export const compressCanvasImage = (
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxChars = 220000,
  maxDim = 1080
): string => {
  let width = srcWidth;
  let height = srcHeight;
  if (width > maxDim || height > maxDim) {
    const scale = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.width = 0;
    canvas.height = 0;
    return '';
  }

  ctx.drawImage(source, 0, 0, width, height);

  let quality = 0.72;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > maxChars && quality > 0.3) {
    quality -= 0.12;
    output = canvas.toDataURL('image/jpeg', quality);
  }

  if (output.length > maxChars) {
    let scaleFactor = 0.65;
    while (output.length > maxChars && scaleFactor >= 0.25) {
      canvas.width = Math.max(1, Math.round(width * scaleFactor));
      canvas.height = Math.max(1, Math.round(height * scaleFactor));
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      output = canvas.toDataURL('image/jpeg', 0.5);
      scaleFactor -= 0.15;
    }
  }

  canvas.width = 0;
  canvas.height = 0;
  return output;
};

export const compressDataUrlIfNeeded = (
  dataUrl: string,
  maxChars = 260000,
  maxDim = 1100
): Promise<string> => {
  if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.startsWith('data:image/svg')) {
    return Promise.resolve(dataUrl);
  }
  if (dataUrl.length <= maxChars) {
    return Promise.resolve(dataUrl);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const output = compressCanvasImage(img, img.width, img.height, maxChars, maxDim);
      resolve(output || dataUrl.slice(0, maxChars));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
};

const IMAGE_FILE_EXT_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;

const loadImageViaObjectUrl = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });

export const readAndCompressImageFile = async (
  file: File,
  maxChars = 260000,
  maxDim = 1100
): Promise<string> => {
  const isImageByType = file.type.startsWith('image/');
  const isImageByExt = !file.type && IMAGE_FILE_EXT_RE.test(file.name || '');

  if (!isImageByType && !isImageByExt) {
    return readFileAsDataUrl(file);
  }

  // Stream & downscale directly via createImageBitmap to avoid giant raw base64 + full-res bitmap RAM spikes on mobile
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null;
    try {
      try {
        bitmap = await createImageBitmap(file, {
          resizeWidth: maxDim,
          resizeQuality: 'medium',
        });
      } catch {
        bitmap = await createImageBitmap(file);
      }

      if (bitmap) {
        const compressed = compressCanvasImage(
          bitmap,
          bitmap.width,
          bitmap.height,
          maxChars,
          maxDim
        );
        bitmap.close();
        bitmap = null;
        if (compressed) {
          return compressed;
        }
      }
    } catch {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {
          // ignore
        }
      }
    }
  }

  // Fallback via ObjectURL (still avoids FileReader base64 bloat for huge camera photos)
  try {
    const img = await loadImageViaObjectUrl(file);
    const compressed = compressCanvasImage(img, img.width, img.height, maxChars, maxDim);
    if (compressed) {
      return compressed;
    }
  } catch {
    // Final fallback to DataURL path
  }

  const raw = await readFileAsDataUrl(file);
  const normalized =
    raw.startsWith('data:;base64,') || raw.startsWith('data:application/octet-stream;base64,')
      ? raw.replace(/^data:[^;]*;base64,/, 'data:image/jpeg;base64,')
      : raw;
  return compressDataUrlIfNeeded(normalized, maxChars, maxDim);
};
