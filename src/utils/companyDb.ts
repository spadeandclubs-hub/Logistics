import { CompanyRecord, DeliveryRoute } from '../types/logistics';

export const normalizeCompanyKey = (name?: string): string =>
  (name || '').trim().replace(/\s+/g, ' ').toUpperCase();

const shortHash = (input: string): string => {
  let hash = 5381;
  for (let i = 0; i < input.length; i++) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(36).slice(0, 6);
};

export const buildCompanyIdFromName = (name: string): string => {
  const key = normalizeCompanyKey(name);
  const slug = key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const hash = shortHash(key || String(Date.now()));
  return `comp-${slug || 'client'}-${hash}`;
};

const cleanUpper = (val?: string): string =>
  (val || '').trim().replace(/\s+/g, ' ').toUpperCase();

export const syncCompaniesFromRoutes = (
  routes: DeliveryRoute[],
  existingCompanies: CompanyRecord[]
): { nextCompanies: CompanyRecord[]; changedCompanies: CompanyRecord[] } => {
  if (!routes || routes.length === 0) {
    return { nextCompanies: existingCompanies, changedCompanies: [] };
  }

  const companyMap = new Map<string, CompanyRecord>();
  const keyToOrder: string[] = [];

  existingCompanies.forEach((c) => {
    const key = normalizeCompanyKey(c.companyName);
    if (!key) return;
    if (!companyMap.has(key)) {
      keyToOrder.push(key);
    }
    companyMap.set(key, {
      ...c,
      companyName: cleanUpper(c.companyName),
      address: cleanUpper(c.address),
      contactPerson1: cleanUpper(c.contactPerson1),
      contactNumber1: cleanUpper(c.contactNumber1),
      contactPerson2: cleanUpper(c.contactPerson2),
      contactNumber2: cleanUpper(c.contactNumber2),
    });
  });

  // Sort routes oldest -> newest so newer route edits update fields naturally
  const sortedRoutes = [...routes].sort((a, b) => {
    const dateDiff = (a.updatedAt || a.createdAt || a.scheduleDate || '').localeCompare(
      b.updatedAt || b.createdAt || b.scheduleDate || ''
    );
    return dateDiff;
  });

  const changedMap = new Map<string, CompanyRecord>();

  const applyCompanyData = (
    rawName: string,
    address: string,
    cp1: string,
    cn1: string,
    cp2: string,
    cn2: string,
    timestamp: string
  ) => {
    const cleanName = cleanUpper(rawName);
    if (!cleanName || cleanName === 'CLIENT') return;
    const key = normalizeCompanyKey(cleanName);
    const existing = companyMap.get(key);

    if (!existing) {
      const created: CompanyRecord = {
        id: buildCompanyIdFromName(cleanName),
        companyName: cleanName,
        address,
        contactPerson1: cp1,
        contactNumber1: cn1,
        contactPerson2: cp2,
        contactNumber2: cn2,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      companyMap.set(key, created);
      keyToOrder.unshift(key);
      changedMap.set(key, created);
      return;
    }

    const nextAddress = address || existing.address || '';
    const nextCp1 = cp1 || existing.contactPerson1 || '';
    const nextCn1 = cn1 || existing.contactNumber1 || '';
    const nextCp2 = cp2 || existing.contactPerson2 || '';
    const nextCn2 = cn2 || existing.contactNumber2 || '';

    const hasChanges =
      nextAddress !== (existing.address || '') ||
      nextCp1 !== (existing.contactPerson1 || '') ||
      nextCn1 !== (existing.contactNumber1 || '') ||
      nextCp2 !== (existing.contactPerson2 || '') ||
      nextCn2 !== (existing.contactNumber2 || '');

    if (hasChanges) {
      const updated: CompanyRecord = {
        ...existing,
        address: nextAddress,
        contactPerson1: nextCp1,
        contactNumber1: nextCn1,
        contactPerson2: nextCp2,
        contactNumber2: nextCn2,
        updatedAt: timestamp || new Date().toISOString(),
      };
      companyMap.set(key, updated);
      changedMap.set(key, updated);
    }
  };

  for (const route of sortedRoutes) {
    const timestamp = route.updatedAt || route.createdAt || new Date().toISOString();
    const routeAddr = cleanUpper(route.address);
    const cp1 = cleanUpper(route.contactPerson1);
    const cn1 = cleanUpper(route.contactNumber1);
    const cp2 = cleanUpper(route.contactPerson2);
    const cn2 = cleanUpper(route.contactNumber2);

    const primaryName = route.items?.[0]?.companyName || route.companyName;
    applyCompanyData(primaryName, routeAddr, cp1, cn1, cp2, cn2, timestamp);

    if (route.items && route.items.length > 1) {
      for (let i = 1; i < route.items.length; i++) {
        const secondaryName = cleanUpper(route.items[i]?.companyName);
        if (!secondaryName) continue;
        const secKey = normalizeCompanyKey(secondaryName);
        if (secKey === normalizeCompanyKey(primaryName)) continue;
        // Record secondary company if not yet present in DB (avoid overwriting distinct company's address/contacts)
        if (!companyMap.has(secKey)) {
          applyCompanyData(secondaryName, '', '', '', '', '', timestamp);
        }
      }
    }
  }

  const nextCompanies = keyToOrder
    .map((k) => companyMap.get(k)!)
    .filter(Boolean)
    .sort((a, b) => a.companyName.localeCompare(b.companyName));

  return {
    nextCompanies,
    changedCompanies: Array.from(changedMap.values()),
  };
};
