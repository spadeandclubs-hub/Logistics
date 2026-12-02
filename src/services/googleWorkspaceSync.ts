import {
  CompanyRecord,
  DeliveryRoute,
  PositionType,
  TEAM_POSITIONS,
  TeamMember,
  normalizeDeliveryRemark,
} from '../types/logistics';
import { safeLocalStorageGet, safeLocalStorageSet, safeLocalStorageRemove } from '../utils/safeStorage';
import {
  deleteDriveFileIfOwned,
  isDriveMediaRef,
  uploadRouteMediaItemsToDrive,
  uploadTeamMemberMediaToDrive,
} from './routeMediaStore';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

export const DEFAULT_ROOT_FOLDER_NAME = 'NTI Logistics Operations';
export const DEFAULT_MEDIA_FOLDER_NAME = 'NTI Logistics Media';
export const DEFAULT_SPREADSHEET_NAME = 'NTI Logistics Database';

export const TAB_TEAM = 'TeamMembers';
export const TAB_ROUTES = 'DeliveryRoutes';
export const TAB_COMPANIES = 'Companies';
export const TAB_META = 'WorkspaceMeta';

const SAVED_SHEET_ID_KEY = 'nti_workspace_sheet_id_v1';
const SAVED_ROOT_FOLDER_ID_KEY = 'nti_workspace_root_folder_id_v1';
const SAVED_MEDIA_FOLDER_ID_KEY = 'nti_workspace_media_folder_id_v1';

export interface WorkspaceConnectionConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  rootFolderId: string;
  mediaFolderId: string;
  sheetIdsByTitle: Record<string, number>;
}

const TEAM_HEADERS = [
  'id',
  'fullName',
  'position',
  'contactNumber',
  'email',
  'username',
  'registeredUserId',
  'vehicleAssigned',
  'govIdType',
  'photoRef',
  'companyId',
  'companyIdBack',
  'validGovId',
  'validGovIdBack',
  'notes',
  'createdAt',
] as const;

const ROUTE_HEADERS = [
  'id',
  'scheduleDate',
  'category',
  'companyName',
  'purposeItemDescription',
  'docType',
  'docNumber',
  'orderType',
  'orderNumber',
  'deliveryVehicle',
  'assignedDriverId',
  'assignedDriverName',
  'assignedStaffId',
  'assignedStaffName',
  'driverTimeIn',
  'driverTimeOut',
  'staffTimeIn',
  'staffTimeOut',
  'receivedReleasedBy',
  'remarks',
  'kmReading',
  'batteryPercent',
  'deliveryPicturesJson',
  'uploadedDocumentsJson',
  'sortOrder',
  'extraJson',
  'createdAt',
  'updatedAt',
] as const;

const COMPANY_HEADERS = [
  'id',
  'companyName',
  'address',
  'contactPerson1',
  'contactNumber1',
  'contactPerson2',
  'contactNumber2',
  'createdAt',
  'updatedAt',
] as const;

const META_HEADERS = ['key', 'value', 'updatedAt'] as const;

const columnIndexToLetter = (zeroBasedIndex: number): string => {
  let col = '';
  let n = zeroBasedIndex + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
};

export const extractSpreadsheetId = (input: string): string => {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.replace(/[^a-zA-Z0-9-_]/g, '');
};

export const extractDriveFolderId = (input: string): string => {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  return trimmed.replace(/[^a-zA-Z0-9-_]/g, '');
};

export const getSavedWorkspaceIds = (): {
  spreadsheetId: string;
  rootFolderId: string;
  mediaFolderId: string;
} => ({
  spreadsheetId: safeLocalStorageGet(SAVED_SHEET_ID_KEY) || '',
  rootFolderId: safeLocalStorageGet(SAVED_ROOT_FOLDER_ID_KEY) || '',
  mediaFolderId: safeLocalStorageGet(SAVED_MEDIA_FOLDER_ID_KEY) || '',
});

export const persistSavedWorkspaceIds = (ids: {
  spreadsheetId?: string;
  rootFolderId?: string;
  mediaFolderId?: string;
}): void => {
  if (ids.spreadsheetId) safeLocalStorageSet(SAVED_SHEET_ID_KEY, ids.spreadsheetId);
  if (ids.rootFolderId) safeLocalStorageSet(SAVED_ROOT_FOLDER_ID_KEY, ids.rootFolderId);
  if (ids.mediaFolderId) safeLocalStorageSet(SAVED_MEDIA_FOLDER_ID_KEY, ids.mediaFolderId);
};

export const clearSavedWorkspaceIds = (): void => {
  safeLocalStorageRemove(SAVED_SHEET_ID_KEY);
  safeLocalStorageRemove(SAVED_ROOT_FOLDER_ID_KEY);
  safeLocalStorageRemove(SAVED_MEDIA_FOLDER_ID_KEY);
};

async function googleApiFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body && typeof init.body === 'string'
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    let parsedMsg = errText;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed?.error?.message) parsedMsg = parsed.error.message;
    } catch {
      // ignore non-json error
    }
    throw new Error(`Google Workspace API ${res.status}: ${parsedMsg || res.statusText}`);
  }

  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

