import { getWorkspaceAccessToken } from '../firebase';
import { TeamMember } from '../types/logistics';
import { compressDataUrlIfNeeded } from '../utils/imageCompress';

export const MEDIA_REF_PREFIX = 'media://';
export const GDRIVE_REF_PREFIX = 'gdrive://';
const IDB_NAME = 'nti_logistics_media_v1';
const IDB_STORE = 'media';

const mediaMemoryCache = new Map<string, string>();
const pendingFetches = new Map<string, Promise<string>>();
const pendingUploads = new Map<string, Promise<string>>();

let idbPromise: Promise<IDBDatabase | null> | null = null;

const openMediaDb = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const database = req.result;
        if (!database.objectStoreNames.contains(IDB_STORE)) {
          database.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return idbPromise;
};

const readFromIdb = async (key: string): Promise<string | null> => {
  const database = await openMediaDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const writeToIdb = async (key: string, dataUrl: string): Promise<void> => {
  const database = await openMediaDb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(dataUrl, key);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const isMediaRef = (val: unknown): val is `media://${string}` =>
  typeof val === 'string' && val.startsWith(MEDIA_REF_PREFIX);

export const isDriveMediaRef = (val: unknown): val is `gdrive://${string}` =>
  typeof val === 'string' && val.startsWith(GDRIVE_REF_PREFIX);

export const isAnyMediaRef = (val: unknown): boolean =>
  isMediaRef(val) || isDriveMediaRef(val);

export const getMediaIdFromRef = (ref: string): string =>
  ref.startsWith(MEDIA_REF_PREFIX) ? ref.slice(MEDIA_REF_PREFIX.length) : ref;

export const getDriveFileIdFromRef = (ref: string): string =>
  ref.startsWith(GDRIVE_REF_PREFIX) ? ref.slice(GDRIVE_REF_PREFIX.length) : ref;

const getCacheKeyForRef = (ref: string): string => {
  if (isDriveMediaRef(ref)) {
    return `gdrive_${getDriveFileIdFromRef(ref)}`;
  }
  return getMediaIdFromRef(ref);
};

export const saveOfflineSnapshotIdb = async (key: string, payload: unknown): Promise<void> => {
  const database = await openMediaDb();
  if (!database) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(payload, `__snapshot_${key}`);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
};

export const loadOfflineSnapshotIdb = async <T>(key: string): Promise<T | null> => {
  const database = await openMediaDb();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const tx = database.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(`__snapshot_${key}`);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const sanitizeIdPart = (raw: string, maxLen: number): string => {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, maxLen);
  return cleaned || 'item';
};

const fnv1aHashHex = (input: string): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  const step = Math.max(1, Math.floor(input.length / 2048));
  for (let i = 0; i < input.length; i += step) {
    h1 ^= input.charCodeAt(i);
    h1 = Math.imul(h1, 0x01000193);
  }
  const tailStart = Math.max(0, input.length - 512);
  for (let i = tailStart; i < input.length; i++) {
    h2 ^= input.charCodeAt(i);
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
};

export const createMediaId = (
  routeId: string,
  kind: 'pic' | 'doc',
  dataUrl: string
): string => {
  const safeRoute = sanitizeIdPart(routeId, 52);
  const hash = fnv1aHashHex(dataUrl);
  return `rm-${safeRoute}-${kind}-${hash}-${dataUrl.length}`.slice(0, 120);
};

export const getCachedMediaUrlSync = (src: string): string | null => {
  if (!src) return null;
  if (!isAnyMediaRef(src)) return src;
  return mediaMemoryCache.get(getCacheKeyForRef(src)) ?? null;
};

export const cacheMediaLocally = async (cacheKey: string, dataUrl: string): Promise<void> => {
  mediaMemoryCache.set(cacheKey, dataUrl);
  await writeToIdb(cacheKey, dataUrl);
};

export const offloadDataUrlToLocalRef = async (
  item: string,
  routeId: string,
  kind: 'pic' | 'doc'
): Promise<string> => {
  if (!item || !item.startsWith('data:')) return item;
  const mediaId = createMediaId(routeId, kind, item);
  await cacheMediaLocally(mediaId, item);
  return `${MEDIA_REF_PREFIX}${mediaId}`;
};

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to convert downloaded Drive file to data URL.'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error.'));
    reader.readAsDataURL(blob);
  });

