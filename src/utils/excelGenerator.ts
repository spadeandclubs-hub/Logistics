import * as XLSX from 'xlsx';
import {
  ADMIN_EMAIL,
  DeliveryRoute,
  TeamMember,
  inferRouteCategory,
  getRouteKmReading,
  getRouteBatteryPercent,
} from '../types/logistics';
import {
  DEFAULT_MANIFEST_COLUMNS,
  MANIFEST_COLUMN_WEIGHTS,
  ManifestColumnDefinition,
  ManifestColumnKey,
  RouteFilterSummary,
} from './pdfGenerator';

const STORAGE_KEY = 'nti_print_manifest_columns_v2';

interface StoredColumnItem {
  key: ManifestColumnKey;
  enabled: boolean;
}

const formatLongDate = (dateInput?: string): string => {
  const parsed = dateInput ? new Date(`${dateInput}T00:00:00`) : new Date();
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  }
  return parsed.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
};

const getActiveManifestColumns = (isAdmin: boolean): ManifestColumnDefinition[] => {
  const allowedDefs = DEFAULT_MANIFEST_COLUMNS.filter((col) => isAdmin || !col.adminOnly);
  const defMap = new Map<ManifestColumnKey, ManifestColumnDefinition>();
  allowedDefs.forEach((d) => defMap.set(d.key, d));

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredColumnItem[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const seen = new Set<ManifestColumnKey>();
        const active: ManifestColumnDefinition[] = [];
        parsed.forEach((item) => {
          if (item && defMap.has(item.key) && !seen.has(item.key)) {
            seen.add(item.key);
            if (item.enabled) {
              const def = defMap.get(item.key);
              if (def) active.push(def);
            }
          }
        });
        allowedDefs.forEach((def) => {
          if (!seen.has(def.key) && def.defaultEnabled) {
            active.push(def);
          }
        });
        if (active.length > 0) return active;
      }
    }
  } catch {
    // Fallback to default columns if localStorage is unavailable
  }

  return allowedDefs.filter((c) => c.defaultEnabled);
};

const formatPrintDoc = (docType: string, docNumber?: string): string => {
  if (docType === 'NO DOCS') {
    return docNumber && docNumber !== 'N/A' && docNumber !== '—'
      ? `NO DOCS (${docNumber})`
      : 'NO DOCS';
  }
  return `${docType}# ${docNumber || '—'}`;
};

