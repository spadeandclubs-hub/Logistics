import React, { useState, useMemo } from 'react';
import {
  FileDown,
  TrendingUp,
  AlertTriangle,
  BarChart3,
  Users,
  Calendar,
  CheckCircle2,
  FileText,
  Filter,
  X,
} from 'lucide-react';
import {
  DeliveryRoute,
  DeliveryRemark,
  TeamMember,
  PositionType,
  TEAM_POSITIONS,
  REMARK_CONFIG,
  COMPLETED_STATUSES,
  DOC_TYPE_LABELS,
  DocType,
} from '../types/logistics';
import { exportDashboardPDF, DashboardMetrics } from '../utils/pdfGenerator';

interface DashboardProps {
  routes: DeliveryRoute[];
  teamMembers: TeamMember[];
  currentUserEmail: string;
  onNavigateToRoute: (routeId?: string) => void;
  onUpdateRoute: (route: DeliveryRoute) => Promise<void> | void;
}

type PeriodMode = 'all' | 'year' | 'month' | 'week' | 'day';

const ORDERED_STATUSES: DeliveryRemark[] = [
  'Scheduled',
  'Delivered',
  'Done Pull-out/Pick-up',
  'Done Collection',
  'Done Countering',
  'Done Del. c/o 3rd Party',
  'Done Pick-up c/o Sales/NTI Employee',
  'Done Pick-up c/o Client',
  'Delayed',
];

const RESOLVE_STATUS_OPTIONS: DeliveryRemark[] = [
  'Delayed',
  'Delivered',
  'Done Pull-out/Pick-up',
  'Done Collection',
  'Done Countering',
  'Done Del. c/o 3rd Party',
  'Done Pick-up c/o Sales/NTI Employee',
  'Done Pick-up c/o Client',
  'Scheduled',
  'In Transit',
];

const STATUS_BAR_HEX: Record<DeliveryRemark, string> = {
  'Scheduled': '#64748b',
  'Delivered': '#10b981',
  'Done Pull-out/Pick-up': '#f97316',
  'Done Collection': '#14b8a6',
  'Done Countering': '#6366f1',
  'Done Del. c/o 3rd Party': '#f59e0b',
  'Done Pick-up c/o Sales/NTI Employee': '#0ea5e9',
  'Done Pick-up c/o Client': '#a855f7',
  'Delayed': '#f43f5e',
  'In Transit': '#3b82f6',
};

const MONTH_SHORT_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_FULL_LABELS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const getISOWeekString = (dateStr: string): string => {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return '2026-W47';
  const [y, m, d] = parts;
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
};

const getWeekBounds = (weekStr: string): { start: string; end: string } | null => {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekStr);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (Number.isNaN(year) || Number.isNaN(week) || week < 1 || week > 53) return null;

  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4IsoDay = jan4.getUTCDay() || 7;
  const mondayWeek1 = new Date(jan4.getTime() - (jan4IsoDay - 1) * 86400000);
  const start = new Date(mondayWeek1.getTime() + (week - 1) * 7 * 86400000);
  const end = new Date(start.getTime() + 6 * 86400000);

  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
};

const formatShortDateLabel = (dateStr: string): string => {
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
};

