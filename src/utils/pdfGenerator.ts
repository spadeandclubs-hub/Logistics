import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DeliveryRoute,
  DOC_TYPE_LABELS,
  inferRouteCategory,
  getRouteKmReading,
  getRouteBatteryPercent,
} from '../types/logistics';

export type ManifestColumnKey =
  | 'companyName'
  | 'purposeItemDescription'
  | 'docNumber'
  | 'orderNumber'
  | 'receivedReleasedBy'
  | 'signature'
  | 'status'
  | 'timeIn'
  | 'timeOut'
  | 'kmBatt'
  | 'batteryPercent'
  | 'rowIndex'
  | 'category'
  | 'deliveryVehicle'
  | 'scheduleDate'
  | 'driver'
  | 'staff'
  | 'driverTime'
  | 'staffTime'
  | 'photosDocs'
  | 'address'
  | 'contactPerson'
  | 'contactNumber'
  | 'notes'
  | 'adminClearance'
  | 'collectionClearance';

export interface ManifestColumnDefinition {
  key: ManifestColumnKey;
  label: string;
  subtitle?: string;
  defaultEnabled: boolean;
  adminOnly?: boolean;
}

export const DEFAULT_MANIFEST_COLUMNS: ManifestColumnDefinition[] = [
  { key: 'companyName', label: 'COMPANY NAME', defaultEnabled: true },
  { key: 'purposeItemDescription', label: 'PURPOSE/ITEM DESCRIPTION', defaultEnabled: true },
  {
    key: 'docNumber',
    label: 'TYPE OF DOCUMENT',
    subtitle: 'PLEASE INDICATE IF DR/SI/AR/CR/RR/RS/TRIP-OUT',
    defaultEnabled: true,
  },
  {
    key: 'orderNumber',
    label: 'P.O. / S.O. NUMBER',
    subtitle: 'PLEASE INDICATE IF PO/SO NUMBER',
    defaultEnabled: true,
  },
  { key: 'receivedReleasedBy', label: 'RECEIVED / RELEASED BY', defaultEnabled: true },
  { key: 'signature', label: 'SIGNATURE', defaultEnabled: true },
  { key: 'status', label: 'REMARKS', defaultEnabled: true },
  { key: 'timeIn', label: 'TIME-IN', defaultEnabled: true },
  { key: 'timeOut', label: 'TIME-OUT', defaultEnabled: true },
  { key: 'kmBatt', label: 'KM READING', defaultEnabled: true },
  { key: 'batteryPercent', label: 'BATTERY % (EV)', defaultEnabled: false },
  { key: 'rowIndex', label: '#', defaultEnabled: false },
  { key: 'category', label: 'CATEGORY', defaultEnabled: false },
  { key: 'deliveryVehicle', label: 'DEL. VEHICLE', defaultEnabled: false },
  { key: 'scheduleDate', label: 'DATE', defaultEnabled: false },
  { key: 'driver', label: 'DRIVER', defaultEnabled: false },
  { key: 'staff', label: 'DELIVERY STAFF', defaultEnabled: false },
  { key: 'driverTime', label: 'DRIVER IN / OUT', defaultEnabled: false },
  { key: 'staffTime', label: 'STAFF IN / OUT', defaultEnabled: false },
  { key: 'photosDocs', label: 'PHOTOS / DOCS', defaultEnabled: false },
  { key: 'address', label: 'DELIVERY ADDRESS', defaultEnabled: false },
  { key: 'contactPerson', label: 'CONTACT PERSON', defaultEnabled: false },
  { key: 'contactNumber', label: 'CONTACT NUMBER', defaultEnabled: false },
  { key: 'notes', label: 'ROUTE NOTES', defaultEnabled: false },
  { key: 'adminClearance', label: 'ADMIN CLEARANCE', defaultEnabled: false, adminOnly: true },
  { key: 'collectionClearance', label: 'COLLECTION CLEARANCE', defaultEnabled: false, adminOnly: true },
];

export const MANIFEST_COLUMN_WEIGHTS: Record<ManifestColumnKey, number> = {
  rowIndex: 6,
  companyName: 84,
  purposeItemDescription: 110,
  docNumber: 70,
  orderNumber: 46,
  receivedReleasedBy: 22,
  signature: 20,
  status: 22,
  timeIn: 14,
  timeOut: 14,
  kmBatt: 17,
  batteryPercent: 16,
  category: 32,
  deliveryVehicle: 22,
  scheduleDate: 18,
  driver: 21,
  staff: 21,
  driverTime: 19,
  staffTime: 19,
  photosDocs: 18,
  address: 28,
  contactPerson: 24,
  contactNumber: 22,
  notes: 26,
  adminClearance: 24,
  collectionClearance: 24,
};

export type ManifestPaperSize = 'legal' | 'folio' | 'a4';

