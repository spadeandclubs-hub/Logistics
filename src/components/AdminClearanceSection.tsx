import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  Check,
  X,
  ClipboardCheck,
  Building2,
  Calendar,
  UserCheck,
  AlertTriangle,
  History,
} from 'lucide-react';
import {
  DeliveryRoute,
  EndorsedDocsChecklist,
  EndorsedCopyDocKey,
  EndorsementDepartment,
  ENDORSEMENT_DEPARTMENTS,
  CollectionDepartment,
  COLLECTION_DEPARTMENTS,
  CheckOrXSymbol,
  RRStatusSymbol,
  createEmptyEndorsedDocsChecklist,
} from '../types/logistics';

const normalizeEndorsedChecklist = (raw?: EndorsedDocsChecklist): EndorsedDocsChecklist => {
  const base = createEmptyEndorsedDocsChecklist();
  if (!raw || typeof raw !== 'object') return base;
  const keys: EndorsedCopyDocKey[] = ['DR', 'SI', 'CR', 'LAF', 'AR', 'POR', 'SAR'];
  for (const key of keys) {
    const entry = raw[key];
    base[key] = {
      origCopy: Boolean(entry?.origCopy),
      secondCopy: Boolean(entry?.secondCopy),
    };
  }
  base.RR = raw.RR === 'check' || raw.RR === 'x' ? raw.RR : '';
  base.BANK_ROUTE = raw.BANK_ROUTE === 'check' || raw.BANK_ROUTE === 'x' ? raw.BANK_ROUTE : '';
  base.RECEIVING_COPY =
    raw.RECEIVING_COPY === 'check' || raw.RECEIVING_COPY === 'x' ? raw.RECEIVING_COPY : '';
  base.LBC_EXPRESS_WAYBILL =
    raw.LBC_EXPRESS_WAYBILL === 'check' || raw.LBC_EXPRESS_WAYBILL === 'x'
      ? raw.LBC_EXPRESS_WAYBILL
      : '';
  base.GR = raw.GR === 'check' || raw.GR === 'x' ? raw.GR : '';
  return base;
};

export const COPY_DOC_CHECKLIST_ITEMS: { key: EndorsedCopyDocKey; label: string }[] = [
  { key: 'DR', label: 'DELIVERY RECEIPT (DR)' },
  { key: 'SI', label: 'SALES INVOICE (SI)' },
  { key: 'CR', label: 'COLLECTION RECEIPT (CR)' },
  { key: 'LAF', label: 'LOAN AGREEMENT FORM (LAF)' },
  { key: 'AR', label: 'ACKNOWLEDGEMENT RECEIPT (AR)' },
  { key: 'POR', label: 'PULL-OUT RECEIPT (POR)' },
  { key: 'SAR', label: 'SUPPLIER ACKNOWLEDGEMENT RECEIPT (SAR)' },
];

export const hasAnyChecklistEntry = (checklist?: EndorsedDocsChecklist): boolean => {
  if (!checklist) return false;
  if (checklist.RR === 'check' || checklist.RR === 'x') return true;
  if (checklist.BANK_ROUTE === 'check' || checklist.BANK_ROUTE === 'x') return true;
  if (checklist.RECEIVING_COPY === 'check' || checklist.RECEIVING_COPY === 'x') return true;
  if (checklist.LBC_EXPRESS_WAYBILL === 'check' || checklist.LBC_EXPRESS_WAYBILL === 'x') return true;
  if (checklist.GR === 'check' || checklist.GR === 'x') return true;
  return COPY_DOC_CHECKLIST_ITEMS.some(
    ({ key }) => checklist[key]?.origCopy || checklist[key]?.secondCopy
  );
};

export const isRouteEndorsed = (route: DeliveryRoute): boolean => {
  return Boolean(
    (route.endorsedDocsTo && route.endorsedDocsTo.trim()) ||
      route.endorsedDocsDepartment ||
      (route.endorsedDocsDate && route.endorsedDocsDate.trim()) ||
      hasAnyChecklistEntry(route.endorsedDocsChecklist)
  );
};

export const isCollectionEndorsed = (route: DeliveryRoute): boolean => {
  return Boolean(
    route.endorsedCollectionSymbol === 'check' ||
      route.endorsedCollectionSymbol === 'x' ||
      (route.endorsedCollectionTo && route.endorsedCollectionTo.trim()) ||
      route.endorsedCollectionDepartment ||
      (route.endorsedCollectionDate && route.endorsedCollectionDate.trim())
  );
};

interface RecipientHistoryEntry<TDept extends string> {
  name: string;
  department: TDept | '';
  count: number;
  lastUsed: string;
}

interface DepartmentHistoryEntry<TDept extends string> {
  dept: TDept;
  count: number;
  lastUsed: string;
}