export const Dashboard: React.FC<DashboardProps> = ({
  routes,
  teamMembers,
  currentUserEmail,
  onNavigateToRoute,
  onUpdateRoute,
}) => {
  const latestRouteDate = useMemo(() => {
    const valid = routes
      .map((r) => r.scheduleDate)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => b.localeCompare(a));
    return valid[0] || new Date().toISOString().slice(0, 10);
  }, [routes]);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    years.add(new Date().getFullYear().toString());
    routes.forEach((r) => {
      if (/^\d{4}/.test(r.scheduleDate)) {
        years.add(r.scheduleDate.slice(0, 4));
      }
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [routes]);

  // Global Dashboard Time Filter (All Time / Per Year / Per Month / Per Week / Per Day)
  const [periodMode, setPeriodMode] = useState<PeriodMode>('all');
  const [selectedYear, setSelectedYear] = useState<string>(() => latestRouteDate.slice(0, 4));
  const [selectedMonth, setSelectedMonth] = useState<string>(() => latestRouteDate.slice(0, 7));
  const [selectedWeek, setSelectedWeek] = useState<string>(() => getISOWeekString(latestRouteDate));
  const [selectedDay, setSelectedDay] = useState<string>(() => latestRouteDate);

  // Monthly Graph Year & Display Mode (% vs Count) + Selected Month Inspector
  const [chartYear, setChartYear] = useState<string>(() => latestRouteDate.slice(0, 4));
  const [chartMetricMode, setChartMetricMode] = useState<'percentage' | 'count'>('percentage');
  const [focusedMonthIdx, setFocusedMonthIdx] = useState<number>(() => {
    const m = Number(latestRouteDate.slice(5, 7));
    return Number.isNaN(m) || m < 1 || m > 12 ? 10 : m - 1;
  });

  // Personnel Position Filter & Search
  const [positionFilter, setPositionFilter] = useState<'all' | PositionType>('all');
  const [personnelSearch, setPersonnelSearch] = useState<string>('');
  const [isExporting, setIsExporting] = useState(false);

  // Resolve Delayed Route modal state
  const [resolvingRoute, setResolvingRoute] = useState<DeliveryRoute | null>(null);
  const [resolveStatus, setResolveStatus] = useState<DeliveryRemark>('Delayed');
  const [resolveNotes, setResolveNotes] = useState<string>('');
  const [resolveDate, setResolveDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [isResolving, setIsResolving] = useState<boolean>(false);

  const effectiveChartYear =
    periodMode === 'year'
      ? selectedYear
      : periodMode === 'month'
      ? selectedMonth.slice(0, 4)
      : periodMode === 'week'
      ? selectedWeek.slice(0, 4)
      : periodMode === 'day'
      ? selectedDay.slice(0, 4)
      : chartYear;

  const weekBounds = useMemo(() => getWeekBounds(selectedWeek), [selectedWeek]);

  // Filtered routes for the active Period Mode
  const filteredRoutes = useMemo(() => {
    if (periodMode === 'all') return routes;
    if (periodMode === 'year') {
      return routes.filter((r) => r.scheduleDate.startsWith(selectedYear));
    }
    if (periodMode === 'month') {
      return routes.filter((r) => r.scheduleDate.startsWith(selectedMonth));
    }
    if (periodMode === 'week') {
      if (!weekBounds) return routes;
      return routes.filter(
        (r) => r.scheduleDate >= weekBounds.start && r.scheduleDate <= weekBounds.end
      );
    }
    if (periodMode === 'day') {
      return routes.filter((r) => r.scheduleDate === selectedDay);
    }
    return routes;
  }, [routes, periodMode, selectedYear, selectedMonth, weekBounds, selectedDay]);

  const activePeriodLabel = useMemo(() => {
    if (periodMode === 'all') return 'All Time Records';
    if (periodMode === 'year') return `Year ${selectedYear}`;
    if (periodMode === 'month') {
      const [y, m] = selectedMonth.split('-').map(Number);
      const monthName = MONTH_FULL_LABELS[(m || 1) - 1] || selectedMonth;
      return `${monthName} ${y}`;
    }
    if (periodMode === 'week') {
      if (!weekBounds) return selectedWeek;
      return `${selectedWeek} (${formatShortDateLabel(weekBounds.start)} – ${formatShortDateLabel(weekBounds.end)})`;
    }
    return formatShortDateLabel(selectedDay);
  }, [periodMode, selectedYear, selectedMonth, selectedWeek, weekBounds, selectedDay]);

  // Summary of Status Counts & Percentages (exact sync with Scheduled Delivery Route)
  const statusSummary = useMemo(() => {
    const total = filteredRoutes.length;
    const counts: Record<DeliveryRemark, number> = {
      'Scheduled': 0,
      'Delivered': 0,
      'Done Pull-out/Pick-up': 0,
      'Done Collection': 0,
      'Done Countering': 0,
      'Done Del. c/o 3rd Party': 0,
      'Done Pick-up c/o Sales/NTI Employee': 0,
      'Done Pick-up c/o Client': 0,
      'Delayed': 0,
      'In Transit': 0,
    };

    filteredRoutes.forEach((r) => {
      if (counts[r.remarks] !== undefined) {
        counts[r.remarks]++;
      } else {
        counts['Scheduled']++;
      }
    });

    const items = ORDERED_STATUSES.map((status) => {
      const count = counts[status];
      const pctNum = total > 0 ? (count / total) * 100 : 0;
      return {
        status,
        count,
        pctNum,
        pctLabel: pctNum.toFixed(1),
      };
    });

    const completedCount = filteredRoutes.filter((r) => COMPLETED_STATUSES.includes(r.remarks)).length;
    const completionRate = total > 0 ? Math.round((completedCount / total) * 100) : 0;

    return { total, counts, items, completedCount, completionRate };
  }, [filteredRoutes]);

  // Metrics object for Export Dashboard PDF compatibility
  const metrics: DashboardMetrics = useMemo(() => {
    return {
      totalDelivered: statusSummary.counts['Delivered'],
      delayed: statusSummary.counts['Delayed'],
      delivered3rdParty: statusSummary.counts['Done Del. c/o 3rd Party'],
      pickupSales: statusSummary.counts['Done Pick-up c/o Sales/NTI Employee'],
      pickupClient: statusSummary.counts['Done Pick-up c/o Client'],
      inTransit: statusSummary.counts['In Transit'],
      scheduled: statusSummary.counts['Scheduled'],
      totalRoutes: statusSummary.total,
      completionRate: statusSummary.completionRate,
    };
  }, [statusSummary]);

  // Monthly Graph Data (Jan - Dec of effectiveChartYear) based on Summary of Status
  const monthlyChartData = useMemo(() => {
    const months = MONTH_SHORT_LABELS.map((shortLabel, idx) => {
      const monthKey = `${effectiveChartYear}-${String(idx + 1).padStart(2, '0')}`;
      const monthRoutes = routes.filter((r) => r.scheduleDate.startsWith(monthKey));
      const total = monthRoutes.length;

      const counts: Record<DeliveryRemark, number> = {
        'Scheduled': 0,
        'Delivered': 0,
        'Done Pull-out/Pick-up': 0,
        'Done Collection': 0,
        'Done Countering': 0,
        'Done Del. c/o 3rd Party': 0,
        'Done Pick-up c/o Sales/NTI Employee': 0,
        'Done Pick-up c/o Client': 0,
        'Delayed': 0,
        'In Transit': 0,
      };

      monthRoutes.forEach((r) => {
        if (counts[r.remarks] !== undefined) {
          counts[r.remarks]++;
        } else {
          counts['Scheduled']++;
        }
      });

      const completed = monthRoutes.filter((r) => COMPLETED_STATUSES.includes(r.remarks)).length;
      const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;

      const segments = ORDERED_STATUSES.map((status) => {
        const count = counts[status];
        const pct = total > 0 ? (count / total) * 100 : 0;
        return {
          status,
          count,
          pct,
          pctLabel: pct.toFixed(1),
        };
      });

      return {
        monthIndex: idx,
        monthKey,
        shortLabel,
        fullLabel: MONTH_FULL_LABELS[idx],
        total,
        completed,
        completionPct,
        counts,
        segments,
      };
    });

    const maxMonthTotal = Math.max(...months.map((m) => m.total), 1);
    return { months, maxMonthTotal };
  }, [routes, effectiveChartYear]);

  const focusedMonthData = monthlyChartData.months[focusedMonthIdx] || monthlyChartData.months[0];

  // Document Type Distribution (Retained)
  const docTypeStats = useMemo(() => {
    const counts: Record<DocType, number> = {
      DR: 0,
      SI: 0,
      CR: 0,
      RR: 0,
      RC: 0,
      LAF: 0,
      AR: 0,
      POR: 0,
      SAR: 0,
      'NO DOCS': 0,
    };
    filteredRoutes.forEach((r) => {
      if (r.items && r.items.length > 0) {
        r.items.forEach((it) => {
          if (it.documents && it.documents.length > 0) {
            it.documents.forEach((d) => {
              if (counts[d.docType] !== undefined) counts[d.docType]++;
            });
          } else if (it.docType && counts[it.docType] !== undefined) {
            counts[it.docType]++;
          }
        });
      } else if (r.documents && r.documents.length > 0) {
        r.documents.forEach((d) => {
          if (counts[d.docType] !== undefined) counts[d.docType]++;
        });
      } else if (counts[r.docType] !== undefined) {
        counts[r.docType]++;
      }
    });
    return counts;
  }, [filteredRoutes]);

  // Individual Personnel Performance across ALL Team Members, filterable by Position & Period
  const positionCounts = useMemo(() => {
    const map: Record<string, number> = { all: teamMembers.length };
    TEAM_POSITIONS.forEach((pos) => {
      map[pos] = teamMembers.filter((m) => m.position === pos).length;
    });
    return map;
  }, [teamMembers]);

  const personnelPerformance = useMemo(() => {
    const searchLower = personnelSearch.trim().toLowerCase();

    const membersFiltered = teamMembers.filter((m) => {
      const matchesPos = positionFilter === 'all' || m.position === positionFilter;
      const matchesSearch =
        !searchLower ||
        m.fullName.toLowerCase().includes(searchLower) ||
        m.position.toLowerCase().includes(searchLower) ||
        (m.vehicleAssigned && m.vehicleAssigned.toLowerCase().includes(searchLower));
      return matchesPos && matchesSearch;
    });

    return membersFiltered
      .map((member) => {
        const nameNorm = member.fullName.trim().toLowerCase();
        const memberRoutes = filteredRoutes.filter((r) => {
          const idMatch = r.assignedDriverId === member.id || r.assignedStaffId === member.id;
          const driverNameMatch =
            !r.assignedDriverId && r.assignedDriverName?.trim().toLowerCase() === nameNorm;
          const staffNameMatch =
            !r.assignedStaffId && r.assignedStaffName?.trim().toLowerCase() === nameNorm;
          return idMatch || driverNameMatch || staffNameMatch;
        });

        const total = memberRoutes.length;
        const counts: Record<DeliveryRemark, number> = {
          'Scheduled': 0,
          'Delivered': 0,
          'Done Pull-out/Pick-up': 0,
          'Done Collection': 0,
          'Done Countering': 0,
          'Done Del. c/o 3rd Party': 0,
          'Done Pick-up c/o Sales/NTI Employee': 0,
          'Done Pick-up c/o Client': 0,
          'Delayed': 0,
          'In Transit': 0,
        };

        memberRoutes.forEach((r) => {
          if (counts[r.remarks] !== undefined) {
            counts[r.remarks]++;
          } else {
            counts['Scheduled']++;
          }
        });

        const completed = memberRoutes.filter((r) => COMPLETED_STATUSES.includes(r.remarks)).length;
        const delayed = counts['Delayed'];
        const scheduled = counts['Scheduled'];
        const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

        return {
          member,
          total,
          completed,
          delayed,
          scheduled,
          completionRate,
          counts,
        };
      })
      .sort((a, b) => {
        if (b.total !== a.total) return b.total - a.total;
        if (b.completionRate !== a.completionRate) return b.completionRate - a.completionRate;
        return a.member.fullName.localeCompare(b.member.fullName);
      });
  }, [teamMembers, filteredRoutes, positionFilter, personnelSearch]);

  const delayedRoutes = useMemo(() => {
    return filteredRoutes.filter(
      (r) =>
        r.remarks === 'Delayed' &&
        !r.delayedResolved &&
        !r.resolvedDate &&
        !r.resolvedNotes
    );
  }, [filteredRoutes]);

  const handleExportPDF = () => {
    setIsExporting(true);
    try {
      exportDashboardPDF(metrics, filteredRoutes, activePeriodLabel, currentUserEmail);
    } catch (err) {
      console.error('PDF export error:', err);
    } finally {
      setIsExporting(false);
    }
  };

  const openResolveModal = (route: DeliveryRoute) => {
    setResolvingRoute(route);
    setResolveStatus('Delayed');
    setResolveNotes('');
    setResolveDate(new Date().toISOString().slice(0, 10));
    setResolveError(null);
  };

  const handleConfirmResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingRoute) return;
    setResolveError(null);
    setIsResolving(true);
    try {
      const trimmedNotes = resolveNotes.trim();
      const dateStr = resolveDate || new Date().toISOString().slice(0, 10);
      const resolutionEntry = trimmedNotes
        ? `[Resolved ${dateStr}]: ${trimmedNotes}`
        : `[Resolved ${dateStr}]: Resolved (Status: ${resolveStatus})`;
      const existingNotes = (resolvingRoute.notes || '').trim();
      const combinedNotes = existingNotes
        ? `${existingNotes}\n${resolutionEntry}`.slice(0, 2000)
        : resolutionEntry.slice(0, 2000);

      const updatedRoute: DeliveryRoute = {
        ...resolvingRoute,
        remarks: resolveStatus,
        delayedResolved: true,
        resolvedNotes: trimmedNotes || undefined,
        resolvedDate: dateStr,
        notes: combinedNotes,
        updatedAt: new Date().toISOString(),
      };

      await Promise.resolve(onUpdateRoute(updatedRoute));
      setResolvingRoute(null);
    } catch (err: any) {
      setResolveError(err?.message || 'Unable to resolve delayed route. Please try again.');
    } finally {
      setIsResolving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner & Global Time Period Controls */}
      <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Logistics Operations Dashboard
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Monthly status analytics, percentage distribution synced with Scheduled Delivery Route, and individual crew performance.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportPDF}
              disabled={isExporting}
              className="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="h-4 w-4" />
              <span>{isExporting ? 'Generating PDF...' : 'Export Dashboard PDF'}</span>
            </button>
          </div>
        </div>

        {/* Period Filter Bar: All Time / Per Year / Per Month / Per Week / Per Day */}
        <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 mr-1">
              <Calendar className="h-3.5 w-3.5 text-sky-400" />
              <span>Period Filter:</span>
            </span>

            <div className="inline-flex flex-wrap rounded-lg bg-[#0C0F16] p-1 border border-white/[0.07] text-xs font-medium gap-0.5">
              {(
                [
                  { id: 'all', label: 'All Time' },
                  { id: 'year', label: 'Per Year' },
                  { id: 'month', label: 'Per Month' },
                  { id: 'week', label: 'Per Week' },
                  { id: 'day', label: 'Per Day' },
                ] as { id: PeriodMode; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setPeriodMode(tab.id)}
                  className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    periodMode === tab.id
                      ? 'bg-sky-600 text-white font-semibold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {periodMode === 'year' && (
              <select
                value={selectedYear}
                onChange={(e) => {
                  setSelectedYear(e.target.value);
                  setChartYear(e.target.value);
                }}
                className="px-3 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs font-semibold text-sky-300 tabular-nums focus:outline-none focus:border-sky-500"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>
            )}

            {periodMode === 'month' && (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setSelectedMonth(e.target.value);
                  setChartYear(e.target.value.slice(0, 4));
                  const mIdx = Number(e.target.value.slice(5, 7)) - 1;
                  if (mIdx >= 0 && mIdx <= 11) setFocusedMonthIdx(mIdx);
                }}
                className="px-3 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs font-semibold text-sky-300 tabular-nums focus:outline-none focus:border-sky-500"
              />
            )}

            {periodMode === 'week' && (
              <input
                type="week"
                value={selectedWeek}
                onChange={(e) => {
                  if (e.target.value) setSelectedWeek(e.target.value);
                }}
                className="px-3 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs font-semibold text-sky-300 tabular-nums focus:outline-none focus:border-sky-500"
              />
            )}

            {periodMode === 'day' && (
              <input
                type="date"
                value={selectedDay}
                onChange={(e) => {
                  if (e.target.value) setSelectedDay(e.target.value);
                }}
                className="px-3 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs font-semibold text-sky-300 tabular-nums focus:outline-none focus:border-sky-500"
              />
            )}
          </div>

          <div className="text-xs text-slate-400 tabular-nums">
            Showing: <strong className="text-white">{activePeriodLabel}</strong> ({filteredRoutes.length}{' '}
            {filteredRoutes.length === 1 ? 'route' : 'routes'})
          </div>
        </div>
      </div>

      {/* Summary of Status KPI Cards (Synced with Scheduled Delivery Route) */}
      <div className="bg-[#10141D] rounded-xl p-4 sm:p-5 border border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Summary of Status &amp; Percentage Share
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {statusSummary.total} Total Routes &bull; {activePeriodLabel}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
          <div className="bg-sky-500/[0.08] border border-sky-500/30 rounded-lg px-3.5 py-2.5 flex flex-col justify-between">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-sky-300 truncate">
              All Status
            </div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-xl font-bold text-white tabular-nums">{statusSummary.total}</span>
              <span className="text-[11px] font-mono font-semibold text-sky-300 tabular-nums">
                {statusSummary.total > 0 ? '100.0%' : '0.0%'}
              </span>
            </div>
          </div>

          {statusSummary.items.map(({ status, count, pctLabel }) => {
            const cfg = REMARK_CONFIG[status];
            return (
              <div
                key={status}
                className="bg-[#0C0F16] border border-white/[0.07] rounded-lg px-3.5 py-2.5 flex flex-col justify-between hover:border-white/[0.14] transition-colors"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${cfg.dot}`}></span>
                  <span className="text-[11px] font-semibold text-slate-300 truncate" title={status}>
                    {status}
                  </span>
                </div>
                <div className="mt-1.5 flex items-baseline justify-between">
                  <span className="text-xl font-bold text-white tabular-nums">{count}</span>
                  <span className={`text-[11px] font-mono font-semibold tabular-nums ${cfg.text}`}>
                    {pctLabel}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* RETAINED: Fleet Operations Completion Rate Banner */}
      <div className="bg-[#10141D] text-white rounded-xl p-5 border border-white/[0.07] flex flex-col md:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-11 w-11 rounded-lg bg-[#171C28] text-sky-400 flex items-center justify-center border border-white/[0.08] shrink-0">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-base text-white flex flex-wrap items-center gap-2 tabular-nums">
              <span>Fleet Operations Completion Rate: {statusSummary.completionRate}%</span>
              <span className="text-xs text-slate-400 font-normal">
                &middot; Standard: &gt;95%
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
              {statusSummary.completedCount} of {statusSummary.total} dispatches executed across all channels.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="text-center sm:text-right">
            <div className="text-2xl font-bold text-white tabular-nums">{statusSummary.total}</div>
            <div className="text-[11px] text-slate-400 uppercase font-semibold tracking-wider">Total Scheduled</div>
          </div>
          <div className="h-8 w-px bg-white/[0.08]"></div>
          <div className="text-center sm:text-right">
            <div className="text-2xl font-bold text-amber-400 tabular-nums">{statusSummary.counts['Delayed']}</div>
            <div className="text-[11px] text-slate-400 uppercase font-semibold tracking-wider">Pending Delays</div>
          </div>
        </div>
      </div>

      {/* Monthly Graph Presentation (Per Month + Percentage based on Summary of Status) */}
      <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400 shrink-0">
              <BarChart3 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base">
                Monthly Status Graph &amp; Percentage Breakdown ({effectiveChartYear})
              </h3>
              <p className="text-xs text-slate-400">
                Jan–Dec stacked distribution aligned with Scheduled Delivery Route Summary of Status. Click any month column to inspect details.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {periodMode === 'all' && (
              <select
                value={chartYear}
                onChange={(e) => setChartYear(e.target.value)}
                className="px-2.5 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs font-semibold text-sky-300 tabular-nums focus:outline-none focus:border-sky-500"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    Year {yr}
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex rounded-lg bg-[#0C0F16] p-1 border border-white/[0.07] text-xs font-medium">
              <button
                type="button"
                onClick={() => setChartMetricMode('percentage')}
                className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                  chartMetricMode === 'percentage'
                    ? 'bg-[#171C28] text-sky-300 border border-white/[0.1] font-semibold'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Percentage (%)
              </button>
              <button
                type="button"
                onClick={() => setChartMetricMode('count')}
                className={`px-3 py-1 rounded-md transition-colors cursor-pointer ${
                  chartMetricMode === 'count'
                    ? 'bg-[#171C28] text-sky-300 border border-white/[0.1] font-semibold'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                Route Count
              </button>
            </div>
          </div>
        </div>

        {/* 12-Month Stacked Bar Chart */}
        <div className="bg-[#0C0F16] rounded-xl border border-white/[0.06] p-4">
          <div className="flex gap-3">
            {/* Y-Axis Labels */}
            <div className="flex flex-col justify-between text-[10px] font-mono text-slate-500 tabular-nums h-56 py-1 pr-1 shrink-0 text-right w-10">
              {chartMetricMode === 'percentage' ? (
                <>
                  <span>100%</span>
                  <span>75%</span>
                  <span>50%</span>
                  <span>25%</span>
                  <span>0%</span>
                </>
              ) : (
                <>
                  <span>{monthlyChartData.maxMonthTotal}</span>
                  <span>{Math.round(monthlyChartData.maxMonthTotal * 0.75)}</span>
                  <span>{Math.round(monthlyChartData.maxMonthTotal * 0.5)}</span>
                  <span>{Math.round(monthlyChartData.maxMonthTotal * 0.25)}</span>
                  <span>0</span>
                </>
              )}
            </div>

            {/* Plot Area */}
            <div className="flex-1 min-w-0 overflow-x-auto pb-1">
              <div className="relative min-w-[540px]">
              {/* Horizontal Reference Grid Lines */}
              <div className="absolute inset-0 flex flex-col justify-between pointer-events-none h-56 py-1">
                {[0, 1, 2, 3, 4].map((lineIdx) => (
                  <div
                    key={lineIdx}
                    className={`w-full border-b ${
                      lineIdx === 4 ? 'border-white/[0.12]' : 'border-white/[0.05] border-dashed'
                    }`}
                  />
                ))}
              </div>

              {/* 12 Month Columns */}
              <div className="relative z-10 grid grid-cols-12 gap-1.5 sm:gap-2.5 h-56 items-end pt-4 pb-1">
                {monthlyChartData.months.map((m) => {
                  const isFocused = focusedMonthIdx === m.monthIndex;
                  const barHeightPct =
                    m.total === 0
                      ? 0
                      : chartMetricMode === 'percentage'
                      ? 100
                      : Math.max(8, (m.total / monthlyChartData.maxMonthTotal) * 100);

                  return (
                    <button
                      key={m.monthKey}
                      type="button"
                      onClick={() => setFocusedMonthIdx(m.monthIndex)}
                      className={`group h-full flex flex-col justify-end items-center cursor-pointer rounded-md px-0.5 transition-colors ${
                        isFocused ? 'bg-white/[0.04]' : 'hover:bg-white/[0.02]'
                      }`}
                      title={`${m.fullLabel} ${effectiveChartYear}: ${m.total} routes (${m.completionPct}% completed)`}
                    >
                      {/* Top value readout */}
                      <span className="text-[9px] font-mono tabular-nums text-slate-300 mb-1 leading-none">
                        {m.total > 0
                          ? chartMetricMode === 'percentage'
                            ? `${m.completionPct}%`
                            : m.total
                          : '—'}
                      </span>

                      {/* Bar Container */}
                      <div className="w-full max-w-[34px] flex-1 flex items-end justify-center">
                        {m.total > 0 ? (
                          <div
                            style={{ height: `${barHeightPct}%` }}
                            className={`w-full rounded-t-md overflow-hidden flex flex-col-reverse border transition-all ${
                              isFocused
                                ? 'border-sky-400 ring-1 ring-sky-400/40'
                                : 'border-white/[0.12] group-hover:border-white/30'
                            }`}
                          >
                            {m.segments.map((seg) =>
                              seg.count > 0 ? (
                                <div
                                  key={seg.status}
                                  style={{
                                    height: `${seg.pct}%`,
                                    backgroundColor: STATUS_BAR_HEX[seg.status],
                                  }}
                                  className="w-full transition-opacity group-hover:opacity-95"
                                  title={`${seg.status}: ${seg.count} (${seg.pctLabel}%)`}
                                />
                              ) : null
                            )}
                          </div>
                        ) : (
                          <div className="w-full h-1 rounded-sm bg-white/[0.05]" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* X-Axis Month Labels */}
              <div className="grid grid-cols-12 gap-1.5 sm:gap-2.5 mt-1.5">
                {monthlyChartData.months.map((m) => {
                  const isFocused = focusedMonthIdx === m.monthIndex;
                  return (
                    <button
                      key={`lbl-${m.monthKey}`}
                      type="button"
                      onClick={() => setFocusedMonthIdx(m.monthIndex)}
                      className={`text-center text-[10px] sm:text-[11px] font-semibold py-0.5 rounded cursor-pointer transition-colors ${
                        isFocused
                          ? 'text-sky-300 bg-sky-500/15'
                          : m.total > 0
                          ? 'text-slate-300 hover:text-white'
                          : 'text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {m.shortLabel}
                    </button>
                  );
                })}
              </div>
              </div>
            </div>
          </div>

          {/* Focused Month Detailed Status & Percentage Strip */}
          <div className="mt-4 pt-3.5 border-t border-white/[0.06] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-white">
                  {focusedMonthData.fullLabel} {effectiveChartYear} Breakdown
                </span>
                <span className="text-[11px] font-mono text-sky-300 bg-sky-500/10 px-2 py-0.5 rounded border border-sky-500/25 tabular-nums">
                  {focusedMonthData.total} {focusedMonthData.total === 1 ? 'Route' : 'Routes'}
                </span>
              </div>
              <span className="text-[11px] text-slate-400 tabular-nums">
                Completion Rate:{' '}
                <strong className={focusedMonthData.completionPct >= 95 ? 'text-emerald-400' : 'text-sky-300'}>
                  {focusedMonthData.completionPct}%
                </strong>{' '}
                ({focusedMonthData.completed} completed)
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {focusedMonthData.segments.map((seg) => {
                const cfg = REMARK_CONFIG[seg.status];
                return (
                  <div
                    key={`month-seg-${seg.status}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#10141D] border border-white/[0.06]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: STATUS_BAR_HEX[seg.status] }}
                      />
                      <span className="text-[11px] text-slate-300 truncate" title={seg.status}>
                        {seg.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono font-semibold text-white shrink-0 tabular-nums">
                      {seg.count}{' '}
                      <span className={`${cfg.text} font-normal`}>({seg.pctLabel}%)</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Overall Status Share + RETAINED Volume by Document Type */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Status Percentage Share Bar & Legend */}
        <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="font-bold text-white text-base">
                  Status Percentage Share ({activePeriodLabel})
                </h3>
                <p className="text-xs text-slate-400">
                  Proportional distribution across all Summary of Status categories
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {statusSummary.total} Routes
              </span>
            </div>

            <div className="h-5 w-full bg-[#0C0F16] rounded-lg overflow-hidden flex border border-white/[0.07] my-4">
              {statusSummary.total > 0 ? (
                statusSummary.items.map(({ status, count, pctNum, pctLabel }) =>
                  count > 0 ? (
                    <div
                      key={status}
                      style={{
                        width: `${pctNum}%`,
                        backgroundColor: STATUS_BAR_HEX[status],
                      }}
                      className="h-full transition-all"
                      title={`${status}: ${count} (${pctLabel}%)`}
                    />
                  ) : null
                )
              ) : (
                <div className="w-full bg-[#0C0F16] flex items-center justify-center text-[11px] text-slate-500">
                  No routes recorded in this filter
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-4">
              {statusSummary.items.map(({ status, count, pctLabel }) => (
                <div
                  key={`share-${status}`}
                  className="flex items-center justify-between p-2.5 rounded-lg bg-[#0C0F16] border border-white/[0.06]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: STATUS_BAR_HEX[status] }}
                    />
                    <span className="text-xs font-medium text-slate-300 truncate" title={status}>
                      {status}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-white tabular-nums shrink-0 ml-2">
                    {count}{' '}
                    <span className="text-slate-400 font-normal">({pctLabel}%)</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* RETAINED: Graph 2: Volume by Document Type */}
        <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 text-sky-400 shrink-0" />
                <div>
                  <h3 className="font-bold text-white text-base">Volume by Document Type</h3>
                  <p className="text-xs text-slate-400">
                    DR, SI, CR, RR, RC, LAF, AR, POR, and SAR paperwork distribution
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                10 Document Types
              </span>
            </div>

            <div className="space-y-2.5">
              {(['DR', 'SI', 'CR', 'RR', 'RC', 'LAF', 'AR', 'POR', 'SAR', 'NO DOCS'] as DocType[]).map((docCode) => {
                const count = docTypeStats[docCode];
                const maxCount = Math.max(...Object.values(docTypeStats), 1);
                const percent = Math.round((count / maxCount) * 100);
                const info = DOC_TYPE_LABELS[docCode];

                return (
                  <div key={docCode} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded font-mono font-bold text-[11px] border ${info.color}`}>
                          {docCode}
                        </span>
                        <span className="text-slate-300 font-medium hidden sm:inline">{info.name}</span>
                      </div>
                      <span className="font-semibold text-white tabular-nums">
                        {count} <span className="text-slate-500 font-normal">orders</span>
                      </span>
                    </div>

                    <div className="h-2 w-full bg-[#0C0F16] rounded-full overflow-hidden border border-white/[0.06]">
                      <div
                        style={{ width: `${percent}%` }}
                        className={`h-full rounded-full transition-all duration-500 ${
                          docCode === 'DR'
                            ? 'bg-sky-500'
                            : docCode === 'SI'
                            ? 'bg-emerald-500'
                            : docCode === 'CR'
                            ? 'bg-indigo-500'
                            : docCode === 'RR'
                            ? 'bg-teal-500'
                            : docCode === 'RC'
                            ? 'bg-orange-500'
                            : docCode === 'LAF'
                            ? 'bg-amber-500'
                            : docCode === 'AR'
                            ? 'bg-purple-500'
                            : docCode === 'POR'
                            ? 'bg-rose-500'
                            : docCode === 'SAR'
                            ? 'bg-cyan-500'
                            : 'bg-slate-400'
                        }`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Individual Performance of All Personnel (Filterable by Position & Year/Month/Week/Day) */}
      <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="h-9 w-9 rounded-lg bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center text-indigo-400 shrink-0">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base">
                Individual Personnel Performance ({personnelPerformance.length} Personnel)
              </h3>
              <p className="text-xs text-slate-400">
                Complete crew activity &amp; fulfillment rate for <strong className="text-slate-200">{activePeriodLabel}</strong>, filterable by position.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={personnelSearch}
              onChange={(e) => setPersonnelSearch(e.target.value)}
              placeholder="Filter personnel name..."
              className="px-3 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 w-44 sm:w-52"
            />
          </div>
        </div>

        {/* Position Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1 mr-1">
            <Filter className="h-3 w-3 text-sky-400" />
            <span>Position:</span>
          </span>

          <button
            type="button"
            onClick={() => setPositionFilter('all')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
              positionFilter === 'all'
                ? 'bg-sky-600 text-white border-sky-500'
                : 'bg-[#0C0F16] text-slate-300 border-white/[0.08] hover:border-white/[0.18]'
            }`}
          >
            All Positions ({positionCounts['all']})
          </button>

          {TEAM_POSITIONS.map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() => setPositionFilter(positionFilter === pos ? 'all' : pos)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums ${
                positionFilter === pos
                  ? 'bg-sky-600 text-white border-sky-500'
                  : 'bg-[#0C0F16] text-slate-300 border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              {pos} ({positionCounts[pos] || 0})
            </button>
          ))}
        </div>

        {/* Mobile Personnel Performance Cards (< md) */}
        <div className="md:hidden space-y-3">
          {personnelPerformance.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400 bg-[#0C0F16] rounded-lg border border-white/[0.06]">
              No personnel match the selected position or search filter.
            </div>
          ) : (
            personnelPerformance.map(
              ({ member, total, completed, scheduled, delayed, completionRate, counts }) => {
                const initials = member.fullName
                  .split(/\s+/)
                  .map((n) => n[0])
                  .filter(Boolean)
                  .slice(0, 2)
                  .join('')
                  .toUpperCase();
                const activeStatusBadges = ORDERED_STATUSES.filter((st) => counts[st] > 0);

                return (
                  <div
                    key={`mob-perf-${member.id}`}
                    className="bg-[#0C0F16] rounded-xl border border-white/[0.07] p-3.5 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="h-9 w-9 rounded-lg bg-[#171C28] text-sky-400 border border-white/[0.08] flex items-center justify-center text-xs font-bold shrink-0">
                          {initials || 'NT'}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{member.fullName}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                            <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#10141D] text-sky-300 border border-white/[0.08]">
                              {member.position}
                            </span>
                            {member.vehicleAssigned && (
                              <span className="text-[10px] text-slate-400 truncate">
                                {member.vehicleAssigned}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          className={`text-sm font-bold tabular-nums ${
                            total === 0
                              ? 'text-slate-500'
                              : completionRate >= 95
                              ? 'text-emerald-400'
                              : 'text-sky-300'
                          }`}
                        >
                          {total > 0 ? `${completionRate}%` : '—'}
                        </div>
                        <div className="text-[10px] text-slate-500">Completion</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-center bg-[#10141D] rounded-lg p-2 border border-white/[0.06]">
                      <div>
                        <div className="text-[10px] text-slate-400">Assigned</div>
                        <div className="font-bold text-slate-200 tabular-nums">{total}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Done</div>
                        <div className="font-semibold text-emerald-400 tabular-nums">{completed}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Sched.</div>
                        <div className="font-medium text-slate-300 tabular-nums">{scheduled}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400">Delayed</div>
                        <div className="font-semibold text-rose-400 tabular-nums">{delayed}</div>
                      </div>
                    </div>

                    {total > 0 ? (
                      <div className="space-y-1.5">
                        <div className="h-2 w-full bg-[#10141D] rounded-full overflow-hidden flex border border-white/[0.06]">
                          {ORDERED_STATUSES.map((st) =>
                            counts[st] > 0 ? (
                              <div
                                key={st}
                                style={{
                                  width: `${(counts[st] / total) * 100}%`,
                                  backgroundColor: STATUS_BAR_HEX[st],
                                }}
                              />
                            ) : null
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {activeStatusBadges.map((st) => {
                            const cfg = REMARK_CONFIG[st];
                            return (
                              <span
                                key={st}
                                className={`text-[10px] px-1.5 py-0.5 rounded border ${cfg.bg} ${cfg.text} ${cfg.border} tabular-nums`}
                              >
                                {st}: {counts[st]}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-500 italic">No assigned routes in this period</div>
                    )}
                  </div>
                );
              }
            )
          )}
        </div>

        {/* Personnel Performance Table (Tablet & Desktop >= md) */}
        <div className="hidden md:block overflow-x-auto rounded-lg border border-white/[0.06]">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#0C0F16] text-slate-400 border-b border-white/[0.07] font-semibold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Personnel</th>
                <th className="py-3 px-3">Position</th>
                <th className="py-3 px-3 text-center">Assigned</th>
                <th className="py-3 px-3 text-center">Completed</th>
                <th className="py-3 px-3 text-center">Scheduled</th>
                <th className="py-3 px-3 text-center">Delayed</th>
                <th className="py-3 px-4 min-w-[200px]">Status Distribution</th>
                <th className="py-3 px-4">Completion Rate</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {personnelPerformance.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    No personnel match the selected position or search filter.
                  </td>
                </tr>
              ) : (
                personnelPerformance.map(
                  ({ member, total, completed, scheduled, delayed, completionRate, counts }) => {
                    const initials = member.fullName
                      .split(/\s+/)
                      .map((n) => n[0])
                      .filter(Boolean)
                      .slice(0, 2)
                      .join('')
                      .toUpperCase();

                    const activeStatusBadges = ORDERED_STATUSES.filter((st) => counts[st] > 0);

                    return (
                      <tr key={member.id} className="hover:bg-[#171C28]/60 transition-colors">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="h-8 w-8 rounded-lg bg-[#171C28] text-sky-400 border border-white/[0.08] flex items-center justify-center text-[11px] font-bold shrink-0">
                              {initials || 'NT'}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{member.fullName}</div>
                              {member.vehicleAssigned && (
                                <div className="text-[10px] text-slate-400 truncate max-w-[200px]">
                                  {member.vehicleAssigned}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <span className="inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#0C0F16] text-sky-300 border border-white/[0.08] whitespace-nowrap">
                            {member.position}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center font-bold text-slate-200 tabular-nums">
                          {total}
                        </td>
                        <td className="py-3 px-3 text-center font-semibold text-emerald-400 tabular-nums">
                          {completed}
                        </td>
                        <td className="py-3 px-3 text-center font-medium text-slate-300 tabular-nums">
                          {scheduled}
                        </td>
                        <td className="py-3 px-3 text-center font-semibold text-rose-400 tabular-nums">
                          {delayed}
                        </td>
                        <td className="py-3 px-4">
                          {total > 0 ? (
                            <div className="space-y-1.5">
                              <div className="h-2 w-full bg-[#0C0F16] rounded-full overflow-hidden flex border border-white/[0.06]">
                                {ORDERED_STATUSES.map((st) =>
                                  counts[st] > 0 ? (
                                    <div
                                      key={st}
                                      style={{
                                        width: `${(counts[st] / total) * 100}%`,
                                        backgroundColor: STATUS_BAR_HEX[st],
                                      }}
                                      title={`${st}: ${counts[st]} (${Math.round((counts[st] / total) * 100)}%)`}
                                    />
                                  ) : null
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {activeStatusBadges.map((st) => {
                                  const cfg = REMARK_CONFIG[st];
                                  return (
                                    <span
                                      key={st}
                                      className={`text-[10px] px-1.5 py-0.5 rounded border ${cfg.bg} ${cfg.text} ${cfg.border} tabular-nums`}
                                    >
                                      {st}: {counts[st]}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-500 italic">No assigned routes</span>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-24 bg-[#0C0F16] h-2 rounded-full overflow-hidden border border-white/[0.07]">
                              <div
                                style={{ width: `${completionRate}%` }}
                                className={`h-full rounded-full ${
                                  completionRate >= 95
                                    ? 'bg-emerald-500'
                                    : completionRate >= 70
                                    ? 'bg-sky-500'
                                    : completionRate > 0
                                    ? 'bg-amber-500'
                                    : 'bg-slate-700'
                                }`}
                              />
                            </div>
                            <span
                              className={`font-semibold tabular-nums ${
                                total === 0
                                  ? 'text-slate-500'
                                  : completionRate >= 95
                                  ? 'text-emerald-400'
                                  : 'text-slate-200'
                              }`}
                            >
                              {total > 0 ? `${completionRate}%` : '—'}
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                )
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delayed Dispatch Action Section */}
      {delayedRoutes.length > 0 && (
        <div className="bg-[#10141D] border border-rose-500/25 rounded-xl p-5">
          <div className="flex items-center gap-2.5 mb-3">
            <div className="h-8 w-8 rounded-lg bg-rose-500/10 text-rose-400 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-bold text-rose-200 text-sm tabular-nums">
                Attention Required: {delayedRoutes.length} Delivery Route(s) Delayed
              </h3>
              <p className="text-xs text-slate-400">
                These deliveries require operational escalation, gate clearance, or revised schedule coordination.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            {delayedRoutes.map((route) => (
              <div
                key={route.id}
                className="bg-[#0C0F16] p-3.5 rounded-lg border border-white/[0.07] flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-bold text-white">{route.companyName}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
                      Delayed
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-1 line-clamp-1">{route.purposeItemDescription}</p>
                  <p className="text-[11px] text-rose-300/90 font-medium mt-1.5 bg-rose-500/10 px-2 py-1.5 rounded-md border border-rose-500/20">
                    Reason: {route.delayedReason || route.notes || 'Awaiting bay release or gate entry clearance.'}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 mt-3 pt-2 border-t border-white/[0.06]">
                  <span className="truncate">
                    Driver: <strong className="text-slate-200">{route.assignedDriverName}</strong>
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openResolveModal(route)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Resolve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigateToRoute(route.id)}
                      className="text-xs text-sky-400 hover:text-sky-300 font-semibold hover:underline cursor-pointer"
                    >
                      View in Routes &rarr;
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Resolve Delayed Delivery Route Modal */}
      {resolvingRoute && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-hidden"
          onClick={() => !isResolving && setResolvingRoute(null)}
        >
          <div
            className="bg-[#10141D] border border-emerald-500/30 rounded-xl w-full max-w-lg max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between bg-[#0C0F16] shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-white truncate">
                    Resolve Delayed Delivery Route
                  </h3>
                  <p className="text-[11px] text-slate-400 truncate">
                    {resolvingRoute.companyName} &bull; {resolvingRoute.orderType} #{resolvingRoute.orderNumber}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isResolving}
                onClick={() => setResolvingRoute(null)}
                className="p-1.5 text-slate-400 hover:text-white hover:bg-[#171C28] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmResolve} className="flex flex-col flex-1 min-h-0">
              <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 text-xs">
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-200 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-rose-400">
                    Current Delay Reason
                  </div>
                  <div className="text-xs font-medium">
                    {resolvingRoute.delayedReason || resolvingRoute.notes || 'Awaiting bay release or gate entry clearance.'}
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1.5 text-xs">
                    Update Status To:
                  </label>
                  <select
                    value={resolveStatus}
                    onChange={(e) => setResolveStatus(e.target.value as DeliveryRemark)}
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white font-semibold text-xs sm:text-sm focus:outline-none focus:border-emerald-500"
                  >
                    {RESOLVE_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st === 'Delayed' ? 'Delayed (Keep Delayed Status)' : st}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Resolving removes this route from Attention Required while keeping its status as Delayed unless changed.
                  </p>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1.5 text-xs">
                    Resolution Details / Remarks:
                  </label>
                  <textarea
                    rows={3}
                    value={resolveNotes}
                    onChange={(e) => setResolveNotes(e.target.value)}
                    placeholder="Enter resolution notes, action taken, or remarks..."
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 text-xs sm:text-sm focus:outline-none focus:border-emerald-500 resize-y"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1.5 text-xs">
                    Resolution Date:
                  </label>
                  <input
                    type="date"
                    value={resolveDate}
                    onChange={(e) => setResolveDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white font-mono text-xs sm:text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {resolveError && (
                <div className="mx-4 sm:mx-5 mb-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2 shrink-0">
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                  <span>{resolveError}</span>
                </div>
              )}

              <div className="px-4 sm:px-5 py-3 border-t border-white/[0.07] bg-[#10141D] shrink-0 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isResolving}
                  onClick={() => setResolvingRoute(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-200 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResolving}
                  className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{isResolving ? 'Updating...' : 'Save & Resolve'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