export interface DeliveryScheduleFormHeader {
  dateText: string;
  driverName: string;
  staffName: string;
  contactNumber: string;
  deliveryVan: string;
  dispatchReading: string;
  arrivalReading: string;
  minRows?: number;
  paperSize?: ManifestPaperSize;
  includeTimeAndRemarks?: boolean;
}

export interface RouteFilterSummary {
  driverName?: string;
  staffName?: string;
  category?: string;
  remark?: string;
  docType?: string;
  date?: string;
  searchQuery?: string;
}

export interface DashboardMetrics {
  totalDelivered: number;
  delayed: number;
  delivered3rdParty: number;
  pickupSales: number;
  pickupClient: number;
  inTransit: number;
  scheduled: number;
  totalRoutes: number;
  completionRate: number;
}

const formatDocEntryText = (docType: string, docNumber?: string): string => {
  if (docType === 'NO DOCS') {
    return docNumber && docNumber !== 'N/A' && docNumber !== '—'
      ? `NO DOCS (${docNumber})`
      : 'NO DOCS';
  }
  return `${docType}# ${docNumber || '—'}`;
};

const getRouteDocDisplay = (r: DeliveryRoute): string => {
  if (r.items && r.items.length > 1) {
    return r.items
      .map((it, i) => {
        const setDocs =
          it.documents && it.documents.length > 0
            ? it.documents
            : [{ docType: it.docType, docNumber: it.docNumber }];
        return `${i + 1}. ${setDocs.map((d) => formatDocEntryText(d.docType, d.docNumber)).join(', ')}`;
      })
      .join('\n\n');
  }
  const singleSetDocs =
    r.items?.[0]?.documents && r.items[0].documents.length > 0
      ? r.items[0].documents
      : r.documents && r.documents.length > 0
      ? r.documents
      : null;
  if (singleSetDocs) {
    if (singleSetDocs.length > 1) {
      return singleSetDocs.map((d, i) => `${i + 1}. ${formatDocEntryText(d.docType, d.docNumber)}`).join('\n');
    }
    return formatDocEntryText(singleSetDocs[0].docType, singleSetDocs[0].docNumber);
  }
  return r.docType === 'NO DOCS'
    ? formatDocEntryText(r.docType, r.docNumber)
    : r.docNumber
    ? `${r.docType}# ${r.docNumber}`
    : r.docType;
};

let cachedNorthgateLogoDataUrl: string | null = null;
const loadNorthgateLogoDataUrl = async (): Promise<string | null> => {
  if (cachedNorthgateLogoDataUrl) return cachedNorthgateLogoDataUrl;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load Northgate logo'));
      img.src = '/assets/aistudio/nti_logo_2d868f29.jpg';
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 256;
    canvas.height = img.naturalHeight || 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    cachedNorthgateLogoDataUrl = canvas.toDataURL('image/jpeg', 0.95);
    return cachedNorthgateLogoDataUrl;
  } catch {
    return null;
  }
};

/**
 * Generate official PDF for Scheduled Delivery Route Manifest
 */
