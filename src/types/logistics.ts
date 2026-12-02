/**
 * Type definitions for NTI Logistics Operations platform
 */

export type PositionType =
  | 'Driver'
  | 'Del. Staff'
  | 'Hybrid'
  | 'Team Leader'
  | 'Supervisor'
  | 'Messenger/Collector';

export const TEAM_POSITIONS: PositionType[] = [
  'Driver',
  'Del. Staff',
  'Hybrid',
  'Team Leader',
  'Supervisor',
  'Messenger/Collector',
];

export interface TeamMember {
  id: string;
  fullName: string;
  position: PositionType;
  contactNumber: string;
  photoRef: string; // Base64 or URL
  companyId: string; // Front of Company ID (Base64 or URL)
  companyIdBack?: string; // Back of Company ID (Base64 or URL)
  validGovId: string; // Front of Valid Gov ID (Base64 or URL)
  validGovIdBack?: string; // Back of Valid Gov ID (Base64 or URL)
  govIdType?: string; // SSS, UMID, Driver's License, PRC, Passport, PhilSys
  vehicleAssigned?: string;
  notes?: string;
  registeredUserId?: string;
  username?: string;
  email?: string;
  createdAt: string;
}

export type DocType =
  | 'DR'
  | 'SI'
  | 'CR'
  | 'RR'
  | 'RC'
  | 'LAF'
  | 'AR'
  | 'POR'
  | 'SAR'
  | 'NO DOCS';

export const DOC_TYPE_LABELS: Record<DocType, { code: DocType; name: string; color: string }> = {
  DR: { code: 'DR', name: 'DELIVERY RECEIPT', color: 'bg-sky-500/10 text-sky-300 border-sky-500/25' },
  SI: { code: 'SI', name: 'SALES INVOICE', color: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25' },
  CR: { code: 'CR', name: 'COLLECTION RECEIPT', color: 'bg-indigo-500/10 text-indigo-300 border-indigo-500/25' },
  RR: { code: 'RR', name: 'RECEIVING REPORT', color: 'bg-teal-500/10 text-teal-300 border-teal-500/25' },
  RC: { code: 'RC', name: 'RECEIVING COPY', color: 'bg-orange-500/10 text-orange-300 border-orange-500/25' },
  LAF: { code: 'LAF', name: 'LOAN AGREEMENT FORM', color: 'bg-amber-500/10 text-amber-300 border-amber-500/25' },
  AR: { code: 'AR', name: 'ACKNOWLEDGEMENT RECEIPT', color: 'bg-purple-500/10 text-purple-300 border-purple-500/25' },
  POR: { code: 'POR', name: 'PULL OUT RECEIPT', color: 'bg-rose-500/10 text-rose-300 border-rose-500/25' },
  SAR: { code: 'SAR', name: 'SUPPLIER ACKNOWLEDGEMENT RECEIPT', color: 'bg-cyan-500/10 text-cyan-300 border-cyan-500/25' },
  'NO DOCS': { code: 'NO DOCS', name: 'NO DOCUMENTS', color: 'bg-slate-500/10 text-slate-300 border-slate-500/25' },
};

export type OrderType = 'PO' | 'SO';

export type DeliveryRemark =
  | 'Delivered'
  | 'Delayed'
  | 'Done Pull-out/Pick-up'
  | 'Done Collection'
  | 'Done Countering'
  | 'Done Del. c/o 3rd Party'
  | 'Done Pick-up c/o Sales/NTI Employee'
  | 'Done Pick-up c/o Client'
  | 'In Transit'
  | 'Scheduled';

export const REMARK_CONFIG: Record<
  DeliveryRemark,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  'Delivered': {
    label: 'Delivered',
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-300',
    border: 'border-emerald-500/25',
    dot: 'bg-emerald-400',
  },
  'Delayed': {
    label: 'Delayed',
    bg: 'bg-rose-500/10',
    text: 'text-rose-300',
    border: 'border-rose-500/25',
    dot: 'bg-rose-400',
  },
  'Done Pull-out/Pick-up': {
    label: 'Done Pull-out/Pick-up',
    bg: 'bg-orange-500/10',
    text: 'text-orange-300',
    border: 'border-orange-500/25',
    dot: 'bg-orange-400',
  },
  'Done Collection': {
    label: 'Done Collection',
    bg: 'bg-teal-500/10',
    text: 'text-teal-300',
    border: 'border-teal-500/25',
    dot: 'bg-teal-400',
  },
  'Done Countering': {
    label: 'Done Countering',
    bg: 'bg-indigo-500/10',
    text: 'text-indigo-300',
    border: 'border-indigo-500/25',
    dot: 'bg-indigo-400',
  },
  'Done Del. c/o 3rd Party': {
    label: 'Done Del. c/o 3rd Party',
    bg: 'bg-amber-500/10',
    text: 'text-amber-300',
    border: 'border-amber-500/25',
    dot: 'bg-amber-400',
  },
  'Done Pick-up c/o Sales/NTI Employee': {
    label: 'Done Pick-up c/o Sales/NTI Employee',
    bg: 'bg-sky-500/10',
    text: 'text-sky-300',
    border: 'border-sky-500/25',
    dot: 'bg-sky-400',
  },
  'Done Pick-up c/o Client': {
    label: 'Done Pick-up c/o Client',
    bg: 'bg-purple-500/10',
    text: 'text-purple-300',
    border: 'border-purple-500/25',
    dot: 'bg-purple-400',
  },
  'In Transit': {
    label: 'In Transit',
    bg: 'bg-blue-500/10',
    text: 'text-blue-300',
    border: 'border-blue-500/25',
    dot: 'bg-blue-400',
  },
  'Scheduled': {
    label: 'Scheduled',
    bg: 'bg-white/[0.04]',
    text: 'text-slate-300',
    border: 'border-white/[0.1]',
    dot: 'bg-slate-400',
  },
};

