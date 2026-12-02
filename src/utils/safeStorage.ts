import { DeliveryRoute, TeamMember } from '../types/logistics';

export const HEAVY_CACHE_STORAGE_KEYS = [
  'nti_logistics_routes_v1',
  'nti_logistics_team_v1',
  'nti_logistics_companies_v1',
];

export const isBrowserQuotaError = (err: unknown): boolean => {
  if (!err) return false;
  const anyErr = err as { name?: string; code?: number; message?: string };
  const name = (anyErr.name || '').toLowerCase();
  const msg = (anyErr.message || '').toLowerCase();
  return (
    name.includes('quota') ||
    anyErr.code === 22 ||
    anyErr.code === 1014 ||
    msg.includes('quota') ||
    msg.includes('storage') && msg.includes('exceeded')
  );
};

export const safeLocalStorageGet = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const safeLocalStorageRemove = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore storage removal errors
  }
};

export const clearHeavyLocalStorageCaches = (): void => {
  for (const key of HEAVY_CACHE_STORAGE_KEYS) {
    safeLocalStorageRemove(key);
  }
};

export const safeLocalStorageSet = (
  key: string,
  value: string,
  evictKeysOnQuota: string[] = HEAVY_CACHE_STORAGE_KEYS
): boolean => {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (err) {
    if (!isBrowserQuotaError(err)) {
      return false;
    }
    try {
      for (const evictKey of evictKeysOnQuota) {
        if (evictKey !== key) {
          localStorage.removeItem(evictKey);
        }
      }
      localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
};

const stripLargeDataUrl = (val: string | undefined, maxLen = 2048): string => {
  if (!val) return '';
  if (val.startsWith('data:') && val.length > maxLen) {
    return '';
  }
  return val;
};

export const compactTeamMembersForLocalStorage = (members: TeamMember[]): TeamMember[] =>
  members.map((m) => ({
    ...m,
    photoRef: stripLargeDataUrl(m.photoRef, 2048),
    companyId: stripLargeDataUrl(m.companyId, 2048),
    companyIdBack: m.companyIdBack ? stripLargeDataUrl(m.companyIdBack, 2048) || undefined : undefined,
    validGovId: stripLargeDataUrl(m.validGovId, 2048),
    validGovIdBack: m.validGovIdBack ? stripLargeDataUrl(m.validGovIdBack, 2048) || undefined : undefined,
  }));

export const compactRoutesForLocalStorage = (routes: DeliveryRoute[]): DeliveryRoute[] =>
  routes.map((r) => ({
    ...r,
    deliveryPictures: Array.isArray(r.deliveryPictures)
      ? r.deliveryPictures.filter(
          (p): p is string => typeof p === 'string' && p.length > 0 && (!p.startsWith('data:') || p.length <= 2048)
        )
      : [],
    uploadedDocuments: Array.isArray(r.uploadedDocuments)
      ? r.uploadedDocuments.filter(
          (d): d is string => typeof d === 'string' && d.length > 0 && (!d.startsWith('data:') || d.length <= 2048)
        )
      : undefined,
  }));