const escapeDriveQueryVal = (val: string): string =>
  val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function findDriveFiles(
  accessToken: string,
  query: string,
  orderBy = 'modifiedTime desc'
): Promise<Array<{ id: string; name: string; parents?: string[]; webViewLink?: string; shared?: boolean }>> {
  const params = new URLSearchParams({
    q: query,
    fields: 'files(id,name,parents,webViewLink,shared)',
    orderBy,
    pageSize: '20',
    includeItemsFromAllDrives: 'true',
    supportsAllDrives: 'true',
  });
  const data = await googleApiFetch<{
    files?: Array<{ id: string; name: string; parents?: string[]; webViewLink?: string; shared?: boolean }>;
  }>(`${DRIVE_API_BASE}/files?${params.toString()}`, accessToken);
  return data.files || [];
}

async function createDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const created = await googleApiFetch<{ id: string }>(
    `${DRIVE_API_BASE}/files?supportsAllDrives=true&fields=id`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      }),
    }
  );
  return created.id;
}

async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  properties: { title: string };
  sheets: Array<{ properties: { sheetId: number; title: string } }>;
}> {
  return googleApiFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties`,
    accessToken
  );
}

const buildSheetIdsMap = (
  sheets: Array<{ properties: { sheetId: number; title: string } }>
): Record<string, number> => {
  const map: Record<string, number> = {};
  sheets.forEach((s) => {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      map[s.properties.title] = s.properties.sheetId;
    }
  });
  return map;
};

const safeJsonParse = <T>(raw: string | undefined, fallback: T): T => {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const clampCell = (val: unknown, maxLen = 48000): string => {
  if (val === undefined || val === null) return '';
  const str = String(val);
  return str.length > maxLen ? str.slice(0, maxLen) : str;
};

const serializeTeamMemberRow = (m: TeamMember): string[] => [
  clampCell(m.id, 160),
  clampCell(m.fullName, 300),
  clampCell(m.position, 60),
  clampCell(m.contactNumber, 120),
  clampCell(m.email ? m.email.trim().toLowerCase() : '', 200),
  clampCell(m.username || '', 120),
  clampCell(m.registeredUserId || '', 160),
  clampCell(m.vehicleAssigned || '', 200),
  clampCell(m.govIdType || '', 120),
  clampCell(m.photoRef || '', 45000),
  clampCell(m.companyId || '', 45000),
  clampCell(m.companyIdBack || '', 45000),
  clampCell(m.validGovId || '', 45000),
  clampCell(m.validGovIdBack || '', 45000),
  clampCell(m.notes || '', 4000),
  clampCell(m.createdAt || new Date().toISOString().slice(0, 10), 60),
];

const parseTeamMemberRows = (values: string[][]): TeamMember[] => {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headerIndex = new Map<string, number>();
  values[0].forEach((h, idx) => headerIndex.set(String(h || '').trim(), idx));
  const get = (row: string[], col: string): string => {
    const idx = headerIndex.get(col);
    return idx !== undefined ? String(row[idx] ?? '') : '';
  };

  return values
    .slice(1)
    .filter((row) => Array.isArray(row) && get(row, 'id').trim().length > 0)
    .map((row) => {
      const rawPos = get(row, 'position') as PositionType;
      const position: PositionType = TEAM_POSITIONS.includes(rawPos) ? rawPos : 'Driver';
      return {
        id: get(row, 'id').trim(),
        fullName: get(row, 'fullName'),
        position,
        contactNumber: get(row, 'contactNumber'),
        email: get(row, 'email').trim().toLowerCase() || undefined,
        username: get(row, 'username') || undefined,
        registeredUserId: get(row, 'registeredUserId') || undefined,
        vehicleAssigned: get(row, 'vehicleAssigned') || undefined,
        govIdType: get(row, 'govIdType') || undefined,
        photoRef: get(row, 'photoRef'),
        companyId: get(row, 'companyId'),
        companyIdBack: get(row, 'companyIdBack') || undefined,
        validGovId: get(row, 'validGovId'),
        validGovIdBack: get(row, 'validGovIdBack') || undefined,
        notes: get(row, 'notes') || undefined,
        createdAt: get(row, 'createdAt') || new Date().toISOString().slice(0, 10),
      };
    });
};

const serializeRouteRow = (r: DeliveryRoute): string[] => {
  const extraPayload = {
    items: r.items,
    documents: r.documents,
    delayedReason: r.delayedReason,
    delayedResolved: r.delayedResolved,
    resolvedNotes: r.resolvedNotes,
    resolvedDate: r.resolvedDate,
    kmBattType: r.kmBattType,
    kmBattValue: r.kmBattValue,
    address: r.address,
    contactPerson1: r.contactPerson1,
    contactNumber1: r.contactNumber1,
    contactPerson2: r.contactPerson2,
    contactNumber2: r.contactNumber2,
    notes: r.notes,
    endorsedDocsTo: r.endorsedDocsTo,
    endorsedDocsDepartment: r.endorsedDocsDepartment,
    endorsedDocsDate: r.endorsedDocsDate,
    endorsedDocsChecklist: r.endorsedDocsChecklist,
    endorsedCollectionSymbol: r.endorsedCollectionSymbol,
    endorsedCollectionTo: r.endorsedCollectionTo,
    endorsedCollectionDepartment: r.endorsedCollectionDepartment,
    endorsedCollectionDate: r.endorsedCollectionDate,
  };

  return [
    clampCell(r.id, 160),
    clampCell(r.scheduleDate, 30),
    clampCell(r.category || 'Delivery', 80),
    clampCell(r.companyName, 500),
    clampCell(r.purposeItemDescription, 4000),
    clampCell(r.docType, 40),
    clampCell(r.docNumber, 500),
    clampCell(r.orderType, 20),
    clampCell(r.orderNumber, 500),
    clampCell(r.deliveryVehicle || '', 200),
    clampCell(r.assignedDriverId, 160),
    clampCell(r.assignedDriverName, 300),
    clampCell(r.assignedStaffId, 160),
    clampCell(r.assignedStaffName, 300),
    clampCell(r.driverTimeIn, 60),
    clampCell(r.driverTimeOut, 60),
    clampCell(r.staffTimeIn, 60),
    clampCell(r.staffTimeOut, 60),
    clampCell(r.receivedReleasedBy, 300),
    clampCell(r.remarks, 120),
    clampCell(r.kmReading || '', 60),
    clampCell(r.batteryPercent || '', 60),
    clampCell(JSON.stringify(Array.isArray(r.deliveryPictures) ? r.deliveryPictures : []), 48000),
    clampCell(JSON.stringify(Array.isArray(r.uploadedDocuments) ? r.uploadedDocuments : []), 48000),
    typeof r.sortOrder === 'number' && Number.isFinite(r.sortOrder) ? String(r.sortOrder) : '',
    clampCell(JSON.stringify(extraPayload), 48000),
    clampCell(r.createdAt || new Date().toISOString(), 60),
    clampCell(r.updatedAt || new Date().toISOString(), 60),
  ];
};

const parseRouteRows = (values: string[][]): DeliveryRoute[] => {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headerIndex = new Map<string, number>();
  values[0].forEach((h, idx) => headerIndex.set(String(h || '').trim(), idx));
  const get = (row: string[], col: string): string => {
    const idx = headerIndex.get(col);
    return idx !== undefined ? String(row[idx] ?? '') : '';
  };

  return values
    .slice(1)
    .filter((row) => Array.isArray(row) && get(row, 'id').trim().length > 0)
    .map((row) => {
      const extra = safeJsonParse<Partial<DeliveryRoute>>(get(row, 'extraJson'), {});
      const pics = safeJsonParse<string[]>(get(row, 'deliveryPicturesJson'), []);
      const docs = safeJsonParse<string[]>(get(row, 'uploadedDocumentsJson'), []);
      const sortRaw = get(row, 'sortOrder').trim();
      const parsedSort = sortRaw ? Number(sortRaw) : NaN;
      const kmReading = get(row, 'kmReading') || undefined;
      const batteryPercent = get(row, 'batteryPercent') || undefined;

      return {
        id: get(row, 'id').trim(),
        scheduleDate: get(row, 'scheduleDate'),
        category: (get(row, 'category') || 'Delivery') as DeliveryRoute['category'],
        companyName: get(row, 'companyName'),
        purposeItemDescription: get(row, 'purposeItemDescription'),
        docType: (get(row, 'docType') || 'DR') as DeliveryRoute['docType'],
        docNumber: get(row, 'docNumber'),
        orderType: (get(row, 'orderType') === 'SO' ? 'SO' : 'PO') as DeliveryRoute['orderType'],
        orderNumber: get(row, 'orderNumber'),
        deliveryVehicle: get(row, 'deliveryVehicle') || undefined,
        assignedDriverId: get(row, 'assignedDriverId'),
        assignedDriverName: get(row, 'assignedDriverName'),
        assignedStaffId: get(row, 'assignedStaffId'),
        assignedStaffName: get(row, 'assignedStaffName'),
        driverTimeIn: get(row, 'driverTimeIn'),
        driverTimeOut: get(row, 'driverTimeOut'),
        staffTimeIn: get(row, 'staffTimeIn'),
        staffTimeOut: get(row, 'staffTimeOut'),
        receivedReleasedBy: get(row, 'receivedReleasedBy'),
        remarks: normalizeDeliveryRemark(get(row, 'remarks')),
        kmReading,
        batteryPercent,
        kmBattType: extra.kmBattType || (batteryPercent ? 'Batt%' : 'KM'),
        kmBattValue: extra.kmBattValue ?? kmReading ?? batteryPercent ?? '',
        deliveryPictures: Array.isArray(pics) ? pics.filter(Boolean) : [],
        uploadedDocuments:
          Array.isArray(docs) && docs.length > 0 ? docs.filter(Boolean) : undefined,
        sortOrder: Number.isFinite(parsedSort) ? parsedSort : undefined,
        items: Array.isArray(extra.items) ? extra.items : undefined,
        documents: Array.isArray(extra.documents) ? extra.documents : undefined,
        delayedReason: extra.delayedReason,
        delayedResolved: extra.delayedResolved,
        resolvedNotes: extra.resolvedNotes,
        resolvedDate: extra.resolvedDate,
        address: extra.address,
        contactPerson1: extra.contactPerson1,
        contactNumber1: extra.contactNumber1,
        contactPerson2: extra.contactPerson2,
        contactNumber2: extra.contactNumber2,
        notes: extra.notes,
        endorsedDocsTo: extra.endorsedDocsTo,
        endorsedDocsDepartment: extra.endorsedDocsDepartment,
        endorsedDocsDate: extra.endorsedDocsDate,
        endorsedDocsChecklist: extra.endorsedDocsChecklist,
        endorsedCollectionSymbol: extra.endorsedCollectionSymbol,
        endorsedCollectionTo: extra.endorsedCollectionTo,
        endorsedCollectionDepartment: extra.endorsedCollectionDepartment,
        endorsedCollectionDate: extra.endorsedCollectionDate,
        createdAt: get(row, 'createdAt') || new Date().toISOString(),
        updatedAt: get(row, 'updatedAt') || new Date().toISOString(),
      };
    });
};

const serializeCompanyRow = (c: CompanyRecord): string[] => [
  clampCell(c.id, 160),
  clampCell(c.companyName, 400),
  clampCell(c.address, 2000),
  clampCell(c.contactPerson1, 300),
  clampCell(c.contactNumber1, 160),
  clampCell(c.contactPerson2 || '', 300),
  clampCell(c.contactNumber2 || '', 160),
  clampCell(c.createdAt || new Date().toISOString(), 60),
  clampCell(c.updatedAt || new Date().toISOString(), 60),
];

const parseCompanyRows = (values: string[][]): CompanyRecord[] => {
  if (!Array.isArray(values) || values.length < 2) return [];
  const headerIndex = new Map<string, number>();
  values[0].forEach((h, idx) => headerIndex.set(String(h || '').trim(), idx));
  const get = (row: string[], col: string): string => {
    const idx = headerIndex.get(col);
    return idx !== undefined ? String(row[idx] ?? '') : '';
  };

  return values
    .slice(1)
    .filter((row) => Array.isArray(row) && get(row, 'id').trim().length > 0)
    .map((row) => ({
      id: get(row, 'id').trim(),
      companyName: get(row, 'companyName'),
      address: get(row, 'address'),
      contactPerson1: get(row, 'contactPerson1'),
      contactNumber1: get(row, 'contactNumber1'),
      contactPerson2: get(row, 'contactPerson2') || undefined,
      contactNumber2: get(row, 'contactNumber2') || undefined,
      createdAt: get(row, 'createdAt') || new Date().toISOString(),
      updatedAt: get(row, 'updatedAt') || new Date().toISOString(),
    }));
};

const parseMetaRows = (values: string[][]): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!Array.isArray(values) || values.length < 2) return out;
  values.slice(1).forEach((row) => {
    const k = String(row?.[0] || '').trim();
    const v = String(row?.[1] || '').trim();
    if (k) out[k] = v;
  });
  return out;
};

/**
 * Read-only discovery: looks for an existing linked or shared NTI Logistics Database
 * Google Sheet & Media Folder without creating or modifying anything in the user's Drive.
 */
export async function discoverExistingWorkspace(
  accessToken: string,
  explicitSpreadsheetId?: string
): Promise<{
  config: WorkspaceConnectionConfig | null;
  needsInitialization: boolean;
  missingTabs: string[];
}> {
  const saved = getSavedWorkspaceIds();
  const targetSheetId = extractSpreadsheetId(explicitSpreadsheetId || saved.spreadsheetId);

  let spreadsheetMeta: Awaited<ReturnType<typeof getSpreadsheetMetadata>> | null = null;

  if (targetSheetId) {
    try {
      spreadsheetMeta = await getSpreadsheetMetadata(accessToken, targetSheetId);
    } catch (err) {
      if (explicitSpreadsheetId) {
        throw err;
      }
      spreadsheetMeta = null;
    }
  }

  if (!spreadsheetMeta) {
    const foundSheets = await findDriveFiles(
      accessToken,
      `name = '${escapeDriveQueryVal(DEFAULT_SPREADSHEET_NAME)}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`
    );
    const chosen = foundSheets.find((f) => f.shared) || foundSheets[0];
    if (chosen) {
      spreadsheetMeta = await getSpreadsheetMetadata(accessToken, chosen.id);
    }
  }

  if (!spreadsheetMeta) {
    return {
      config: null,
      needsInitialization: true,
      missingTabs: [TAB_TEAM, TAB_ROUTES, TAB_COMPANIES, TAB_META],
    };
  }

  const sheetIdsByTitle = buildSheetIdsMap(spreadsheetMeta.sheets || []);
  const requiredTabs = [TAB_TEAM, TAB_ROUTES, TAB_COMPANIES, TAB_META];
  const missingTabs = requiredTabs.filter((tab) => !(tab in sheetIdsByTitle));

  let metaMap: Record<string, string> = {};
  if (TAB_META in sheetIdsByTitle) {
    try {
      const metaRes = await googleApiFetch<{ values?: string[][] }>(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetMeta.spreadsheetId)}/values/${encodeURIComponent(
          `'${TAB_META}'!A1:C20`
        )}`,
        accessToken
      );
      metaMap = parseMetaRows(metaRes.values || []);
    } catch {
      metaMap = {};
    }
  }

  let rootFolderId = metaMap.rootFolderId || saved.rootFolderId || '';
  let mediaFolderId = metaMap.mediaFolderId || saved.mediaFolderId || '';

  if (!rootFolderId) {
    const rootFolders = await findDriveFiles(
      accessToken,
      `name = '${escapeDriveQueryVal(DEFAULT_ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    rootFolderId = rootFolders[0]?.id || '';
  }

  if (!mediaFolderId) {
    const mediaQuery = rootFolderId
      ? `name = '${escapeDriveQueryVal(DEFAULT_MEDIA_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and '${escapeDriveQueryVal(rootFolderId)}' in parents and trashed = false`
      : `name = '${escapeDriveQueryVal(DEFAULT_MEDIA_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const mediaFolders = await findDriveFiles(accessToken, mediaQuery);
    mediaFolderId = mediaFolders[0]?.id || '';
  }

  const config: WorkspaceConnectionConfig = {
    spreadsheetId: spreadsheetMeta.spreadsheetId,
    spreadsheetTitle: spreadsheetMeta.properties?.title || DEFAULT_SPREADSHEET_NAME,
    spreadsheetUrl:
      spreadsheetMeta.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${spreadsheetMeta.spreadsheetId}/edit`,
    rootFolderId,
    mediaFolderId,
    sheetIdsByTitle,
  };

  persistSavedWorkspaceIds({
    spreadsheetId: config.spreadsheetId,
    rootFolderId: config.rootFolderId,
    mediaFolderId: config.mediaFolderId,
  });

  return {
    config,
    needsInitialization: missingTabs.length > 0 || !config.mediaFolderId,
    missingTabs,
  };
}