export const COMPLETED_STATUSES: DeliveryRemark[] = [
  'Delivered',
  'Done Pull-out/Pick-up',
  'Done Collection',
  'Done Countering',
  'Done Del. c/o 3rd Party',
  'Done Pick-up c/o Sales/NTI Employee',
  'Done Pick-up c/o Client',
];

export const normalizeDeliveryRemark = (raw?: string): DeliveryRemark => {
  switch (raw) {
    case 'Delivered c/o 3rd Party':
    case 'Done Del. c/o 3rd Party':
      return 'Done Del. c/o 3rd Party';
    case 'Pick up c/o Sales':
    case 'Done Pick-up c/o Sales/NTI Employee':
      return 'Done Pick-up c/o Sales/NTI Employee';
    case 'Pick up c/o Client':
    case 'Done Pick-up c/o Client':
      return 'Done Pick-up c/o Client';
    case 'Done Countering':
      return 'Done Countering';
    case 'Done Pull-out/Pick-up':
      return 'Done Pull-out/Pick-up';
    case 'Done Collection':
      return 'Done Collection';
    case 'Delivered':
      return 'Delivered';
    case 'Delayed':
      return 'Delayed';
    case 'In Transit':
    case 'Scheduled':
    default:
      return 'Scheduled';
  }
};

export type UserRolePosition = 'Admin' | 'Driver' | 'Del. Staff' | 'Hybrid';

export interface AuthUser {
  id: string;
  username: string;
  fullName: string;
  email?: string;
  position: PositionType;
  role: 'Admin' | 'User';
  createdAt: string;
}

export const mapTeamPositionToUserRolePosition = (position?: PositionType): UserRolePosition => {
  switch (position) {
    case 'Driver':
      return 'Driver';
    case 'Del. Staff':
    case 'Messenger/Collector':
      return 'Del. Staff';
    case 'Hybrid':
    case 'Team Leader':
    case 'Supervisor':
      return 'Hybrid';
    default:
      return 'Driver';
  }
};

export interface DocumentEntry {
  id?: string;
  docType: DocType;
  docNumber: string;
}

export interface OrderEntry {
  id?: string;
  orderType: OrderType;
  orderNumber: string;
}

export interface RouteItemEntry {
  id?: string;
  companyName: string;
  purposeItemDescription: string;
  // Multiple purpose/item descriptions sharing the same company, documents, and PO/SO
  purposeDescriptions?: string[];
  docType: DocType;
  docNumber: string;
  // Multiple document types & numbers support
  documents?: DocumentEntry[];
  orderType: OrderType;
  orderNumber: string;
  // Multiple PO#/SO# entries for the same company
  orders?: OrderEntry[];
}

