import React, { useState, useRef, useTransition } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Phone,
  Camera,
  Trash2,
  Edit3,
  Eye,
  X,
  CreditCard,
  FileCheck,
  Upload,
  AlertCircle,
  Truck,
  ExternalLink,
  RefreshCw,
  UserCheck,
  Check,
  Mail,
} from 'lucide-react';
import {
  TeamMember,
  PositionType,
  TEAM_POSITIONS,
  ELECTRIC_VEHICLES,
  isAllowedGmailEmail,
} from '../types/logistics';
import { readAndCompressImageFile } from '../utils/imageCompress';
import {
  buildDefaultCompanyIdSvg,
  buildDefaultGovIdSvg,
  buildDefaultPhotoSvg,
} from '../utils/teamPlaceholders';
import { PhotoLightboxModal, LightboxMediaItem } from './PhotoLightboxModal';
import { ResolvedMediaImage } from './MediaImage';

const POSITION_STYLES: Record<
  PositionType,
  { tabActive: string; labelColor: string; pluralLabel?: string }
> = {
  'Driver': {
    tabActive: 'bg-[#171C28] text-sky-300 border border-sky-500/30 font-semibold',
    labelColor: 'text-sky-400',
    pluralLabel: 'Drivers',
  },
  'Del. Staff': {
    tabActive: 'bg-[#171C28] text-indigo-300 border border-indigo-500/30 font-semibold',
    labelColor: 'text-indigo-400',
  },
  'Hybrid': {
    tabActive: 'bg-[#171C28] text-emerald-300 border border-emerald-500/30 font-semibold',
    labelColor: 'text-emerald-400',
  },
  'Team Leader': {
    tabActive: 'bg-[#171C28] text-amber-300 border border-amber-500/30 font-semibold',
    labelColor: 'text-amber-400',
  },
  'Supervisor': {
    tabActive: 'bg-[#171C28] text-purple-300 border border-purple-500/30 font-semibold',
    labelColor: 'text-purple-400',
  },
  'Messenger/Collector': {
    tabActive: 'bg-[#171C28] text-teal-300 border border-teal-500/30 font-semibold',
    labelColor: 'text-teal-400',
  },
};

interface TeamInfoProps {
  members: TeamMember[];
  onAddMember: (member: TeamMember) => void;
  onUpdateMember: (member: TeamMember) => void;
  onDeleteMember: (id: string) => void;
  routesCountByMember: Record<string, number>;
  onSyncRegisteredUsers?: () => Promise<void>;
  isSyncingRegisteredUsers?: boolean;
}