/**
 * Mutating setup: creates folders/spreadsheet/tabs if missing and optionally seeds initial rows.
 * Only invoke after explicit user confirmation!
 */
export async function initializeWorkspaceSheetsAndDrive(
  accessToken: string,
  options: {
    explicitSpreadsheetId?: string;
    seedMembers: TeamMember[];
    seedRoutes: DeliveryRoute[];
    seedCompanies: CompanyRecord[];
  }
): Promise<WorkspaceConnectionConfig> {
  const discovered = await discoverExistingWorkspace(
    accessToken,
    options.explicitSpreadsheetId
  );

  let rootFolderId = discovered.config?.rootFolderId || '';
  if (!rootFolderId) {
    const existingRoots = await findDriveFiles(
      accessToken,
      `name = '${escapeDriveQueryVal(DEFAULT_ROOT_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
    );
    rootFolderId =
      existingRoots[0]?.id || (await createDriveFolder(accessToken, DEFAULT_ROOT_FOLDER_NAME));
  }

  let mediaFolderId = discovered.config?.mediaFolderId || '';
  if (!mediaFolderId) {
    const existingMedia = await findDriveFiles(
      accessToken,
      `name = '${escapeDriveQueryVal(DEFAULT_MEDIA_FOLDER_NAME)}' and mimeType = 'application/vnd.google-apps.folder' and '${escapeDriveQueryVal(rootFolderId)}' in parents and trashed = false`
    );
    mediaFolderId =
      existingMedia[0]?.id ||
      (await createDriveFolder(accessToken, DEFAULT_MEDIA_FOLDER_NAME, rootFolderId));
  }

  let spreadsheetId = discovered.config?.spreadsheetId || '';
  let spreadsheetTitle = discovered.config?.spreadsheetTitle || DEFAULT_SPREADSHEET_NAME;
  let spreadsheetUrl = discovered.config?.spreadsheetUrl || '';
  let sheetIdsByTitle = { ...(discovered.config?.sheetIdsByTitle || {}) };

  if (!spreadsheetId) {
    const createdSheet = await googleApiFetch<{
      spreadsheetId: string;
      spreadsheetUrl: string;
      properties: { title: string };
      sheets: Array<{ properties: { sheetId: number; title: string } }>;
    }>(SHEETS_API_BASE, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        properties: { title: DEFAULT_SPREADSHEET_NAME },
        sheets: [
          { properties: { title: TAB_TEAM } },
          { properties: { title: TAB_ROUTES } },
          { properties: { title: TAB_COMPANIES } },
          { properties: { title: TAB_META } },
        ],
      }),
    });

    spreadsheetId = createdSheet.spreadsheetId;
    spreadsheetTitle = createdSheet.properties?.title || DEFAULT_SPREADSHEET_NAME;
    spreadsheetUrl =
      createdSheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
    sheetIdsByTitle = buildSheetIdsMap(createdSheet.sheets || []);

    // Move spreadsheet inside NTI Logistics Operations Drive folder
    try {
      const fileMeta = await googleApiFetch<{ parents?: string[] }>(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(spreadsheetId)}?fields=parents&supportsAllDrives=true`,
        accessToken
      );
      const prevParents = (fileMeta.parents || []).join(',');
      const moveParams = new URLSearchParams({
        addParents: rootFolderId,
        supportsAllDrives: 'true',
      });
      if (prevParents) moveParams.set('removeParents', prevParents);
      await googleApiFetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(spreadsheetId)}?${moveParams.toString()}`,
        accessToken,
        { method: 'PATCH', body: JSON.stringify({}) }
      );
    } catch (err) {
      console.warn('Could not move spreadsheet into Drive folder:', err);
    }
  } else {
    const requiredTabs = [TAB_TEAM, TAB_ROUTES, TAB_COMPANIES, TAB_META];
    const missing = requiredTabs.filter((tab) => !(tab in sheetIdsByTitle));
    if (missing.length > 0) {
      const batchRes = await googleApiFetch<{
        replies?: Array<{ addSheet?: { properties: { sheetId: number; title: string } } }>;
      }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
        method: 'POST',
        body: JSON.stringify({
          requests: missing.map((title) => ({
            addSheet: { properties: { title } },
          })),
        }),
      });
      (batchRes.replies || []).forEach((r) => {
        const props = r.addSheet?.properties;
        if (props?.title && typeof props.sheetId === 'number') {
          sheetIdsByTitle[props.title] = props.sheetId;
        }
      });
    }
  }

  const config: WorkspaceConnectionConfig = {
    spreadsheetId,
    spreadsheetTitle,
    spreadsheetUrl,
    rootFolderId,
    mediaFolderId,
    sheetIdsByTitle,
  };

  persistSavedWorkspaceIds({
    spreadsheetId,
    rootFolderId,
    mediaFolderId,
  });

  // Ensure headers & seed data if tabs are empty
  const existingSnapshot = await fetchWorkspaceSnapshotFromSheets(accessToken, config);
  const nowIso = new Date().toISOString();

  await overwriteTabValues(accessToken, spreadsheetId, TAB_META, [
    [...META_HEADERS],
    ['app', 'NTI Logistics Operations', nowIso],
    ['rootFolderId', rootFolderId, nowIso],
    ['mediaFolderId', mediaFolderId, nowIso],
    ['updatedAt', nowIso, nowIso],
  ]);

  if (!existingSnapshot.hasTeamHeader) {
    const preparedMembers = await Promise.all(
      options.seedMembers.map((m) => uploadTeamMemberMediaToDrive(m, mediaFolderId, accessToken))
    );
    await overwriteTabValues(accessToken, spreadsheetId, TAB_TEAM, [
      [...TEAM_HEADERS],
      ...preparedMembers.map(serializeTeamMemberRow),
    ]);
  }

  if (!existingSnapshot.hasRouteHeader) {
    const preparedRoutes: DeliveryRoute[] = [];
    for (const r of options.seedRoutes) {
      const pics = await uploadRouteMediaItemsToDrive(
        r.deliveryPictures || [],
        r.id,
        'pic',
        mediaFolderId,
        accessToken
      );
      const docs = await uploadRouteMediaItemsToDrive(
        r.uploadedDocuments || [],
        r.id,
        'doc',
        mediaFolderId,
        accessToken
      );
      preparedRoutes.push({
        ...r,
        deliveryPictures: pics,
        uploadedDocuments: docs.length > 0 ? docs : undefined,
      });
    }
    await overwriteTabValues(accessToken, spreadsheetId, TAB_ROUTES, [
      [...ROUTE_HEADERS],
      ...preparedRoutes.map(serializeRouteRow),
    ]);
  }

  if (!existingSnapshot.hasCompanyHeader) {
    await overwriteTabValues(accessToken, spreadsheetId, TAB_COMPANIES, [
      [...COMPANY_HEADERS],
      ...options.seedCompanies.map(serializeCompanyRow),
    ]);
  }

  return config;
}

export async function fetchWorkspaceSnapshotFromSheets(
  accessToken: string,
  config: WorkspaceConnectionConfig
): Promise<{
  teamMembers: TeamMember[];
  deliveryRoutes: DeliveryRoute[];
  companies: CompanyRecord[];
  meta: Record<string, string>;
  hasTeamHeader: boolean;
  hasRouteHeader: boolean;
  hasCompanyHeader: boolean;
}> {
  const ranges = [
    `'${TAB_TEAM}'!A1:${columnIndexToLetter(TEAM_HEADERS.length - 1)}`,
    `'${TAB_ROUTES}'!A1:${columnIndexToLetter(ROUTE_HEADERS.length - 1)}`,
    `'${TAB_COMPANIES}'!A1:${columnIndexToLetter(COMPANY_HEADERS.length - 1)}`,
    `'${TAB_META}'!A1:C20`,
  ];
  const params = new URLSearchParams();
  ranges.forEach((r) => params.append('ranges', r));

  const res = await googleApiFetch<{
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(config.spreadsheetId)}/values:batchGet?${params.toString()}`,
    accessToken
  );

  const teamValues = res.valueRanges?.[0]?.values || [];
  const routeValues = res.valueRanges?.[1]?.values || [];
  const companyValues = res.valueRanges?.[2]?.values || [];
  const metaValues = res.valueRanges?.[3]?.values || [];

  return {
    teamMembers: parseTeamMemberRows(teamValues),
    deliveryRoutes: parseRouteRows(routeValues),
    companies: parseCompanyRows(companyValues),
    meta: parseMetaRows(metaValues),
    hasTeamHeader: teamValues.length > 0 && String(teamValues[0]?.[0] || '').trim() === 'id',
    hasRouteHeader: routeValues.length > 0 && String(routeValues[0]?.[0] || '').trim() === 'id',
    hasCompanyHeader:
      companyValues.length > 0 && String(companyValues[0]?.[0] || '').trim() === 'id',
  };
}