const dataUrlToBlobAndMime = (dataUrl: string): { blob: Blob; mimeType: string; ext: string } => {
  const match = dataUrl.match(/^data:([^;,]+)(?:;[^,]*)?,(.*)$/s);
  if (!match) {
    throw new Error('Invalid media data URL.');
  }
  const mimeType = match[1] || 'application/octet-stream';
  const payload = match[2] || '';
  const isBase64 = dataUrl.slice(0, dataUrl.indexOf(',')).includes(';base64');

  let bytes: Uint8Array;
  if (isBase64) {
    const binary = atob(payload);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
  } else {
    const decoded = decodeURIComponent(payload);
    bytes = new TextEncoder().encode(decoded);
  }

  let ext = 'bin';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = 'jpg';
  else if (mimeType.includes('png')) ext = 'png';
  else if (mimeType.includes('webp')) ext = 'webp';
  else if (mimeType.includes('pdf')) ext = 'pdf';
  else if (mimeType.includes('svg')) ext = 'svg';

  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: mimeType }),
    mimeType,
    ext,
  };
};

export const resolveMediaUrl = async (src: string): Promise<string> => {
  if (!src || !isAnyMediaRef(src)) return src;
  const cacheKey = getCacheKeyForRef(src);
  const memHit = mediaMemoryCache.get(cacheKey);
  if (memHit) return memHit;

  const existingPromise = pendingFetches.get(cacheKey);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const idbHit = await readFromIdb(cacheKey);
    if (idbHit) {
      mediaMemoryCache.set(cacheKey, idbHit);
      return idbHit;
    }

    if (isDriveMediaRef(src)) {
      const fileId = getDriveFileIdFromRef(src);
      const token = getWorkspaceAccessToken();
      if (!token) {
        return '';
      }

      try {
        const res = await fetch(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          }
        );
        if (!res.ok) {
          throw new Error(`Google Drive media fetch failed (${res.status})`);
        }
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        mediaMemoryCache.set(cacheKey, dataUrl);
        void writeToIdb(cacheKey, dataUrl);
        return dataUrl;
      } catch (err) {
        console.warn(`Failed to fetch Drive media ${fileId}:`, err);
      }
    }

    return '';
  })().finally(() => {
    pendingFetches.delete(cacheKey);
  });

  pendingFetches.set(cacheKey, task);
  return task;
};

const runWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const runWorker = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  };

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
};

