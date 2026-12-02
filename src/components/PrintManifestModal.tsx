import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
  Printer,
  X,
  GripVertical,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  CheckSquare,
  Square,
  Columns3,
  FileDown,
} from 'lucide-react';
import {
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
  ManifestPaperSize,
  RouteFilterSummary,
  exportRouteManifestPDF,
} from '../utils/pdfGenerator';

interface StoredColumnItem {
  key: ManifestColumnKey;
  enabled: boolean;
}

interface PrintManifestModalProps {
  isOpen: boolean;
  onClose: () => void;
  routes: DeliveryRoute[];
  teamMembers: TeamMember[];
  currentUserEmail: string;
  isAdmin: boolean;
  filterSummary: RouteFilterSummary;
}

const STORAGE_KEY = 'nti_print_manifest_columns_v2';

const getInitialColumns = (_isAdmin: boolean): StoredColumnItem[] => {
  const allowedDefs = DEFAULT_MANIFEST_COLUMNS;
  const defaultList: StoredColumnItem[] = allowedDefs.map((c) => ({
    key: c.key,
    enabled: c.defaultEnabled,
  }));

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultList;
    const parsed = JSON.parse(raw) as StoredColumnItem[];
    if (!Array.isArray(parsed) || parsed.length === 0) return defaultList;

    const validKeys = new Set(allowedDefs.map((d) => d.key));
    const seen = new Set<ManifestColumnKey>();
    const merged: StoredColumnItem[] = [];

    parsed.forEach((item) => {
      if (item && validKeys.has(item.key) && !seen.has(item.key)) {
        seen.add(item.key);
        merged.push({ key: item.key, enabled: Boolean(item.enabled) });
      }
    });

    allowedDefs.forEach((def) => {
      if (!seen.has(def.key)) {
        merged.push({ key: def.key, enabled: def.defaultEnabled });
      }
    });

    return merged;
  } catch {
    return defaultList;
  }
};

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