export const exportRouteManifestPDF = async (
  routes: DeliveryRoute[],
  filters: RouteFilterSummary = {},
  userEmail: string = 'ntilogisticsops@gmail.com',
  customColumns?: ManifestColumnKey[],
  formTemplate?: DeliveryScheduleFormHeader
) => {
  const logoDataUrl = formTemplate ? await loadNorthgateLogoDataUrl() : null;

  const isFolioPaper = formTemplate?.paperSize === 'folio';
  const pdfFormat: string | [number, number] = !formTemplate
    ? 'a4'
    : isFolioPaper
    ? [330.2, 215.9] // 13" x 8.5" landscape (8.5" x 13" Long / Folio)
    : formTemplate.paperSize || 'legal';

  // Use landscape Legal (default for Print Manifest), 8.5" x 13" (Folio), or A4
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: pdfFormat,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = formTemplate ? (isFolioPaper ? 12.7 : 7) : 14;
  const marginTop = formTemplate ? (isFolioPaper ? 12.7 : 4.5) : 14;
  const marginBottom = formTemplate ? (isFolioPaper ? 12.7 : 7) : 35;
  let currentY = 34;

  const drawNorthgateHeader = () => {
    if (!formTemplate) return;
    const yBase = marginTop;
    const rightStart = pageWidth - marginX - 118;

    // NORTHGATE TECHNOLOGIES, INC. — DELIVERY SCHEDULE FORM HEADER
    if (logoDataUrl) {
      doc.addImage(logoDataUrl, 'JPEG', marginX, yBase + 1, 14, 14);
    } else {
      doc.setDrawColor(10, 35, 144);
      doc.setLineWidth(1.1);
      doc.circle(marginX + 7, yBase + 8, 5.2, 'S');
      doc.setLineWidth(1.0);
      doc.line(marginX + 4, yBase + 10.3, marginX + 5.5, yBase + 5.7);
      doc.line(marginX + 5.5, yBase + 5.7, marginX + 8.5, yBase + 10.3);
      doc.line(marginX + 8.5, yBase + 10.3, marginX + 10, yBase + 5.7);
    }

    // Company Title
    doc.setTextColor(10, 35, 144);
    doc.setFont('times', 'bold');
    doc.setFontSize(13);
    doc.text('NORTHGATE', marginX + 16, yBase + 7);
    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.text('TECHNOLOGIES, INC.', marginX + 16, yBase + 11.5);

    // Center Form Title
    const centerTitleX = (marginX + 52 + rightStart) / 2;
    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isFolioPaper ? 12 : 12.5);
    doc.text('DELIVERY SCHEDULE FORM', centerTitleX, yBase + 9.5, { align: 'center' });

    // Right Metadata Grid Boxes
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);

    // DATE Row
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.text('DATE:', rightStart + 24, yBase + 3.7, { align: 'right' });
    doc.rect(rightStart + 26, yBase, 92, 4.8);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text((formTemplate.dateText || '').toUpperCase(), rightStart + 72, yBase + 3.5, { align: 'center' });

    // Left Sub-grid (Driver / Staff / Contact)
    const rowsLeft = [
      { label: 'DRIVER', val: formTemplate.driverName },
      { label: 'DELIVERY STAFF', val: formTemplate.staffName },
      { label: 'CONTACT NUMBER', val: formTemplate.contactNumber },
    ];
    rowsLeft.forEach((row, idx) => {
      const y = yBase + 5.7 + idx * 4.6;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.5);
      doc.text(row.label, rightStart + 24, y + 3.2, { align: 'right' });
      doc.rect(rightStart + 26, y, 30, 4.6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.text((row.val || '').toUpperCase().slice(0, 22), rightStart + 41, y + 3.2, { align: 'center' });
    });

    // Right Sub-grid (Delivery Van / Dispatch / Arrival)
    const rightSubStart = rightStart + 58;
    const rowsRight = [
      { label: 'DELIVERY VAN', val: formTemplate.deliveryVan },
      { label: 'TIME OF DISPATCH / KM READING', val: formTemplate.dispatchReading },
      { label: 'TIME OF ARRIVAL / KM READING', val: formTemplate.arrivalReading },
    ];
    rowsRight.forEach((row, idx) => {
      const y = yBase + 5.7 + idx * 4.6;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.2);
      doc.text(row.label, rightSubStart + 32, y + 3.2, { align: 'right' });
      doc.rect(rightSubStart + 33.5, y, 26.5, 4.6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.text((row.val || '').toUpperCase().slice(0, 20), rightSubStart + 46.75, y + 3.2, { align: 'center' });
    });
  };

  if (formTemplate) {
    currentY = marginTop + 22;
  } else {
    // Top header background banner
    doc.setFillColor(15, 23, 42); // slate-900
    doc.rect(0, 0, pageWidth, 28, 'F');

    // Company and Sheet Title
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('NTI LOGISTICS OPERATIONS', 14, 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(56, 189, 248); // sky-400
    doc.text('DAILY DELIVERY ROUTE MANIFEST & DISPATCH LOG SHEET', 14, 18);

    // Right-aligned metadata
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225); // slate-300
    const todayStr = new Date().toLocaleDateString('en-US', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
    doc.text(`Print Date: ${todayStr}`, pageWidth - 14, 10, { align: 'right' });
    doc.text(`Operator: ${userEmail}`, pageWidth - 14, 16, { align: 'right' });
    doc.text(`Total Records: ${routes.length}`, pageWidth - 14, 22, { align: 'right' });

    // Filter & Status KPI bar
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(14, currentY, pageWidth - 28, 14, 2, 2, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(14, currentY, pageWidth - 28, 14, 2, 2, 'S');

    // Active filters note
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text('ACTIVE FILTER CRITERIA:', 18, currentY + 6);

    doc.setFont('helvetica', 'normal');
    const filterParts = [];
    if (filters.driverName) filterParts.push(`Driver: ${filters.driverName}`);
    if (filters.staffName) filterParts.push(`Del. Staff: ${filters.staffName}`);
    if (filters.category) filterParts.push(`Category: ${filters.category}`);
    if (filters.remark) filterParts.push(`Status: ${filters.remark}`);
    if (filters.docType) filterParts.push(`Doc: ${filters.docType}`);
    if (filters.date) filterParts.push(`Date: ${filters.date}`);
    const filterText = filterParts.length > 0 ? filterParts.join('  |  ') : 'Showing All Scheduled Routes';
    doc.text(filterText, 66, currentY + 6);

    // Quick summary counts inline
    const countDelivered = routes.filter((r) => r.remarks === 'Delivered').length;
    const countDelayed = routes.filter((r) => r.remarks === 'Delayed').length;
    const count3rdParty = routes.filter((r) => r.remarks === 'Done Del. c/o 3rd Party').length;
    const countSales = routes.filter((r) => r.remarks === 'Done Pick-up c/o Sales/NTI Employee').length;
    const countClient = routes.filter((r) => r.remarks === 'Done Pick-up c/o Client').length;

    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);
    doc.text(
      `Summary: Delivered: ${countDelivered}  •  Delayed: ${countDelayed}  •  3rd Party: ${count3rdParty}  •  Sales PU: ${countSales}  •  Client PU: ${countClient}`,
      18,
      currentY + 11
    );

    currentY += 18;
  }

  const activeColumns: ManifestColumnKey[] =
    customColumns && customColumns.length > 0
      ? customColumns
      : [
          'rowIndex',
          'driver',
          'staff',
          'companyName',
          'purposeItemDescription',
          'docNumber',
          'orderNumber',
          'receivedReleasedBy',
          'category',
          'status',
          'driverTime',
          'staffTime',
          'photosDocs',
        ];

  const colMetaMap: Record<
    ManifestColumnKey,
    { header: string; halign?: 'left' | 'center' | 'right'; fontStyle?: 'normal' | 'bold'; weight: number }
  > = {
    rowIndex: { header: '#', halign: 'center', weight: 6 },
    companyName: { header: 'COMPANY NAME', weight: 84 },
    purposeItemDescription: { header: 'PURPOSE/ITEM DESCRIPTION', weight: 110 },
    docNumber: {
      header: formTemplate
        ? 'TYPE OF DOCUMENT\nPLEASE INDICATE IF DR/SI/AR/CR/RR/RS/TRIP-OUT'
        : 'Doc # (DR/SI/...)',
      halign: 'center',
      fontStyle: formTemplate ? 'normal' : 'bold',
      weight: 70,
    },
    orderNumber: {
      header: formTemplate
        ? 'P.O. / S.O. NUMBER\nPLEASE INDICATE IF PO/SO NUMBER'
        : 'P.O. / S.O. #',
      halign: 'center',
      weight: 46,
    },
    receivedReleasedBy: { header: 'RECEIVED /\nRELEASED BY', halign: 'center', weight: 22 },
    signature: { header: 'SIGNATURE', halign: 'center', weight: 20 },
    status: { header: formTemplate ? 'REMARKS' : 'Status', halign: formTemplate ? 'center' : 'left', fontStyle: formTemplate ? 'normal' : 'bold', weight: 22 },
    timeIn: { header: 'TIME-IN', halign: 'center', weight: 14 },
    timeOut: { header: 'TIME-OUT', halign: 'center', weight: 14 },
    kmBatt: { header: 'KM READING', halign: 'center', weight: 17 },
    batteryPercent: { header: 'BATTERY % (EV)', halign: 'center', weight: 16 },
    category: { header: 'CATEGORY', fontStyle: 'bold', weight: 32 },
    deliveryVehicle: { header: 'DEL. VEHICLE', weight: 22 },
    scheduleDate: { header: 'DATE', halign: 'center', weight: 18 },
    driver: { header: 'DRIVER', weight: 21 },
    staff: { header: 'DELIVERY STAFF', weight: 21 },
    driverTime: { header: 'DRIVER IN / OUT', halign: 'center', weight: 19 },
    staffTime: { header: 'STAFF IN / OUT', halign: 'center', weight: 19 },
    photosDocs: { header: 'PHOTOS / DOCS', halign: 'center', weight: 18 },
    address: { header: 'DELIVERY ADDRESS', weight: 28 },
    contactPerson: { header: 'CONTACT PERSON', weight: 24 },
    contactNumber: { header: 'CONTACT NUMBER', weight: 22 },
    notes: { header: 'ROUTE NOTES', weight: 26 },
    adminClearance: { header: 'ADMIN CLEARANCE', weight: 24 },
    collectionClearance: { header: 'COLLECTION CLEARANCE', weight: 24 },
  };

  const tableHeaders = activeColumns.map((key) => colMetaMap[key]?.header || key);

  const getCellValue = (r: DeliveryRoute, index: number, key: ManifestColumnKey): string | number => {
    const companyDisplay =
      r.items && r.items.length > 1
        ? r.items.map((it, i) => `${i + 1}. ${it.companyName || r.companyName}`).join('\n\n')
        : r.companyName;
    const purposeDisplay =
      r.items && r.items.length > 1
        ? r.items
            .map(
              (it, i) =>
                `${i + 1}. ${
                  it.purposeDescriptions && it.purposeDescriptions.length > 1
                    ? it.purposeDescriptions.join(' / ')
                    : it.purposeItemDescription
                }`
            )
            .join('\n\n')
        : r.items?.[0]?.purposeDescriptions && r.items[0].purposeDescriptions.length > 1
        ? r.items[0].purposeDescriptions.map((d, i) => `${i + 1}. ${d}`).join('\n')
        : r.purposeItemDescription;
    const docDisplay = getRouteDocDisplay(r);
    const orderDisplay =
      r.items && r.items.length > 1
        ? r.items
            .map((it, i) => {
              const setOrders =
                it.orders && it.orders.length > 0
                  ? it.orders
                  : [{ orderType: it.orderType, orderNumber: it.orderNumber }];
              return `${i + 1}. ${setOrders.map((o) => `${o.orderType}# ${o.orderNumber}`).join(', ')}`;
            })
            .join('\n\n')
        : r.items?.[0]?.orders && r.items[0].orders.length > 1
        ? r.items[0].orders.map((o, i) => `${i + 1}. ${o.orderType}# ${o.orderNumber}`).join('\n')
        : r.items?.[0]?.orders && r.items[0].orders.length === 1
        ? `${r.items[0].orders[0].orderType}# ${r.items[0].orders[0].orderNumber}`
        : `${r.orderType}# ${r.orderNumber}`;
    const driverTime =
      r.driverTimeIn || r.driverTimeOut
        ? `${r.driverTimeIn || '—'} / ${r.driverTimeOut || '—'}`
        : '—';
    const staffTime =
      r.staffTimeIn || r.staffTimeOut ? `${r.staffTimeIn || '—'} / ${r.staffTimeOut || '—'}` : '—';
    const photosCount = r.deliveryPictures ? r.deliveryPictures.length : 0;
    const docsCount = r.uploadedDocuments ? r.uploadedDocuments.length : 0;
    const kmStr = getRouteKmReading(r);
    const battStr = getRouteBatteryPercent(r);
    const readingLabel = [kmStr, battStr ? `Batt: ${battStr}` : ''].filter(Boolean).join(' / ') || '—';
    const kmPhotos = `${readingLabel}\n[${photosCount} Photos, ${docsCount} Docs]`;
    const remarksDisplay =
      r.remarks === 'Delayed' && r.delayedReason ? `Delayed\nReason: ${r.delayedReason}` : r.remarks;

    switch (key) {
      case 'rowIndex':
        return index + 1;
      case 'status':
        if (formTemplate && !formTemplate.includeTimeAndRemarks) return '';
        return remarksDisplay;
      case 'signature':
        return '';
      case 'timeIn':
        if (formTemplate && !formTemplate.includeTimeAndRemarks) return '';
        return r.driverTimeIn || r.staffTimeIn || r.timeIn || '';
      case 'timeOut':
        if (formTemplate && !formTemplate.includeTimeAndRemarks) return '';
        return r.driverTimeOut || r.staffTimeOut || r.timeOut || '';
      case 'category':
        return inferRouteCategory(r);
      case 'deliveryVehicle':
        return r.deliveryVehicle || '';
      case 'scheduleDate':
        return r.scheduleDate || '';
      case 'driver':
        return r.assignedDriverName || 'N/A';
      case 'staff':
        return r.assignedStaffName || 'N/A';
      case 'companyName':
        return companyDisplay;
      case 'purposeItemDescription':
        return purposeDisplay;
      case 'docNumber':
        return docDisplay;
      case 'orderNumber':
        return orderDisplay;
      case 'driverTime':
        return driverTime;
      case 'staffTime':
        return staffTime;
      case 'photosDocs':
        return kmPhotos;
      case 'receivedReleasedBy':
        return r.receivedReleasedBy || '';
      case 'address':
        return r.address || '';
      case 'contactPerson':
        return [
          r.contactPerson1 ? `1. ${r.contactPerson1}` : '',
          r.contactPerson2 ? `2. ${r.contactPerson2}` : '',
        ]
          .filter(Boolean)
          .join('\n');
      case 'contactNumber':
        return [
          r.contactNumber1 ? `1. ${r.contactNumber1}` : '',
          r.contactNumber2 ? `2. ${r.contactNumber2}` : '',
        ]
          .filter(Boolean)
          .join('\n');
      case 'kmBatt':
        return getRouteKmReading(r) || '';
      case 'batteryPercent':
        return getRouteBatteryPercent(r) || '';
      case 'notes':
        return r.notes || '';
      case 'adminClearance':
        return r.endorsedDocsTo || r.endorsedDocsDepartment
          ? `${r.endorsedDocsTo || '—'}${r.endorsedDocsDepartment ? `\n(${r.endorsedDocsDepartment})` : ''}${r.endorsedDocsDate ? `\n${r.endorsedDocsDate}` : ''}`
          : 'Pending';
      case 'collectionClearance':
        return r.endorsedCollectionTo || r.endorsedCollectionDepartment || r.endorsedCollectionSymbol
          ? `${r.endorsedCollectionSymbol === 'check' ? '✓ ' : r.endorsedCollectionSymbol === 'x' ? '✗ ' : ''}${r.endorsedCollectionTo || '—'}${r.endorsedCollectionDepartment ? `\n(${r.endorsedCollectionDepartment})` : ''}`
          : 'Pending';
      default:
        return '';
    }
  };

  const tableRows: (string | number)[][] = routes.map((r, index) =>
    activeColumns.map((key) => {
      const val = getCellValue(r, index, key);
      return formTemplate && typeof val === 'string' ? val.toUpperCase() : val;
    })
  );

  // Ensure at least 1 row in body when using the Delivery Schedule Form template so header & grid anchor cleanly
  if (formTemplate && tableRows.length === 0) {
    tableRows.push(activeColumns.map(() => ''));
  }

  // Proportionally distribute usable width across selected columns
  const usableWidth = pageWidth - marginX * 2;
  const totalWeight = activeColumns.reduce(
    (sum, key) => sum + (MANIFEST_COLUMN_WEIGHTS[key] || colMetaMap[key]?.weight || 20),
    0
  );
  const rawWidths = activeColumns.map((key) => {
    const weight = MANIFEST_COLUMN_WEIGHTS[key] || colMetaMap[key]?.weight || 20;
    return Math.max(8, (weight / totalWeight) * usableWidth);
  });
  const widthSum = rawWidths.reduce((a, b) => a + b, 0);
  const normalizedWidths = rawWidths.map((w) => (w / widthSum) * usableWidth);

  const dynamicColumnStyles: Record<number, any> = {};
  activeColumns.forEach((key, colIdx) => {
    const meta = colMetaMap[key];
    dynamicColumnStyles[colIdx] = {
      cellWidth: normalizedWidths[colIdx],
      ...(meta.halign ? { halign: meta.halign } : {}),
      ...(meta.fontStyle ? { fontStyle: meta.fontStyle } : {}),
    };
  });

  // Compute full-page target row height so rowsPerPage fills the entire Legal/A4 landscape page
  const rowsPerPage = formTemplate ? Math.max(8, Math.min(40, formTemplate.minRows ?? 16)) : 16;
  const headMinHeight = 11.5;
  const usableBodyHeight = Math.max(80, pageHeight - currentY - marginBottom - headMinHeight);
  const targetRowHeight = formTemplate
    ? Math.max(5.5, Math.floor(((usableBodyHeight - 1.5) / rowsPerPage) * 10) / 10)
    : 8;

  const statusColIndex = activeColumns.indexOf('status');
  let resolvedColWidths: number[] = [...normalizedWidths];

  autoTable(doc, {
    startY: currentY,
    head: [tableHeaders],
    body: tableRows,
    theme: 'grid',
    styles: formTemplate
      ? {
          fontSize: 5.7,
          cellPadding: { top: 1.9, right: 1.7, bottom: 1.9, left: 1.7 },
          minCellHeight: targetRowHeight,
          font: 'helvetica',
          textColor: [0, 0, 0],
          lineColor: [30, 30, 30],
          lineWidth: 0.25,
          valign: 'middle',
        }
      : {
          fontSize: 6.4,
          cellPadding: 2,
          font: 'helvetica',
          textColor: [30, 41, 59],
          lineColor: [226, 232, 240],
          lineWidth: 0.1,
          valign: 'middle',
        },
    headStyles: formTemplate
      ? {
          fillColor: [255, 255, 255],
          textColor: [0, 0, 0],
          fontStyle: 'bold',
          fontSize: 5.9,
          halign: 'center',
          valign: 'middle',
          lineColor: [0, 0, 0],
          lineWidth: 0.35,
          minCellHeight: headMinHeight,
        }
      : {
          fillColor: [30, 41, 59], // slate-800
          textColor: [255, 255, 255],
          fontStyle: 'bold',
          fontSize: 6.8,
          halign: 'center',
        },
    columnStyles: dynamicColumnStyles,
    alternateRowStyles: formTemplate
      ? { fillColor: [255, 255, 255] }
      : { fillColor: [248, 250, 252] },
    didParseCell: (data) => {
      if (!formTemplate && data.section === 'body' && statusColIndex !== -1 && data.column.index === statusColIndex) {
        const val = String(data.cell.raw);
        if (val.startsWith('Done Del. c/o 3rd Party')) {
          data.cell.styles.textColor = [180, 83, 9];
        } else if (val.startsWith('Delivered') || val.startsWith('Done Countering') || val.startsWith('Done Collection') || val.startsWith('Done Pull-out/Pick-up')) {
          data.cell.styles.textColor = [16, 122, 70];
        } else if (val.startsWith('Delayed')) {
          data.cell.styles.textColor = [225, 29, 72];
        } else if (val.startsWith('Done Pick-up c/o Sales')) {
          data.cell.styles.textColor = [2, 132, 199];
        } else if (val.startsWith('Done Pick-up c/o Client')) {
          data.cell.styles.textColor = [124, 58, 237];
        }
      }
    },
    didDrawPage: (data) => {
      if (formTemplate) {
        drawNorthgateHeader();
        if (data.table?.columns?.length === activeColumns.length) {
          resolvedColWidths = data.table.columns.map((c: any) => Number(c.width) || 10);
        }
      }
    },
    margin: {
      top: formTemplate ? currentY : 14,
      left: marginX,
      right: marginX,
      bottom: marginBottom,
    },
  });

  // Extend the last page's table with blank ruled write-in cells all the way to the bottom margin
  if (formTemplate) {
    const finalY = (doc as any).lastAutoTable?.finalY ?? currentY + headMinHeight;
    const remainingHeight = pageHeight - marginBottom - finalY;
    const extraBlankRows = Math.floor(remainingHeight / targetRowHeight);
    if (extraBlankRows > 0) {
      doc.setDrawColor(30, 30, 30);
      doc.setLineWidth(0.25);
      for (let rIdx = 0; rIdx < extraBlankRows; rIdx++) {
        const rowY = finalY + rIdx * targetRowHeight;
        let cellX = marginX;
        for (let cIdx = 0; cIdx < resolvedColWidths.length; cIdx++) {
          const w = resolvedColWidths[cIdx];
          doc.rect(cellX, rowY, w, targetRowHeight);
          cellX += w;
        }
      }
    }
  }

  if (!formTemplate) {
    // Footer / Signatures block on the last page for standard executive report
    const finalY = (doc as any).lastAutoTable ? (doc as any).lastAutoTable.finalY + 8 : 170;
    const pageHeight = doc.internal.pageSize.getHeight();

    if (finalY + 28 > pageHeight) {
      doc.addPage();
    }

    const signY = Math.min(finalY, pageHeight - 32);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.4);

    const colW = (pageWidth - 28) / 4;

    const signSections = [
      { title: 'PREPARED & VERIFIED BY (Admin):', name: 'Operations Admin / Dispatcher', email: userEmail },
      { title: 'DRIVER CONFORME:', name: filters.driverName || 'Authorized Driver', email: 'Signature over Printed Name' },
      { title: 'DELIVERY STAFF CONFORME:', name: filters.staffName || 'Authorized Staff', email: 'Signature over Printed Name' },
      { title: 'SECURITY GATE EXIT CLEARANCE:', name: 'Security Guard On Duty', email: 'Time & Inspection Verified' },
    ];

    signSections.forEach((sec, idx) => {
      const x = 14 + idx * colW;
      doc.setFontSize(7);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text(sec.title, x + 2, signY);

      doc.line(x + 2, signY + 15, x + colW - 4, signY + 15);

      doc.setFontSize(7.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(30, 41, 59);
      doc.text(sec.name, x + 2, signY + 19);

      doc.setFontSize(6.5);
      doc.setTextColor(148, 163, 184);
      doc.text(sec.email, x + 2, signY + 23);
    });
  }

  // Save the PDF
  const filename = formTemplate
    ? `Northgate_Delivery_Schedule_Form_${new Date().toISOString().slice(0, 10)}.pdf`
    : `NTI_Logistics_Route_Manifest_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
};

/**
 * Generate official PDF for Operations Executive Dashboard Report
 */
export const exportDashboardPDF = (
  metrics: DashboardMetrics,
  routes: DeliveryRoute[],
  periodLabel: string = 'Current Operations Period',
  userEmail: string = 'ntilogisticsops@gmail.com'
) => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();

  // Top header banner
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageWidth, 32, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('NTI LOGISTICS OPERATIONS', 14, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(56, 189, 248);
  doc.text('EXECUTIVE DISPATCH & OPERATIONS DASHBOARD REPORT', 14, 21);

  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  const dateStr = new Date().toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  doc.text(`Generated: ${dateStr}`, pageWidth - 14, 13, { align: 'right' });
  doc.text(`Scope: ${periodLabel}`, pageWidth - 14, 19, { align: 'right' });
  doc.text(`Exported by: ${userEmail}`, pageWidth - 14, 25, { align: 'right' });

  // 5 Core KPI Metric Cards
  let y = 38;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('OPERATIONS SUMMARY METRICS', 14, y);

  y += 5;
  const cardW = (pageWidth - 28 - 12) / 5;
  const cards = [
    { title: 'Delivered', count: metrics.totalDelivered, color: [16, 185, 129], bg: [236, 253, 245], border: [167, 243, 208] },
    { title: 'Delayed', count: metrics.delayed, color: [244, 63, 94], bg: [255, 241, 242], border: [254, 205, 211] },
    { title: 'Del. 3rd Party', count: metrics.delivered3rdParty, color: [217, 119, 6], bg: [254, 243, 199], border: [253, 230, 138] },
    { title: 'PU c/o Sales', count: metrics.pickupSales, color: [2, 132, 199], bg: [240, 249, 255], border: [186, 230, 253] },
    { title: 'PU c/o Client', count: metrics.pickupClient, color: [147, 51, 234], bg: [250, 245, 255], border: [233, 213, 255] },
  ];

  cards.forEach((card, i) => {
    const cx = 14 + i * (cardW + 3);
    doc.setFillColor(card.bg[0], card.bg[1], card.bg[2]);
    doc.setDrawColor(card.border[0], card.border[1], card.border[2]);
    doc.setLineWidth(0.3);
    doc.roundedRect(cx, y, cardW, 22, 2, 2, 'FD');

    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(card.color[0], card.color[1], card.color[2]);
    doc.text(card.title, cx + cardW / 2, y + 6, { align: 'center' });

    doc.setFontSize(15);
    doc.setTextColor(15, 23, 42);
    doc.text(String(card.count), cx + cardW / 2, y + 16, { align: 'center' });
  });

  y += 28;

  // Key KPI Overview Bar
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, y, pageWidth - 28, 12, 2, 2, 'FD');

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(51, 65, 85);
  doc.text(`TOTAL LOGISTICS ROUTES: ${metrics.totalRoutes}`, 18, y + 7.5);
  doc.text(
    `COMPLETION RATE: ${metrics.completionRate}%`,
    pageWidth / 2 - 20,
    y + 7.5
  );
  doc.text(
    `PENDING SCHEDULED: ${metrics.scheduled}`,
    pageWidth - 20,
    y + 7.5,
    { align: 'right' }
  );

  y += 18;

  // Summary by Document Type
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('DISPATCH BY DOCUMENT TYPE (DR / SI / CR / RR / RC / LAF / AR / POR / SAR / NO DOCS)', 14, y);

  const docTypes = ['DR', 'SI', 'CR', 'RR', 'RC', 'LAF', 'AR', 'POR', 'SAR', 'NO DOCS'] as const;
  const docTypeData = docTypes.map((code) => {
    const total = routes.filter((r) => r.docType === code).length;
    const delivered = routes.filter((r) => r.docType === code && r.remarks === 'Delivered').length;
    const delayed = routes.filter((r) => r.docType === code && r.remarks === 'Delayed').length;
    const others = total - delivered - delayed;
    return [
      code,
      DOC_TYPE_LABELS[code]?.name || code,
      total,
      delivered,
      delayed,
      others,
      total > 0 ? `${Math.round((delivered / total) * 100)}%` : '—',
    ];
  });

  autoTable(doc, {
    startY: y + 3,
    head: [['Code', 'Document Type Description', 'Total Volume', 'Delivered', 'Delayed', 'Other Remarks', 'Success %']],
    body: docTypeData,
    theme: 'striped',
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [51, 65, 85], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold', halign: 'center' },
      2: { halign: 'center', fontStyle: 'bold' },
      3: { halign: 'center', textColor: [16, 122, 70] },
      4: { halign: 'center', textColor: [225, 29, 72] },
      5: { halign: 'center' },
      6: { halign: 'center', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  const nextY = (doc as any).lastAutoTable ? (doc as any).lastAutoTable.finalY + 8 : y + 60;

  // Driver Performance Breakdown
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('DRIVER DISPATCH PERFORMANCE BREAKDOWN', 14, nextY);

  // Group by driver
  const driverMap = new Map<string, { total: number; delivered: number; delayed: number; thirdParty: number; salesPU: number; clientPU: number }>();
  routes.forEach((r) => {
    const name = r.assignedDriverName || 'Unassigned';
    const curr = driverMap.get(name) || { total: 0, delivered: 0, delayed: 0, thirdParty: 0, salesPU: 0, clientPU: 0 };
    curr.total++;
    if (r.remarks === 'Delivered' || r.remarks === 'Done Countering' || r.remarks === 'Done Collection' || r.remarks === 'Done Pull-out/Pick-up') curr.delivered++;
    if (r.remarks === 'Delayed') curr.delayed++;
    if (r.remarks === 'Done Del. c/o 3rd Party') curr.thirdParty++;
    if (r.remarks === 'Done Pick-up c/o Sales/NTI Employee') curr.salesPU++;
    if (r.remarks === 'Done Pick-up c/o Client') curr.clientPU++;
    driverMap.set(name, curr);
  });

  const driverRows = Array.from(driverMap.entries()).map(([name, data]) => [
    name,
    data.total,
    data.delivered,
    data.delayed,
    data.thirdParty,
    data.salesPU,
    data.clientPU,
    data.total > 0 ? `${Math.round((data.delivered / data.total) * 100)}%` : '0%',
  ]);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Driver Name', 'Total Routes', 'Delivered', 'Delayed', '3rd Party', 'Sales PU', 'Client PU', 'Fulfillment %']],
    body: driverRows,
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2 },
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'center', fontStyle: 'bold' },
      2: { halign: 'center', textColor: [16, 122, 70] },
      3: { halign: 'center', textColor: [225, 29, 72] },
      4: { halign: 'center' },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  const filename = `NTI_Logistics_Dashboard_Summary_${new Date().toISOString().slice(0, 10)}.pdf`;
  doc.save(filename);
};