function buildEndorsementHistory<TDept extends string>(
  routes: DeliveryRoute[],
  mode: 'docs' | 'collection',
  allowedDepts: readonly TDept[]
): {
  recipients: RecipientHistoryEntry<TDept>[];
  departments: DepartmentHistoryEntry<TDept>[];
} {
  const allowedSet = new Set<string>(allowedDepts);
  const recipientMap = new Map<
    string,
    {
      name: string;
      primaryDept: TDept | '';
      primaryLastUsed: string;
      fallbackDept: TDept | '';
      fallbackLastUsed: string;
      count: number;
      lastUsed: string;
    }
  >();
  const deptMap = new Map<TDept, { count: number; lastUsed: string }>();

  const recordEntry = (
    rawName: string | undefined,
    rawDept: string | undefined,
    dateStr: string,
    isPrimaryMode: boolean
  ) => {
    const cleanName = (rawName || '').trim().toUpperCase();
    const cleanDept = (rawDept || '').trim();
    const validDept = allowedSet.has(cleanDept) ? (cleanDept as TDept) : '';

    if (cleanName) {
      const existing = recipientMap.get(cleanName) || {
        name: cleanName,
        primaryDept: '',
        primaryLastUsed: '',
        fallbackDept: '',
        fallbackLastUsed: '',
        count: 0,
        lastUsed: '',
      };
      if (isPrimaryMode) {
        existing.count += 1;
        if (dateStr >= existing.lastUsed) existing.lastUsed = dateStr;
        if (validDept && dateStr >= existing.primaryLastUsed) {
          existing.primaryDept = validDept;
          existing.primaryLastUsed = dateStr;
        }
      } else {
        if (!existing.lastUsed && dateStr >= existing.fallbackLastUsed) {
          existing.lastUsed = dateStr;
        }
        if (validDept && dateStr >= existing.fallbackLastUsed) {
          existing.fallbackDept = validDept;
          existing.fallbackLastUsed = dateStr;
        }
      }
      recipientMap.set(cleanName, existing);
    }

    if (isPrimaryMode && validDept) {
      const existingDept = deptMap.get(validDept) || { count: 0, lastUsed: '' };
      existingDept.count += 1;
      if (dateStr >= existingDept.lastUsed) existingDept.lastUsed = dateStr;
      deptMap.set(validDept, existingDept);
    }
  };

  for (const r of routes) {
    const docsDate = r.endorsedDocsDate || r.updatedAt || r.scheduleDate || '';
    const collDate = r.endorsedCollectionDate || r.updatedAt || r.scheduleDate || '';
    if (mode === 'docs') {
      recordEntry(r.endorsedDocsTo, r.endorsedDocsDepartment, docsDate, true);
      recordEntry(r.endorsedCollectionTo, r.endorsedCollectionDepartment, collDate, false);
    } else {
      recordEntry(r.endorsedCollectionTo, r.endorsedCollectionDepartment, collDate, true);
      recordEntry(r.endorsedDocsTo, r.endorsedDocsDepartment, docsDate, false);
    }
  }

  const recipients: RecipientHistoryEntry<TDept>[] = Array.from(recipientMap.values())
    .filter((entry) => entry.count > 0 || entry.fallbackDept !== '' || entry.name.length > 0)
    .map((entry) => {
      const dept: TDept | '' = entry.primaryDept || entry.fallbackDept;
      return {
        name: entry.name,
        department: dept,
        count: entry.count,
        lastUsed: entry.lastUsed || entry.fallbackLastUsed,
      };
    })
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.lastUsed.localeCompare(a.lastUsed);
    });

  const departments: DepartmentHistoryEntry<TDept>[] = Array.from(deptMap.entries())
    .map(([dept, stats]) => ({ dept, count: stats.count, lastUsed: stats.lastUsed }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.lastUsed.localeCompare(a.lastUsed);
    });

  return { recipients, departments };
}

interface AdminClearanceFieldsProps {
  endorsedDocsTo: string;
  endorsedDocsDepartment: EndorsementDepartment | '';
  endorsedDocsDate: string;
  checklist: EndorsedDocsChecklist;
  routes?: DeliveryRoute[];
  onChangeName: (name: string) => void;
  onChangeDepartment: (dept: EndorsementDepartment | '') => void;
  onChangeDate: (date: string) => void;
  onChangeChecklist: (next: EndorsedDocsChecklist) => void;
}