export const TeamInfo: React.FC<TeamInfoProps> = ({
  members,
  onAddMember,
  onUpdateMember,
  onDeleteMember,
  routesCountByMember,
  onSyncRegisteredUsers,
  isSyncingRegisteredUsers = false,
}) => {
  const [filterPosition, setFilterPosition] = useState<'All' | PositionType>('All');
  const [accountScope, setAccountScope] = useState<'all' | 'registered'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [deferredSearch, setDeferredSearch] = useState('');
  const [recentlyAssignedId, setRecentlyAssignedId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const handleSearchChange = (val: string) => {
    setSearchQuery(val);
    startTransition(() => {
      setDeferredSearch(val);
    });
  };

  // Modals state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [viewingMemberId, setViewingMemberId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [inspectGallery, setInspectGallery] = useState<{
    title: string;
    items: LightboxMediaItem[];
    currentIndex: number;
  } | null>(null);

  const openMemberImageGallery = (
    member: TeamMember,
    targetKey: 'photoRef' | 'companyId' | 'companyIdBack' | 'validGovId' | 'validGovIdBack'
  ) => {
    const entries: Array<{ key: typeof targetKey; label: string; src?: string }> = [
      { key: 'photoRef', label: 'Profile Photo', src: member.photoRef },
      { key: 'companyId', label: 'Company ID (Front)', src: member.companyId },
      { key: 'companyIdBack', label: 'Company ID (Back)', src: member.companyIdBack },
      { key: 'validGovId', label: 'Valid Gov. ID (Front)', src: member.validGovId },
      { key: 'validGovIdBack', label: 'Valid Gov. ID (Back)', src: member.validGovIdBack },
    ];
    const items: LightboxMediaItem[] = [];
    let selectedIndex = 0;
    entries.forEach((entry) => {
      if (entry.src) {
        if (entry.key === targetKey) {
          selectedIndex = items.length;
        }
        items.push({ src: entry.src, label: entry.label });
      }
    });
    if (items.length === 0) return;
    setInspectGallery({
      title: `${member.fullName} • Personnel Credentials`,
      items,
      currentIndex: selectedIndex,
    });
  };

  const viewingMember = viewingMemberId
    ? members.find((m) => m.id === viewingMemberId) || null
    : null;

  // Form Fields State
  const [formData, setFormData] = useState<{
    fullName: string;
    position: PositionType;
    contactNumber: string;
    email: string;
    photoRef: string;
    companyId: string;
    companyIdBack: string;
    validGovId: string;
    validGovIdBack: string;
    govIdType: string;
    vehicleAssigned: string;
    notes: string;
  }>({
    fullName: '',
    position: 'Driver',
    contactNumber: '',
    email: '',
    photoRef: '',
    companyId: '',
    companyIdBack: '',
    validGovId: '',
    validGovIdBack: '',
    govIdType: "Driver's License",
    vehicleAssigned: '',
    notes: '',
  });

  const photoInputRef = useRef<HTMLInputElement>(null);
  const companyIdInputRef = useRef<HTMLInputElement>(null);
  const companyIdBackInputRef = useRef<HTMLInputElement>(null);
  const govIdInputRef = useRef<HTMLInputElement>(null);
  const govIdBackInputRef = useRef<HTMLInputElement>(null);
  const quickUploadInputRef = useRef<HTMLInputElement>(null);
  const quickUploadTargetRef = useRef<{
    member: TeamMember;
    field: UploadImageField;
  } | null>(null);

  type UploadImageField =
    | 'photoRef'
    | 'companyId'
    | 'companyIdBack'
    | 'validGovId'
    | 'validGovIdBack';

  const handleOpenAdd = () => {
    setEditingMember(null);
    setFormError(null);
    setFormData({
      fullName: '',
      position: 'Driver',
      contactNumber: '',
      email: '',
      photoRef: '',
      companyId: '',
      companyIdBack: '',
      validGovId: '',
      validGovIdBack: '',
      govIdType: "Driver's License",
      vehicleAssigned: '',
      notes: '',
    });
    setIsFormOpen(true);
  };

  const handleOpenEdit = (member: TeamMember) => {
    setEditingMember(member);
    setFormError(null);
    setFormData({
      fullName: member.fullName,
      position: member.position,
      contactNumber: member.contactNumber || '',
      email: member.email || '',
      photoRef: member.photoRef,
      companyId: member.companyId,
      companyIdBack: member.companyIdBack || '',
      validGovId: member.validGovId,
      validGovIdBack: member.validGovIdBack || '',
      govIdType: member.govIdType || "Driver's License",
      vehicleAssigned: member.vehicleAssigned || '',
      notes: member.notes || '',
    });
    setIsFormOpen(true);
  };

  const handleInlinePositionChange = (member: TeamMember, nextPosition: PositionType) => {
    if (member.position === nextPosition) return;
    onUpdateMember({
      ...member,
      position: nextPosition,
    });
    setRecentlyAssignedId(member.id);
    setTimeout(() => {
      setRecentlyAssignedId((curr) => (curr === member.id ? null : curr));
    }, 2000);
  };

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: UploadImageField
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const compressed = await readAndCompressImageFile(file, 160000, 960);
      setFormData((prev) => ({ ...prev, [field]: compressed }));
    } catch (err) {
      console.error('Image upload error:', err);
    }
  };

  const handleQuickUpload = (member: TeamMember, field: UploadImageField) => {
    quickUploadTargetRef.current = { member, field };
    if (quickUploadInputRef.current) {
      quickUploadInputRef.current.value = '';
      quickUploadInputRef.current.click();
    }
  };

  const handleQuickUploadFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const file = files?.[0];
    const targetInfo = quickUploadTargetRef.current;
    quickUploadTargetRef.current = null;
    e.target.value = '';
    if (!file || !targetInfo) return;

    try {
      const compressed = await readAndCompressImageFile(file, 160000, 960);
      onUpdateMember({
        ...targetInfo.member,
        [targetInfo.field]: compressed,
      });
    } catch (err) {
      console.error('Quick image upload error:', err);
    }
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const upperFullName = formData.fullName.trim().toUpperCase();
    if (!upperFullName) return;

    const cleanedEmail = formData.email.trim().toLowerCase();
    if (cleanedEmail && !isAllowedGmailEmail(cleanedEmail)) {
      setFormError('Only @gmail.com email addresses are allowed for app sign-in and syncing.');
      return;
    }
    setFormError(null);

    const upperContact = formData.contactNumber.trim().toUpperCase();
    const upperVehicle = formData.vehicleAssigned.trim().toUpperCase();
    const upperNotes = formData.notes.trim().toUpperCase();

    const defaultPhoto = formData.photoRef || buildDefaultPhotoSvg(upperFullName);
    const defaultCompanyId =
      formData.companyId || buildDefaultCompanyIdSvg(upperFullName, formData.position);
    const defaultGovId =
      formData.validGovId || buildDefaultGovIdSvg(upperFullName, formData.govIdType);

    if (editingMember) {
      onUpdateMember({
        ...editingMember,
        fullName: upperFullName,
        position: formData.position,
        contactNumber: upperContact,
        email: cleanedEmail || undefined,
        photoRef: defaultPhoto,
        companyId: defaultCompanyId,
        companyIdBack: formData.companyIdBack || undefined,
        validGovId: defaultGovId,
        validGovIdBack: formData.validGovIdBack || undefined,
        govIdType: formData.govIdType,
        vehicleAssigned: upperVehicle,
        notes: upperNotes,
      });
    } else {
      const newMember: TeamMember = {
        id: `team-${Date.now()}`,
        fullName: upperFullName,
        position: formData.position,
        contactNumber: upperContact,
        email: cleanedEmail || undefined,
        photoRef: defaultPhoto,
        companyId: defaultCompanyId,
        companyIdBack: formData.companyIdBack || undefined,
        validGovId: defaultGovId,
        validGovIdBack: formData.validGovIdBack || undefined,
        govIdType: formData.govIdType,
        vehicleAssigned: upperVehicle,
        notes: upperNotes,
        createdAt: new Date().toISOString().slice(0, 10),
      };
      onAddMember(newMember);
    }

    setIsFormOpen(false);
  };

  const registeredMembersCount = members.filter((m) =>
    Boolean(m.registeredUserId || m.username || m.email)
  ).length;

  const filteredMembers = members.filter((m) => {
    const matchesPosition = filterPosition === 'All' || m.position === filterPosition;
    const isReg = Boolean(m.registeredUserId || m.username || m.email);
    const matchesScope = accountScope === 'all' || isReg;
    const q = deferredSearch.toLowerCase();
    const matchesSearch =
      !q ||
      m.fullName.toLowerCase().includes(q) ||
      (m.contactNumber && m.contactNumber.toLowerCase().includes(q)) ||
      (m.username && m.username.toLowerCase().includes(q)) ||
      (m.email && m.email.toLowerCase().includes(q)) ||
      (m.vehicleAssigned && m.vehicleAssigned.toLowerCase().includes(q));
    return matchesPosition && matchesScope && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Header and Controls */}
      <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Logistics Team Information
            </h1>
            <span className="text-xs font-medium text-sky-400 tabular-nums">
              &middot; {members.length} Active Personnel
            </span>
            <span className="text-xs font-medium text-emerald-400 tabular-nums">
              &middot; {registeredMembersCount} Gmail Accounts
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            All signed-in Gmail users are automatically saved here. Assign or adjust positions, manage ID credentials, and maintain vehicle assignments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onSyncRegisteredUsers && (
            <button
              type="button"
              onClick={() => void onSyncRegisteredUsers()}
              disabled={isSyncingRegisteredUsers}
              className="flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#171C28] hover:bg-[#1E2535] disabled:opacity-60 text-slate-200 border border-white/[0.1] rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-sky-400 ${isSyncingRegisteredUsers ? 'animate-spin' : ''}`}
              />
              <span>{isSyncingRegisteredUsers ? 'Syncing...' : 'Refresh Gmail Team'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenAdd}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            <span>Add Team Member</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        {/* Position tabs */}
        <div className="flex flex-wrap gap-1 rounded-lg bg-[#0C0F16] p-1 border border-white/[0.07] text-xs font-medium">
          <button
            type="button"
            onClick={() => setFilterPosition('All')}
            className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              filterPosition === 'All'
                ? 'bg-[#171C28] text-white border border-white/[0.1] font-semibold'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            All Personnel ({members.length})
          </button>
          {TEAM_POSITIONS.map((pos) => {
            const count = members.filter((m) => m.position === pos).length;
            const style = POSITION_STYLES[pos];
            return (
              <button
                key={pos}
                type="button"
                onClick={() => setFilterPosition(pos)}
                className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                  filterPosition === pos
                    ? style.tabActive
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {style.pluralLabel || pos} ({count})
              </button>
            );
          })}
        </div>

        {/* Account Scope + Search Input */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#0C0F16] p-1 border border-white/[0.07] text-xs font-medium shrink-0">
            <button
              type="button"
              onClick={() => setAccountScope('all')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                accountScope === 'all'
                  ? 'bg-[#171C28] text-white border border-white/[0.1] font-semibold'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              All Records
            </button>
            <button
              type="button"
              onClick={() => setAccountScope('registered')}
              className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
                accountScope === 'registered'
                  ? 'bg-[#171C28] text-emerald-300 border border-emerald-500/30 font-semibold'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Gmail Linked ({registeredMembersCount})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search name, Gmail, plate..."
              className="w-full pl-9 pr-8 py-1.5 text-xs bg-[#10141D] border border-white/[0.08] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Team Member Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredMembers.map((member) => {
          const routesAssigned = routesCountByMember[member.id] || 0;
          return (
            <div
              key={member.id}
              className="bg-[#10141D] rounded-xl border border-white/[0.07] hover:border-white/[0.14] transition-colors p-5 flex flex-col justify-between group"
            >
              <div>
                {/* Photo Ref + Name + Unboxed Position Metadata */}
                <div className="flex items-start gap-4">
                  <div className="relative shrink-0">
                    <ResolvedMediaImage
                      src={member.photoRef}
                      alt={member.fullName}
                      referrerPolicy="no-referrer"
                      onClick={() => openMemberImageGallery(member, 'photoRef')}
                      title="Click to inspect photo"
                      className="w-16 h-16 rounded-xl object-cover border border-white/[0.1] bg-[#0C0F16] cursor-pointer hover:opacity-85 transition-opacity"
                    />
                    <button
                      type="button"
                      onClick={() => handleQuickUpload(member, 'photoRef')}
                      title="Tap to upload / replace photo"
                      className="absolute -bottom-1 -right-1 bg-sky-600 hover:bg-sky-500 text-white p-1 rounded-md border border-[#10141D] transition-colors cursor-pointer"
                    >
                      <Camera className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-[11px] font-medium">
                      <span
                        className={`${POSITION_STYLES[member.position]?.labelColor || 'text-indigo-400'} font-semibold`}
                      >
                        {member.position}
                      </span>
                      {routesAssigned > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-600">&middot;</span>
                          <span className="text-slate-400 tabular-nums">
                            {routesAssigned} {routesAssigned === 1 ? 'Route' : 'Routes'}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="font-bold text-white text-base mt-0.5 truncate group-hover:text-sky-300 transition-colors">
                      {member.fullName}
                    </h3>

                    {(member.registeredUserId || member.email) && (
                      <div className="flex items-center gap-1.5 text-[11px] text-emerald-400 font-medium mt-0.5 truncate">
                        <UserCheck className="h-3 w-3 shrink-0" />
                        <span className="truncate">
                          {member.registeredUserId ? 'Gmail Account Linked' : 'Gmail Configured'}
                        </span>
                      </div>
                    )}

                    {member.email ? (
                      <a
                        href={`mailto:${member.email}`}
                        title={`Signed-In Gmail: ${member.email}`}
                        className="text-xs text-sky-300/90 hover:text-sky-200 flex items-center gap-1.5 mt-0.5 font-medium truncate"
                      >
                        <Mail className="h-3 w-3 text-sky-400 shrink-0" />
                        <span className="truncate">{member.email}</span>
                      </a>
                    ) : (
                      <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <Mail className="h-3 w-3 text-slate-600 shrink-0" />
                        <span>No Gmail linked yet</span>
                      </div>
                    )}

                    {member.contactNumber ? (
                      <a
                        href={`tel:${member.contactNumber}`}
                        className="text-xs text-slate-400 hover:text-sky-300 flex items-center gap-1.5 mt-0.5 font-medium tabular-nums"
                      >
                        <Phone className="h-3 w-3 text-slate-500" />
                        <span>{member.contactNumber}</span>
                      </a>
                    ) : (
                      <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <Phone className="h-3 w-3 text-slate-600" />
                        <span>No contact number</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Inline Admin Position Assignment */}
                <div className="mt-3 px-2.5 py-1.5 bg-[#0C0F16] rounded-lg border border-white/[0.07] flex items-center justify-between gap-2">
                  <label
                    htmlFor={`assign-pos-${member.id}`}
                    className="text-[11px] font-semibold text-slate-400 shrink-0"
                  >
                    Assign Position
                  </label>
                  <div className="flex items-center gap-1.5 min-w-0 flex-1 justify-end">
                    {recentlyAssignedId === member.id && (
                      <span className="text-[10px] font-semibold text-emerald-400 inline-flex items-center gap-0.5 shrink-0">
                        <Check className="h-3 w-3" />
                        <span>Saved</span>
                      </span>
                    )}
                    <select
                      id={`assign-pos-${member.id}`}
                      value={member.position}
                      onChange={(e) =>
                        handleInlinePositionChange(member, e.target.value as PositionType)
                      }
                      className="bg-[#10141D] border border-white/[0.1] hover:border-sky-500/50 focus:border-sky-500 rounded-md px-2 py-1 text-xs font-semibold text-white cursor-pointer max-w-[170px]"
                    >
                      {TEAM_POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>
                          {pos}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {member.vehicleAssigned && (
                  <div className="mt-2 px-3 py-1.5 bg-[#0C0F16] rounded-lg border border-white/[0.06] text-xs text-slate-300 flex items-center gap-2">
                    <Truck className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                    <span className="truncate font-medium">{member.vehicleAssigned}</span>
                  </div>
                )}

                {/* IDs Gallery (Front & Back) */}
                <div className="mt-4 pt-3 border-t border-white/[0.06] space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center justify-between">
                    <span>Credentials &amp; Documents</span>
                    <span className="text-[10px] text-sky-400 lowercase font-medium">front &amp; back</span>
                  </div>

                  {/* Company ID (Front & Back) */}
                  <div>
                    <div className="text-[10px] font-semibold text-slate-400 mb-1 flex items-center justify-between">
                      <span>Company ID</span>
                      <span className="text-slate-500 font-normal">
                        {member.companyIdBack ? '2/2 sides' : '1/2 sides'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {/* Company ID Front */}
                      <div className="relative group/id rounded-lg border border-white/[0.07] overflow-hidden bg-[#0C0F16] aspect-[16/10] flex items-center justify-center cursor-pointer">
                        <ResolvedMediaImage
                          src={member.companyId}
                          alt="Company ID Front"
                          className="w-full h-full object-cover group-hover/id:opacity-80 transition-opacity"
                          onClick={() => openMemberImageGallery(member, 'companyId')}
                        />
                        <div className="hidden lg:flex absolute inset-0 bg-[#090B10]/75 opacity-0 group-hover/id:opacity-100 transition-opacity items-center justify-center gap-1.5 p-1">
                          <button
                            type="button"
                            onClick={() => openMemberImageGallery(member, 'companyId')}
                            className="bg-white/15 hover:bg-white/25 text-white p-1.5 rounded-md text-xs cursor-pointer"
                            title="View Company ID Front"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickUpload(member, 'companyId')}
                            className="bg-sky-600 hover:bg-sky-500 text-white p-1.5 rounded-md text-xs cursor-pointer"
                            title="Upload Company ID Front"
                          >
                            <Upload className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickUpload(member, 'companyId');
                          }}
                          className="lg:hidden absolute top-1 right-1 bg-sky-600/90 hover:bg-sky-500 text-white p-1 rounded-md border border-white/15 cursor-pointer"
                          title="Upload Company ID Front"
                        >
                          <Upload className="h-3 w-3" />
                        </button>
                        <div className="absolute bottom-1 left-1 text-[9px] font-semibold text-white bg-[#090B10]/90 px-1.5 py-0.5 rounded pointer-events-none border border-white/[0.08]">
                          Front
                        </div>
                      </div>

                      {/* Company ID Back */}
                      {member.companyIdBack ? (
                        <div className="relative group/idb rounded-lg border border-white/[0.07] overflow-hidden bg-[#0C0F16] aspect-[16/10] flex items-center justify-center cursor-pointer">
                          <ResolvedMediaImage
                            src={member.companyIdBack}
                            alt="Company ID Back"
                            className="w-full h-full object-cover group-hover/idb:opacity-80 transition-opacity"
                            onClick={() => openMemberImageGallery(member, 'companyIdBack')}
                          />
                          <div className="hidden lg:flex absolute inset-0 bg-[#090B10]/75 opacity-0 group-hover/idb:opacity-100 transition-opacity items-center justify-center gap-1.5 p-1">
                            <button
                              type="button"
                              onClick={() => openMemberImageGallery(member, 'companyIdBack')}
                              className="bg-white/15 hover:bg-white/25 text-white p-1.5 rounded-md text-xs cursor-pointer"
                              title="View Company ID Back"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickUpload(member, 'companyIdBack')}
                              className="bg-sky-600 hover:bg-sky-500 text-white p-1.5 rounded-md text-xs cursor-pointer"
                              title="Replace Company ID Back"
                            >
                              <Upload className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickUpload(member, 'companyIdBack');
                            }}
                            className="lg:hidden absolute top-1 right-1 bg-sky-600/90 hover:bg-sky-500 text-white p-1 rounded-md border border-white/15 cursor-pointer"
                            title="Replace Company ID Back"
                          >
                            <Upload className="h-3 w-3" />
                          </button>
                          <div className="absolute bottom-1 left-1 text-[9px] font-semibold text-white bg-[#090B10]/90 px-1.5 py-0.5 rounded pointer-events-none border border-white/[0.08]">
                            Back
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleQuickUpload(member, 'companyIdBack')}
                          className="rounded-lg border border-dashed border-white/[0.14] hover:border-sky-500/60 bg-[#0C0F16] hover:bg-[#171C28]/70 aspect-[16/10] flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer px-2 text-center"
                          title="Tap to upload Company ID Back"
                        >
                          <Upload className="h-3.5 w-3.5 text-sky-400" />
                          <span className="text-[10px] font-semibold leading-tight">Upload Back</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Valid Gov ID (Front & Back) */}
                  <div>
                    <div className="text-[10px] font-semibold text-slate-400 mb-1 flex items-center justify-between gap-2">
                      <span className="truncate">
                        Valid Gov. ID{member.govIdType ? ` · ${member.govIdType}` : ''}
                      </span>
                      <span className="text-slate-500 font-normal shrink-0">
                        {member.validGovIdBack ? '2/2 sides' : '1/2 sides'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {/* Gov ID Front */}
                      <div className="relative group/gov rounded-lg border border-white/[0.07] overflow-hidden bg-[#0C0F16] aspect-[16/10] flex items-center justify-center cursor-pointer">
                        <ResolvedMediaImage
                          src={member.validGovId}
                          alt="Valid Gov. ID Front"
                          className="w-full h-full object-cover group-hover/gov:opacity-80 transition-opacity"
                          onClick={() => openMemberImageGallery(member, 'validGovId')}
                        />
                        <div className="hidden lg:flex absolute inset-0 bg-[#090B10]/75 opacity-0 group-hover/gov:opacity-100 transition-opacity items-center justify-center gap-1.5 p-1">
                          <button
                            type="button"
                            onClick={() => openMemberImageGallery(member, 'validGovId')}
                            className="bg-white/15 hover:bg-white/25 text-white p-1.5 rounded-md text-xs cursor-pointer"
                            title="View Gov ID Front"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickUpload(member, 'validGovId')}
                            className="bg-sky-600 hover:bg-sky-500 text-white p-1.5 rounded-md text-xs cursor-pointer"
                            title="Upload Gov ID Front"
                          >
                            <Upload className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickUpload(member, 'validGovId');
                          }}
                          className="lg:hidden absolute top-1 right-1 bg-sky-600/90 hover:bg-sky-500 text-white p-1 rounded-md border border-white/15 cursor-pointer"
                          title="Upload Gov ID Front"
                        >
                          <Upload className="h-3 w-3" />
                        </button>
                        <div className="absolute bottom-1 left-1 text-[9px] font-semibold text-white bg-[#090B10]/90 px-1.5 py-0.5 rounded pointer-events-none border border-white/[0.08]">
                          Front
                        </div>
                      </div>

                      {/* Gov ID Back */}
                      {member.validGovIdBack ? (
                        <div className="relative group/govb rounded-lg border border-white/[0.07] overflow-hidden bg-[#0C0F16] aspect-[16/10] flex items-center justify-center cursor-pointer">
                          <ResolvedMediaImage
                            src={member.validGovIdBack}
                            alt="Valid Gov. ID Back"
                            className="w-full h-full object-cover group-hover/govb:opacity-80 transition-opacity"
                            onClick={() => openMemberImageGallery(member, 'validGovIdBack')}
                          />
                          <div className="hidden lg:flex absolute inset-0 bg-[#090B10]/75 opacity-0 group-hover/govb:opacity-100 transition-opacity items-center justify-center gap-1.5 p-1">
                            <button
                              type="button"
                              onClick={() => openMemberImageGallery(member, 'validGovIdBack')}
                              className="bg-white/15 hover:bg-white/25 text-white p-1.5 rounded-md text-xs cursor-pointer"
                              title="View Gov ID Back"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleQuickUpload(member, 'validGovIdBack')}
                              className="bg-sky-600 hover:bg-sky-500 text-white p-1.5 rounded-md text-xs cursor-pointer"
                              title="Replace Gov ID Back"
                            >
                              <Upload className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleQuickUpload(member, 'validGovIdBack');
                            }}
                            className="lg:hidden absolute top-1 right-1 bg-sky-600/90 hover:bg-sky-500 text-white p-1 rounded-md border border-white/15 cursor-pointer"
                            title="Replace Gov ID Back"
                          >
                            <Upload className="h-3 w-3" />
                          </button>
                          <div className="absolute bottom-1 left-1 text-[9px] font-semibold text-white bg-[#090B10]/90 px-1.5 py-0.5 rounded pointer-events-none border border-white/[0.08]">
                            Back
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleQuickUpload(member, 'validGovIdBack')}
                          className="rounded-lg border border-dashed border-white/[0.14] hover:border-sky-500/60 bg-[#0C0F16] hover:bg-[#171C28]/70 aspect-[16/10] flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer px-2 text-center"
                          title="Tap to upload Valid Gov. ID Back"
                        >
                          <Upload className="h-3.5 w-3.5 text-sky-400" />
                          <span className="text-[10px] font-semibold leading-tight">Upload Back</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setViewingMemberId(member.id)}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-200 bg-[#171C28] hover:bg-[#1E2535] transition-colors border border-white/[0.08] cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>View</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenEdit(member)}
                  className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/25 transition-colors cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(member.id)}
                  className="flex items-center justify-center p-2 rounded-lg text-xs font-semibold text-rose-400 hover:text-white hover:bg-rose-600 transition-colors border border-transparent cursor-pointer"
                  title="Delete member"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {filteredMembers.length === 0 && (
        <div className="bg-[#10141D] rounded-xl p-12 text-center border border-white/[0.07]">
          <Users className="h-12 w-12 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-200">No Logistics Personnel Found</h3>
          <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
            Try adjusting your search criteria or register a new team member.
          </p>
          <button
            type="button"
            onClick={handleOpenAdd}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
          >
            <UserPlus className="h-4 w-4" /> Add Member
          </button>
        </div>
      )}

      {/* ADD / EDIT MODAL */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#10141D] rounded-xl max-w-xl w-full p-4 sm:p-6 shadow-2xl border border-white/[0.09] text-white flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] shrink-0">
              <h2 className="text-lg font-bold text-white">
                {editingMember ? 'Edit Logistics Personnel' : 'Add New Team Member'}
              </h2>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitForm} className="flex flex-col flex-1 min-h-0 mt-3">
              <div className="space-y-4 text-xs overflow-y-auto flex-1 pr-1.5 sm:pr-2.5 py-1">
                {formError && (
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs font-medium">
                    {formError}
                  </div>
                )}

                {editingMember && (editingMember.registeredUserId || editingMember.email) && (
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 flex items-start gap-2">
                    <UserCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-relaxed">
                      <span className="font-semibold text-white">
                        Signed-In Gmail User ({editingMember.email || `@${editingMember.username || 'gmail'}`})
                      </span>
                      <span className="block text-emerald-200/80">
                        Position and name changes saved here automatically update this user&apos;s app role and assigned route permissions.
                      </span>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value.toUpperCase() })}
                    placeholder="E.G. JUAN DE LA CRUZ"
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg focus:border-sky-500 text-white placeholder-slate-500 uppercase"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Position <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={formData.position}
                      onChange={(e) =>
                        setFormData({ ...formData, position: e.target.value as PositionType })
                      }
                      className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg focus:border-sky-500 text-white"
                    >
                      <option value="Driver">Driver</option>
                      <option value="Del. Staff">Del. Staff</option>
                      <option value="Hybrid">Hybrid (Driver &amp; Del. Staff)</option>
                      <option value="Team Leader">Team Leader</option>
                      <option value="Supervisor">Supervisor</option>
                      <option value="Messenger/Collector">Messenger/Collector</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Contact Number <span className="text-slate-500 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="tel"
                      value={formData.contactNumber}
                      onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value.toUpperCase() })}
                      placeholder="+63 9XX XXX XXXX"
                      className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg focus:border-sky-500 text-white placeholder-slate-500 uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Gmail Address <span className="text-slate-500 font-normal">(Login &amp; Sync)</span>
                    </label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => {
                        setFormData({ ...formData, email: e.target.value });
                        if (formError) setFormError(null);
                      }}
                      placeholder="personnel@gmail.com"
                      className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg focus:border-sky-500 text-white placeholder-slate-500"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      Only @gmail.com addresses can sign in and match this personnel record.
                    </p>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Assigned Vehicle / Plate No. <span className="text-slate-500 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="text"
                      list="team-vehicle-options"
                      value={formData.vehicleAssigned}
                      onChange={(e) => setFormData({ ...formData, vehicleAssigned: e.target.value.toUpperCase() })}
                      placeholder="E.G. ISUZU ELF (NDI-4921) / DFSK EC75/NJW-4754"
                      className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg focus:border-sky-500 text-white placeholder-slate-500 uppercase"
                    />
                    <datalist id="team-vehicle-options">
                      {ELECTRIC_VEHICLES.map((ev) => (
                        <option key={ev} value={ev} />
                      ))}
                    </datalist>
                  </div>
                </div>

                {/* Photos upload */}
                <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                  <p className="font-semibold text-slate-200 text-xs">
                    Photographs &amp; Credentials (Tap to Upload)
                  </p>

                  {/* Photo Ref */}
                  <div>
                    <label className="block text-slate-400 font-medium mb-1">
                      1. Photo Ref. (Face / Personnel Photo)
                    </label>
                    <div
                      onClick={() => photoInputRef.current?.click()}
                      className="border border-dashed border-white/[0.15] hover:border-sky-500/60 rounded-lg p-3 flex items-center justify-between cursor-pointer bg-[#0C0F16] hover:bg-[#171C28]/60 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        {formData.photoRef ? (
                          <ResolvedMediaImage
                            src={formData.photoRef}
                            alt="Preview"
                            className="w-12 h-12 rounded-lg object-cover border border-white/[0.1]"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-[#171C28] flex items-center justify-center text-slate-400">
                            <Camera className="h-5 w-5" />
                          </div>
                        )}
                        <div>
                          <span className="font-semibold text-slate-200 block">
                            {formData.photoRef ? 'Photo Selected (Tap to Change)' : 'Tap to upload photo'}
                          </span>
                          <span className="text-[11px] text-slate-500">Supports JPG, PNG or Camera</span>
                        </div>
                      </div>
                      <Upload className="h-4 w-4 text-sky-400 mr-2" />
                    </div>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, 'photoRef')}
                    />
                  </div>

                  {/* Company ID (Front & Back) */}
                  <div>
                    <label className="block text-slate-400 font-medium mb-1.5">
                      2. Company ID (Official Badge — Front &amp; Back)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Company ID Front */}
                      <div
                        onClick={() => companyIdInputRef.current?.click()}
                        className="border border-dashed border-white/[0.15] hover:border-sky-500/60 rounded-lg p-2.5 flex items-center justify-between cursor-pointer bg-[#0C0F16] hover:bg-[#171C28]/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {formData.companyId ? (
                            <ResolvedMediaImage
                              src={formData.companyId}
                              alt="Company ID Front"
                              className="w-14 h-9 rounded-md object-cover border border-white/[0.1] shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-9 rounded-md bg-[#171C28] flex items-center justify-center text-slate-400 shrink-0">
                              <CreditCard className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-200 block truncate">
                              {formData.companyId ? 'Front Attached' : 'Upload Front'}
                            </span>
                            <span className="text-[10px] text-slate-500 block">
                              Tap to {formData.companyId ? 'replace' : 'select'}
                            </span>
                          </div>
                        </div>
                        <Upload className="h-4 w-4 text-sky-400 shrink-0 ml-2" />
                      </div>

                      {/* Company ID Back */}
                      <div
                        onClick={() => companyIdBackInputRef.current?.click()}
                        className="border border-dashed border-white/[0.15] hover:border-sky-500/60 rounded-lg p-2.5 flex items-center justify-between cursor-pointer bg-[#0C0F16] hover:bg-[#171C28]/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {formData.companyIdBack ? (
                            <ResolvedMediaImage
                              src={formData.companyIdBack}
                              alt="Company ID Back"
                              className="w-14 h-9 rounded-md object-cover border border-white/[0.1] shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-9 rounded-md bg-[#171C28] flex items-center justify-center text-slate-400 shrink-0">
                              <CreditCard className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-200 block truncate">
                              {formData.companyIdBack ? 'Back Attached' : 'Upload Back'}
                            </span>
                            <span className="text-[10px] text-slate-500 block">
                              Tap to {formData.companyIdBack ? 'replace' : 'select'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 ml-2">
                          {formData.companyIdBack && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFormData((prev) => ({ ...prev, companyIdBack: '' }));
                              }}
                              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                              title="Remove Back ID"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <Upload className="h-4 w-4 text-sky-400" />
                        </div>
                      </div>
                    </div>
                    <input
                      ref={companyIdInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, 'companyId')}
                    />
                    <input
                      ref={companyIdBackInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, 'companyIdBack')}
                    />
                  </div>

                  {/* Valid Gov ID (Front & Back) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-slate-400 font-medium">
                        3. Valid Gov. ID (Front &amp; Back)
                      </label>
                      <select
                        value={formData.govIdType}
                        onChange={(e) => setFormData({ ...formData, govIdType: e.target.value })}
                        className="text-[10px] text-slate-300 bg-[#0C0F16] rounded px-1.5 py-0.5 border border-white/[0.1]"
                      >
                        <option value="Driver's License">Driver's License</option>
                        <option value="PhilSys / National ID">PhilSys / National ID</option>
                        <option value="SSS / UMID">SSS / UMID</option>
                        <option value="Passport">Passport</option>
                        <option value="PRC ID">PRC License</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Gov ID Front */}
                      <div
                        onClick={() => govIdInputRef.current?.click()}
                        className="border border-dashed border-white/[0.15] hover:border-sky-500/60 rounded-lg p-2.5 flex items-center justify-between cursor-pointer bg-[#0C0F16] hover:bg-[#171C28]/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {formData.validGovId ? (
                            <ResolvedMediaImage
                              src={formData.validGovId}
                              alt="Gov ID Front"
                              className="w-14 h-9 rounded-md object-cover border border-white/[0.1] shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-9 rounded-md bg-[#171C28] flex items-center justify-center text-slate-400 shrink-0">
                              <FileCheck className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-200 block truncate">
                              {formData.validGovId ? 'Front Attached' : 'Upload Front'}
                            </span>
                            <span className="text-[10px] text-slate-500 block">
                              Tap to {formData.validGovId ? 'replace' : 'select'}
                            </span>
                          </div>
                        </div>
                        <Upload className="h-4 w-4 text-sky-400 shrink-0 ml-2" />
                      </div>

                      {/* Gov ID Back */}
                      <div
                        onClick={() => govIdBackInputRef.current?.click()}
                        className="border border-dashed border-white/[0.15] hover:border-sky-500/60 rounded-lg p-2.5 flex items-center justify-between cursor-pointer bg-[#0C0F16] hover:bg-[#171C28]/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {formData.validGovIdBack ? (
                            <ResolvedMediaImage
                              src={formData.validGovIdBack}
                              alt="Gov ID Back"
                              className="w-14 h-9 rounded-md object-cover border border-white/[0.1] shrink-0"
                            />
                          ) : (
                            <div className="w-14 h-9 rounded-md bg-[#171C28] flex items-center justify-center text-slate-400 shrink-0">
                              <FileCheck className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-200 block truncate">
                              {formData.validGovIdBack ? 'Back Attached' : 'Upload Back'}
                            </span>
                            <span className="text-[10px] text-slate-500 block">
                              Tap to {formData.validGovIdBack ? 'replace' : 'select'}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0 ml-2">
                          {formData.validGovIdBack && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setFormData((prev) => ({ ...prev, validGovIdBack: '' }));
                              }}
                              className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                              title="Remove Back ID"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <Upload className="h-4 w-4 text-sky-400" />
                        </div>
                      </div>
                    </div>
                    <input
                      ref={govIdInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, 'validGovId')}
                    />
                    <input
                      ref={govIdBackInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, 'validGovIdBack')}
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">Operational Notes (Optional)</label>
                  <textarea
                    rows={2}
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value.toUpperCase() })}
                    placeholder="E.G. CHEMICAL LOGISTICS CERTIFIED."
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg focus:border-sky-500 text-white placeholder-slate-500 uppercase"
                  />
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="flex justify-end gap-2 pt-3 mt-2 border-t border-white/[0.07] shrink-0 bg-[#10141D]">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-lg text-slate-400 hover:text-white font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold transition-colors cursor-pointer"
                >
                  {editingMember ? 'Save Changes' : 'Register Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VIEW DETAILS MODAL */}
      {viewingMember && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#10141D] rounded-xl max-w-lg w-full p-4 sm:p-6 shadow-2xl border border-white/[0.09] text-white flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] shrink-0">
              <div className="flex items-center gap-2.5">
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider ${
                    POSITION_STYLES[viewingMember.position]?.labelColor || 'text-indigo-400'
                  }`}
                >
                  {viewingMember.position}
                </span>
                <span aria-hidden="true" className="text-slate-600">&middot;</span>
                <h2 className="text-lg font-bold text-white">{viewingMember.fullName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setViewingMemberId(null)}
                className="text-slate-400 hover:text-white p-1 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4 my-3 text-xs overflow-y-auto flex-1 pr-1.5 sm:pr-2.5">
              <div className="flex items-center gap-4 p-3 bg-[#0C0F16] rounded-lg border border-white/[0.07]">
                <ResolvedMediaImage
                  src={viewingMember.photoRef}
                  alt={viewingMember.fullName}
                  referrerPolicy="no-referrer"
                  onClick={() => openMemberImageGallery(viewingMember, 'photoRef')}
                  title="Click to inspect photo"
                  className="w-16 h-16 rounded-lg object-cover border border-white/[0.1] cursor-pointer hover:opacity-85 transition-opacity"
                />
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-white text-sm truncate">{viewingMember.fullName}</div>
                  {(viewingMember.registeredUserId || viewingMember.email) && (
                    <div className="text-emerald-400 text-[11px] font-medium mt-0.5 flex items-center gap-1.5">
                      <UserCheck className="h-3 w-3 shrink-0" />
                      <span>
                        {viewingMember.registeredUserId ? 'Gmail Sign-In Linked' : 'Gmail Profile Saved'}
                      </span>
                    </div>
                  )}
                  <div className="text-slate-300 text-[11px] mt-1 flex items-center gap-1.5 min-w-0">
                    <Mail className="h-3 w-3 text-sky-400 shrink-0" />
                    <span className="text-slate-400 shrink-0">Gmail:</span>
                    {viewingMember.email ? (
                      <a
                        href={`mailto:${viewingMember.email}`}
                        className="text-sky-300 hover:underline truncate font-medium"
                      >
                        {viewingMember.email}
                      </a>
                    ) : (
                      <span className="text-slate-500">Not set (add @gmail.com to link sign-in)</span>
                    )}
                  </div>
                  <div className="text-slate-400 font-medium mt-0.5 flex items-center gap-1.5 tabular-nums">
                    <Phone className="h-3 w-3 text-slate-500 shrink-0" />
                    {viewingMember.contactNumber ? (
                      <a href={`tel:${viewingMember.contactNumber}`} className="text-sky-400 hover:underline">
                        {viewingMember.contactNumber}
                      </a>
                    ) : (
                      <span className="text-slate-500">No contact number provided</span>
                    )}
                  </div>
                  {viewingMember.vehicleAssigned && (
                    <div className="text-slate-400 text-[11px] mt-1 flex items-center gap-1">
                      <Truck className="h-3 w-3 text-slate-500 shrink-0" />
                      <span className="truncate">{viewingMember.vehicleAssigned}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="font-semibold text-slate-300 text-xs uppercase tracking-wider">
                  Verified Identity Documents (Front &amp; Back)
                </h4>

                {/* Company ID Front & Back */}
                <div className="p-2.5 rounded-lg border border-white/[0.07] bg-[#0C0F16] space-y-2">
                  <div className="font-semibold text-slate-300 text-[11px]">Company ID</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <div className="text-[10px] text-slate-400 mb-1 flex items-center justify-between">
                        <span>Front</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleQuickUpload(viewingMember, 'companyId')}
                            className="text-slate-400 hover:text-sky-300 cursor-pointer"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => openMemberImageGallery(viewingMember, 'companyId')}
                            className="text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            Inspect <ExternalLink className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                      <ResolvedMediaImage
                        src={viewingMember.companyId}
                        alt="Company ID Front"
                        className="w-full h-24 object-cover rounded-md border border-white/[0.08] cursor-pointer"
                        onClick={() => openMemberImageGallery(viewingMember, 'companyId')}
                      />
                    </div>

                    <div>
                      <div className="text-[10px] text-slate-400 mb-1 flex items-center justify-between">
                        <span>Back</span>
                        {viewingMember.companyIdBack && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleQuickUpload(viewingMember, 'companyIdBack')}
                              className="text-slate-400 hover:text-sky-300 cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => openMemberImageGallery(viewingMember, 'companyIdBack')}
                              className="text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                            >
                              Inspect <ExternalLink className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      {viewingMember.companyIdBack ? (
                        <ResolvedMediaImage
                          src={viewingMember.companyIdBack}
                          alt="Company ID Back"
                          className="w-full h-24 object-cover rounded-md border border-white/[0.08] cursor-pointer"
                          onClick={() => openMemberImageGallery(viewingMember, 'companyIdBack')}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleQuickUpload(viewingMember, 'companyIdBack')}
                          className="w-full h-24 rounded-md border border-dashed border-white/[0.14] hover:border-sky-500/60 bg-[#10141D] hover:bg-[#171C28] flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                        >
                          <Upload className="h-4 w-4 text-sky-400" />
                          <span className="text-[11px] font-semibold">Upload Back Side</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Valid Gov ID Front & Back */}
                <div className="p-2.5 rounded-lg border border-white/[0.07] bg-[#0C0F16] space-y-2">
                  <div className="font-semibold text-slate-300 text-[11px]">
                    Valid Gov. ID ({viewingMember.govIdType || 'Gov ID'})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <div className="text-[10px] text-slate-400 mb-1 flex items-center justify-between">
                        <span>Front</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleQuickUpload(viewingMember, 'validGovId')}
                            className="text-slate-400 hover:text-sky-300 cursor-pointer"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => openMemberImageGallery(viewingMember, 'validGovId')}
                            className="text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                          >
                            Inspect <ExternalLink className="h-2.5 w-2.5" />
                          </button>
                        </div>
                      </div>
                      <ResolvedMediaImage
                        src={viewingMember.validGovId}
                        alt="Valid Gov ID Front"
                        className="w-full h-24 object-cover rounded-md border border-white/[0.08] cursor-pointer"
                        onClick={() => openMemberImageGallery(viewingMember, 'validGovId')}
                      />
                    </div>

                    <div>
                      <div className="text-[10px] text-slate-400 mb-1 flex items-center justify-between">
                        <span>Back</span>
                        {viewingMember.validGovIdBack && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleQuickUpload(viewingMember, 'validGovIdBack')}
                              className="text-slate-400 hover:text-sky-300 cursor-pointer"
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => openMemberImageGallery(viewingMember, 'validGovIdBack')}
                              className="text-sky-400 hover:underline flex items-center gap-0.5 cursor-pointer"
                            >
                              Inspect <ExternalLink className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                      {viewingMember.validGovIdBack ? (
                        <ResolvedMediaImage
                          src={viewingMember.validGovIdBack}
                          alt="Valid Gov ID Back"
                          className="w-full h-24 object-cover rounded-md border border-white/[0.08] cursor-pointer"
                          onClick={() => openMemberImageGallery(viewingMember, 'validGovIdBack')}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleQuickUpload(viewingMember, 'validGovIdBack')}
                          className="w-full h-24 rounded-md border border-dashed border-white/[0.14] hover:border-sky-500/60 bg-[#10141D] hover:bg-[#171C28] flex flex-col items-center justify-center gap-1 text-slate-400 hover:text-sky-300 transition-colors cursor-pointer"
                        >
                          <Upload className="h-4 w-4 text-sky-400" />
                          <span className="text-[11px] font-semibold">Upload Back Side</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {viewingMember.notes && (
                <div className="p-3 bg-[#0C0F16] border border-white/[0.07] rounded-lg">
                  <div className="font-semibold text-slate-400 text-[10px] uppercase">Notes</div>
                  <p className="text-slate-300 text-xs mt-0.5">{viewingMember.notes}</p>
                </div>
              )}
            </div>

            {/* Sticky Action Footer */}
            <div className="flex justify-end gap-2 pt-3 mt-1 border-t border-white/[0.07] shrink-0 bg-[#10141D]">
              <button
                type="button"
                onClick={() => {
                  const toEdit = viewingMember;
                  setViewingMemberId(null);
                  handleOpenEdit(toEdit);
                }}
                className="px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold transition-colors cursor-pointer"
              >
                Edit Profile
              </button>
              <button
                type="button"
                onClick={() => setViewingMemberId(null)}
                className="px-4 py-2 bg-[#171C28] hover:bg-[#1E2535] text-slate-200 rounded-lg font-semibold border border-white/[0.08] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE MODAL */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#10141D] rounded-xl max-w-sm w-full p-5 shadow-2xl border border-white/[0.09] text-center text-white">
            <div className="h-11 w-11 rounded-full bg-rose-500/10 text-rose-400 border border-rose-500/25 flex items-center justify-center mx-auto mb-3">
              <AlertCircle className="h-5 w-5" />
            </div>
            <h3 className="font-bold text-base text-white">Remove Personnel Record?</h3>
            <p className="text-xs text-slate-400 mt-1">
              {members.find((m) => m.id === confirmDeleteId)?.registeredUserId
                ? 'This will remove this logistics team member, their credentials, and their portal login account.'
                : 'This will remove this logistics team member and their credentials.'}
            </p>
            <div className="flex justify-center gap-2 mt-4">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-200 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteMember(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMAGE INSPECT MODAL */}
      <PhotoLightboxModal
        isOpen={Boolean(inspectGallery)}
        title={inspectGallery?.title || ''}
        docLabelPrefix="Credential"
        items={inspectGallery?.items || []}
        currentIndex={inspectGallery?.currentIndex || 0}
        onIndexChange={(nextIndex) =>
          setInspectGallery((prev) => (prev ? { ...prev, currentIndex: nextIndex } : prev))
        }
        onClose={() => setInspectGallery(null)}
        footerNote="Personnel Verification Archive"
      />

      {/* DOM-mounted input for quick personnel credential uploads */}
      <input
        ref={quickUploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleQuickUploadFileChange}
      />
    </div>
  );
};
