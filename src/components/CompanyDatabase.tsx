import React, { useState, useMemo, useTransition } from 'react';
import {
  Building2,
  Plus,
  Search,
  MapPin,
  Phone,
  User,
  Edit3,
  Trash2,
  Eye,
  X,
  RefreshCw,
  CheckCircle2,
  CalendarDays,
  AlertCircle,
} from 'lucide-react';
import { CompanyRecord, DeliveryRoute, REMARK_CONFIG } from '../types/logistics';
import { buildCompanyIdFromName, normalizeCompanyKey } from '../utils/companyDb';

interface CompanyDatabaseProps {
  companies: CompanyRecord[];
  routes: DeliveryRoute[];
  onAddCompany: (company: CompanyRecord) => void;
  onUpdateCompany: (company: CompanyRecord) => void;
  onDeleteCompany: (id: string) => void;
  onSyncFromRoutes: () => number | Promise<number>;
  onNavigateToRoute?: (routeId?: string) => void;
}

export const CompanyDatabase: React.FC<CompanyDatabaseProps> = ({
  companies,
  routes,
  onAddCompany,
  onUpdateCompany,
  onDeleteCompany,
  onSyncFromRoutes,
  onNavigateToRoute,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [deferredSearch, setDeferredSearch] = useState('');
  const [, startTransition] = useTransition();
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingCompany, setEditingCompany] = useState<CompanyRecord | null>(null);
  const [viewingCompanyId, setViewingCompanyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [formData, setFormData] = useState<{
    companyName: string;
    address: string;
    contactPerson1: string;
    contactNumber1: string;
    contactPerson2: string;
    contactNumber2: string;
  }>({
    companyName: '',
    address: '',
    contactPerson1: '',
    contactNumber1: '',
    contactPerson2: '',
    contactNumber2: '',
  });

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    startTransition(() => {
      setDeferredSearch(val);
    });
  };

  // Count and collect linked delivery routes per normalized company name
  const routesByCompanyKey = useMemo(() => {
    const map = new Map<string, DeliveryRoute[]>();
    routes.forEach((route) => {
      const seenInRoute = new Set<string>();
      const primaryKey = normalizeCompanyKey(route.companyName);
      if (primaryKey) {
        seenInRoute.add(primaryKey);
        const arr = map.get(primaryKey) || [];
        arr.push(route);
        map.set(primaryKey, arr);
      }
      route.items?.forEach((it) => {
        const itemKey = normalizeCompanyKey(it.companyName);
        if (itemKey && !seenInRoute.has(itemKey)) {
          seenInRoute.add(itemKey);
          const arr = map.get(itemKey) || [];
          arr.push(route);
          map.set(itemKey, arr);
        }
      });
    });
    return map;
  }, [routes]);

  const filteredCompanies = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    const list = companies.filter((c) => {
      if (!q) return true;
      return (
        c.companyName.toLowerCase().includes(q) ||
        (c.address || '').toLowerCase().includes(q) ||
        (c.contactPerson1 || '').toLowerCase().includes(q) ||
        (c.contactNumber1 || '').toLowerCase().includes(q) ||
        (c.contactPerson2 || '').toLowerCase().includes(q) ||
        (c.contactNumber2 || '').toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => a.companyName.localeCompare(b.companyName));
  }, [companies, deferredSearch]);

  const stats = useMemo(() => {
    const total = companies.length;
    const withAddress = companies.filter((c) => Boolean(c.address?.trim())).length;
    const withContacts = companies.filter(
      (c) =>
        Boolean(c.contactPerson1?.trim()) ||
        Boolean(c.contactNumber1?.trim()) ||
        Boolean(c.contactPerson2?.trim()) ||
        Boolean(c.contactNumber2?.trim())
    ).length;
    return { total, withAddress, withContacts };
  }, [companies]);

  const viewingCompany = useMemo(
    () => (viewingCompanyId ? companies.find((c) => c.id === viewingCompanyId) || null : null),
    [companies, viewingCompanyId]
  );

  const handleOpenAdd = () => {
    setEditingCompany(null);
    setFormError(null);
    setFormData({
      companyName: '',
      address: '',
      contactPerson1: '',
      contactNumber1: '',
      contactPerson2: '',
      contactNumber2: '',
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (company: CompanyRecord) => {
    setEditingCompany(company);
    setFormError(null);
    setFormData({
      companyName: company.companyName || '',
      address: company.address || '',
      contactPerson1: company.contactPerson1 || '',
      contactNumber1: company.contactNumber1 || '',
      contactPerson2: company.contactPerson2 || '',
      contactNumber2: company.contactNumber2 || '',
    });
    setIsFormOpen(true);
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const upperName = formData.companyName.trim().toUpperCase();
    if (!upperName) {
      setFormError('Company Name / Client is required.');
      return;
    }

    const normalizedKey = normalizeCompanyKey(upperName);
    const duplicate = companies.find(
      (c) =>
        normalizeCompanyKey(c.companyName) === normalizedKey &&
        (!editingCompany || c.id !== editingCompany.id)
    );
    if (duplicate) {
      setFormError(`"${upperName}" already exists in the Company Database.`);
      return;
    }

    const nowIso = new Date().toISOString();
    const record: CompanyRecord = {
      id: editingCompany?.id || buildCompanyIdFromName(upperName),
      companyName: upperName,
      address: formData.address.trim().toUpperCase(),
      contactPerson1: formData.contactPerson1.trim().toUpperCase(),
      contactNumber1: formData.contactNumber1.trim().toUpperCase(),
      contactPerson2: formData.contactPerson2.trim().toUpperCase(),
      contactNumber2: formData.contactNumber2.trim().toUpperCase(),
      createdAt: editingCompany?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    if (editingCompany) {
      onUpdateCompany(record);
    } else {
      onAddCompany(record);
    }
    setIsFormOpen(false);
  };

  const handleTriggerSyncFromRoutes = async () => {
    const count = await Promise.resolve(onSyncFromRoutes());
    setSyncMessage(
      count > 0
        ? `Synced ${count} company ${count === 1 ? 'record' : 'records'} from Scheduled Delivery Routes.`
        : 'Company Database is already up to date with all Scheduled Delivery Routes.'
    );
    setTimeout(() => setSyncMessage(null), 4000);
  };

  return (
    <div className="space-y-5 text-slate-100">
      {/* Top Banner & Actions */}
      <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Company Database
            </h1>
            <span className="text-[11px] font-semibold bg-sky-500/10 text-sky-300 px-2.5 py-0.5 rounded-md border border-sky-500/25 tabular-nums">
              {stats.total} {stats.total === 1 ? 'Company' : 'Companies'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Client directory auto-built from Scheduled Delivery Routes. Provides instant Company Name, Delivery Address, and Contact suggestions when scheduling routes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleTriggerSyncFromRoutes()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-[#171C28] hover:bg-[#1E2535] text-emerald-300 border border-emerald-500/30 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            title="Scan all Scheduled Delivery Routes and sync companies, addresses & contacts"
          >
            <RefreshCw className="h-4 w-4 text-emerald-400" />
            <span>Sync from Routes</span>
          </button>

          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add Company</span>
          </button>
        </div>
      </div>

      {syncMessage && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{syncMessage}</span>
        </div>
      )}

      {/* Summary Cards + Search Bar */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="bg-[#10141D] rounded-xl p-3.5 border border-white/[0.07] flex items-center justify-between">
          <div>
            <span className="text-[11px] font-medium text-slate-400 block">Total Companies</span>
            <span className="text-xl font-bold text-white tabular-nums">{stats.total}</span>
          </div>
          <div className="h-9 w-9 rounded-lg bg-sky-500/10 border border-sky-500/25 flex items-center justify-center text-sky-400">
            <Building2 className="h-4 w-4" />
          </div>
        </div>

        <div className="bg-[#10141D] rounded-xl p-3.5 border border-white/[0.07] flex items-center justify-between">
          <div>
            <span className="text-[11px] font-medium text-slate-400 block">With Delivery Address</span>
            <span className="text-xl font-bold text-emerald-300 tabular-nums">{stats.withAddress}</span>
          </div>
          <div className="h-9 w-9 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
            <MapPin className="h-4 w-4" />
          </div>
        </div>

        <div className="bg-[#10141D] rounded-xl p-3.5 border border-white/[0.07] flex items-center justify-between">
          <div>
            <span className="text-[11px] font-medium text-slate-400 block">With Contact Details</span>
            <span className="text-xl font-bold text-indigo-300 tabular-nums">{stats.withContacts}</span>
          </div>
          <div className="h-9 w-9 rounded-lg bg-indigo-500/10 border border-indigo-500/25 flex items-center justify-center text-indigo-400">
            <Phone className="h-4 w-4" />
          </div>
        </div>

        <div className="bg-[#10141D] rounded-xl p-3.5 border border-white/[0.07] flex items-center">
          <div className="relative w-full">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search company, address, contact..."
              className="w-full pl-9 pr-8 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Directory Table (Desktop) & Cards (Mobile/Tablet) */}
      <div className="bg-[#10141D] rounded-xl border border-white/[0.07] overflow-hidden">
        {/* Mobile/Tablet Cards */}
        <div className="lg:hidden p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredCompanies.length === 0 ? (
            <div className="md:col-span-2 py-10 text-center text-xs text-slate-400">
              No companies match your search. Add a company or schedule a delivery route to populate the database.
            </div>
          ) : (
            filteredCompanies.map((comp, idx) => {
              const linkedRoutes =
                routesByCompanyKey.get(normalizeCompanyKey(comp.companyName)) || [];
              return (
                <div
                  key={comp.id}
                  onClick={() => setViewingCompanyId(comp.id)}
                  className="bg-[#0C0F16] rounded-xl border border-white/[0.08] p-3.5 space-y-2.5 cursor-pointer hover:border-sky-500/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono text-slate-500 tabular-nums">
                        #{idx + 1}
                      </span>
                      <h3 className="font-bold text-white text-sm leading-snug">
                        {comp.companyName}
                      </h3>
                    </div>
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-sky-500/10 text-sky-300 border border-sky-500/25 shrink-0 tabular-nums">
                      {linkedRoutes.length} {linkedRoutes.length === 1 ? 'Route' : 'Routes'}
                    </span>
                  </div>

                  <div className="text-xs text-slate-300 flex items-start gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                    <span>{comp.address || <span className="text-slate-500 italic">No address logged</span>}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-[#10141D] p-2 rounded-lg border border-white/[0.06]">
                      <span className="text-[10px] text-sky-400 font-semibold block">Contact #1</span>
                      <div className="text-white font-semibold truncate">
                        {comp.contactPerson1 || '—'}
                      </div>
                      <div className="text-slate-400 font-mono tabular-nums truncate">
                        {comp.contactNumber1 || '—'}
                      </div>
                    </div>
                    <div className="bg-[#10141D] p-2 rounded-lg border border-white/[0.06]">
                      <span className="text-[10px] text-indigo-400 font-semibold block">Contact #2</span>
                      <div className="text-white font-semibold truncate">
                        {comp.contactPerson2 || '—'}
                      </div>
                      <div className="text-slate-400 font-mono tabular-nums truncate">
                        {comp.contactNumber2 || '—'}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-end gap-1.5 pt-2 border-t border-white/[0.06]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => setViewingCompanyId(comp.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#171C28] hover:bg-[#1E2535] text-slate-200 border border-white/[0.08] text-[11px] font-semibold cursor-pointer"
                    >
                      <Eye className="h-3 w-3" />
                      <span>View</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(comp)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-semibold cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(comp.id)}
                      className="p-1.5 rounded-md border border-rose-500/25 text-rose-400 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#0C0F16] text-slate-400 font-semibold uppercase tracking-wider text-[11px] border-b border-white/[0.07]">
                <th className="py-3 px-3 text-center w-12">#</th>
                <th className="py-3 px-4 min-w-[220px]">Company Name / Client</th>
                <th className="py-3 px-4 min-w-[240px]">Delivery Address</th>
                <th className="py-3 px-4 min-w-[190px] text-sky-300">Contact Person 1 &amp; #</th>
                <th className="py-3 px-4 min-w-[190px] text-indigo-300">Contact Person 2 &amp; #</th>
                <th className="py-3 px-3 text-center min-w-[90px]">Routes</th>
                <th className="py-3 px-3 text-right min-w-[110px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filteredCompanies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-xs text-slate-400">
                    No companies match your search. Add a company or schedule a delivery route to populate the database.
                  </td>
                </tr>
              ) : (
                filteredCompanies.map((comp, idx) => {
                  const linkedRoutes =
                    routesByCompanyKey.get(normalizeCompanyKey(comp.companyName)) || [];
                  return (
                    <tr
                      key={comp.id}
                      onClick={() => setViewingCompanyId(comp.id)}
                      className="hover:bg-[#171C28]/70 cursor-pointer transition-colors group"
                    >
                      <td className="py-3 px-3 text-center font-semibold text-slate-500 tabular-nums">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white group-hover:text-sky-300 transition-colors">
                          {comp.companyName}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-300">
                        {comp.address || <span className="text-slate-500 italic">—</span>}
                      </td>
                      <td className="py-3 px-4">
                        {comp.contactPerson1 || comp.contactNumber1 ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                              <User className="h-3 w-3 text-sky-400 shrink-0" />
                              <span>{comp.contactPerson1 || '—'}</span>
                            </div>
                            {comp.contactNumber1 && (
                              <div className="font-mono text-[11px] text-sky-300 flex items-center gap-1.5 tabular-nums">
                                <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                <span>{comp.contactNumber1}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500 italic">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {comp.contactPerson2 || comp.contactNumber2 ? (
                          <div className="space-y-0.5">
                            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                              <User className="h-3 w-3 text-indigo-400 shrink-0" />
                              <span>{comp.contactPerson2 || '—'}</span>
                            </div>
                            {comp.contactNumber2 && (
                              <div className="font-mono text-[11px] text-indigo-300 flex items-center gap-1.5 tabular-nums">
                                <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                                <span>{comp.contactNumber2}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500 italic">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-300 border border-sky-500/25 font-mono font-semibold tabular-nums text-[11px]">
                          {linkedRoutes.length}
                        </span>
                      </td>
                      <td
                        className="py-3 px-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewingCompanyId(comp.id)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2535] transition-colors cursor-pointer"
                            title="View company details"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(comp)}
                            className="p-1.5 rounded-md text-sky-400 hover:text-sky-300 hover:bg-sky-500/15 transition-colors cursor-pointer"
                            title="Edit company"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(comp.id)}
                            className="p-1.5 rounded-md text-rose-400 hover:text-white hover:bg-rose-600 transition-colors cursor-pointer"
                            title="Delete company"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Company Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-[#10141D] rounded-xl max-w-xl w-full p-5 shadow-2xl border border-white/[0.09] text-slate-100">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07]">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/25 flex items-center justify-center">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white">
                    {editingCompany ? 'Edit Company Profile' : 'Add Company to Database'}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    Used for instant Company Name, Delivery Address &amp; Contact suggestions in Scheduled Delivery Route.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/[0.05]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="space-y-3.5 mt-4 text-xs">
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Company Name / Client <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.companyName}
                  onChange={(e) =>
                    setFormData({ ...formData, companyName: e.target.value.toUpperCase() })
                  }
                  placeholder="E.G. APEX PRECISION ENGINEERING CORP."
                  className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Delivery Address
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) =>
                    setFormData({ ...formData, address: e.target.value.toUpperCase() })
                  }
                  placeholder="E.G. LIGHT INDUSTRY &amp; SCIENCE PARK II, CALAMBA, LAGUNA"
                  className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07]">
                <div>
                  <label className="block font-semibold text-sky-300 mb-1">
                    Contact Person 1
                  </label>
                  <input
                    type="text"
                    value={formData.contactPerson1}
                    onChange={(e) =>
                      setFormData({ ...formData, contactPerson1: e.target.value.toUpperCase() })
                    }
                    placeholder="E.G. ENGR. MANUEL SORIANO"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-sky-300 mb-1">
                    Contact Number 1
                  </label>
                  <input
                    type="text"
                    value={formData.contactNumber1}
                    onChange={(e) =>
                      setFormData({ ...formData, contactNumber1: e.target.value.toUpperCase() })
                    }
                    placeholder="E.G. +63 917 555 0101"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-indigo-300 mb-1">
                    Contact Person 2
                  </label>
                  <input
                    type="text"
                    value={formData.contactPerson2}
                    onChange={(e) =>
                      setFormData({ ...formData, contactPerson2: e.target.value.toUpperCase() })
                    }
                    placeholder="E.G. MS. CLARA VALDEZ"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-indigo-300 mb-1">
                    Contact Number 2
                  </label>
                  <input
                    type="text"
                    value={formData.contactNumber2}
                    onChange={(e) =>
                      setFormData({ ...formData, contactNumber2: e.target.value.toUpperCase() })
                    }
                    placeholder="E.G. (02) 8555-0192"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-mono placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-white/[0.07]">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold cursor-pointer"
                >
                  {editingCompany ? 'Update Company' : 'Save Company'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* View Company Details + Route History Modal */}
      {viewingCompany && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4">
          <div className="bg-[#10141D] rounded-xl max-w-2xl w-full p-5 shadow-2xl border border-white/[0.09] text-slate-100 flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] shrink-0">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400 block">
                  Company Profile
                </span>
                <h2 className="text-lg font-bold text-white">{viewingCompany.companyName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setViewingCompanyId(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/[0.05]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 my-3 text-xs overflow-y-auto flex-1 pr-1">
              <div className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-1">
                <span className="text-[10px] text-slate-400 uppercase font-semibold block">
                  Delivery Address
                </span>
                <p className="text-slate-100 font-medium">
                  {viewingCompany.address || <span className="text-slate-500 italic">No address saved</span>}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 bg-sky-500/[0.05] rounded-xl border border-sky-500/20 space-y-1">
                  <span className="text-[10px] text-sky-300 uppercase font-semibold block">
                    Contact Person 1 &amp; Number
                  </span>
                  <div className="font-semibold text-white">
                    {viewingCompany.contactPerson1 || '—'}
                  </div>
                  <div className="font-mono text-sky-300 tabular-nums">
                    {viewingCompany.contactNumber1 || '—'}
                  </div>
                </div>
                <div className="p-3 bg-indigo-500/[0.05] rounded-xl border border-indigo-500/20 space-y-1">
                  <span className="text-[10px] text-indigo-300 uppercase font-semibold block">
                    Contact Person 2 &amp; Number
                  </span>
                  <div className="font-semibold text-white">
                    {viewingCompany.contactPerson2 || '—'}
                  </div>
                  <div className="font-mono text-indigo-300 tabular-nums">
                    {viewingCompany.contactNumber2 || '—'}
                  </div>
                </div>
              </div>

              {(() => {
                const linkedRoutes =
                  routesByCompanyKey.get(normalizeCompanyKey(viewingCompany.companyName)) || [];
                return (
                  <div className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1.5">
                        <CalendarDays className="h-3.5 w-3.5 text-sky-400" />
                        <span>Linked Scheduled Delivery Routes ({linkedRoutes.length})</span>
                      </span>
                    </div>
                    {linkedRoutes.length === 0 ? (
                      <p className="text-[11px] text-slate-500 italic">
                        No delivery routes linked to this company yet.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                        {linkedRoutes.map((lr) => {
                          const remStyle = REMARK_CONFIG[lr.remarks] || REMARK_CONFIG['Scheduled'];
                          return (
                            <div
                              key={lr.id}
                              onClick={() => {
                                setViewingCompanyId(null);
                                onNavigateToRoute?.(lr.id);
                              }}
                              className="p-2 bg-[#10141D] hover:bg-[#171C28] rounded-lg border border-white/[0.06] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-semibold text-sky-300 tabular-nums">
                                    {lr.scheduleDate}
                                  </span>
                                  <span className="font-mono text-[10px] text-slate-400">
                                    {lr.orderType} #{lr.orderNumber}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-300 truncate">
                                  {lr.purposeItemDescription}
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${remStyle.bg} ${remStyle.text} ${remStyle.border}`}
                              >
                                {lr.remarks}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-white/[0.07] shrink-0">
              <button
                type="button"
                onClick={() => {
                  const id = viewingCompany.id;
                  setViewingCompanyId(null);
                  setConfirmDeleteId(id);
                }}
                className="flex items-center gap-1.5 px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 border border-rose-500/25 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingCompany;
                    setViewingCompanyId(null);
                    handleOpenEdit(target);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit Company</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewingCompanyId(null)}
                  className="px-4 py-2 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-300 rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#10141D] rounded-xl max-w-sm w-full p-5 shadow-2xl border border-white/[0.09] text-slate-100 space-y-4">
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-lg bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 shrink-0">
                <Trash2 className="h-4 w-4" />
              </div>
              <div>
                <h3 className="font-bold text-white text-sm">Delete Company Record?</h3>
                <p className="text-xs text-slate-400 mt-1">
                  This removes the company from the Company Database. Existing delivery routes will not be deleted.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-3.5 py-1.5 rounded-lg bg-[#171C28] text-slate-300 hover:text-white text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteCompany(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