export const uploadDataUrlToDrive = async (
  dataUrl: string,
  baseName: string,
  mediaFolderId: string,
  accessToken: string
): Promise<string> => {
  const dedupeKey = `${mediaFolderId}:${fnv1aHashHex(dataUrl)}:${dataUrl.length}`;
  const existingUpload = pendingUploads.get(dedupeKey);
  if (existingUpload) {
    return existingUpload;
  }

  const task = (async () => {
    const { blob, mimeType, ext } = dataUrlToBlobAndMime(dataUrl);
    const fileName = `${sanitizeIdPart(baseName, 80)}.${ext}`;
    const metadata = {
      name: fileName,
      mimeType,
      parents: mediaFolderId ? [mediaFolderId] : undefined,
    };

    const form = new FormData();
    form.append(
      'metadata',
      new Blob([JSON.stringify(metadata)], { type: 'application/json' })
    );
    form.append('file', blob, fileName);

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: form,
      }
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Google Drive upload failed (${res.status}): ${text || res.statusText}`);
    }

    const uploaded = (await res.json()) as { id?: string };
    if (!uploaded.id) {
      throw new Error('Google Drive upload completed without returning a file ID.');
    }

    const gdriveRef = `${GDRIVE_REF_PREFIX}${uploaded.id}`;
    await cacheMediaLocally(`gdrive_${uploaded.id}`, dataUrl);
    return gdriveRef;
  })().finally(() => {
    pendingUploads.delete(dedupeKey);
  });

  pendingUploads.set(dedupeKey, task);
  return task;
};

export const uploadRouteMediaItemsToDrive = async (
  items: string[],
  routeId: string,
  kind: 'pic' | 'doc',
  mediaFolderId: string,
  accessToken: string
): Promise<string[]> => {
  const bounded = items
    .filter((item): item is string => typeof item === 'string' && item.length > 0)
    .slice(0, 100);
  if (bounded.length === 0) return [];

  const safeRouteId = sanitizeIdPart(routeId, 60);

  return runWithConcurrency(bounded, 4, async (item, index) => {
    if (isDriveMediaRef(item)) {
      return item;
    }

    let rawDataUrl = item;
    if (isMediaRef(item)) {
      const localKey = getMediaIdFromRef(item);
      const cached = mediaMemoryCache.get(localKey) || (await readFromIdb(localKey));
      if (!cached) {
        return item;
      }
      rawDataUrl = cached;
    }

    if (!rawDataUrl.startsWith('data:')) {
      return rawDataUrl;
    }

    const prepared =
      rawDataUrl.startsWith('data:application/pdf')
        ? rawDataUrl
        : await compressDataUrlIfNeeded(
            rawDataUrl,
            kind === 'pic' ? 320000 : 350000,
            kind === 'pic' ? 1280 : 1400
          );

    return uploadDataUrlToDrive(
      prepared,
      `${safeRouteId}-${kind}-${index + 1}-${Date.now().toString(36)}`,
      mediaFolderId,
      accessToken
    );
  });
};

export const uploadTeamMemberMediaToDrive = async (
  member: TeamMember,
  mediaFolderId: string,
  accessToken: string
): Promise<TeamMember> => {
  const safeId = sanitizeIdPart(member.id, 48);

  const uploadFieldIfNeeded = async (
    val: string | undefined,
    fieldLabel: string
  ): Promise<string | undefined> => {
    if (!val) return val;
    if (isDriveMediaRef(val) || val.startsWith('http://') || val.startsWith('https://')) {
      return val;
    }
    // Keep small inline SVG placeholders in the sheet without uploading dummy files to Drive
    if (val.startsWith('data:image/svg+xml') && val.length <= 4096) {
      return val;
    }

    let dataUrl = val;
    if (isMediaRef(val)) {
      const localKey = getMediaIdFromRef(val);
      const cached = mediaMemoryCache.get(localKey) || (await readFromIdb(localKey));
      if (!cached) return val;
      dataUrl = cached;
    }

    if (!dataUrl.startsWith('data:')) return val;

    const prepared = await compressDataUrlIfNeeded(dataUrl, 240000, 1080);
    return uploadDataUrlToDrive(
      prepared,
      `team-${safeId}-${fieldLabel}`,
      mediaFolderId,
      accessToken
    );
  };

  const [photoRef, companyId, companyIdBack, validGovId, validGovIdBack] = await Promise.all([
    uploadFieldIfNeeded(member.photoRef, 'photo'),
    uploadFieldIfNeeded(member.companyId, 'company-id-front'),
    uploadFieldIfNeeded(member.companyIdBack, 'company-id-back'),
    uploadFieldIfNeeded(member.validGovId, 'gov-id-front'),
    uploadFieldIfNeeded(member.validGovIdBack, 'gov-id-back'),
  ]);

  return {
    ...member,
    photoRef: photoRef || '',
    companyId: companyId || '',
    companyIdBack: companyIdBack || undefined,
    validGovId: validGovId || '',
    validGovIdBack: validGovIdBack || undefined,
  };
};

export const deleteDriveFileIfOwned = async (
  refOrId: string,
  accessToken: string
): Promise<void> => {
  const fileId = isDriveMediaRef(refOrId) ? getDriveFileIdFromRef(refOrId) : refOrId;
  if (!fileId) return;
  try {
    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      }
    );
    if (!res.ok && res.status !== 404) {
      console.warn(`Could not delete Drive file ${fileId} (${res.status})`);
    }
  } catch (err) {
    console.warn(`Failed to delete Drive file ${fileId}:`, err);
  }
};