const getManifestCellValue = (
  r: DeliveryRoute,
  rowIndex: number,
  key: ManifestColumnKey,
  includeTimeAndRemarks = false
): string | number => {
  switch (key) {
    case 'rowIndex':
      return rowIndex + 1;
    case 'companyName':
      if (r.items && r.items.length > 1) {
        return r.items.map((it, i) => `${i + 1}. ${it.companyName || r.companyName}`).join('\n\n').toUpperCase();
      }
      return (r.companyName || '').toUpperCase();
    case 'purposeItemDescription':
      if (r.items && r.items.length > 1) {
        return r.items
          .map(
            (it, i) =>
              `${i + 1}. ${
                it.purposeDescriptions && it.purposeDescriptions.length > 1
                  ? it.purposeDescriptions.join(' / ')
                  : it.purposeItemDescription
              }`
          )
          .join('\n\n')
          .toUpperCase();
      }
      if (r.items?.[0]?.purposeDescriptions && r.items[0].purposeDescriptions.length > 1) {
        return r.items[0].purposeDescriptions.map((d, i) => `${i + 1}. ${d}`).join('\n').toUpperCase();
      }
      return (r.purposeItemDescription || '').toUpperCase();
    case 'docNumber': {
      if (r.items && r.items.length > 1) {
        return r.items
          .map((it, i) => {
            const setDocs =
              it.documents && it.documents.length > 0
                ? it.documents
                : [{ docType: it.docType, docNumber: it.docNumber }];
            return `${i + 1}. ${setDocs.map((d) => formatPrintDoc(d.docType, d.docNumber)).join(', ')}`;
          })
          .join('\n\n')
          .toUpperCase();
      }
      const singleSetDocs =
        r.items?.[0]?.documents && r.items[0].documents.length > 0
          ? r.items[0].documents
          : r.documents && r.documents.length > 0
          ? r.documents
          : [{ docType: r.docType, docNumber: r.docNumber }];
      if (singleSetDocs.length > 1) {
        return singleSetDocs.map((d, i) => `${i + 1}. ${formatPrintDoc(d.docType, d.docNumber)}`).join('\n').toUpperCase();
      }
      return formatPrintDoc(singleSetDocs[0].docType, singleSetDocs[0].docNumber).toUpperCase();
    }
    case 'orderNumber': {
      if (r.items && r.items.length > 1) {
        return r.items
          .map((it, i) => {
            const setOrders =
              it.orders && it.orders.length > 0
                ? it.orders
                : [{ orderType: it.orderType, orderNumber: it.orderNumber }];
            return `${i + 1}. ${setOrders.map((o) => `${o.orderType}# ${o.orderNumber}`).join(', ')}`;
          })
          .join('\n\n')
          .toUpperCase();
      }
      const singleOrders =
        r.items?.[0]?.orders && r.items[0].orders.length > 0
          ? r.items[0].orders
          : [{ orderType: r.orderType, orderNumber: r.orderNumber }];
      if (singleOrders.length > 1) {
        return singleOrders.map((o, i) => `${i + 1}. ${o.orderType}# ${o.orderNumber}`).join('\n').toUpperCase();
      }
      return `${singleOrders[0].orderType}# ${singleOrders[0].orderNumber}`.toUpperCase();
    }
    case 'receivedReleasedBy':
      return (r.receivedReleasedBy || '').toUpperCase();
    case 'signature':
      return '';
    case 'status':
      if (!includeTimeAndRemarks) return '';
      return r.remarks === 'Delayed' && r.delayedReason
        ? `${r.remarks}\nREASON: ${r.delayedReason}`.toUpperCase()
        : (r.remarks || '').toUpperCase();
    case 'timeIn':
      if (!includeTimeAndRemarks) return '';
      return (r.driverTimeIn || r.staffTimeIn || r.timeIn || '').toUpperCase();
    case 'timeOut':
      if (!includeTimeAndRemarks) return '';
      return (r.driverTimeOut || r.staffTimeOut || r.timeOut || '').toUpperCase();
    case 'kmBatt':
      return getRouteKmReading(r).toUpperCase();
    case 'batteryPercent':
      return getRouteBatteryPercent(r).toUpperCase();
    case 'category':
      return inferRouteCategory(r).toUpperCase();
    case 'deliveryVehicle':
      return (r.deliveryVehicle || '').toUpperCase();
    case 'scheduleDate':
      return r.scheduleDate || '';
    case 'driver':
      return (r.assignedDriverName || 'N/A').toUpperCase();
    case 'staff':
      return (r.assignedStaffName || 'N/A').toUpperCase();
    case 'driverTime':
      return `${r.driverTimeIn || '—'} / ${r.driverTimeOut || '—'}`.toUpperCase();
    case 'staffTime':
      return `${r.staffTimeIn || '—'} / ${r.staffTimeOut || '—'}`.toUpperCase();
    case 'photosDocs':
      return `${r.deliveryPictures?.length || 0}P / ${r.uploadedDocuments?.length || 0}D`;
    case 'address':
      return (r.address || '').toUpperCase();
    case 'contactPerson':
      return [
        r.contactPerson1 ? `1. ${r.contactPerson1}` : '',
        r.contactPerson2 ? `2. ${r.contactPerson2}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .toUpperCase();
    case 'contactNumber':
      return [
        r.contactNumber1 ? `1. ${r.contactNumber1}` : '',
        r.contactNumber2 ? `2. ${r.contactNumber2}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .toUpperCase();
    case 'notes':
      return (r.notes || '').toUpperCase();
    case 'adminClearance':
      return r.endorsedDocsTo || r.endorsedDocsDepartment
        ? `${r.endorsedDocsTo || 'ENDORSED'}${r.endorsedDocsDepartment ? `\n${r.endorsedDocsDepartment}` : ''}${r.endorsedDocsDate ? `\n${r.endorsedDocsDate}` : ''}`.toUpperCase()
        : 'PENDING';
    case 'collectionClearance':
      return r.endorsedCollectionTo || r.endorsedCollectionDepartment || r.endorsedCollectionSymbol
        ? `${r.endorsedCollectionSymbol === 'check' ? '✓ ' : r.endorsedCollectionSymbol === 'x' ? '✗ ' : ''}${r.endorsedCollectionTo || 'ENDORSED'}${r.endorsedCollectionDepartment ? `\n${r.endorsedCollectionDepartment}` : ''}${r.endorsedCollectionDate ? `\n${r.endorsedCollectionDate}` : ''}`.toUpperCase()
        : 'PENDING';
    default:
      return '';
  }
};

export const exportRouteManifestExcel = (
  routes: DeliveryRoute[],
  filterSummary: RouteFilterSummary = {},
  currentUserEmail: string = 'ntilogisticsops@gmail.com',
  teamMembers: TeamMember[] = [],
  includeTimeAndRemarks: boolean = false
): void => {
  const emailLower = (currentUserEmail || '').trim().toLowerCase();
  const isAdmin =
    emailLower === ADMIN_EMAIL.toLowerCase() || emailLower === 'spadeandclubs@gmail.com';

  const activeColumns = getActiveManifestColumns(isAdmin);
  const colCount = activeColumns.length;

  // Auto-populate header metadata matching PrintManifestModal
  const firstRoute = routes[0];
  const resolvedDriver =
    filterSummary.driverName || firstRoute?.assignedDriverName || '';
  const resolvedStaff =
    filterSummary.staffName || firstRoute?.assignedStaffName || '';

  const driverMember = teamMembers.find(
    (m) =>
      m.id === firstRoute?.assignedDriverId ||
      m.fullName.toLowerCase() === resolvedDriver.toLowerCase()
  );
  const staffMember = teamMembers.find(
    (m) =>
      m.id === firstRoute?.assignedStaffId ||
      m.fullName.toLowerCase() === resolvedStaff.toLowerCase()
  );

  const rawDate =
    firstRoute?.scheduleDate &&
    routes.every((r) => r.scheduleDate === firstRoute.scheduleDate)
      ? firstRoute.scheduleDate
      : undefined;

  const routeVehicle =
    routes.find((r) => r.deliveryVehicle && r.deliveryVehicle.trim())?.deliveryVehicle?.trim() || '';

  const dateText = formatLongDate(rawDate).toUpperCase();
  const driverName = resolvedDriver === 'N/A' ? '' : resolvedDriver.toUpperCase();
  const staffName = resolvedStaff === 'N/A' ? '' : resolvedStaff.toUpperCase();
  const contactNumber = (
    driverMember?.contactNumber ||
    staffMember?.contactNumber ||
    ''
  ).toUpperCase();
  const deliveryVan = (routeVehicle || driverMember?.vehicleAssigned || '').toUpperCase();

  const sheetRows: (string | number)[][] = [];
  const merges: XLSX.Range[] = [];

  if (colCount >= 8) {
    // 3-zone header matching Print Manifest form layout across active columns
    const emptyRow = () => Array<string | number>(colCount).fill('');
    const r0 = emptyRow();
    const r1 = emptyRow();
    const r2 = emptyRow();
    const r3 = emptyRow();

    r0[0] = 'NORTHGATE\nTECHNOLOGIES, INC.';
    r0[2] = 'DELIVERY SCHEDULE FORM';

    const metaStart = colCount - 6;
    r0[metaStart] = 'DATE:';
    r0[metaStart + 1] = dateText;

    r1[metaStart] = 'DRIVER';
    r1[metaStart + 1] = driverName;
    r1[metaStart + 2] = 'DELIVERY VAN';
    r1[metaStart + 4] = deliveryVan;

    r2[metaStart] = 'DELIVERY STAFF';
    r2[metaStart + 1] = staffName;
    r2[metaStart + 2] = 'TIME OF DISPATCH / KM READING';
    r2[metaStart + 4] = '';

    r3[metaStart] = 'CONTACT NUMBER';
    r3[metaStart + 1] = contactNumber;
    r3[metaStart + 2] = 'TIME OF ARRIVAL / KM READING';
    r3[metaStart + 4] = '';

    sheetRows.push(r0, r1, r2, r3, emptyRow());

    // Merge left logo box (cols 0..1, rows 0..3) and center title (cols 2..metaStart-1, rows 0..3)
    merges.push(
      { s: { r: 0, c: 0 }, e: { r: 3, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 3, c: Math.max(2, metaStart - 1) } },
      { s: { r: 0, c: metaStart + 1 }, e: { r: 0, c: colCount - 1 } },
      { s: { r: 1, c: metaStart + 2 }, e: { r: 1, c: metaStart + 3 } },
      { s: { r: 1, c: metaStart + 4 }, e: { r: 1, c: colCount - 1 } },
      { s: { r: 2, c: metaStart + 2 }, e: { r: 2, c: metaStart + 3 } },
      { s: { r: 2, c: metaStart + 4 }, e: { r: 2, c: colCount - 1 } },
      { s: { r: 3, c: metaStart + 2 }, e: { r: 3, c: metaStart + 3 } },
      { s: { r: 3, c: metaStart + 4 }, e: { r: 3, c: colCount - 1 } }
    );
  } else {
    // Compact stacked header when user selects fewer columns
    sheetRows.push(
      ['NORTHGATE TECHNOLOGIES, INC. — DELIVERY SCHEDULE FORM'],
      ['DATE:', dateText],
      ['DRIVER:', driverName, 'DELIVERY VAN:', deliveryVan],
      ['DELIVERY STAFF:', staffName, 'CONTACT NUMBER:', contactNumber],
      ['TIME OF DISPATCH / KM READING:', '', 'TIME OF ARRIVAL / KM READING:', ''],
      []
    );
    if (colCount > 1) {
      merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } });
    }
  }

  // Table header row matching Print Manifest headers + subtitles
  const tableHeaderRow = activeColumns.map((col) =>
    col.subtitle ? `${col.label}\n${col.subtitle}` : col.label
  );
  sheetRows.push(tableHeaderRow);

  // Route rows + blank write-in rows (minimum 16 rows matching Print Manifest)
  const minRows = 16;
  const dataStartIndex = sheetRows.length;
  routes.forEach((r, idx) => {
    sheetRows.push(
      activeColumns.map((col) =>
        getManifestCellValue(r, idx, col.key, includeTimeAndRemarks)
      )
    );
  });

  const blankRowsCount = Math.max(0, minRows - routes.length);
  for (let b = 0; b < blankRowsCount; b++) {
    sheetRows.push(Array<string | number>(colCount).fill(''));
  }

  const ws = XLSX.utils.aoa_to_sheet(sheetRows);
  if (merges.length > 0) {
    ws['!merges'] = merges;
  }

  // Column widths proportional to Print Manifest weights (including expanded Company Name & Purpose/Item widths)
  ws['!cols'] = activeColumns.map((col) => {
    const weight = MANIFEST_COLUMN_WEIGHTS[col.key] || 22;
    const wch = Math.max(8, Math.round(weight * 0.44));
    return { wch };
  });

  // Row heights so multi-set (\n\n) cells and header boxes display cleanly without clipping
  const rowHeights: XLSX.RowInfo[] = [];
  for (let rIdx = 0; rIdx < sheetRows.length; rIdx++) {
    if (rIdx < dataStartIndex - 2) {
      rowHeights.push({ hpt: 18 });
    } else if (rIdx === dataStartIndex - 2) {
      rowHeights.push({ hpt: 6 });
    } else if (rIdx === dataStartIndex - 1) {
      rowHeights.push({ hpt: 32 });
    } else {
      const row = sheetRows[rIdx] || [];
      const maxLines = row.reduce<number>((max, cell) => {
        const lines = String(cell ?? '').split(/\r?\n/).length;
        return Math.max(max, lines);
      }, 1);
      rowHeights.push({ hpt: Math.max(24, maxLines * 13 + 6) });
    }
  }
  ws['!rows'] = rowHeights;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Delivery Schedule Form');

  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `NTI_Delivery_Schedule_Form_${dateStamp}.xlsx`);
};