export const PrintManifestModal: React.FC<PrintManifestModalProps> = ({
  isOpen,
  onClose,
  routes,
  teamMembers,
  currentUserEmail,
  isAdmin,
  filterSummary,
}) => {
  const [columnsConfig, setColumnsConfig] = useState<StoredColumnItem[]>(() =>
    getInitialColumns(isAdmin)
  );
  const [showColumnConfigurator, setShowColumnConfigurator] = useState(true);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [minRows, setMinRows] = useState<number>(16);
  const [paperSize, setPaperSize] = useState<ManifestPaperSize>('legal');
  const [includeTimeAndRemarks, setIncludeTimeAndRemarks] = useState<boolean>(false);

  // Editable Form Header Metadata (auto-populated from filter / routes / teamMembers)
  const [dateText, setDateText] = useState<string>('');
  const [driverName, setDriverName] = useState<string>('');
  const [staffName, setStaffName] = useState<string>('');
  const [contactNumber, setContactNumber] = useState<string>('');
  const [deliveryVan, setDeliveryVan] = useState<string>('');
  const [dispatchReading, setDispatchReading] = useState<string>('');
  const [arrivalReading, setArrivalReading] = useState<string>('');

  // Toggle printing class on document.body so window.print() prints only the clean sheet
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('printing-manifest');
    } else {
      document.body.classList.remove('printing-manifest');
    }
    return () => {
      document.body.classList.remove('printing-manifest');
    };
  }, [isOpen]);

  // Keep @page paper size synced with selected paperSize (Legal default)
  useEffect(() => {
    if (!isOpen) return;
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-print-paper-size', paperSize);
    const pageSizeRule =
      paperSize === 'folio' ? '13in 8.5in' : `${paperSize} landscape`;
    const pageMarginRule = paperSize === 'folio' ? '0.5in' : '6mm';
    styleEl.textContent = `@media print { @page { size: ${pageSizeRule}; margin: ${pageMarginRule}; } }`;
    document.head.appendChild(styleEl);
    return () => {
      document.head.removeChild(styleEl);
    };
  }, [isOpen, paperSize]);

  // Auto-populate header fields whenever modal opens or filters/routes change
  useEffect(() => {
    if (!isOpen) return;
    const firstRoute = routes[0];
    const resolvedDriver =
      filterSummary.driverName ||
      (routes.length > 0 &&
      routes.every((r) => r.assignedDriverName === firstRoute?.assignedDriverName)
        ? firstRoute?.assignedDriverName || ''
        : firstRoute?.assignedDriverName || '');

    const resolvedStaff =
      filterSummary.staffName ||
      (routes.length > 0 &&
      routes.every((r) => r.assignedStaffName === firstRoute?.assignedStaffName)
        ? firstRoute?.assignedStaffName || ''
        : firstRoute?.assignedStaffName || '');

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

    setDateText(formatLongDate(rawDate).toUpperCase());
    setDriverName(resolvedDriver === 'N/A' ? '' : resolvedDriver.toUpperCase());
    setStaffName(resolvedStaff === 'N/A' ? '' : resolvedStaff.toUpperCase());
    setContactNumber((driverMember?.contactNumber || staffMember?.contactNumber || '').toUpperCase());
    setDeliveryVan((routeVehicle || driverMember?.vehicleAssigned || '').toUpperCase());
    setDispatchReading('');
    setArrivalReading('');
  }, [isOpen, routes, teamMembers, filterSummary.driverName, filterSummary.staffName]);

  // Sync admin-only columns if user role changes
  useEffect(() => {
    setColumnsConfig((prev) => {
      const allowedDefs = DEFAULT_MANIFEST_COLUMNS;
      const validKeys = new Set(allowedDefs.map((d) => d.key));
      const seen = new Set<ManifestColumnKey>();
      const next: StoredColumnItem[] = [];

      prev.forEach((item) => {
        if (validKeys.has(item.key) && !seen.has(item.key)) {
          seen.add(item.key);
          next.push(item);
        }
      });

      allowedDefs.forEach((def) => {
        if (!seen.has(def.key)) {
          next.push({ key: def.key, enabled: def.defaultEnabled });
        }
      });

      return next;
    });
  }, [isAdmin]);

  // Persist user's column selection & order
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(columnsConfig));
    } catch {
      // Ignore storage quota errors
    }
  }, [columnsConfig]);

  const columnDefMap = useMemo(() => {
    const map: Record<string, ManifestColumnDefinition> = {};
    DEFAULT_MANIFEST_COLUMNS.forEach((def) => {
      map[def.key] = def;
    });
    return map;
  }, []);

  const activeColumns = useMemo(
    () => columnsConfig.filter((c) => c.enabled),
    [columnsConfig]
  );

  const columnWidthPercents = useMemo(() => {
    const totalWeight = activeColumns.reduce(
      (sum, col) => sum + (MANIFEST_COLUMN_WEIGHTS[col.key] || 20),
      0
    );
    const map: Record<string, string> = {};
    activeColumns.forEach((col) => {
      const weight = MANIFEST_COLUMN_WEIGHTS[col.key] || 20;
      const pct = totalWeight > 0 ? (weight / totalWeight) * 100 : 100 / Math.max(1, activeColumns.length);
      map[col.key] = `${pct.toFixed(2)}%`;
    });
    return map;
  }, [activeColumns]);

  const rowsPerPage = Math.max(8, Math.min(40, minRows));
  const pages = useMemo(() => {
    if (routes.length === 0) return [[] as DeliveryRoute[]];
    const chunks: DeliveryRoute[][] = [];
    for (let i = 0; i < routes.length; i += rowsPerPage) {
      chunks.push(routes.slice(i, i + rowsPerPage));
    }
    return chunks;
  }, [routes, rowsPerPage]);

  const rowHeightPx = useMemo(() => {
    const bodyAreaPx =
      paperSize === 'legal' ? 606 : paperSize === 'folio' ? 568 : 580;
    return Math.max(20, Math.floor(bodyAreaPx / rowsPerPage));
  }, [paperSize, rowsPerPage]);

  const handleToggleColumn = (key: ManifestColumnKey) => {
    setColumnsConfig((prev) =>
      prev.map((col) => (col.key === key ? { ...col, enabled: !col.enabled } : col))
    );
  };

  const handleMoveColumn = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= columnsConfig.length) return;
    setColumnsConfig((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleDrop = (e: React.DragEvent, dropIndex: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === dropIndex) {
      setDraggedIndex(null);
      setDragOverIndex(null);
      return;
    }
    setColumnsConfig((prev) => {
      const next = [...prev];
      const [moved] = next.splice(draggedIndex, 1);
      next.splice(dropIndex, 0, moved);
      return next;
    });
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    setDragOverIndex(null);
  };

  const handleSelectAll = () => {
    setColumnsConfig((prev) => prev.map((c) => ({ ...c, enabled: true })));
  };

  const handleClearAll = () => {
    setColumnsConfig((prev) => prev.map((c) => ({ ...c, enabled: false })));
  };

  const handleResetDefault = () => {
    const allowedDefs = DEFAULT_MANIFEST_COLUMNS;
    setColumnsConfig(
      allowedDefs.map((c) => ({
        key: c.key,
        enabled: c.defaultEnabled,
      }))
    );
  };

  const renderCellContent = (r: DeliveryRoute, rowIndex: number, key: ManifestColumnKey) => {
    switch (key) {
      case 'rowIndex':
        return <span className="font-bold text-slate-700">{rowIndex + 1}</span>;
      case 'companyName':
        if (r.items && r.items.length > 1) {
          return (
            <div className="space-y-3 font-semibold text-slate-900 uppercase leading-tight">
              {r.items.map((it, idx) => (
                <div key={idx}>
                  {idx + 1}. {it.companyName || r.companyName}
                </div>
              ))}
            </div>
          );
        }
        return (
          <div className="font-semibold text-slate-900 uppercase leading-tight">
            {r.companyName}
          </div>
        );
      case 'purposeItemDescription':
        if (r.items && r.items.length > 1) {
          return (
            <div className="space-y-3 text-slate-900 uppercase leading-tight">
              {r.items.map((it, idx) => (
                <div key={idx}>
                  {idx + 1}.{' '}
                  {it.purposeDescriptions && it.purposeDescriptions.length > 1
                    ? it.purposeDescriptions.join(' / ')
                    : it.purposeItemDescription}
                </div>
              ))}
            </div>
          );
        }
        if (r.items?.[0]?.purposeDescriptions && r.items[0].purposeDescriptions.length > 1) {
          return (
            <div className="space-y-0.5 text-slate-900 uppercase leading-tight">
              {r.items[0].purposeDescriptions.map((d, dIdx) => (
                <div key={dIdx}>
                  {dIdx + 1}. {d}
                </div>
              ))}
            </div>
          );
        }
        return <span className="text-slate-900 uppercase leading-tight">{r.purposeItemDescription}</span>;
      case 'docNumber': {
        const formatPrintDoc = (docType: string, docNumber?: string) => {
          if (docType === 'NO DOCS') {
            return docNumber && docNumber !== 'N/A' ? `NO DOCS (${docNumber})` : 'NO DOCS';
          }
          return `${docType}# ${docNumber || '—'}`;
        };

        if (r.items && r.items.length > 1) {
          return (
            <div className="text-slate-900 font-medium space-y-3 leading-tight uppercase">
              {r.items.map((it, idx) => {
                const setDocs =
                  it.documents && it.documents.length > 0
                    ? it.documents
                    : [{ docType: it.docType, docNumber: it.docNumber }];
                return (
                  <div key={idx}>
                    {idx + 1}. {setDocs.map((d) => formatPrintDoc(d.docType, d.docNumber)).join(', ')}
                  </div>
                );
              })}
            </div>
          );
        }
        const singleSetDocs =
          r.items?.[0]?.documents && r.items[0].documents.length > 0
            ? r.items[0].documents
            : r.documents && r.documents.length > 0
            ? r.documents
            : [{ docType: r.docType, docNumber: r.docNumber }];
        if (singleSetDocs.length > 1) {
          return (
            <div className="text-slate-900 font-medium space-y-0.5 uppercase">
              {singleSetDocs.map((d, i) => (
                <div key={i}>
                  {i + 1}. {formatPrintDoc(d.docType, d.docNumber)}
                </div>
              ))}
            </div>
          );
        }
        return (
          <span className="text-slate-900 font-medium uppercase">
            {formatPrintDoc(singleSetDocs[0].docType, singleSetDocs[0].docNumber)}
          </span>
        );
      }
      case 'orderNumber': {
        if (r.items && r.items.length > 1) {
          return (
            <div className="text-slate-900 font-medium space-y-3 leading-tight uppercase">
              {r.items.map((it, i) => {
                const setOrders =
                  it.orders && it.orders.length > 0
                    ? it.orders
                    : [{ orderType: it.orderType, orderNumber: it.orderNumber }];
                return (
                  <div key={i}>
                    {i + 1}. {setOrders.map((o) => `${o.orderType}# ${o.orderNumber}`).join(', ')}
                  </div>
                );
              })}
            </div>
          );
        }
        const singleSetOrders =
          r.items?.[0]?.orders && r.items[0].orders.length > 0
            ? r.items[0].orders
            : [{ orderType: r.orderType, orderNumber: r.orderNumber }];
        if (singleSetOrders.length > 1) {
          return (
            <div className="text-slate-900 font-medium space-y-0.5 uppercase">
              {singleSetOrders.map((o, i) => (
                <div key={i}>
                  {i + 1}. {o.orderType}# {o.orderNumber}
                </div>
              ))}
            </div>
          );
        }
        return (
          <span className="text-slate-900 font-medium uppercase">
            {singleSetOrders[0].orderType}# {singleSetOrders[0].orderNumber}
          </span>
        );
      }
      case 'receivedReleasedBy':
        return <span className="text-slate-900">{r.receivedReleasedBy || ''}</span>;
      case 'signature':
        return null;
      case 'status':
        if (!includeTimeAndRemarks) return '';
        return (
          <div className="text-slate-900 font-medium uppercase">
            {r.remarks}
            {r.remarks === 'Delayed' && r.delayedReason && (
              <div className="text-[7.5px] text-rose-700 font-normal">
                REASON: {r.delayedReason}
              </div>
            )}
          </div>
        );
      case 'timeIn':
        if (!includeTimeAndRemarks) return '';
        return (
          <span className="font-mono text-slate-900">
            {r.driverTimeIn || r.staffTimeIn || r.timeIn || ''}
          </span>
        );
      case 'timeOut':
        if (!includeTimeAndRemarks) return '';
        return (
          <span className="font-mono text-slate-900">
            {r.driverTimeOut || r.staffTimeOut || r.timeOut || ''}
          </span>
        );
      case 'kmBatt':
        return <span className="font-mono text-slate-900">{getRouteKmReading(r)}</span>;
      case 'batteryPercent':
        return <span className="font-mono text-slate-900">{getRouteBatteryPercent(r)}</span>;
      case 'category':
        return <span className="font-semibold text-slate-900">{inferRouteCategory(r)}</span>;
      case 'deliveryVehicle':
        return <span className="text-slate-900">{r.deliveryVehicle || ''}</span>;
      case 'scheduleDate':
        return <span className="font-mono text-slate-900">{r.scheduleDate}</span>;
      case 'driver':
        return <span className="text-slate-900">{r.assignedDriverName || 'N/A'}</span>;
      case 'staff':
        return <span className="text-slate-900">{r.assignedStaffName || 'N/A'}</span>;
      case 'driverTime':
        return (
          <span className="font-mono text-slate-900">
            {r.driverTimeIn || r.timeIn || '—'} / {r.driverTimeOut || r.timeOut || '—'}
          </span>
        );
      case 'staffTime':
        return (
          <span className="font-mono text-slate-900">
            {r.staffTimeIn || '—'} / {r.staffTimeOut || '—'}
          </span>
        );
      case 'photosDocs':
        return (
          <span className="font-mono text-slate-800">
            {r.deliveryPictures?.length || 0}P / {r.uploadedDocuments?.length || 0}D
          </span>
        );
      case 'address':
        return <span className="text-slate-900">{r.address || ''}</span>;
      case 'contactPerson': {
        const list = [
          r.contactPerson1 ? `1. ${r.contactPerson1}` : '',
          r.contactPerson2 ? `2. ${r.contactPerson2}` : '',
        ].filter(Boolean);
        return (
          <div className="text-slate-900 space-y-0.5 uppercase leading-tight">
            {list.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        );
      }
      case 'contactNumber': {
        const list = [
          r.contactNumber1 ? `1. ${r.contactNumber1}` : '',
          r.contactNumber2 ? `2. ${r.contactNumber2}` : '',
        ].filter(Boolean);
        return (
          <div className="font-mono text-slate-900 space-y-0.5 uppercase leading-tight">
            {list.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        );
      }
      case 'notes':
        return <span className="text-slate-900">{r.notes || ''}</span>;
      case 'adminClearance':
        return r.endorsedDocsTo || r.endorsedDocsDepartment ? (
          <div className="text-slate-900 text-[7.5px] uppercase">
            <div className="font-semibold">{r.endorsedDocsTo || 'ENDORSED'}</div>
            {r.endorsedDocsDepartment && <div>{r.endorsedDocsDepartment}</div>}
            {r.endorsedDocsDate && <div className="font-mono">{r.endorsedDocsDate}</div>}
          </div>
        ) : (
          <span className="text-slate-400 uppercase">PENDING</span>
        );
      case 'collectionClearance':
        return r.endorsedCollectionTo ||
          r.endorsedCollectionDepartment ||
          r.endorsedCollectionSymbol ? (
          <div className="text-slate-900 text-[7.5px] uppercase">
            <div className="font-semibold">
              {r.endorsedCollectionSymbol === 'check'
                ? '✓ '
                : r.endorsedCollectionSymbol === 'x'
                ? '✗ '
                : ''}
              {r.endorsedCollectionTo || 'ENDORSED'}
            </div>
            {r.endorsedCollectionDepartment && <div>{r.endorsedCollectionDepartment}</div>}
            {r.endorsedCollectionDate && (
              <div className="font-mono">{r.endorsedCollectionDate}</div>
            )}
          </div>
        ) : (
          <span className="text-slate-400 uppercase">PENDING</span>
        );
      default:
        return '';
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto print:static print:inset-auto print:bg-white print:p-0 print:block">
      <div className="bg-[#10141D] rounded-xl max-w-[96vw] xl:max-w-[1440px] w-full p-4 sm:p-5 shadow-2xl border border-white/[0.09] text-slate-100 my-3 flex flex-col max-h-[95vh] print:max-w-none print:max-h-none print:border-0 print:shadow-none print:bg-white print:text-black print:p-0 print:my-0">
        {/* Modal Header (Hidden when printing) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07] shrink-0 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white tracking-tight">
                Delivery Schedule Form &bull; Print Manifest
              </h3>
              <p className="text-[11px] text-slate-400">
                Select &amp; re-arrange subject columns on the left, edit header boxes directly, then print or export PDF.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.09] text-xs text-slate-300 cursor-pointer"
              title="Default is blank for physical field logging; check to pre-fill Time In, Time Out, and Remarks"
            >
              <input
                type="checkbox"
                checked={includeTimeAndRemarks}
                onChange={(e) => setIncludeTimeAndRemarks(e.target.checked)}
                className="rounded border-slate-600 text-sky-500 focus:ring-0"
              />
              <span>Pre-fill Time &amp; Remarks</span>
            </label>

            <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.09] text-xs text-slate-300">
              <span>Paper:</span>
              <select
                value={paperSize}
                onChange={(e) => setPaperSize(e.target.value as ManifestPaperSize)}
                className="bg-[#10141D] border border-white/[0.1] rounded px-1.5 py-0.5 text-sky-300 font-semibold focus:outline-none focus:border-sky-500"
              >
                <option value="legal">Legal (8.5&quot; &times; 14&quot;)</option>
                <option value="folio">8.5&quot; &times; 13&quot; (Long / Folio)</option>
                <option value="a4">A4</option>
              </select>
            </label>

            <label
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.09] text-xs text-slate-300"
              title="Rows per page — extends cell heights and blank write-in rows to fill each page"
            >
              <span>Rows / Page:</span>
              <input
                type="number"
                min={8}
                max={40}
                value={minRows}
                onChange={(e) => setMinRows(Math.max(8, Math.min(40, Number(e.target.value) || 16)))}
                className="w-11 bg-[#10141D] border border-white/[0.1] rounded px-1.5 py-0.5 text-center text-white font-semibold tabular-nums focus:outline-none focus:border-sky-500"
              />
            </label>

            <button
              type="button"
              onClick={() => setShowColumnConfigurator((prev) => !prev)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors tabular-nums ${
                showColumnConfigurator
                  ? 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300'
                  : 'bg-[#171C28] hover:bg-[#1E2535] border-white/[0.08] text-slate-300'
              }`}
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>
                Columns ({activeColumns.length}/{columnsConfig.length})
              </span>
            </button>

            <button
              type="button"
              disabled={activeColumns.length === 0}
              onClick={() =>
                exportRouteManifestPDF(
                  routes,
                  filterSummary,
                  currentUserEmail,
                  activeColumns.map((c) => c.key),
                  {
                    dateText,
                    driverName,
                    staffName,
                    contactNumber,
                    deliveryVan,
                    dispatchReading,
                    arrivalReading,
                    minRows,
                    paperSize,
                    includeTimeAndRemarks,
                  }
                )
              }
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold transition-colors"
              title="Export PDF matching the Delivery Schedule Form template and your column order"
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Export PDF</span>
            </button>

            <button
              type="button"
              disabled={activeColumns.length === 0}
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg text-xs font-semibold transition-colors"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Sheet</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.05] transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Main Workspace: Optional Left Column Selector + Right Paper Template */}
        <div
          className={`mt-4 grid gap-4 flex-1 min-h-0 ${
            showColumnConfigurator ? 'grid-cols-1 lg:grid-cols-[270px_1fr]' : 'grid-cols-1'
          } print:block print:mt-0`}
        >
          {/* SUBJECT COLUMN SELECTOR & RE-ARRANGER (Hidden when printing) */}
          {showColumnConfigurator && (
            <div className="bg-[#0C0F16] rounded-xl border border-white/[0.07] p-3 flex flex-col max-h-[34vh] lg:max-h-[75vh] print:hidden">
              <div className="flex items-center justify-between pb-2 border-b border-white/[0.07] shrink-0">
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Columns3 className="h-3.5 w-3.5 text-indigo-400" />
                  <span>Subject Columns</span>
                </span>
                <div className="flex items-center gap-1 text-[10px]">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="px-1.5 py-0.5 rounded bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.07] text-sky-300 font-semibold transition-colors"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={handleClearAll}
                    className="px-1.5 py-0.5 rounded bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.07] text-slate-300 font-semibold transition-colors"
                  >
                    None
                  </button>
                  <button
                    type="button"
                    onClick={handleResetDefault}
                    className="px-1.5 py-0.5 rounded bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.07] text-amber-300 font-semibold flex items-center gap-0.5 transition-colors"
                    title="Restore Northgate Delivery Schedule Form default columns & order"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    <span>Reset</span>
                  </button>
                </div>
              </div>

              <p className="text-[10px] text-slate-400 py-1.5 shrink-0">
                Drag rows or tap <strong className="text-slate-300">&uarr; / &darr;</strong> to reorder columns left-to-right.
              </p>

              <div className="overflow-y-auto space-y-1 pr-1 flex-1">
                {columnsConfig.map((col, idx) => {
                  const activeOrder = col.enabled
                    ? activeColumns.findIndex((a) => a.key === col.key) + 1
                    : null;
                  const isDragging = draggedIndex === idx;
                  const isDragOver = dragOverIndex === idx && draggedIndex !== idx;
                  const def = columnDefMap[col.key];

                  return (
                    <div
                      key={col.key}
                      draggable
                      onDragStart={() => handleDragStart(idx)}
                      onDragOver={(e) => handleDragOver(e, idx)}
                      onDrop={(e) => handleDrop(e, idx)}
                      onDragEnd={handleDragEnd}
                      className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg border text-xs transition-all select-none ${
                        isDragging
                          ? 'opacity-40 border-sky-500 bg-sky-500/15'
                          : isDragOver
                          ? 'border-sky-400 bg-sky-500/20 ring-1 ring-sky-400'
                          : col.enabled
                          ? 'bg-[#171C28] border-white/[0.09] text-white'
                          : 'bg-[#0C0F16] border-white/[0.05] text-slate-500'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-300 shrink-0"
                          title="Drag to reorder"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>

                        <button
                          type="button"
                          onClick={() => handleToggleColumn(col.key)}
                          className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          {col.enabled ? (
                            <CheckSquare className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                          ) : (
                            <Square className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                          )}
                          <span className="truncate font-medium text-[11px]">
                            {def?.label || col.key}
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {activeOrder !== null && (
                          <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/25 tabular-nums">
                            {activeOrder}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveColumn(idx, -1)}
                          className="p-0.5 rounded hover:bg-[#1E2535] disabled:opacity-25 disabled:cursor-not-allowed text-slate-400 hover:text-white transition-colors"
                          title="Move column left / earlier"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === columnsConfig.length - 1}
                          onClick={() => handleMoveColumn(idx, 1)}
                          className="p-0.5 rounded hover:bg-[#1E2535] disabled:opacity-25 disabled:cursor-not-allowed text-slate-400 hover:text-white transition-colors"
                          title="Move column right / later"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* NORTHGATE DELIVERY SCHEDULE FORM PAPER SHEETS */}
          <div
            className={`bg-white text-black rounded-xl border border-slate-300 ${
              paperSize === 'folio' ? 'p-[0.5in]' : 'p-4 sm:p-5'
            } overflow-auto max-h-[75vh] shadow-inner print:rounded-none print:border-0 print:shadow-none print:max-h-none print:overflow-visible print:p-0`}
          >
            {pages.map((pageRoutes, pageIdx) => {
              const pageBlankRows = Math.max(0, rowsPerPage - pageRoutes.length);
              const isLastPage = pageIdx === pages.length - 1;
              return (
                <div
                  key={`manifest-page-${pageIdx}`}
                  className={`${
                    paperSize === 'legal'
                      ? 'min-w-[1220px]'
                      : paperSize === 'folio'
                      ? 'min-w-[1152px]'
                      : 'min-w-[1040px]'
                  } print:min-w-0 w-full flex flex-col ${
                    !isLastPage
                      ? 'mb-6 pb-6 border-b-4 border-dashed border-slate-300 print:mb-0 print:pb-0 print:border-b-0 print:break-after-page'
                      : ''
                  }`}
                >
                  {pages.length > 1 && (
                    <div className="flex justify-end mb-1 print:hidden">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-300">
                        Page {pageIdx + 1} of {pages.length}
                      </span>
                    </div>
                  )}

                  {/* FORM HEADER: LOGO + FORM TITLE + METADATA BOXES */}
                  <div className="grid grid-cols-[240px_1fr_auto] items-center gap-3 pb-2 border-b-2 border-black shrink-0">
                    {/* Left: Northgate Technologies, Inc. Official Logo */}
                    <div className="flex items-center gap-2.5">
                      <img
                        src="/assets/aistudio/nti_logo_2d868f29.jpg"
                        alt="Northgate Technologies, Inc. Logo"
                        className="h-12 w-12 object-contain shrink-0"
                      />
                      <div className="leading-none">
                        <div
                          className="text-[18px] font-black tracking-tight"
                          style={{ color: '#0a2390', fontFamily: 'Georgia, serif' }}
                        >
                          NORTHGATE
                        </div>
                        <div className="text-[10px] font-semibold tracking-wider text-slate-900 mt-0.5">
                          TECHNOLOGIES, INC.
                        </div>
                      </div>
                    </div>

                    {/* Center: Form Title */}
                    <div className="text-center px-2">
                      <h2 className="text-[16px] font-extrabold tracking-wide text-black uppercase">
                        DELIVERY SCHEDULE FORM
                      </h2>
                    </div>

                    {/* Right: Date + Driver/Staff/Contact + Delivery Van/Dispatch/Arrival */}
                    <div className="space-y-1 text-[8.5px]">
                      {/* Top DATE row */}
                      <div className="flex items-center justify-end gap-1.5">
                        <span className="font-semibold text-black text-[8.5px]">DATE:</span>
                        <input
                          type="text"
                          value={dateText}
                          onChange={(e) => setDateText(e.target.value.toUpperCase())}
                          aria-label="Schedule Form Date"
                          className="border border-black px-2 py-0.5 text-center font-bold text-[9px] text-black bg-white w-[360px] uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                        />
                      </div>

                      {/* Two 2-column sub-grids side by side */}
                      <div className="flex items-start justify-end gap-2">
                        {/* Sub-grid 1: Driver / Delivery Staff / Contact Number */}
                        <table className="border-collapse text-[7.5px]">
                          <tbody>
                            <tr>
                              <td className="pr-1.5 py-0.5 text-right font-bold uppercase whitespace-nowrap">
                                DRIVER
                              </td>
                              <td className="border border-black p-0 w-[135px]">
                                <input
                                  type="text"
                                  value={driverName}
                                  onChange={(e) => setDriverName(e.target.value.toUpperCase())}
                                  aria-label="Driver Name"
                                  className="w-full px-1.5 py-0.5 text-center font-medium text-black bg-white uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                                />
                              </td>
                            </tr>
                            <tr>
                              <td className="pr-1.5 py-0.5 text-right font-bold uppercase whitespace-nowrap">
                                DELIVERY STAFF
                              </td>
                              <td className="border border-black p-0 w-[135px]">
                                <input
                                  type="text"
                                  value={staffName}
                                  onChange={(e) => setStaffName(e.target.value.toUpperCase())}
                                  aria-label="Delivery Staff Name"
                                  className="w-full px-1.5 py-0.5 text-center font-medium text-black bg-white uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                                />
                              </td>
                            </tr>
                            <tr>
                              <td className="pr-1.5 py-0.5 text-right font-bold uppercase whitespace-nowrap">
                                CONTACT NUMBER
                              </td>
                              <td className="border border-black p-0 w-[135px]">
                                <input
                                  type="text"
                                  value={contactNumber}
                                  onChange={(e) => setContactNumber(e.target.value.toUpperCase())}
                                  aria-label="Contact Number"
                                  className="w-full px-1.5 py-0.5 text-center font-medium text-black bg-white uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>

                        {/* Sub-grid 2: Delivery Van / Time of Dispatch / Time of Arrival */}
                        <table className="border-collapse text-[7.5px]">
                          <tbody>
                            <tr>
                              <td className="pr-1.5 py-0.5 text-right font-bold uppercase whitespace-nowrap">
                                DELIVERY VAN
                              </td>
                              <td className="border border-black p-0 w-[125px]">
                                <input
                                  type="text"
                                  value={deliveryVan}
                                  onChange={(e) => setDeliveryVan(e.target.value.toUpperCase())}
                                  aria-label="Delivery Van"
                                  className="w-full px-1.5 py-0.5 text-center font-medium text-black bg-white uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                                />
                              </td>
                            </tr>
                            <tr>
                              <td className="pr-1.5 py-0.5 text-right font-bold uppercase whitespace-nowrap">
                                TIME OF DISPATCH / KM READING
                              </td>
                              <td className="border border-black p-0 w-[125px]">
                                <input
                                  type="text"
                                  value={dispatchReading}
                                  onChange={(e) => setDispatchReading(e.target.value.toUpperCase())}
                                  aria-label="Time of Dispatch / KM Reading"
                                  className="w-full px-1.5 py-0.5 text-center font-medium text-black bg-white uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                                />
                              </td>
                            </tr>
                            <tr>
                              <td className="pr-1.5 py-0.5 text-right font-bold uppercase whitespace-nowrap">
                                TIME OF ARRIVAL / KM READING
                              </td>
                              <td className="border border-black p-0 w-[125px]">
                                <input
                                  type="text"
                                  value={arrivalReading}
                                  onChange={(e) => setArrivalReading(e.target.value.toUpperCase())}
                                  aria-label="Time of Arrival / KM Reading"
                                  className="w-full px-1.5 py-0.5 text-center font-medium text-black bg-white uppercase focus:outline-none focus:bg-sky-50 print:bg-white"
                                />
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  {/* MAIN SCHEDULE TABLE */}
                  {activeColumns.length === 0 ? (
                    <div className="py-12 text-center border border-dashed border-slate-400 mt-3 text-slate-600 text-xs">
                      No subject columns selected. Enable at least one column from the left panel to preview and print the form.
                    </div>
                  ) : (
                    <table className="w-full border-collapse border border-black text-[8px] mt-0 table-fixed">
                      <colgroup>
                        {activeColumns.map((col) => (
                          <col key={col.key} style={{ width: columnWidthPercents[col.key] }} />
                        ))}
                      </colgroup>
                      <thead>
                        <tr className="bg-white text-black h-[40px]">
                          {activeColumns.map((col) => {
                            const def = columnDefMap[col.key];
                            return (
                              <th
                                key={col.key}
                                className="border border-black px-1.5 py-1.5 text-center align-middle font-extrabold uppercase leading-tight"
                              >
                                <div className="text-[9px]">{def?.label || col.key}</div>
                                {def?.subtitle && (
                                  <div className="text-[5.5px] font-bold tracking-tight mt-0.5 leading-tight">
                                    {def.subtitle}
                                  </div>
                                )}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {pageRoutes.map((r, i) => {
                          const globalRowIndex = pageIdx * rowsPerPage + i;
                          return (
                            <tr key={r.id} style={{ height: `${rowHeightPx}px` }}>
                              {activeColumns.map((col) => {
                                const isCentered =
                                  col.key === 'rowIndex' ||
                                  col.key === 'docNumber' ||
                                  col.key === 'orderNumber' ||
                                  col.key === 'status' ||
                                  col.key === 'timeIn' ||
                                  col.key === 'timeOut' ||
                                  col.key === 'kmBatt' ||
                                  col.key === 'batteryPercent' ||
                                  col.key === 'driverTime' ||
                                  col.key === 'staffTime' ||
                                  col.key === 'photosDocs' ||
                                  col.key === 'scheduleDate';
                                return (
                                  <td
                                    key={col.key}
                                    className={`border border-slate-800 px-1.5 py-1 align-middle text-[8px] uppercase break-words ${
                                      isCentered ? 'text-center' : 'text-left'
                                    }`}
                                  >
                                    {renderCellContent(r, globalRowIndex, col.key)}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}

                        {/* Blank ruled grid rows extending the table to fill the page */}
                        {Array.from({ length: pageBlankRows }).map((_, bIdx) => (
                          <tr key={`blank-${pageIdx}-${bIdx}`} style={{ height: `${rowHeightPx}px` }}>
                            {activeColumns.map((col) => (
                              <td
                                key={col.key}
                                className="border border-slate-800 px-2 py-1"
                              >
                                &nbsp;
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};