export type RouteCategory =
  | 'Delivery'
  | 'Pull-out/Pick-up'
  | 'Countering'
  | 'Collection'
  | 'Del. c/o 3rd Party'
  | 'Pick-up c/o Sales/NTI Employee'
  | 'Pick-up c/o Client';

export const ROUTE_CATEGORIES: RouteCategory[] = [
  'Delivery',
  'Pull-out/Pick-up',
  'Countering',
  'Collection',
  'Del. c/o 3rd Party',
  'Pick-up c/o Sales/NTI Employee',
  'Pick-up c/o Client',
];

export const ROUTE_CATEGORY_CONFIG: Record<
  RouteCategory,
  { label: string; bg: string; text: string; border: string; dot: string }
> = {
  'Delivery': {
    label: 'Delivery',
    bg: 'bg-sky-500/10',
    text: 'text-sky-300',
    border: 'border-sky-500/25',
    dot: 'bg-sky-400',
  },
  'Pull-out/Pick-up': {
    label: 'Pull-out/Pick-up',
    bg: 'bg-orange-500/10',
    text: 'text-orange-300',
    border: 'border-orange-500/25',
    dot: 'bg-orange-400',
  },
  'Countering': {
    label: 'Countering',
    bg: 'bg-indigo-500/10',
    text: 'text-indigo-300',
    border: 'border-indigo-500/25',
    dot: 'bg-indigo-400',
  },
  'Collection': {
    label: 'Collection',
    bg: 'bg-teal-500/10',
    text: 'text-teal-300',
    border: 'border-teal-500/25',
    dot: 'bg-teal-400',
  },
  'Del. c/o 3rd Party': {
    label: 'Del. c/o 3rd Party',
    bg: 'bg-amber-500/10',
    text: 'text-amber-300',
    border: 'border-amber-500/25',
    dot: 'bg-amber-400',
  },
  'Pick-up c/o Sales/NTI Employee': {
    label: 'Pick-up c/o Sales/NTI Employee',
    bg: 'bg-cyan-500/10',
    text: 'text-cyan-300',
    border: 'border-cyan-500/25',
    dot: 'bg-cyan-400',
  },
  'Pick-up c/o Client': {
    label: 'Pick-up c/o Client',
    bg: 'bg-purple-500/10',
    text: 'text-purple-300',
    border: 'border-purple-500/25',
    dot: 'bg-purple-400',
  },
};