export const AdminClearanceFields: React.FC<AdminClearanceFieldsProps> = ({
  endorsedDocsTo,
  endorsedDocsDepartment,
  endorsedDocsDate,
  checklist,
  routes = [],
  onChangeName,
  onChangeDepartment,
  onChangeDate,
  onChangeChecklist,
}) => {
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);

  const docsHistory = useMemo(
    () => buildEndorsementHistory<EndorsementDepartment>(routes, 'docs', ENDORSEMENT_DEPARTMENTS),
    [routes]
  );

  const nameSuggestions = useMemo(() => {
    const q = endorsedDocsTo.trim().toUpperCase();
    const filtered = q
      ? docsHistory.recipients.filter(
          (r) => r.name.includes(q) || (r.department && r.department.toUpperCase().includes(q))
        )
      : docsHistory.recipients;
    return filtered.slice(0, 8);
  }, [docsHistory.recipients, endorsedDocsTo]);

  const matchedRecipientDept = useMemo(() => {
    const q = endorsedDocsTo.trim().toUpperCase();
    if (!q) return '';
    return docsHistory.recipients.find((r) => r.name === q)?.department || '';
  }, [docsHistory.recipients, endorsedDocsTo]);

  const deptSuggestions = useMemo(() => {
    const list: Array<{ dept: EndorsementDepartment; count: number; isRecipientMatch: boolean }> = [];
    const seen = new Set<EndorsementDepartment>();
    if (matchedRecipientDept) {
      const stats = docsHistory.departments.find((d) => d.dept === matchedRecipientDept);
      list.push({
        dept: matchedRecipientDept,
        count: stats?.count || 1,
        isRecipientMatch: true,
      });
      seen.add(matchedRecipientDept);
    }
    for (const d of docsHistory.departments) {
      if (!seen.has(d.dept)) {
        list.push({ dept: d.dept, count: d.count, isRecipientMatch: false });
        seen.add(d.dept);
      }
    }
    return list.slice(0, 5);
  }, [docsHistory.departments, matchedRecipientDept]);

  const handleSelectNameSuggestion = (entry: RecipientHistoryEntry<EndorsementDepartment>) => {
    onChangeName(entry.name);
    if (entry.department) {
      onChangeDepartment(entry.department);
    }
    setShowNameSuggestions(false);
  };
  const toggleCopy = (key: EndorsedCopyDocKey, copyField: 'origCopy' | 'secondCopy') => {
    const current = checklist[key] || { origCopy: false, secondCopy: false };
    onChangeChecklist({
      ...checklist,
      [key]: {
        ...current,
        [copyField]: !current[copyField],
      },
    });
  };

  const setRRSymbol = (val: RRStatusSymbol) => {
    onChangeChecklist({
      ...checklist,
      RR: checklist.RR === val ? '' : val,
    });
  };

  const setBankRouteSymbol = (val: CheckOrXSymbol) => {
    onChangeChecklist({
      ...checklist,
      BANK_ROUTE: checklist.BANK_ROUTE === val ? '' : val,
    });
  };

  const setReceivingCopySymbol = (val: CheckOrXSymbol) => {
    onChangeChecklist({
      ...checklist,
      RECEIVING_COPY: checklist.RECEIVING_COPY === val ? '' : val,
    });
  };

  const setLbcExpressWaybillSymbol = (val: CheckOrXSymbol) => {
    onChangeChecklist({
      ...checklist,
      LBC_EXPRESS_WAYBILL: checklist.LBC_EXPRESS_WAYBILL === val ? '' : val,
    });
  };

  const setGrSymbol = (val: CheckOrXSymbol) => {
    onChangeChecklist({
      ...checklist,
      GR: checklist.GR === val ? '' : val,
    });
  };

  // Render in exact requested sequence: DR, SI, CR, RR, LAF, AR, POR, SAR, BANK ROUTE, RECEIVING COPY, LBC EXPRESS WAYBILL, GOODS RECEIPT (GR)
  const renderCopyRow = (key: EndorsedCopyDocKey, label: string) => {
    const state = checklist[key] || { origCopy: false, secondCopy: false };
    return (
      <div
        key={key}
        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0C0F16] border border-white/[0.07] rounded-lg"
      >
        <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
          {label}
        </span>
        <div className="flex items-center gap-2">
          <label
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer select-none transition-colors ${
              state.origCopy
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:border-white/[0.16]'
            }`}
          >
            <input
              type="checkbox"
              checked={state.origCopy}
              onChange={() => toggleCopy(key, 'origCopy')}
              className="accent-emerald-500 rounded"
            />
            <span>ORIG COPY</span>
          </label>
          <label
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer select-none transition-colors ${
              state.secondCopy
                ? 'bg-sky-500/15 border-sky-500/40 text-sky-300'
                : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:border-white/[0.16]'
            }`}
          >
            <input
              type="checkbox"
              checked={state.secondCopy}
              onChange={() => toggleCopy(key, 'secondCopy')}
              className="accent-sky-500 rounded"
            />
            <span>2ND COPY</span>
          </label>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3">
      {/* Checklist Section */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span>Document Endorsement Checklist</span>
          </span>
        </div>

        <div className="space-y-1.5">
          {renderCopyRow('DR', 'DELIVERY RECEIPT (DR)')}
          {renderCopyRow('SI', 'SALES INVOICE (SI)')}
          {renderCopyRow('CR', 'COLLECTION RECEIPT (CR)')}

          {/* RECEIVING REPORT (RR) - CHECK OR X (SYMBOL ONLY) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
              RECEIVING REPORT (RR)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Receiving Report Check"
                onClick={() => setRRSymbol('check')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.RR === 'check'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                }`}
              >
                <Check className="h-4 w-4 stroke-[3]" />
              </button>
              <button
                type="button"
                aria-label="Receiving Report X"
                onClick={() => setRRSymbol('x')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.RR === 'x'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                }`}
              >
                <X className="h-4 w-4 stroke-[3]" />
              </button>
            </div>
          </div>

          {renderCopyRow('LAF', 'LOAN AGREEMENT FORM (LAF)')}
          {renderCopyRow('AR', 'ACKNOWLEDGEMENT RECEIPT (AR)')}
          {renderCopyRow('POR', 'PULL-OUT RECEIPT (POR)')}
          {renderCopyRow('SAR', 'SUPPLIER ACKNOWLEDGEMENT RECEIPT (SAR)')}

          {/* BANK ROUTE - CHECK OR X (SYMBOL ONLY) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
              BANK ROUTE
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Bank Route Check"
                onClick={() => setBankRouteSymbol('check')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.BANK_ROUTE === 'check'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                }`}
              >
                <Check className="h-4 w-4 stroke-[3]" />
              </button>
              <button
                type="button"
                aria-label="Bank Route X"
                onClick={() => setBankRouteSymbol('x')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.BANK_ROUTE === 'x'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                }`}
              >
                <X className="h-4 w-4 stroke-[3]" />
              </button>
            </div>
          </div>

          {/* RECEIVING COPY - CHECK OR X (SYMBOL ONLY) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
              RECEIVING COPY
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Receiving Copy Check"
                onClick={() => setReceivingCopySymbol('check')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.RECEIVING_COPY === 'check'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                }`}
              >
                <Check className="h-4 w-4 stroke-[3]" />
              </button>
              <button
                type="button"
                aria-label="Receiving Copy X"
                onClick={() => setReceivingCopySymbol('x')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.RECEIVING_COPY === 'x'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                }`}
              >
                <X className="h-4 w-4 stroke-[3]" />
              </button>
            </div>
          </div>

          {/* LBC EXPRESS WAYBILL - CHECK OR X (SYMBOL ONLY) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
              LBC EXPRESS WAYBILL
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="LBC Express Waybill Check"
                onClick={() => setLbcExpressWaybillSymbol('check')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.LBC_EXPRESS_WAYBILL === 'check'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                }`}
              >
                <Check className="h-4 w-4 stroke-[3]" />
              </button>
              <button
                type="button"
                aria-label="LBC Express Waybill X"
                onClick={() => setLbcExpressWaybillSymbol('x')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.LBC_EXPRESS_WAYBILL === 'x'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                }`}
              >
                <X className="h-4 w-4 stroke-[3]" />
              </button>
            </div>
          </div>

          {/* GOODS RECEIPT (GR) - CHECK OR X (SYMBOL ONLY) */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
            <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
              GOODS RECEIPT (GR)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Goods Receipt Check"
                onClick={() => setGrSymbol('check')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.GR === 'check'
                    ? 'bg-emerald-600 border-emerald-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
                }`}
              >
                <Check className="h-4 w-4 stroke-[3]" />
              </button>
              <button
                type="button"
                aria-label="Goods Receipt X"
                onClick={() => setGrSymbol('x')}
                className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                  checklist.GR === 'x'
                    ? 'bg-rose-600 border-rose-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
                }`}
              >
                <X className="h-4 w-4 stroke-[3]" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Recipient Name + Department Dropdown right at the bottom of the name + Date */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <div className="space-y-2">
          <div className="relative">
            <label className="block text-slate-300 font-semibold mb-1 text-[11px] flex items-center justify-between gap-1">
              <span className="flex items-center gap-1">
                <UserCheck className="h-3.5 w-3.5 text-amber-400" />
                <span>Endorsed Docs to (Name):</span>
              </span>
              {docsHistory.recipients.length > 0 && (
                <span className="text-[10px] text-amber-300/80 font-normal">
                  History suggestions enabled
                </span>
              )}
            </label>
            <input
              type="text"
              autoComplete="off"
              value={endorsedDocsTo}
              onFocus={() => setShowNameSuggestions(true)}
              onBlur={() => setTimeout(() => setShowNameSuggestions(false), 150)}
              onChange={(e) => {
                const upper = e.target.value.toUpperCase();
                onChangeName(upper);
                setShowNameSuggestions(true);
                if (!endorsedDocsDepartment) {
                  const exactMatch = docsHistory.recipients.find((r) => r.name === upper.trim());
                  if (exactMatch?.department) {
                    onChangeDepartment(exactMatch.department);
                  }
                }
              }}
              placeholder="E.G. MARIA SANTOS"
              className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 text-xs sm:text-sm uppercase focus:outline-none focus:border-amber-400"
            />
            {showNameSuggestions && nameSuggestions.length > 0 && (
              <div className="absolute z-30 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-[#171C28] border border-amber-500/35 rounded-xl shadow-2xl divide-y divide-white/[0.06]">
                <div className="px-3 py-1.5 bg-[#0C0F16] text-[10px] font-semibold uppercase tracking-wider text-amber-300 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <History className="h-3 w-3" />
                    <span>Previous Recipients</span>
                  </span>
                  <span className="text-slate-400 font-normal normal-case">Tap to auto-fill name &amp; dept</span>
                </div>
                {nameSuggestions.map((entry) => (
                  <button
                    key={`docs-sugg-${entry.name}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectNameSuggestion(entry);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-amber-500/15 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="text-xs font-semibold text-white truncate">
                      {entry.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.department && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10px] font-semibold text-amber-200">
                          {entry.department}
                        </span>
                      )}
                      {entry.count > 0 && (
                        <span className="text-[10px] font-mono text-slate-400">
                          {entry.count}x
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Department dropdown directly at the bottom of the name */}
          <div>
            <label className="block text-slate-300 font-semibold mb-1 text-[11px] flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-amber-400" />
              <span>Department:</span>
            </label>
            <select
              value={endorsedDocsDepartment}
              onChange={(e) =>
                onChangeDepartment(e.target.value as EndorsementDepartment | '')
              }
              className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white font-semibold text-xs sm:text-sm focus:outline-none focus:border-amber-400"
            >
              <option value="">-- Select Department --</option>
              {ENDORSEMENT_DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
            {deptSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 mt-1.5">
                <span className="text-[10px] text-slate-400 mr-0.5">Suggested:</span>
                {deptSuggestions.map((item) => (
                  <button
                    key={`docs-dept-sugg-${item.dept}`}
                    type="button"
                    onClick={() => onChangeDepartment(item.dept)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer ${
                      endorsedDocsDepartment === item.dept
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : item.isRecipientMatch
                        ? 'bg-amber-500/10 border-amber-500/35 text-amber-300 hover:bg-amber-500/20'
                        : 'bg-[#0C0F16] border-white/[0.08] text-slate-300 hover:border-amber-500/35 hover:text-amber-200'
                    }`}
                  >
                    <span>{item.dept}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-slate-300 font-semibold mb-1 text-[11px] flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-amber-400" />
            <span>Endorsed docs Date:</span>
          </label>
          <input
            type="date"
            value={endorsedDocsDate}
            onChange={(e) => onChangeDate(e.target.value)}
            className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white text-xs sm:text-sm"
          />
        </div>
      </div>
    </div>
  );
};

interface AdminClearanceSummaryBadgesProps {
  checklist?: EndorsedDocsChecklist;
}

export const AdminClearanceSummaryBadges: React.FC<AdminClearanceSummaryBadgesProps> = ({
  checklist,
}) => {
  if (!checklist) return null;

  const entries: React.ReactNode[] = [];
  const orderedKeys: Array<
    | 'DR'
    | 'SI'
    | 'CR'
    | 'RR'
    | 'LAF'
    | 'AR'
    | 'POR'
    | 'SAR'
    | 'BANK_ROUTE'
    | 'RECEIVING_COPY'
    | 'LBC_EXPRESS_WAYBILL'
    | 'GR'
  > = [
    'DR',
    'SI',
    'CR',
    'RR',
    'LAF',
    'AR',
    'POR',
    'SAR',
    'BANK_ROUTE',
    'RECEIVING_COPY',
    'LBC_EXPRESS_WAYBILL',
    'GR',
  ];

  orderedKeys.forEach((key) => {
    if (key === 'RR') {
      if (checklist.RR === 'check' || checklist.RR === 'x') {
        entries.push(
          <span
            key="RR"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${
              checklist.RR === 'check'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            }`}
          >
            <span>RR:</span>
            {checklist.RR === 'check' ? (
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            ) : (
              <X className="h-2.5 w-2.5 stroke-[3]" />
            )}
          </span>
        );
      }
      return;
    }

    if (key === 'BANK_ROUTE') {
      if (checklist.BANK_ROUTE === 'check' || checklist.BANK_ROUTE === 'x') {
        entries.push(
          <span
            key="BANK_ROUTE"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${
              checklist.BANK_ROUTE === 'check'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            }`}
          >
            <span>BANK ROUTE:</span>
            {checklist.BANK_ROUTE === 'check' ? (
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            ) : (
              <X className="h-2.5 w-2.5 stroke-[3]" />
            )}
          </span>
        );
      }
      return;
    }

    if (key === 'RECEIVING_COPY') {
      if (checklist.RECEIVING_COPY === 'check' || checklist.RECEIVING_COPY === 'x') {
        entries.push(
          <span
            key="RECEIVING_COPY"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${
              checklist.RECEIVING_COPY === 'check'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            }`}
          >
            <span>RECEIVING COPY:</span>
            {checklist.RECEIVING_COPY === 'check' ? (
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            ) : (
              <X className="h-2.5 w-2.5 stroke-[3]" />
            )}
          </span>
        );
      }
      return;
    }

    if (key === 'LBC_EXPRESS_WAYBILL') {
      if (checklist.LBC_EXPRESS_WAYBILL === 'check' || checklist.LBC_EXPRESS_WAYBILL === 'x') {
        entries.push(
          <span
            key="LBC_EXPRESS_WAYBILL"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${
              checklist.LBC_EXPRESS_WAYBILL === 'check'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            }`}
          >
            <span>LBC EXPRESS WAYBILL:</span>
            {checklist.LBC_EXPRESS_WAYBILL === 'check' ? (
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            ) : (
              <X className="h-2.5 w-2.5 stroke-[3]" />
            )}
          </span>
        );
      }
      return;
    }

    if (key === 'GR') {
      if (checklist.GR === 'check' || checklist.GR === 'x') {
        entries.push(
          <span
            key="GR"
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${
              checklist.GR === 'check'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
            }`}
          >
            <span>GR:</span>
            {checklist.GR === 'check' ? (
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            ) : (
              <X className="h-2.5 w-2.5 stroke-[3]" />
            )}
          </span>
        );
      }
      return;
    }

    const st = checklist[key];
    if (st && (st.origCopy || st.secondCopy)) {
      const copies = [
        st.origCopy ? 'Orig' : null,
        st.secondCopy ? '2nd' : null,
      ]
        .filter(Boolean)
        .join(', ');
      entries.push(
        <span
          key={key}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[9px] font-bold"
        >
          <span>{key}:</span>
          <span className="text-slate-200">{copies}</span>
        </span>
      );
    }
  });

  if (entries.length === 0) return null;
  return <div className="flex flex-wrap gap-1 mt-1">{entries}</div>;
};

interface AdminClearanceModalProps {
  route: DeliveryRoute;
  routes?: DeliveryRoute[];
  onClose: () => void;
  onSave: (updatedRoute: DeliveryRoute) => void | Promise<void>;
}

export const AdminClearanceModal: React.FC<AdminClearanceModalProps> = ({
  route,
  routes = [],
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(route.endorsedDocsTo || '');
  const [department, setDepartment] = useState<EndorsementDepartment | ''>(
    route.endorsedDocsDepartment || ''
  );
  const [date, setDate] = useState(
    route.endorsedDocsDate || new Date().toISOString().slice(0, 10)
  );
  const [checklist, setChecklist] = useState<EndorsedDocsChecklist>(() =>
    normalizeEndorsedChecklist(route.endorsedDocsChecklist)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setName(route.endorsedDocsTo || '');
    setDepartment(route.endorsedDocsDepartment || '');
    setDate(route.endorsedDocsDate || new Date().toISOString().slice(0, 10));
    setChecklist(normalizeEndorsedChecklist(route.endorsedDocsChecklist));
    setErrorMsg(null);
    // Only reset local draft inputs when switching to a different route
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedName = name.trim().toUpperCase();
    if (!trimmedName && !department && !hasAnyChecklistEntry(checklist)) {
      setErrorMsg(
        'Please select at least one document in the checklist, enter a recipient name, or select a department.'
      );
      return;
    }

    setIsSaving(true);
    try {
      await Promise.resolve(
        onSave({
          ...route,
          endorsedDocsTo: trimmedName,
          endorsedDocsDepartment: department,
          endorsedDocsDate: date || new Date().toISOString().slice(0, 10),
          endorsedDocsChecklist: checklist,
          updatedAt: new Date().toISOString(),
        })
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to save document endorsement. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearEndorsement = async () => {
    setErrorMsg(null);
    setIsSaving(true);
    try {
      await Promise.resolve(
        onSave({
          ...route,
          endorsedDocsTo: '',
          endorsedDocsDepartment: '',
          endorsedDocsDate: '',
          endorsedDocsChecklist: createEmptyEndorsedDocsChecklist(),
          updatedAt: new Date().toISOString(),
        })
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reset document endorsement.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden"
      onClick={() => !isSaving && onClose()}
    >
      <div
        className="bg-[#10141D] border border-amber-500/30 rounded-xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between bg-[#0C0F16] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
              <ShieldCheck className="h-4 w-4 text-amber-400" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Document Endorsement
              </h3>
              <p className="text-[11px] text-slate-400">
                {route.companyName} &bull; {route.orderType} #{route.orderNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-[#171C28] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
            <AdminClearanceFields
              endorsedDocsTo={name}
              endorsedDocsDepartment={department}
              endorsedDocsDate={date}
              checklist={checklist}
              routes={routes}
              onChangeName={setName}
              onChangeDepartment={setDepartment}
              onChangeDate={setDate}
              onChangeChecklist={setChecklist}
            />
          </div>

          {errorMsg && (
            <div className="mx-4 sm:mx-5 mb-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2 shrink-0">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Sticky Footer */}
          <div className="px-4 sm:px-5 py-3 border-t border-white/[0.07] bg-[#10141D] shrink-0 flex flex-wrap items-center justify-between gap-2">
            {isRouteEndorsed(route) ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleClearEndorsement}
                className="px-3 py-2 text-xs font-semibold text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 border border-rose-500/30 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Reset / Mark Not Endorsed
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">
                Select endorsed documents, recipient &amp; department.
              </span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-200 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 text-xs font-bold text-slate-950 bg-amber-400 hover:bg-amber-300 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{isSaving ? 'Saving...' : 'Save Document Endorsement'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

/* ============================================================================
 * COLLECTION CLEARANCE (ENDORSE COLLECTION)
 * ==========================================================================*/

interface CollectionClearanceFieldsProps {
  collectionSymbol: CheckOrXSymbol;
  endorsedCollectionTo: string;
  endorsedCollectionDepartment: CollectionDepartment | '';
  endorsedCollectionDate: string;
  routes?: DeliveryRoute[];
  onChangeSymbol: (val: CheckOrXSymbol) => void;
  onChangeName: (name: string) => void;
  onChangeDepartment: (dept: CollectionDepartment | '') => void;
  onChangeDate: (date: string) => void;
}

export const CollectionClearanceFields: React.FC<CollectionClearanceFieldsProps> = ({
  collectionSymbol,
  endorsedCollectionTo,
  endorsedCollectionDepartment,
  endorsedCollectionDate,
  routes = [],
  onChangeSymbol,
  onChangeName,
  onChangeDepartment,
  onChangeDate,
}) => {
  const [showNameSuggestions, setShowNameSuggestions] = useState(false);

  const collHistory = useMemo(
    () =>
      buildEndorsementHistory<CollectionDepartment>(routes, 'collection', COLLECTION_DEPARTMENTS),
    [routes]
  );

  const nameSuggestions = useMemo(() => {
    const q = endorsedCollectionTo.trim().toUpperCase();
    const filtered = q
      ? collHistory.recipients.filter(
          (r) => r.name.includes(q) || (r.department && r.department.toUpperCase().includes(q))
        )
      : collHistory.recipients;
    return filtered.slice(0, 8);
  }, [collHistory.recipients, endorsedCollectionTo]);

  const matchedRecipientDept = useMemo(() => {
    const q = endorsedCollectionTo.trim().toUpperCase();
    if (!q) return '';
    return collHistory.recipients.find((r) => r.name === q)?.department || '';
  }, [collHistory.recipients, endorsedCollectionTo]);

  const deptSuggestions = useMemo(() => {
    const list: Array<{ dept: CollectionDepartment; count: number; isRecipientMatch: boolean }> = [];
    const seen = new Set<CollectionDepartment>();
    if (matchedRecipientDept) {
      const stats = collHistory.departments.find((d) => d.dept === matchedRecipientDept);
      list.push({
        dept: matchedRecipientDept,
        count: stats?.count || 1,
        isRecipientMatch: true,
      });
      seen.add(matchedRecipientDept);
    }
    for (const d of collHistory.departments) {
      if (!seen.has(d.dept)) {
        list.push({ dept: d.dept, count: d.count, isRecipientMatch: false });
        seen.add(d.dept);
      }
    }
    return list;
  }, [collHistory.departments, matchedRecipientDept]);

  const handleSelectNameSuggestion = (entry: RecipientHistoryEntry<CollectionDepartment>) => {
    onChangeName(entry.name);
    if (entry.department) {
      onChangeDepartment(entry.department);
    }
    setShowNameSuggestions(false);
  };

  const toggleSymbol = (val: 'check' | 'x') => {
    onChangeSymbol(collectionSymbol === val ? '' : val);
  };

  return (
    <div className="space-y-3">
      {/* Checklist Row: COLLECTION - CHECK OR X (SYMBOL ONLY) */}
      <div className="space-y-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-teal-300 flex items-center gap-1.5">
          <ClipboardCheck className="h-3.5 w-3.5" />
          <span>Collection Checklist</span>
        </span>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
          <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tracking-wide">
            COLLECTION
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Collection Check"
              onClick={() => toggleSymbol('check')}
              className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                collectionSymbol === 'check'
                  ? 'bg-emerald-600 border-emerald-400 text-white'
                  : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-emerald-300 hover:border-emerald-500/40'
              }`}
            >
              <Check className="h-4 w-4 stroke-[3]" />
            </button>
            <button
              type="button"
              aria-label="Collection X"
              onClick={() => toggleSymbol('x')}
              className={`w-9 h-8 rounded-md border flex items-center justify-center font-bold text-sm transition-colors cursor-pointer ${
                collectionSymbol === 'x'
                  ? 'bg-rose-600 border-rose-400 text-white'
                  : 'bg-[#10141D] border-white/[0.08] text-slate-400 hover:text-rose-300 hover:border-rose-500/40'
              }`}
            >
              <X className="h-4 w-4 stroke-[3]" />
            </button>
          </div>
        </div>
      </div>

      {/* Endorse to + Department right below it + Date */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
        <div className="space-y-2">
          <div className="relative">
            <label className="block text-slate-300 font-semibold mb-1 text-[11px] flex items-center justify-between gap-1">
              <span className="flex items-center gap-1">
                <UserCheck className="h-3.5 w-3.5 text-teal-400" />
                <span>Endorse to:</span>
              </span>
              {collHistory.recipients.length > 0 && (
                <span className="text-[10px] text-teal-300/80 font-normal">
                  History suggestions enabled
                </span>
              )}
            </label>
            <input
              type="text"
              autoComplete="off"
              value={endorsedCollectionTo}
              onFocus={() => setShowNameSuggestions(true)}
              onBlur={() => setTimeout(() => setShowNameSuggestions(false), 150)}
              onChange={(e) => {
                const upper = e.target.value.toUpperCase();
                onChangeName(upper);
                setShowNameSuggestions(true);
                if (!endorsedCollectionDepartment) {
                  const exactMatch = collHistory.recipients.find((r) => r.name === upper.trim());
                  if (exactMatch?.department) {
                    onChangeDepartment(exactMatch.department);
                  }
                }
              }}
              placeholder="E.G. ANA REYES"
              className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 text-xs sm:text-sm uppercase focus:outline-none focus:border-teal-400"
            />
            {showNameSuggestions && nameSuggestions.length > 0 && (
              <div className="absolute z-30 left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-[#171C28] border border-teal-500/35 rounded-xl shadow-2xl divide-y divide-white/[0.06]">
                <div className="px-3 py-1.5 bg-[#0C0F16] text-[10px] font-semibold uppercase tracking-wider text-teal-300 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1">
                    <History className="h-3 w-3" />
                    <span>Previous Recipients</span>
                  </span>
                  <span className="text-slate-400 font-normal normal-case">Tap to auto-fill name &amp; dept</span>
                </div>
                {nameSuggestions.map((entry) => (
                  <button
                    key={`coll-sugg-${entry.name}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectNameSuggestion(entry);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-teal-500/15 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="text-xs font-semibold text-white truncate">
                      {entry.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {entry.department && (
                        <span className="px-1.5 py-0.5 rounded bg-teal-500/15 border border-teal-500/30 text-[10px] font-semibold text-teal-200">
                          {entry.department}
                        </span>
                      )}
                      {entry.count > 0 && (
                        <span className="text-[10px] font-mono text-slate-400">
                          {entry.count}x
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Department dropdown directly at the bottom of Endorse to */}
          <div>
            <label className="block text-slate-300 font-semibold mb-1 text-[11px] flex items-center gap-1">
              <Building2 className="h-3.5 w-3.5 text-teal-400" />
              <span>Department:</span>
            </label>
            <select
              value={endorsedCollectionDepartment}
              onChange={(e) =>
                onChangeDepartment(e.target.value as CollectionDepartment | '')
              }
              className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white font-semibold text-xs sm:text-sm focus:outline-none focus:border-teal-400"
            >
              <option value="">-- Select Department --</option>
              {COLLECTION_DEPARTMENTS.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
            {deptSuggestions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 mt-1.5">
                <span className="text-[10px] text-slate-400 mr-0.5">Suggested:</span>
                {deptSuggestions.map((item) => (
                  <button
                    key={`coll-dept-sugg-${item.dept}`}
                    type="button"
                    onClick={() => onChangeDepartment(item.dept)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition-colors cursor-pointer ${
                      endorsedCollectionDepartment === item.dept
                        ? 'bg-teal-500/20 border-teal-400 text-teal-200'
                        : item.isRecipientMatch
                        ? 'bg-teal-500/10 border-teal-500/35 text-teal-300 hover:bg-teal-500/20'
                        : 'bg-[#0C0F16] border-white/[0.08] text-slate-300 hover:border-teal-500/35 hover:text-teal-200'
                    }`}
                  >
                    <span>{item.dept}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <label className="block text-slate-300 font-semibold mb-1 text-[11px] flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5 text-teal-400" />
            <span>Endorsed Date:</span>
          </label>
          <input
            type="date"
            value={endorsedCollectionDate}
            onChange={(e) => onChangeDate(e.target.value)}
            className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white text-xs sm:text-sm"
          />
        </div>
      </div>
    </div>
  );
};

interface CollectionClearanceSummaryBadgeProps {
  symbol?: CheckOrXSymbol;
}

export const CollectionClearanceSummaryBadge: React.FC<CollectionClearanceSummaryBadgeProps> = ({
  symbol,
}) => {
  if (symbol !== 'check' && symbol !== 'x') return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      <span
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold ${
          symbol === 'check'
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
            : 'bg-rose-500/15 border-rose-500/35 text-rose-300'
        }`}
      >
        <span>COLLECTION:</span>
        {symbol === 'check' ? (
          <Check className="h-2.5 w-2.5 stroke-[3]" />
        ) : (
          <X className="h-2.5 w-2.5 stroke-[3]" />
        )}
      </span>
    </div>
  );
};

interface CollectionClearanceModalProps {
  route: DeliveryRoute;
  routes?: DeliveryRoute[];
  onClose: () => void;
  onSave: (updatedRoute: DeliveryRoute) => void | Promise<void>;
}

export const CollectionClearanceModal: React.FC<CollectionClearanceModalProps> = ({
  route,
  routes = [],
  onClose,
  onSave,
}) => {
  const [symbol, setSymbol] = useState<CheckOrXSymbol>(route.endorsedCollectionSymbol || '');
  const [name, setName] = useState(route.endorsedCollectionTo || '');
  const [department, setDepartment] = useState<CollectionDepartment | ''>(
    route.endorsedCollectionDepartment || ''
  );
  const [date, setDate] = useState(
    route.endorsedCollectionDate || new Date().toISOString().slice(0, 10)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSymbol(route.endorsedCollectionSymbol || '');
    setName(route.endorsedCollectionTo || '');
    setDepartment(route.endorsedCollectionDepartment || '');
    setDate(route.endorsedCollectionDate || new Date().toISOString().slice(0, 10));
    setErrorMsg(null);
    // Only reset local draft inputs when switching to a different route
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedName = name.trim().toUpperCase();
    if (symbol !== 'check' && symbol !== 'x' && !trimmedName && !department) {
      setErrorMsg(
        'Please mark Check or X, enter a recipient name, or select a department.'
      );
      return;
    }

    setIsSaving(true);
    try {
      await Promise.resolve(
        onSave({
          ...route,
          endorsedCollectionSymbol: symbol,
          endorsedCollectionTo: trimmedName,
          endorsedCollectionDepartment: department,
          endorsedCollectionDate: date || new Date().toISOString().slice(0, 10),
          updatedAt: new Date().toISOString(),
        })
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to save collection endorsement. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearCollection = async () => {
    setErrorMsg(null);
    setIsSaving(true);
    try {
      await Promise.resolve(
        onSave({
          ...route,
          endorsedCollectionSymbol: '',
          endorsedCollectionTo: '',
          endorsedCollectionDepartment: '',
          endorsedCollectionDate: '',
          updatedAt: new Date().toISOString(),
        })
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reset collection endorsement.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden"
      onClick={() => !isSaving && onClose()}
    >
      <div
        className="bg-[#10141D] border border-teal-500/30 rounded-xl w-full max-w-xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between bg-[#0C0F16] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-teal-500/15 border border-teal-500/30 flex items-center justify-center">
              <ShieldCheck className="h-4 w-4 text-teal-400" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Endorse Collection
              </h3>
              <p className="text-[11px] text-slate-400">
                {route.companyName} &bull; {route.orderType} #{route.orderNumber}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-[#171C28] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 min-h-0">
          <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
            <CollectionClearanceFields
              collectionSymbol={symbol}
              endorsedCollectionTo={name}
              endorsedCollectionDepartment={department}
              endorsedCollectionDate={date}
              routes={routes}
              onChangeSymbol={setSymbol}
              onChangeName={setName}
              onChangeDepartment={setDepartment}
              onChangeDate={setDate}
            />
          </div>

          {errorMsg && (
            <div className="mx-4 sm:mx-5 mb-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2 shrink-0">
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Sticky Footer */}
          <div className="px-4 sm:px-5 py-3 border-t border-white/[0.07] bg-[#10141D] shrink-0 flex flex-wrap items-center justify-between gap-2">
            {isCollectionEndorsed(route) ? (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleClearCollection}
                className="px-3 py-2 text-xs font-semibold text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 border border-rose-500/30 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Reset / Mark Not Endorsed
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">
                Mark Collection status, recipient &amp; department.
              </span>
            )}

            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="px-4 py-2 text-xs font-semibold text-slate-200 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 text-xs font-bold text-slate-950 bg-teal-400 hover:bg-teal-300 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{isSaving ? 'Saving...' : 'Save Collection Clearance'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