async function overwriteTabValues(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rows: string[][]
): Promise<void> {
  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 1);
  const lastCol = columnIndexToLetter(maxCols - 1);
  const clearRange = `'${tabName}'!A1:${lastCol}`;

  await googleApiFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(clearRange)}:clear`,
    accessToken,
    { method: 'POST', body: JSON.stringify({}) }
  );

  const targetRange = `'${tabName}'!A1`;
  await googleApiFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      targetRange
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: 'PUT',
      body: JSON.stringify({
        range: targetRange,
        majorDimension: 'ROWS',
        values: rows,
      }),
    }
  );
}

async function readColumnA(
  accessToken: string,
  spreadsheetId: string,
  tabName: string
): Promise<string[]> {
  const res = await googleApiFetch<{ values?: string[][] }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
      `'${tabName}'!A1:A`
    )}`,
    accessToken
  );
  return (res.values || []).map((r) => String(r?.[0] || '').trim());
}

async function upsertRowById(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  headers: readonly string[],
  id: string,
  row: string[]
): Promise<void> {
  const colA = await readColumnA(accessToken, spreadsheetId, tabName);
  const lastCol = columnIndexToLetter(headers.length - 1);

  if (colA.length === 0) {
    const range = `'${tabName}'!A1:${lastCol}2`;
    await googleApiFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({
          range,
          majorDimension: 'ROWS',
          values: [[...headers], row],
        }),
      }
    );
    return;
  }

  const existingIdx = colA.findIndex((cell, idx) => idx >= 1 && cell === id);
  if (existingIdx >= 1) {
    const rowNum = existingIdx + 1;
    const range = `'${tabName}'!A${rowNum}:${lastCol}${rowNum}`;
    await googleApiFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}?valueInputOption=RAW`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({
          range,
          majorDimension: 'ROWS',
          values: [row],
        }),
      }
    );
  } else {
    const range = `'${tabName}'!A1:${lastCol}1`;
    await googleApiFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          range,
          majorDimension: 'ROWS',
          values: [row],
        }),
      }
    );
  }
}

async function upsertRowsBatchById(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  headers: readonly string[],
  items: Array<{ id: string; row: string[] }>
): Promise<void> {
  if (items.length === 0) return;
  const colA = await readColumnA(accessToken, spreadsheetId, tabName);
  const lastCol = columnIndexToLetter(headers.length - 1);

  if (colA.length === 0) {
    await overwriteTabValues(accessToken, spreadsheetId, tabName, [
      [...headers],
      ...items.map((it) => it.row),
    ]);
    return;
  }

  const rowMap = new Map<string, number>();
  colA.forEach((cell, idx) => {
    if (idx >= 1 && cell) rowMap.set(cell, idx + 1);
  });

  const updates: Array<{ range: string; values: string[][] }> = [];
  const appends: string[][] = [];

  for (const item of items) {
    const rowNum = rowMap.get(item.id);
    if (rowNum) {
      updates.push({
        range: `'${tabName}'!A${rowNum}:${lastCol}${rowNum}`,
        values: [item.row],
      });
    } else {
      appends.push(item.row);
    }
  }

  if (updates.length > 0) {
    await googleApiFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          valueInputOption: 'RAW',
          data: updates,
        }),
      }
    );
  }

  if (appends.length > 0) {
    const range = `'${tabName}'!A1:${lastCol}1`;
    await googleApiFetch(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(
        range
      )}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          range,
          majorDimension: 'ROWS',
          values: appends,
        }),
      }
    );
  }
}

async function deleteRowById(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  tabName: string,
  id: string
): Promise<void> {
  const sheetId = config.sheetIdsByTitle[tabName];
  if (typeof sheetId !== 'number') return;

  const colA = await readColumnA(accessToken, config.spreadsheetId, tabName);
  const targetIdx = colA.findIndex((cell, idx) => idx >= 1 && cell === id);
  if (targetIdx < 1) return;

  await googleApiFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(config.spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            deleteDimension: {
              range: {
                sheetId,
                dimension: 'ROWS',
                startIndex: targetIdx,
                endIndex: targetIdx + 1,
              },
            },
          },
        ],
      }),
    }
  );
}

export async function upsertTeamMemberSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  member: TeamMember
): Promise<TeamMember> {
  const prepared = await uploadTeamMemberMediaToDrive(member, config.mediaFolderId, accessToken);
  await upsertRowById(
    accessToken,
    config.spreadsheetId,
    TAB_TEAM,
    TEAM_HEADERS,
    prepared.id,
    serializeTeamMemberRow(prepared)
  );
  return prepared;
}

export async function upsertTeamMembersBatchSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  members: TeamMember[]
): Promise<TeamMember[]> {
  if (members.length === 0) return [];
  const prepared: TeamMember[] = [];
  for (const m of members) {
    prepared.push(await uploadTeamMemberMediaToDrive(m, config.mediaFolderId, accessToken));
  }
  await upsertRowsBatchById(
    accessToken,
    config.spreadsheetId,
    TAB_TEAM,
    TEAM_HEADERS,
    prepared.map((m) => ({ id: m.id, row: serializeTeamMemberRow(m) }))
  );
  return prepared;
}

export async function deleteTeamMemberSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  member: TeamMember | { id: string }
): Promise<void> {
  await deleteRowById(accessToken, config, TAB_TEAM, member.id);

  if ('photoRef' in member) {
    const driveRefs = [
      member.photoRef,
      member.companyId,
      member.companyIdBack,
      member.validGovId,
      member.validGovIdBack,
    ].filter((r): r is string => Boolean(r && isDriveMediaRef(r)));
    for (const ref of driveRefs) {
      await deleteDriveFileIfOwned(ref, accessToken);
    }
  }
}

export async function upsertDeliveryRouteSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  route: DeliveryRoute
): Promise<DeliveryRoute> {
  const [safePics, safeDocs] = await Promise.all([
    uploadRouteMediaItemsToDrive(
      route.deliveryPictures || [],
      route.id,
      'pic',
      config.mediaFolderId,
      accessToken
    ),
    uploadRouteMediaItemsToDrive(
      route.uploadedDocuments || [],
      route.id,
      'doc',
      config.mediaFolderId,
      accessToken
    ),
  ]);

  const prepared: DeliveryRoute = {
    ...route,
    deliveryPictures: safePics,
    uploadedDocuments: safeDocs.length > 0 ? safeDocs : undefined,
    updatedAt: route.updatedAt || new Date().toISOString(),
  };

  await upsertRowById(
    accessToken,
    config.spreadsheetId,
    TAB_ROUTES,
    ROUTE_HEADERS,
    prepared.id,
    serializeRouteRow(prepared)
  );

  return prepared;
}

export async function upsertDeliveryRoutesBatchSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  routes: DeliveryRoute[]
): Promise<DeliveryRoute[]> {
  if (routes.length === 0) return [];
  const prepared: DeliveryRoute[] = [];
  for (const r of routes) {
    const [safePics, safeDocs] = await Promise.all([
      uploadRouteMediaItemsToDrive(
        r.deliveryPictures || [],
        r.id,
        'pic',
        config.mediaFolderId,
        accessToken
      ),
      uploadRouteMediaItemsToDrive(
        r.uploadedDocuments || [],
        r.id,
        'doc',
        config.mediaFolderId,
        accessToken
      ),
    ]);
    prepared.push({
      ...r,
      deliveryPictures: safePics,
      uploadedDocuments: safeDocs.length > 0 ? safeDocs : undefined,
      updatedAt: r.updatedAt || new Date().toISOString(),
    });
  }

  await upsertRowsBatchById(
    accessToken,
    config.spreadsheetId,
    TAB_ROUTES,
    ROUTE_HEADERS,
    prepared.map((r) => ({ id: r.id, row: serializeRouteRow(r) }))
  );

  return prepared;
}

export async function deleteDeliveryRouteSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  route: DeliveryRoute | { id: string }
): Promise<void> {
  await deleteRowById(accessToken, config, TAB_ROUTES, route.id);

  if ('deliveryPictures' in route) {
    const refs = [
      ...(route.deliveryPictures || []),
      ...(route.uploadedDocuments || []),
    ].filter((r) => isDriveMediaRef(r));
    for (const ref of refs) {
      await deleteDriveFileIfOwned(ref, accessToken);
    }
  }
}

export async function upsertCompanySheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  company: CompanyRecord
): Promise<void> {
  await upsertRowById(
    accessToken,
    config.spreadsheetId,
    TAB_COMPANIES,
    COMPANY_HEADERS,
    company.id,
    serializeCompanyRow(company)
  );
}

export async function upsertCompaniesBatchSheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  companies: CompanyRecord[]
): Promise<void> {
  if (companies.length === 0) return;
  await upsertRowsBatchById(
    accessToken,
    config.spreadsheetId,
    TAB_COMPANIES,
    COMPANY_HEADERS,
    companies.map((c) => ({ id: c.id, row: serializeCompanyRow(c) }))
  );
}

export async function deleteCompanySheet(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  companyId: string
): Promise<void> {
  await deleteRowById(accessToken, config, TAB_COMPANIES, companyId);
}

export async function resetWorkspaceSheets(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  members: TeamMember[],
  routes: DeliveryRoute[],
  companies: CompanyRecord[]
): Promise<void> {
  const preparedMembers: TeamMember[] = [];
  for (const m of members) {
    preparedMembers.push(await uploadTeamMemberMediaToDrive(m, config.mediaFolderId, accessToken));
  }

  const preparedRoutes: DeliveryRoute[] = [];
  for (const r of routes) {
    const [pics, docs] = await Promise.all([
      uploadRouteMediaItemsToDrive(
        r.deliveryPictures || [],
        r.id,
        'pic',
        config.mediaFolderId,
        accessToken
      ),
      uploadRouteMediaItemsToDrive(
        r.uploadedDocuments || [],
        r.id,
        'doc',
        config.mediaFolderId,
        accessToken
      ),
    ]);
    preparedRoutes.push({
      ...r,
      deliveryPictures: pics,
      uploadedDocuments: docs.length > 0 ? docs : undefined,
    });
  }

  await Promise.all([
    overwriteTabValues(accessToken, config.spreadsheetId, TAB_TEAM, [
      [...TEAM_HEADERS],
      ...preparedMembers.map(serializeTeamMemberRow),
    ]),
    overwriteTabValues(accessToken, config.spreadsheetId, TAB_ROUTES, [
      [...ROUTE_HEADERS],
      ...preparedRoutes.map(serializeRouteRow),
    ]),
    overwriteTabValues(accessToken, config.spreadsheetId, TAB_COMPANIES, [
      [...COMPANY_HEADERS],
      ...companies.map(serializeCompanyRow),
    ]),
  ]);
}

export async function shareWorkspaceWithEmails(
  accessToken: string,
  config: WorkspaceConnectionConfig,
  emails: string[]
): Promise<{ sharedCount: number; errors: string[] }> {
  const uniqueEmails = Array.from(
    new Set(
      emails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => /^[^\s@]+@gmail\.com$/.test(e))
    )
  );
  if (uniqueEmails.length === 0) {
    return { sharedCount: 0, errors: ['No valid @gmail.com team addresses found.'] };
  }

  const fileIds = Array.from(
    new Set([config.spreadsheetId, config.mediaFolderId, config.rootFolderId].filter(Boolean))
  );

  let sharedCount = 0;
  const errors: string[] = [];

  for (const emailAddress of uniqueEmails) {
    let allOk = true;
    for (const fileId of fileIds) {
      try {
        await googleApiFetch(
          `${DRIVE_API_BASE}/files/${encodeURIComponent(
            fileId
          )}/permissions?sendNotificationEmail=false&supportsAllDrives=true`,
          accessToken,
          {
            method: 'POST',
            body: JSON.stringify({
              role: 'writer',
              type: 'user',
              emailAddress,
            }),
          }
        );
      } catch (err: any) {
        allOk = false;
        errors.push(`${emailAddress}: ${err?.message || 'Permission error'}`);
      }
    }
    if (allOk) sharedCount += 1;
  }

  return { sharedCount, errors };
}