export interface CompanyRecord {
  id: string;
  companyName: string;
  address: string;
  contactPerson1: string;
  contactNumber1: string;
  contactPerson2?: string;
  contactNumber2?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DeliveryRoute {
  id: string;
  category?: RouteCategory;
  deliveryVehicle?: string;
  assignedDriverId: string;
  assignedDriverName: string;
  assignedStaffId: string;
  assignedStaffName: string;
  companyName: string;
  purposeItemDescription: string;
  docType: DocType;
  docNumber: string; // Document Number paired with Type of Document (like PO/SO)
  documents?: DocumentEntry[];
  orderType: OrderType;
  orderNumber: string;
  // Multiple item & document sets support
  items?: RouteItemEntry[];
  receivedReleasedBy: string;
  remarks: DeliveryRemark;
  delayedReason?: string; // Reason for delay if remarks is 'Delayed'
  delayedResolved?: boolean; // True once a delayed route alert has been resolved in Dashboard
  resolvedNotes?: string; // Resolution remarks entered when resolving a delayed route
  resolvedDate?: string; // YYYY-MM-DD resolution date
  // Specific role-based Time In & Out per prompt:
  driverTimeIn: string; // Driver Time In (can only be answered if driver position or admin)
  driverTimeOut: string; // Driver Time Out (can only be answered if driver position or admin)
  staffTimeIn: string; // Del. Staff Time In (can only be answered if Del. staff position or admin)
  staffTimeOut: string; // Del. Staff Time Out (can only be answered if Del. staff position or admin)
  // Delivery pictures (tap to capture, up to 100 photos max)
  deliveryPictures: string[];
  // Uploaded documents (DR/SI scans, gate passes, invoices, up to 100 documents max)
  uploadedDocuments?: string[];
  kmBattType: 'KM' | 'Batt%';
  kmBattValue: string;
  kmReading?: string; // Separate odometer KM reading
  batteryPercent?: string; // Separate Battery % (only surfaced for Electric Vehicles)
  scheduleDate: string; // YYYY-MM-DD
  address?: string;
  contactPerson1?: string;
  contactNumber1?: string;
  contactPerson2?: string;
  contactNumber2?: string;
  notes?: string;
  // Admin-only fields (visible only to ntilogisticsops@gmail.com):
  endorsedDocsTo?: string; // Endorsed Docs to: (Name)
  endorsedDocsDepartment?: EndorsementDepartment | ''; // Department dropdown below name
  endorsedDocsDate?: string; // Endorsed docs Date: (YYYY-MM-DD)
  endorsedDocsChecklist?: EndorsedDocsChecklist;
  // Admin-only Collection Clearance fields:
  endorsedCollectionSymbol?: CheckOrXSymbol; // COLLECTION - CHECK OR X (SYMBOL ONLY)
  endorsedCollectionTo?: string; // Endorse to:
  endorsedCollectionDepartment?: CollectionDepartment | ''; // Accounting/Billing | Finance/5th Floor
  endorsedCollectionDate?: string; // YYYY-MM-DD
  sortOrder?: number; // Custom drag-and-drop sequence order
  createdAt: string;
  updatedAt: string;
  // Deprecated legacy aliases for compatibility
  timeIn?: string;
  timeOut?: string;
}

export const ELECTRIC_VEHICLES: string[] = [
  'DFSK EC75/NJW-4754',
  'WULING SUNLIGHT CARGO/DBV-2092',
  'VINFAST LIMO GREEN/NJW-4814',
  'SUNRA FUTURE CYAN/N428WB',
  'SUNRA FUTURE BLACK/N427WB',
];

const ELECTRIC_VEHICLE_MATCH_TOKENS: string[] = [
  'DFSKEC75NJW4754',
  'DFSKEC75',
  'NJW4754',
  'WULINGSUNLIGHTCARGODBV2092',
  'WULINGSUNLIGHTCARGO',
  'DBV2092',
  'VINFASTLIMOGREENNJW4814',
  'VINFASTLIMOGREEN',
  'NJW4814',
  'SUNRAFUTURECYANN428WB',
  'SUNRAFUTURECYAN',
  'N428WB',
  'SUNRAFUTUREBLACKN427WB',
  'SUNRAFUTUREBLACK',
  'N427WB',
];

export const isElectricVehicle = (vehicle?: string): boolean => {
  const compact = (vehicle || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!compact) return false;
  return ELECTRIC_VEHICLE_MATCH_TOKENS.some((token) => compact.includes(token));
};

export const getRouteKmReading = (
  route: Pick<DeliveryRoute, 'kmReading' | 'kmBattType' | 'kmBattValue'>
): string => {
  if (typeof route.kmReading === 'string') {
    return route.kmReading;
  }
  if (route.kmBattType !== 'Batt%') {
    return route.kmBattValue || '';
  }
  return '';
};

export const getRouteBatteryPercent = (
  route: Pick<DeliveryRoute, 'deliveryVehicle' | 'batteryPercent' | 'kmBattType' | 'kmBattValue'>
): string => {
  if (!isElectricVehicle(route.deliveryVehicle)) {
    return '';
  }
  if (typeof route.batteryPercent === 'string') {
    return route.batteryPercent;
  }
  if (route.kmBattType === 'Batt%') {
    return route.kmBattValue || '';
  }
  return '';
};

export const getCompletedStatusForCategory = (category: RouteCategory): DeliveryRemark => {
  switch (category) {
    case 'Delivery':
      return 'Delivered';
    case 'Pull-out/Pick-up':
      return 'Done Pull-out/Pick-up';
    case 'Collection':
      return 'Done Collection';
    case 'Countering':
      return 'Done Countering';
    case 'Del. c/o 3rd Party':
      return 'Done Del. c/o 3rd Party';
    case 'Pick-up c/o Sales/NTI Employee':
      return 'Done Pick-up c/o Sales/NTI Employee';
    case 'Pick-up c/o Client':
      return 'Done Pick-up c/o Client';
    default:
      return 'Delivered';
  }
};

export const inferRouteCategory = (
  route: Pick<DeliveryRoute, 'category' | 'remarks' | 'docType'>
): RouteCategory => {
  if (route.category && ROUTE_CATEGORIES.includes(route.category)) {
    return route.category;
  }
  const normalized = normalizeDeliveryRemark(route.remarks);
  if (normalized === 'Done Pull-out/Pick-up' || route.docType === 'POR') {
    return 'Pull-out/Pick-up';
  }
  if (normalized === 'Done Collection' || route.docType === 'CR') {
    return 'Collection';
  }
  if (normalized === 'Done Countering') {
    return 'Countering';
  }
  if (normalized === 'Done Del. c/o 3rd Party') {
    return 'Del. c/o 3rd Party';
  }
  if (normalized === 'Done Pick-up c/o Sales/NTI Employee') {
    return 'Pick-up c/o Sales/NTI Employee';
  }
  if (normalized === 'Done Pick-up c/o Client') {
    return 'Pick-up c/o Client';
  }
  return 'Delivery';
};

export type EndorsementDepartment =
  | 'Accounting/Billing'
  | 'Finance/5th Floor'
  | 'CSD'
  | 'ISD'
  | 'Helpdesk'
  | 'Sales'
  | 'HR'
  | 'Warehouse/QA';

export const ENDORSEMENT_DEPARTMENTS: EndorsementDepartment[] = [
  'Accounting/Billing',
  'Finance/5th Floor',
  'CSD',
  'ISD',
  'Helpdesk',
  'Sales',
  'HR',
  'Warehouse/QA',
];

export type CollectionDepartment = 'Accounting/Billing' | 'Finance/5th Floor';

export const COLLECTION_DEPARTMENTS: CollectionDepartment[] = [
  'Accounting/Billing',
  'Finance/5th Floor',
];

export type CheckOrXSymbol = 'check' | 'x' | '';
export type RRStatusSymbol = CheckOrXSymbol;

export interface EndorsedDocCopyState {
  origCopy: boolean;
  secondCopy: boolean;
}

export interface EndorsedDocsChecklist {
  DR: EndorsedDocCopyState;
  SI: EndorsedDocCopyState;
  CR: EndorsedDocCopyState;
  RR: RRStatusSymbol;
  LAF: EndorsedDocCopyState;
  AR: EndorsedDocCopyState;
  POR: EndorsedDocCopyState;
  SAR: EndorsedDocCopyState;
  BANK_ROUTE?: CheckOrXSymbol;
  RECEIVING_COPY?: CheckOrXSymbol;
  LBC_EXPRESS_WAYBILL?: CheckOrXSymbol;
  GR?: CheckOrXSymbol;
}

export type EndorsedCopyDocKey = 'DR' | 'SI' | 'CR' | 'LAF' | 'AR' | 'POR' | 'SAR';

export const createEmptyEndorsedDocsChecklist = (): EndorsedDocsChecklist => ({
  DR: { origCopy: false, secondCopy: false },
  SI: { origCopy: false, secondCopy: false },
  CR: { origCopy: false, secondCopy: false },
  RR: '',
  LAF: { origCopy: false, secondCopy: false },
  AR: { origCopy: false, secondCopy: false },
  POR: { origCopy: false, secondCopy: false },
  SAR: { origCopy: false, secondCopy: false },
  BANK_ROUTE: '',
  RECEIVING_COPY: '',
  LBC_EXPRESS_WAYBILL: '',
  GR: '',
});

export const ADMIN_EMAIL = 'ntilogisticsops@gmail.com';
export const GMAIL_EMAIL_PATTERN = /^[^\s@]+@gmail\.com$/i;

export const isAllowedGmailEmail = (email?: string | null): boolean => {
  return typeof email === 'string' && GMAIL_EMAIL_PATTERN.test(email.trim());
};

export const MAX_DELIVERY_PICTURES = 100;
export const MAX_UPLOADED_DOCUMENTS = 100;

