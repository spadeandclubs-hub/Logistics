import React, { useState, useMemo, useRef, useTransition, useEffect } from 'react';
import {
  Calendar,
  CalendarDays,
  Plus,
  FileSpreadsheet,
  Printer,
  Search,
  Filter,
  X,
  Edit3,
  Trash2,
  Eye,
  Clock,
  Gauge,
  BatteryCharging,
  ShieldCheck,
  Lock,
  RotateCcw,
  Camera,
  Image as ImageIcon,
  AlertTriangle,
  UploadCloud,
  FileText,
  Download,
  CheckCircle2,
  SlidersHorizontal,
  Package,
  Truck,
  LayoutGrid,
  Table2,
  Building2,
  MapPin,
  Phone,
  User,
  Copy,
  GripVertical,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import { readAndCompressImageFile } from '../utils/imageCompress';
import {
  CompanyRecord,
  DeliveryRoute,
  RouteItemEntry,
  DocumentEntry,
  OrderEntry,
  TeamMember,
  DocType,
  DOC_TYPE_LABELS,
  OrderType,
  DeliveryRemark,
  REMARK_CONFIG,
  ADMIN_EMAIL,
  MAX_DELIVERY_PICTURES,
  MAX_UPLOADED_DOCUMENTS,
  UserRolePosition,
  PositionType,
  EndorsedDocsChecklist,
  EndorsedCopyDocKey,
  EndorsementDepartment,
  CollectionDepartment,
  CheckOrXSymbol,
  createEmptyEndorsedDocsChecklist,
  RouteCategory,
  ROUTE_CATEGORIES,
  ROUTE_CATEGORY_CONFIG,
  COMPLETED_STATUSES,
  getCompletedStatusForCategory,
  inferRouteCategory,
  normalizeDeliveryRemark,
  ELECTRIC_VEHICLES,
  isElectricVehicle,
  getRouteKmReading,
  getRouteBatteryPercent,
} from '../types/logistics';
import { RouteFilterSummary } from '../utils/pdfGenerator';
import { exportRouteManifestExcel } from '../utils/excelGenerator';
import { ImportDistributionModal } from './ImportDistributionModal';
import { PrintManifestModal } from './PrintManifestModal';
import {
  AdminClearanceFields,
  AdminClearanceModal,
  AdminClearanceSummaryBadges,
  isRouteEndorsed,
  CollectionClearanceFields,
  CollectionClearanceModal,
  CollectionClearanceSummaryBadge,
  isCollectionEndorsed,
} from './AdminClearanceSection';
import { normalizeCompanyKey } from '../utils/companyDb';
import { ResolvedMediaImage } from './MediaImage';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { CameraCaptureModal } from './CameraCaptureModal';
import { TimePeriodInput, formatTimeWithAutoPeriod } from './TimePeriodInput';
import { offloadDataUrlToLocalRef, resolveMediaUrl } from '../services/routeMediaStore';
import {
  getMatchedTeamMemberIds,
  isRouteAssignedToUser,
  isUserAssignedAsDriver,
  isUserAssignedAsStaff,
} from '../utils/personnelMatch';

const ROUTE_EDIT_DRAFT_STORAGE_KEY = 'nti_route_edit_draft_v1';
const ROUTE_EDIT_DRAFT_MAX_AGE_MS = 12 * 60 * 60 * 1000;

const getPresentDayDateStr = (): string => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const USER_HIDDEN_STATUSES: DeliveryRemark[] = [
  'Done Del. c/o 3rd Party',
  'Done Pick-up c/o Sales/NTI Employee',
  'Done Pick-up c/o Client',
];

const getEffectiveUserRouteStatus = (
  route: DeliveryRoute,
  isAdminUser: boolean,
  userFullName: string | undefined,
  matchedMemberIds: Set<string>,
  rolePosition: UserRolePosition
): DeliveryRemark => {
  const baseStatus = normalizeDeliveryRemark(route.remarks);
  if (isAdminUser) return baseStatus;
  if (baseStatus === 'Delayed') return 'Delayed';

  const hasDriverOut = Boolean((route.driverTimeOut || '').trim());
  const hasStaffOut = Boolean((route.staffTimeOut || '').trim());
  const assignedDriver = isUserAssignedAsDriver(route, userFullName, matchedMemberIds);
  const assignedStaff = isUserAssignedAsStaff(route, userFullName, matchedMemberIds);

  const category = inferRouteCategory(route);
  const completedForCat = getCompletedStatusForCategory(category);
  const safeCompletedStatus: DeliveryRemark = USER_HIDDEN_STATUSES.includes(completedForCat)
    ? 'Delivered'
    : completedForCat;

  const isDriverPerspective =
    rolePosition === 'Driver' ||
    (rolePosition === 'Hybrid' && assignedDriver && !assignedStaff);
  const isStaffPerspective =
    rolePosition === 'Del. Staff' ||
    (rolePosition === 'Hybrid' && assignedStaff && !assignedDriver);

  if (isDriverPerspective) {
    if (hasDriverOut) {
      return COMPLETED_STATUSES.includes(baseStatus) ? baseStatus : safeCompletedStatus;
    }
    if (hasStaffOut) {
      return 'Scheduled';
    }
    return baseStatus;
  }

  if (isStaffPerspective) {
    if (hasStaffOut) {
      return COMPLETED_STATUSES.includes(baseStatus) ? baseStatus : safeCompletedStatus;
    }
    if (hasDriverOut) {
      return 'Scheduled';
    }
    return baseStatus;
  }

  if (hasDriverOut || hasStaffOut) {
    return COMPLETED_STATUSES.includes(baseStatus) ? baseStatus : safeCompletedStatus;
  }
  return baseStatus;
};

const hasUserUpdatedData = (r: DeliveryRoute): boolean => {
  return Boolean(
    (r.receivedReleasedBy || '').trim() ||
    (r.driverTimeIn || '').trim() ||
    (r.driverTimeOut || '').trim() ||
    (r.staffTimeIn || '').trim() ||
    (r.staffTimeOut || '').trim() ||
    (r.timeIn || '').trim() ||
    (r.timeOut || '').trim() ||
    getRouteKmReading(r).trim() ||
    getRouteBatteryPercent(r).trim() ||
    (r.kmBattValue || '').trim() ||
    (Array.isArray(r.deliveryPictures) && r.deliveryPictures.length > 0) ||
    normalizeDeliveryRemark(r.remarks) !== 'Scheduled' ||
    (r.delayedReason || '').trim()
  );
};

const resetUserUpdatedFieldsOnRoute = (r: DeliveryRoute): DeliveryRoute => ({
  ...r,
  receivedReleasedBy: '',
  remarks: 'Scheduled',
  delayedReason: undefined,
  delayedResolved: undefined,
  resolvedNotes: undefined,
  resolvedDate: undefined,
  driverTimeIn: '',
  driverTimeOut: '',
  staffTimeIn: '',
  staffTimeOut: '',
  timeIn: undefined,
  timeOut: undefined,
  kmBattType: 'KM',
  kmBattValue: '',
  kmReading: '',
  batteryPercent: undefined,
  deliveryPictures: [],
  updatedAt: new Date().toISOString(),
});

interface ScheduledRoutesProps {
  routes: DeliveryRoute[];
  teamMembers: TeamMember[];
  companies?: CompanyRecord[];
  currentUserEmail: string;
  currentUserMatchEmail?: string;
  currentUserName?: string;
  currentUserId?: string;
  currentUsername?: string;
  currentUserPosition: UserRolePosition;
  onAddRoute: (route: DeliveryRoute) => void | Promise<void>;
  onAddRoutes?: (routes: DeliveryRoute[]) => void | Promise<void>;
  onUpdateRoute: (route: DeliveryRoute) => void | Promise<void>;
  onUpdateRoutesBatch?: (routes: DeliveryRoute[]) => void | Promise<void>;
  onDeleteRoute: (id: string) => void;
  onReorderRoutes?: (updates: Array<{ id: string; sortOrder: number | null }>) => Promise<void> | void;
  highlightedRouteId?: string | null;
}

export const ScheduledRoutes: React.FC<ScheduledRoutesProps> = ({
  routes,
  teamMembers,
  companies = [],
  currentUserEmail,
  currentUserMatchEmail,
  currentUserName = '',
  currentUserId,
  currentUsername,
  currentUserPosition,
  onAddRoute,
  onAddRoutes,
  onUpdateRoute,
  onUpdateRoutesBatch,
  onDeleteRoute,
  onReorderRoutes,
  highlightedRouteId,
}) => {
  const isAdmin = currentUserEmail.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

  // Position Perspective Mode: auto, driver, staff, or all
  const [perspectiveMode, setPerspectiveMode] = useState<'auto' | 'Driver' | 'Del. Staff' | 'All'>('auto');
  // Responsive Route Display Mode: auto (Cards on mobile/tablet, Table on desktop), cards, or table
  const [viewLayout, setViewLayout] = useState<'auto' | 'cards' | 'table'>('auto');
  // Drag-and-drop route rearrangement state
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [draggedRouteId, setDraggedRouteId] = useState<string | null>(null);
  const [dragOverRouteId, setDragOverRouteId] = useState<string | null>(null);
  const [dragArmedRouteId, setDragArmedRouteId] = useState<string | null>(null);
  const touchDraggingIdRef = useRef<string | null>(null);

  const effectivePerspective: 'Driver' | 'Del. Staff' | 'Admin' | 'All' = useMemo(() => {
    if (!isAdmin) {
      if (currentUserPosition === 'Driver') return 'Driver';
      if (currentUserPosition === 'Del. Staff') return 'Del. Staff';
      return 'All';
    }
    if (perspectiveMode !== 'auto') {
      if (perspectiveMode === 'Driver') return 'Driver';
      if (perspectiveMode === 'Del. Staff') return 'Del. Staff';
      return 'All';
    }
    return 'Admin';
  }, [isAdmin, currentUserPosition, perspectiveMode]);

  const matchedMemberIds = useMemo(
    () =>
      getMatchedTeamMemberIds(currentUserName, teamMembers, {
        userId: currentUserId,
        username: currentUsername,
        email: currentUserMatchEmail,
      }),
    [currentUserName, teamMembers, currentUserId, currentUsername, currentUserMatchEmail]
  );

  const roleScopedRoutes = useMemo(() => {
    if (isAdmin) return routes;
    return routes.filter(
      (route) =>
        !USER_HIDDEN_STATUSES.includes(route.remarks) &&
        isRouteAssignedToUser(route, currentUserName, matchedMemberIds, currentUserPosition)
    );
  }, [isAdmin, routes, currentUserName, matchedMemberIds, currentUserPosition]);

  // Present day date ("YYYY-MM-DD" in local device timezone), refreshed automatically if left open past midnight
  const [presentDayDate, setPresentDayDate] = useState<string>(() => getPresentDayDateStr());

  useEffect(() => {
    const syncPresentDay = () => {
      const today = getPresentDayDateStr();
      setPresentDayDate((prev) => (prev === today ? prev : today));
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncPresentDay();
      }
    };
    window.addEventListener('focus', syncPresentDay);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const timer = window.setInterval(syncPresentDay, 60_000);
    return () => {
      window.removeEventListener('focus', syncPresentDay);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(timer);
    };
  }, []);

  // CASCADING FILTERS STATE
  // 1st Dropdown: Position filter (All Positions, Driver, Del. Staff, Hybrid)
  const [filterPosition, setFilterPosition] = useState<'all' | PositionType>('all');
  // 2nd Dropdown: Member name filter (lists crew matching selected position)
  const [filterMemberId, setFilterMemberId] = useState<string>('all');

  const [selectedRemark, setSelectedRemark] = useState<string>(() => (isAdmin ? 'all' : 'Scheduled'));
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedDocType, setSelectedDocType] = useState<string>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [showAllDates, setShowAllDates] = useState<boolean>(false);
  const [userRouteMovedNotice, setUserRouteMovedNotice] = useState<{
    companyName: string;
    targetStatus: DeliveryRemark;
  } | null>(null);

  useEffect(() => {
    if (!isAdmin) {
      setSelectedRemark((prev) =>
        prev === 'all' || USER_HIDDEN_STATUSES.includes(prev as DeliveryRemark) ? 'Scheduled' : prev
      );
    }
  }, [isAdmin]);

  // If navigating directly to a highlighted route from another tab (e.g. Company Database),
  // automatically match its schedule date when it is outside the present day.
  useEffect(() => {
    if (!highlightedRouteId) return;
    const target = roleScopedRoutes.find((r) => r.id === highlightedRouteId);
    if (target?.scheduleDate && target.scheduleDate !== presentDayDate) {
      setShowAllDates(false);
      setDateFrom(target.scheduleDate);
      setDateTo(target.scheduleDate);
    }
  }, [highlightedRouteId, roleScopedRoutes, presentDayDate]);

  // Search Input with 60fps responsiveness
  const [searchInput, setSearchInput] = useState<string>('');
  const [deferredSearch, setDeferredSearch] = useState<string>('');
  const [, startTransition] = useTransition();

  const handleSearchChange = (val: string) => {
    setSearchInput(val);
    startTransition(() => {
      setDeferredSearch(val);
    });
  };

  // Dynamically populated team members based on 1st dropdown (Position)
  const teamMembersForFilter = useMemo(() => {
    if (filterPosition === 'Driver') {
      return teamMembers.filter((m) => m.position === 'Driver' || m.position === 'Hybrid');
    }
    if (filterPosition === 'Del. Staff') {
      return teamMembers.filter((m) => m.position === 'Del. Staff' || m.position === 'Hybrid');
    }
    if (filterPosition !== 'all') {
      return teamMembers.filter((m) => m.position === filterPosition);
    }
    return teamMembers;
  }, [teamMembers, filterPosition]);

  // Handle position change: reset member selection if not in new filtered list
  const handlePositionFilterChange = (pos: 'all' | PositionType) => {
    setFilterPosition(pos);
    setFilterMemberId('all');
  };

  // Modals State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<DeliveryRoute | null>(null);
  const [copiedFromLabel, setCopiedFromLabel] = useState<string | null>(null);
  const [viewingRoute, setViewingRoute] = useState<DeliveryRoute | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showManifestPrintModal, setShowManifestPrintModal] = useState(false);
  const [adminRestrictedAlert, setAdminRestrictedAlert] = useState<string | null>(null);
  const [endorsementRoute, setEndorsementRoute] = useState<DeliveryRoute | null>(null);
  const [collectionEndorsementRoute, setCollectionEndorsementRoute] = useState<DeliveryRoute | null>(null);
  const [statusManuallySet, setStatusManuallySet] = useState(false);
  const [autoStatusActive, setAutoStatusActive] = useState(false);
  const statusManuallySetRef = useRef(false);
  const autoStatusActiveRef = useRef(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [isProcessingPhotos, setIsProcessingPhotos] = useState(false);
  const [isProcessingDocs, setIsProcessingDocs] = useState(false);
  const [quickCapturingRouteId, setQuickCapturingRouteId] = useState<string | null>(null);
  const [cameraModalContext, setCameraModalContext] = useState<
    | { mode: 'form'; remaining: number }
    | { mode: 'quick'; route: DeliveryRoute; remaining: number }
    | null
  >(null);
  const draftRestoreDoneRef = useRef(false);
  const [resetUserUpdatesTarget, setResetUserUpdatesTarget] = useState<{
    scope: 'all' | 'filtered' | 'single';
    route?: DeliveryRoute;
  } | null>(null);
  const [isResettingUserUpdates, setIsResettingUserUpdates] = useState(false);
  const [adminResetBanner, setAdminResetBanner] = useState<string | null>(null);

  const canEditDriverTime = useMemo(() => {
    if (isAdmin) return true;
    if (!editingRoute) return false;
    if (currentUserPosition !== 'Driver' && currentUserPosition !== 'Hybrid') {
      return false;
    }
    return isUserAssignedAsDriver(editingRoute, currentUserName, matchedMemberIds);
  }, [editingRoute, isAdmin, currentUserPosition, currentUserName, matchedMemberIds]);

  const canEditStaffTime = useMemo(() => {
    if (isAdmin) return true;
    if (!editingRoute) return false;
    if (currentUserPosition !== 'Del. Staff' && currentUserPosition !== 'Hybrid') {
      return false;
    }
    return isUserAssignedAsStaff(editingRoute, currentUserName, matchedMemberIds);
  }, [editingRoute, isAdmin, currentUserPosition, currentUserName, matchedMemberIds]);

  const canEditKmBattery = isAdmin || canEditDriverTime;

  // Keep detail modal synced whenever parent routes update
  useEffect(() => {
    if (!viewingRoute) return;
    const latest = routes.find((r) => r.id === viewingRoute.id);
    if (latest && latest !== viewingRoute) {
      setViewingRoute(latest);
    }
  }, [routes, viewingRoute]);

  const sanitizeChecklist = (raw?: EndorsedDocsChecklist): EndorsedDocsChecklist => {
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

  const computeAutoStatus = (
    currentStatus: DeliveryRemark,
    category: RouteCategory,
    driverTimeIn: string,
    driverTimeOut: string,
    staffTimeIn: string,
    staffTimeOut: string,
    canAuto: boolean
  ): { remarks: DeliveryRemark; isAuto: boolean } => {
    const hasAnyTimeIn = Boolean((driverTimeIn || '').trim() || (staffTimeIn || '').trim());
    const hasAnyTimeOut = Boolean((driverTimeOut || '').trim() || (staffTimeOut || '').trim());

    if (hasAnyTimeOut) {
      if (
        currentStatus === 'Scheduled' ||
        canAuto ||
        COMPLETED_STATUSES.includes(currentStatus)
      ) {
        return { remarks: getCompletedStatusForCategory(category), isAuto: true };
      }
      return { remarks: currentStatus, isAuto: false };
    }

    if (!hasAnyTimeIn && !hasAnyTimeOut && canAuto) {
      return { remarks: 'Scheduled', isAuto: false };
    }

    if (COMPLETED_STATUSES.includes(currentStatus)) {
      return { remarks: getCompletedStatusForCategory(category), isAuto: false };
    }

    return { remarks: currentStatus, isAuto: false };
  };

  const updateTimeFieldsWithAutoStatus = (
    patch: Partial<{
      driverTimeIn: string;
      driverTimeOut: string;
      staffTimeIn: string;
      staffTimeOut: string;
    }>
  ) => {
    const allowedPatch: Partial<{
      driverTimeIn: string;
      driverTimeOut: string;
      staffTimeIn: string;
      staffTimeOut: string;
    }> = {};
    if (canEditDriverTime) {
      if (patch.driverTimeIn !== undefined) allowedPatch.driverTimeIn = patch.driverTimeIn;
      if (patch.driverTimeOut !== undefined) allowedPatch.driverTimeOut = patch.driverTimeOut;
    }
    if (canEditStaffTime) {
      if (patch.staffTimeIn !== undefined) allowedPatch.staffTimeIn = patch.staffTimeIn;
      if (patch.staffTimeOut !== undefined) allowedPatch.staffTimeOut = patch.staffTimeOut;
    }
    if (Object.keys(allowedPatch).length === 0) return;

    setFormData((prev) => {
      const next = { ...prev, ...allowedPatch };
      if (statusManuallySetRef.current) {
        return next;
      }
      const autoResult = computeAutoStatus(
        prev.remarks,
        prev.category,
        next.driverTimeIn,
        next.driverTimeOut,
        next.staffTimeIn,
        next.staffTimeOut,
        autoStatusActiveRef.current
      );
      autoStatusActiveRef.current = autoResult.isAuto;
      return { ...next, remarks: autoResult.remarks };
    });
  };

  // Unified Lightbox Modal for Delivery Pictures & Uploaded Documents
  const [mediaViewerData, setMediaViewerData] = useState<{
    title: string;
    items: string[];
    currentIndex: number;
    docLabelPrefix: string;
  } | null>(null);

  // Form State
  const [formData, setFormData] = useState<{
    category: RouteCategory;
    deliveryVehicle: string;
    assignedDriverId: string;
    assignedStaffId: string;
    companyName: string;
    purposeItemDescription: string;
    docType: DocType;
    docNumber: string;
    orderType: OrderType;
    orderNumber: string;
    items: RouteItemEntry[];
    receivedReleasedBy: string;
    remarks: DeliveryRemark;
    delayedReason: string;
    driverTimeIn: string;
    driverTimeOut: string;
    staffTimeIn: string;
    staffTimeOut: string;
    deliveryPictures: string[];
    uploadedDocuments: string[];
    kmBattType: 'KM' | 'Batt%';
    kmBattValue: string;
    kmReading: string;
    batteryPercent: string;
    scheduleDate: string;
    address: string;
    contactPerson1: string;
    contactNumber1: string;
    contactPerson2: string;
    contactNumber2: string;
    notes: string;
    endorsedDocsTo: string;
    endorsedDocsDepartment: EndorsementDepartment | '';
    endorsedDocsDate: string;
    endorsedDocsChecklist: EndorsedDocsChecklist;
    endorsedCollectionSymbol: CheckOrXSymbol;
    endorsedCollectionTo: string;
    endorsedCollectionDepartment: CollectionDepartment | '';
    endorsedCollectionDate: string;
  }>({
    category: 'Delivery',
    deliveryVehicle: '',
    assignedDriverId: '',
    assignedStaffId: '',
    companyName: '',
    purposeItemDescription: '',
    docType: 'DR',
    docNumber: '',
    orderType: 'PO',
    orderNumber: '',
    items: [
      {
        id: 'item-1',
        companyName: '',
        purposeItemDescription: '',
        purposeDescriptions: [''],
        docType: 'DR',
        docNumber: '',
        documents: [
          {
            id: 'doc-1',
            docType: 'DR',
            docNumber: '',
          },
        ],
        orderType: 'PO',
        orderNumber: '',
        orders: [
          {
            id: 'ord-1',
            orderType: 'PO',
            orderNumber: '',
          },
        ],
      },
    ],
    receivedReleasedBy: '',
    remarks: 'Delivered',
    delayedReason: '',
    driverTimeIn: '',
    driverTimeOut: '',
    staffTimeIn: '',
    staffTimeOut: '',
    deliveryPictures: [],
    uploadedDocuments: [],
    kmBattType: 'KM',
    kmBattValue: '',
    kmReading: '',
    batteryPercent: '',
    scheduleDate: getPresentDayDateStr(),
    address: '',
    contactPerson1: '',
    contactNumber1: '',
    contactPerson2: '',
    contactNumber2: '',
    notes: '',
    endorsedDocsTo: '',
    endorsedDocsDepartment: '',
    endorsedDocsDate: '',
    endorsedDocsChecklist: createEmptyEndorsedDocsChecklist(),
    endorsedCollectionSymbol: '',
    endorsedCollectionTo: '',
    endorsedCollectionDepartment: '',
    endorsedCollectionDate: '',
  });

  const [showAddressSuggestions, setShowAddressSuggestions] = useState(false);
  const [activeCompanySuggestIdx, setActiveCompanySuggestIdx] = useState<number | null>(null);
  const [activePurposeSuggestKey, setActivePurposeSuggestKey] = useState<string | null>(null);

  const photoCaptureInputRef = useRef<HTMLInputElement>(null);
  const photoGalleryInputRef = useRef<HTMLInputElement>(null);
  const docUploadInputRef = useRef<HTMLInputElement>(null);
  const quickCaptureInputRef = useRef<HTMLInputElement>(null);
  const quickGalleryFallbackInputRef = useRef<HTMLInputElement>(null);
  const quickCaptureRouteRef = useRef<DeliveryRoute | null>(null);
  const delayedReasonInputRef = useRef<HTMLInputElement>(null);

  const clearRouteFormDraft = () => {
    try {
      sessionStorage.removeItem(ROUTE_EDIT_DRAFT_STORAGE_KEY);
    } catch {
      // ignore sessionStorage errors
    }
  };

  const closeFormModal = () => {
    setIsFormOpen(false);
    setCopiedFromLabel(null);
    setEditingRoute(null);
    setFormError(null);
    draftRestoreDoneRef.current = true;
    clearRouteFormDraft();
  };

  // Restore open Add/Edit Route modal draft if the mobile browser discarded the tab while the camera app was open
  useEffect(() => {
    if (draftRestoreDoneRef.current || isFormOpen) return;
    let raw: string | null = null;
    try {
      raw = sessionStorage.getItem(ROUTE_EDIT_DRAFT_STORAGE_KEY);
    } catch {
      draftRestoreDoneRef.current = true;
      return;
    }
    if (!raw) {
      draftRestoreDoneRef.current = true;
      return;
    }

    try {
      const parsed = JSON.parse(raw) as {
        editingRouteId: string | null;
        copiedFromLabel: string | null;
        statusManuallySet: boolean;
        autoStatusActive: boolean;
        formData: typeof formData;
        savedAt?: number;
      };
      if (parsed.savedAt && Date.now() - parsed.savedAt > ROUTE_EDIT_DRAFT_MAX_AGE_MS) {
        draftRestoreDoneRef.current = true;
        clearRouteFormDraft();
        return;
      }

      if (parsed.editingRouteId) {
        if (routes.length === 0) return; // Wait for routes to load before matching editingRouteId
        const targetRoute = routes.find((r) => r.id === parsed.editingRouteId) || null;
        draftRestoreDoneRef.current = true;
        if (!targetRoute) {
          clearRouteFormDraft();
          return;
        }
        if (
          !isAdmin &&
          !isRouteAssignedToUser(targetRoute, currentUserName, matchedMemberIds, currentUserPosition)
        ) {
          clearRouteFormDraft();
          return;
        }
        setEditingRoute(targetRoute);
      } else {
        draftRestoreDoneRef.current = true;
        if (!isAdmin) {
          clearRouteFormDraft();
          return;
        }
        setEditingRoute(null);
      }

      statusManuallySetRef.current = Boolean(parsed.statusManuallySet);
      autoStatusActiveRef.current = Boolean(parsed.autoStatusActive);
      setStatusManuallySet(Boolean(parsed.statusManuallySet));
      setAutoStatusActive(Boolean(parsed.autoStatusActive));
      setCopiedFromLabel(parsed.copiedFromLabel || null);
      if (parsed.formData) {
        setFormData(parsed.formData);
      }
      setIsFormOpen(true);
    } catch {
      draftRestoreDoneRef.current = true;
      clearRouteFormDraft();
    }
  }, [routes, isAdmin, currentUserName, matchedMemberIds, currentUserPosition, isFormOpen]);

  // Persist open Add/Edit Route modal state into sessionStorage (with media offloaded to IndexedDB)
  useEffect(() => {
    if (!isFormOpen) return;
    let cancelled = false;
    const draftRouteId = editingRoute?.id || 'draft-new-route';

    const saveDraft = async () => {
      try {
        const offloadedPics = await Promise.all(
          (formData.deliveryPictures || [])
            .filter((p): p is string => typeof p === 'string' && p.length > 0)
            .map((p) => (p.startsWith('data:') ? offloadDataUrlToLocalRef(p, draftRouteId, 'pic') : p))
        );
        const offloadedDocs = await Promise.all(
          (formData.uploadedDocuments || [])
            .filter((d): d is string => typeof d === 'string' && d.length > 0)
            .map((d) => (d.startsWith('data:') ? offloadDataUrlToLocalRef(d, draftRouteId, 'doc') : d))
        );
        if (cancelled) return;

        const payload = {
          editingRouteId: editingRoute?.id || null,
          copiedFromLabel,
          statusManuallySet,
          autoStatusActive,
          formData: {
            ...formData,
            deliveryPictures: offloadedPics,
            uploadedDocuments: offloadedDocs,
          },
          savedAt: Date.now(),
        };
        sessionStorage.setItem(ROUTE_EDIT_DRAFT_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // ignore sessionStorage quota/access errors
      }
    };

    void saveDraft();
    return () => {
      cancelled = true;
    };
  }, [isFormOpen, editingRoute, copiedFromLabel, statusManuallySet, autoStatusActive, formData]);

  const vehicleSuggestions = useMemo(() => {
    const set = new Set<string>(ELECTRIC_VEHICLES);
    teamMembers.forEach((m) => {
      if (m.vehicleAssigned && m.vehicleAssigned.trim()) {
        set.add(m.vehicleAssigned.trim());
      }
    });
    routes.forEach((r) => {
      if (r.deliveryVehicle && r.deliveryVehicle.trim()) {
        set.add(r.deliveryVehicle.trim());
      }
    });
    return Array.from(set);
  }, [teamMembers, routes]);

  const companySuggestionsPool = useMemo<CompanyRecord[]>(() => {
    const map = new Map<string, CompanyRecord>();
    companies.forEach((c) => {
      const key = normalizeCompanyKey(c.companyName);
      if (!key) return;
      map.set(key, c);
    });
    routes.forEach((r) => {
      const primaryName = (r.items?.[0]?.companyName || r.companyName || '').trim().toUpperCase();
      const key = normalizeCompanyKey(primaryName);
      if (!key || key === 'CLIENT') return;
      const existing = map.get(key);
      const addr = (r.address || '').trim().toUpperCase();
      const cp1 = (r.contactPerson1 || '').trim().toUpperCase();
      const cn1 = (r.contactNumber1 || '').trim().toUpperCase();
      const cp2 = (r.contactPerson2 || '').trim().toUpperCase();
      const cn2 = (r.contactNumber2 || '').trim().toUpperCase();
      if (!existing) {
        map.set(key, {
          id: `route-derived-${key}`,
          companyName: primaryName,
          address: addr,
          contactPerson1: cp1,
          contactNumber1: cn1,
          contactPerson2: cp2,
          contactNumber2: cn2,
          createdAt: r.createdAt || '',
          updatedAt: r.updatedAt || '',
        });
      } else {
        map.set(key, {
          ...existing,
          address: existing.address || addr,
          contactPerson1: existing.contactPerson1 || cp1,
          contactNumber1: existing.contactNumber1 || cn1,
          contactPerson2: existing.contactPerson2 || cp2,
          contactNumber2: existing.contactNumber2 || cn2,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.companyName.localeCompare(b.companyName));
  }, [companies, routes]);

  const companyContactMap = useMemo(() => {
    const map = new Map<string, CompanyRecord>();
    companySuggestionsPool.forEach((c) => {
      const key = normalizeCompanyKey(c.companyName);
      if (key) map.set(key, c);
    });
    return map;
  }, [companySuggestionsPool]);

  const getRouteContactInfo = (route: DeliveryRoute) => {
    const primaryComp = (route.items?.[0]?.companyName || route.companyName || '').trim();
    const compRec = primaryComp ? companyContactMap.get(normalizeCompanyKey(primaryComp)) : undefined;
    return {
      address: (route.address || compRec?.address || '').trim(),
      contactPerson1: (route.contactPerson1 || compRec?.contactPerson1 || '').trim(),
      contactNumber1: (route.contactNumber1 || compRec?.contactNumber1 || '').trim(),
      contactPerson2: (route.contactPerson2 || compRec?.contactPerson2 || '').trim(),
      contactNumber2: (route.contactNumber2 || compRec?.contactNumber2 || '').trim(),
    };
  };

  const addressSuggestionMatches = useMemo(() => {
    const qAddr = formData.address.trim().toUpperCase();
    const qPrimaryComp = (formData.items[0]?.companyName || '').trim().toUpperCase();
    const withAddress = companySuggestionsPool.filter((c) => Boolean(c.address?.trim()));
    if (!qAddr) {
      if (qPrimaryComp) {
        const prioritized = [
          ...withAddress.filter((c) => c.companyName.includes(qPrimaryComp)),
          ...withAddress.filter((c) => !c.companyName.includes(qPrimaryComp)),
        ];
        return prioritized.slice(0, 8);
      }
      return withAddress.slice(0, 8);
    }
    return withAddress
      .filter((c) => c.address.includes(qAddr) || c.companyName.includes(qAddr))
      .slice(0, 8);
  }, [companySuggestionsPool, formData.address, formData.items]);

  const getCompanySuggestionsForQuery = (query: string) => {
    const q = query.trim().toUpperCase();
    if (!q) return companySuggestionsPool.slice(0, 8);
    return companySuggestionsPool
      .filter((c) => c.companyName.includes(q) || (c.address && c.address.includes(q)))
      .slice(0, 8);
  };

  interface PurposeSuggestionItem {
    text: string;
    count: number;
    lastDate: string;
    companies: Set<string>;
  }

  const purposeSuggestionsPool = useMemo<PurposeSuggestionItem[]>(() => {
    const map = new Map<string, PurposeSuggestionItem>();

    const recordPurpose = (rawText: string | undefined, compName: string, routeDate: string) => {
      if (!rawText) return;
      const cleaned = rawText
        .replace(/^#\d+:\s*/i, '')
        .trim()
        .replace(/\s+/g, ' ')
        .toUpperCase();
      if (!cleaned) return;
      const existing = map.get(cleaned);
      const compKey = normalizeCompanyKey(compName);
      if (!existing) {
        const companiesSet = new Set<string>();
        if (compKey && compKey !== 'CLIENT') companiesSet.add(compKey);
        map.set(cleaned, {
          text: cleaned,
          count: 1,
          lastDate: routeDate,
          companies: companiesSet,
        });
      } else {
        existing.count += 1;
        if (routeDate > existing.lastDate) existing.lastDate = routeDate;
        if (compKey && compKey !== 'CLIENT') existing.companies.add(compKey);
      }
    };

    routes.forEach((r) => {
      const routeDate = r.scheduleDate || r.createdAt || '';
      if (r.items && r.items.length > 0) {
        r.items.forEach((it) => {
          const comp = it.companyName || r.companyName || '';
          if (it.purposeDescriptions && it.purposeDescriptions.length > 0) {
            it.purposeDescriptions.forEach((desc) => recordPurpose(desc, comp, routeDate));
          } else if (it.purposeItemDescription) {
            it.purposeItemDescription.split(/\s+\/\s+/).forEach((part) => recordPurpose(part, comp, routeDate));
          }
        });
      } else if (r.purposeItemDescription) {
        r.purposeItemDescription
          .split(/\s+\|\s+|\s+\/\s+/)
          .forEach((part) => recordPurpose(part, r.companyName || '', routeDate));
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return b.lastDate.localeCompare(a.lastDate);
    });
  }, [routes]);

  const getPurposeSuggestionsForQuery = (query: string, companyName: string) => {
    const q = query.trim().toUpperCase();
    const compKey = normalizeCompanyKey(companyName);
    const matching = q
      ? purposeSuggestionsPool.filter((p) => p.text.includes(q))
      : purposeSuggestionsPool;

    const sorted = [...matching].sort((a, b) => {
      const aMatchComp = compKey ? a.companies.has(compKey) : false;
      const bMatchComp = compKey ? b.companies.has(compKey) : false;
      if (aMatchComp !== bMatchComp) return aMatchComp ? -1 : 1;
      if (b.count !== a.count) return b.count - a.count;
      return b.lastDate.localeCompare(a.lastDate);
    });

    return sorted.slice(0, 10);
  };

  const handleSelectAddressSuggestion = (rec: CompanyRecord) => {
    setFormData((prev) => {
      const updatedItems = [...prev.items];
      const firstEmpty = !updatedItems[0]?.companyName?.trim();
      if (updatedItems[0] && (firstEmpty || prev.items.length === 1)) {
        updatedItems[0] = {
          ...updatedItems[0],
          companyName: rec.companyName,
        };
      }
      return {
        ...prev,
        address: rec.address || prev.address || '',
        companyName: updatedItems[0]?.companyName || prev.companyName || rec.companyName,
        items: updatedItems,
        contactPerson1: rec.contactPerson1 || prev.contactPerson1 || '',
        contactNumber1: rec.contactNumber1 || prev.contactNumber1 || '',
        contactPerson2: rec.contactPerson2 || prev.contactPerson2 || '',
        contactNumber2: rec.contactNumber2 || prev.contactNumber2 || '',
      };
    });
    setShowAddressSuggestions(false);
  };

  const handleSelectCompanySuggestion = (itemIndex: number, rec: CompanyRecord) => {
    setFormData((prev) => {
      const updatedItems = prev.items.map((it, idx) =>
        idx === itemIndex ? { ...it, companyName: rec.companyName } : it
      );
      const isPrimary = itemIndex === 0;
      return {
        ...prev,
        items: updatedItems,
        companyName: isPrimary ? rec.companyName : prev.companyName || updatedItems[0]?.companyName || '',
        address: isPrimary
          ? rec.address || prev.address || ''
          : prev.address || rec.address || '',
        contactPerson1: isPrimary
          ? rec.contactPerson1 || prev.contactPerson1 || ''
          : prev.contactPerson1 || rec.contactPerson1 || '',
        contactNumber1: isPrimary
          ? rec.contactNumber1 || prev.contactNumber1 || ''
          : prev.contactNumber1 || rec.contactNumber1 || '',
        contactPerson2: isPrimary
          ? rec.contactPerson2 || prev.contactPerson2 || ''
          : prev.contactPerson2 || rec.contactPerson2 || '',
        contactNumber2: isPrimary
          ? rec.contactNumber2 || prev.contactNumber2 || ''
          : prev.contactNumber2 || rec.contactNumber2 || '',
      };
    });
    setActiveCompanySuggestIdx(null);
  };

  const handleAddItemSet = () => {
    setFormData((prev) => {
      const last = prev.items[prev.items.length - 1];
      const now = Date.now();
      const newDocId = `doc-${now}-${prev.items.length + 1}-1`;
      const newOrdId = `ord-${now}-${prev.items.length + 1}-1`;
      return {
        ...prev,
        items: [
          ...prev.items,
          {
            id: `item-${now}-${prev.items.length + 1}`,
            companyName: last?.companyName || '',
            purposeItemDescription: '',
            purposeDescriptions: [''],
            docType: 'DR',
            docNumber: '',
            documents: [
              {
                id: newDocId,
                docType: 'DR',
                docNumber: '',
              },
            ],
            orderType: 'PO',
            orderNumber: '',
            orders: [
              {
                id: newOrdId,
                orderType: 'PO',
                orderNumber: '',
              },
            ],
          },
        ],
      };
    });
  };

  const handleRemoveItemSet = (index: number) => {
    if (formData.items.length <= 1) return;
    setFormData((prev) => {
      const remaining = prev.items.filter((_, i) => i !== index);
      const first = remaining[0];
      return {
        ...prev,
        items: remaining,
        companyName: first?.companyName || prev.companyName,
        purposeItemDescription: remaining.map((it) => it.purposeItemDescription).filter(Boolean).join(' | '),
        docType: first?.documents?.[0]?.docType || first?.docType || prev.docType,
        docNumber: first?.documents?.[0]?.docNumber || first?.docNumber || prev.docNumber,
        orderType: first?.orders?.[0]?.orderType || first?.orderType || prev.orderType,
        orderNumber: first?.orderNumber || first?.orders?.[0]?.orderNumber || prev.orderNumber,
      };
    });
  };

  const handleUpdateItemSet = (index: number, field: keyof RouteItemEntry, value: any) => {
    const normalizedValue =
      typeof value === 'string' && (field === 'companyName' || field === 'orderNumber' || field === 'docNumber')
        ? value.toUpperCase()
        : value;
    setFormData((prev) => {
      const updated = prev.items.map((it, i) => (i === index ? { ...it, [field]: normalizedValue } : it));
      const first = updated[0];
      return {
        ...prev,
        items: updated,
        companyName: first?.companyName || prev.companyName,
        purposeItemDescription: updated.map((it) => it.purposeItemDescription).filter(Boolean).join(' | '),
        docType: first?.documents?.[0]?.docType || first?.docType || prev.docType,
        docNumber: first?.documents?.[0]?.docNumber || first?.docNumber || prev.docNumber,
        orderType: first?.orders?.[0]?.orderType || first?.orderType || prev.orderType,
        orderNumber: first?.orderNumber || first?.orders?.[0]?.orderNumber || prev.orderNumber,
      };
    });
  };

  // Add another Purpose / Item Description sharing the same Company Name & PO/SO #
  const handleAddPurposeToItem = (itemIndex: number) => {
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentDescs =
          it.purposeDescriptions && it.purposeDescriptions.length > 0
            ? it.purposeDescriptions
            : [it.purposeItemDescription || ''];
        const newDescs = [...currentDescs, ''];
        return {
          ...it,
          purposeDescriptions: newDescs,
          purposeItemDescription: newDescs.map((d) => d.trim()).filter(Boolean).join(' / '),
        };
      });
      return {
        ...prev,
        items: updated,
        purposeItemDescription: updated.map((it) => it.purposeItemDescription).filter(Boolean).join(' | '),
      };
    });
  };

  // Update a specific Purpose / Item Description line inside an item set
  const handleUpdatePurposeInItem = (itemIndex: number, descIndex: number, value: string) => {
    const upperValue = value.toUpperCase();
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentDescs =
          it.purposeDescriptions && it.purposeDescriptions.length > 0
            ? [...it.purposeDescriptions]
            : [it.purposeItemDescription || ''];
        currentDescs[descIndex] = upperValue;
        return {
          ...it,
          purposeDescriptions: currentDescs,
          purposeItemDescription: currentDescs.map((d) => d.trim()).filter(Boolean).join(' / '),
        };
      });
      return {
        ...prev,
        items: updated,
        purposeItemDescription: updated.map((it) => it.purposeItemDescription).filter(Boolean).join(' | '),
      };
    });
  };

  // Remove a Purpose / Item Description line from an item set
  const handleRemovePurposeFromItem = (itemIndex: number, descIndex: number) => {
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentDescs =
          it.purposeDescriptions && it.purposeDescriptions.length > 0
            ? it.purposeDescriptions
            : [it.purposeItemDescription || ''];
        if (currentDescs.length <= 1) return it;
        const newDescs = currentDescs.filter((_, dIdx) => dIdx !== descIndex);
        return {
          ...it,
          purposeDescriptions: newDescs,
          purposeItemDescription: newDescs.map((d) => d.trim()).filter(Boolean).join(' / '),
        };
      });
      return {
        ...prev,
        items: updated,
        purposeItemDescription: updated.map((it) => it.purposeItemDescription).filter(Boolean).join(' | '),
      };
    });
  };

  // Add another type of document to a specific item set
  const handleAddDocumentToItem = (itemIndex: number) => {
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentDocs =
          it.documents && it.documents.length > 0
            ? it.documents
            : [
                {
                  id: `doc-${Date.now()}-1`,
                  docType: it.docType || 'DR',
                  docNumber: it.docNumber || '',
                },
              ];
        const newDocs: DocumentEntry[] = [
          ...currentDocs,
          {
            id: `doc-${Date.now()}-${currentDocs.length + 1}`,
            docType: 'DR',
            docNumber: '',
          },
        ];
        return {
          ...it,
          documents: newDocs,
          docType: newDocs[0].docType,
          docNumber: newDocs.map((d) => d.docNumber).filter(Boolean).join(', ') || newDocs[0].docNumber,
        };
      });
      const firstItem = updated[0];
      return {
        ...prev,
        items: updated,
        docType: firstItem?.documents?.[0]?.docType || firstItem?.docType || prev.docType,
        docNumber: firstItem?.documents?.[0]?.docNumber || firstItem?.docNumber || prev.docNumber,
      };
    });
  };

  // Remove a document from a specific item set
  const handleRemoveDocumentFromItem = (itemIndex: number, docIndex: number) => {
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentDocs =
          it.documents && it.documents.length > 0
            ? it.documents
            : [
                {
                  id: `doc-${Date.now()}-1`,
                  docType: it.docType || 'DR',
                  docNumber: it.docNumber || '',
                },
              ];
        if (currentDocs.length <= 1) return it;
        const remainingDocs = currentDocs.filter((_, dIdx) => dIdx !== docIndex);
        return {
          ...it,
          documents: remainingDocs,
          docType: remainingDocs[0].docType,
          docNumber: remainingDocs.map((d) => d.docNumber).filter(Boolean).join(', ') || remainingDocs[0].docNumber,
        };
      });
      const firstItem = updated[0];
      return {
        ...prev,
        items: updated,
        docType: firstItem?.documents?.[0]?.docType || firstItem?.docType || prev.docType,
        docNumber: firstItem?.documents?.[0]?.docNumber || firstItem?.docNumber || prev.docNumber,
      };
    });
  };

  // Update a document's type or number in a specific item set
  const handleUpdateDocumentInItem = (
    itemIndex: number,
    docIndex: number,
    field: 'docType' | 'docNumber',
    val: string
  ) => {
    const normalizedVal = field === 'docNumber' ? val.toUpperCase() : val;
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentDocs =
          it.documents && it.documents.length > 0
            ? it.documents
            : [
                {
                  id: `doc-${Date.now()}-1`,
                  docType: it.docType || 'DR',
                  docNumber: it.docNumber || '',
                },
              ];
        const newDocs = currentDocs.map((d, dIdx) =>
          dIdx === docIndex ? { ...d, [field]: normalizedVal } : d
        );
        return {
          ...it,
          documents: newDocs,
          docType: newDocs[0].docType,
          docNumber: newDocs.map((d) => d.docNumber).filter(Boolean).join(', ') || newDocs[0].docNumber,
        };
      });
      const firstItem = updated[0];
      return {
        ...prev,
        items: updated,
        docType: firstItem?.documents?.[0]?.docType || firstItem?.docType || prev.docType,
        docNumber: firstItem?.documents?.[0]?.docNumber || firstItem?.docNumber || prev.docNumber,
      };
    });
  };

  const formatOrdersSummary = (orders: OrderEntry[]): string => {
    const baseType = orders[0]?.orderType || 'PO';
    return orders
      .map((o, idx) => {
        const num = (o.orderNumber || '').trim();
        if (!num) return '';
        if (idx === 0 || o.orderType === baseType) return num;
        return `${o.orderType}# ${num}`;
      })
      .filter(Boolean)
      .join(', ')
      .slice(0, 200);
  };

  // Add another PO#/SO# entry to the same company item set
  const handleAddOrderToItem = (itemIndex: number) => {
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentOrders: OrderEntry[] =
          it.orders && it.orders.length > 0
            ? it.orders
            : [
                {
                  id: `ord-${Date.now()}-1`,
                  orderType: it.orderType || 'PO',
                  orderNumber: it.orderNumber || '',
                },
              ];
        const newOrders: OrderEntry[] = [
          ...currentOrders,
          {
            id: `ord-${Date.now()}-${currentOrders.length + 1}`,
            orderType: currentOrders[0]?.orderType || 'PO',
            orderNumber: '',
          },
        ];
        return {
          ...it,
          orders: newOrders,
          orderType: newOrders[0].orderType,
          orderNumber: formatOrdersSummary(newOrders) || newOrders[0].orderNumber,
        };
      });
      const firstItem = updated[0];
      return {
        ...prev,
        items: updated,
        orderType: firstItem?.orders?.[0]?.orderType || firstItem?.orderType || prev.orderType,
        orderNumber: firstItem?.orderNumber || firstItem?.orders?.[0]?.orderNumber || prev.orderNumber,
      };
    });
  };

  // Remove a PO#/SO# entry from a specific item set
  const handleRemoveOrderFromItem = (itemIndex: number, ordIndex: number) => {
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentOrders: OrderEntry[] =
          it.orders && it.orders.length > 0
            ? it.orders
            : [
                {
                  id: `ord-${Date.now()}-1`,
                  orderType: it.orderType || 'PO',
                  orderNumber: it.orderNumber || '',
                },
              ];
        if (currentOrders.length <= 1) return it;
        const remainingOrders = currentOrders.filter((_, oIdx) => oIdx !== ordIndex);
        return {
          ...it,
          orders: remainingOrders,
          orderType: remainingOrders[0].orderType,
          orderNumber: formatOrdersSummary(remainingOrders) || remainingOrders[0].orderNumber,
        };
      });
      const firstItem = updated[0];
      return {
        ...prev,
        items: updated,
        orderType: firstItem?.orders?.[0]?.orderType || firstItem?.orderType || prev.orderType,
        orderNumber: firstItem?.orderNumber || firstItem?.orders?.[0]?.orderNumber || prev.orderNumber,
      };
    });
  };

  // Update a PO#/SO# type or number in a specific item set
  const handleUpdateOrderInItem = (
    itemIndex: number,
    ordIndex: number,
    field: 'orderType' | 'orderNumber',
    val: string
  ) => {
    const normalizedVal = field === 'orderNumber' ? val.toUpperCase() : val;
    setFormData((prev) => {
      const updated = prev.items.map((it, idx) => {
        if (idx !== itemIndex) return it;
        const currentOrders: OrderEntry[] =
          it.orders && it.orders.length > 0
            ? it.orders
            : [
                {
                  id: `ord-${Date.now()}-1`,
                  orderType: it.orderType || 'PO',
                  orderNumber: it.orderNumber || '',
                },
              ];
        const newOrders = currentOrders.map((o, oIdx) =>
          oIdx === ordIndex ? { ...o, [field]: normalizedVal } : o
        );
        return {
          ...it,
          orders: newOrders,
          orderType: newOrders[0].orderType,
          orderNumber: formatOrdersSummary(newOrders) || newOrders[0].orderNumber,
        };
      });
      const firstItem = updated[0];
      return {
        ...prev,
        items: updated,
        orderType: firstItem?.orders?.[0]?.orderType || firstItem?.orderType || prev.orderType,
        orderNumber: firstItem?.orderNumber || firstItem?.orders?.[0]?.orderNumber || prev.orderNumber,
      };
    });
  };

  const handleOpenAdd = () => {
    if (!isAdmin) return;
    setFormError(null);
    setEditingRoute(null);
    setCopiedFromLabel(null);
    const now = Date.now();
    const initialItem: RouteItemEntry = {
      id: `item-${now}-1`,
      companyName: '',
      purposeItemDescription: '',
      purposeDescriptions: [''],
      docType: 'DR',
      docNumber: '',
      documents: [
        {
          id: `doc-${now}-1`,
          docType: 'DR',
          docNumber: '',
        },
      ],
      orderType: 'PO',
      orderNumber: '',
      orders: [
        {
          id: `ord-${now}-1`,
          orderType: 'PO',
          orderNumber: '',
        },
      ],
    };
    statusManuallySetRef.current = false;
    autoStatusActiveRef.current = false;
    setStatusManuallySet(false);
    setAutoStatusActive(false);
    setFormData({
      category: 'Delivery',
      deliveryVehicle: '',
      assignedDriverId: '',
      assignedStaffId: '',
      companyName: '',
      purposeItemDescription: '',
      docType: 'DR',
      docNumber: '',
      orderType: 'PO',
      orderNumber: '',
      items: [initialItem],
      receivedReleasedBy: '',
      remarks: 'Scheduled',
      delayedReason: '',
      driverTimeIn: '',
      driverTimeOut: '',
      staffTimeIn: '',
      staffTimeOut: '',
      deliveryPictures: [],
      uploadedDocuments: [],
      kmBattType: 'KM',
      kmBattValue: '',
      kmReading: '',
      batteryPercent: '',
      scheduleDate: getPresentDayDateStr(),
      address: '',
      contactPerson1: '',
      contactNumber1: '',
      contactPerson2: '',
      contactNumber2: '',
      notes: '',
      endorsedDocsTo: '',
      endorsedDocsDepartment: '',
      endorsedDocsDate: '',
      endorsedDocsChecklist: createEmptyEndorsedDocsChecklist(),
      endorsedCollectionSymbol: '',
      endorsedCollectionTo: '',
      endorsedCollectionDepartment: '',
      endorsedCollectionDate: '',
    });
    setShowAddressSuggestions(false);
    setActiveCompanySuggestIdx(null);
    setActivePurposeSuggestKey(null);
    setIsFormOpen(true);
  };

  const handleOpenEdit = (route: DeliveryRoute) => {
    if (!isAdmin && !isRouteAssignedToUser(route, currentUserName, matchedMemberIds, currentUserPosition)) {
      setAdminRestrictedAlert('You can only edit delivery routes assigned to you.');
      return;
    }
    setFormError(null);
    setEditingRoute(route);
    setCopiedFromLabel(null);
    const fallbackDocType: DocType = route.docType || 'DR';
    const fallbackOrderType: OrderType = route.orderType === 'SO' ? 'SO' : 'PO';
    const fallbackCompanyName = route.companyName || '';
    const fallbackPurpose = route.purposeItemDescription || '';
    const fallbackDocNumber = route.docNumber || '';
    const fallbackOrderNumber = route.orderNumber || '';

    const routeItems: RouteItemEntry[] =
      Array.isArray(route.items) && route.items.length > 0
        ? route.items.map((it, idx) => {
            const itemDocs: DocumentEntry[] =
              Array.isArray(it.documents) && it.documents.length > 0
                ? it.documents.map((d, dIdx) => ({
                    id: d.id || `doc-${idx}-${dIdx + 1}`,
                    docType: d.docType || fallbackDocType,
                    docNumber: d.docNumber || '',
                  }))
                : [
                    {
                      id: `doc-${idx}-1`,
                      docType: it.docType || fallbackDocType,
                      docNumber: it.docNumber || fallbackDocNumber,
                    },
                  ];
            const itemPurposes =
              Array.isArray(it.purposeDescriptions) && it.purposeDescriptions.length > 0
                ? it.purposeDescriptions.map((d) => d || '')
                : [it.purposeItemDescription || fallbackPurpose];
            const itemOrders: OrderEntry[] =
              Array.isArray(it.orders) && it.orders.length > 0
                ? it.orders.map((o, oIdx) => ({
                    id: o.id || `ord-${idx}-${oIdx + 1}`,
                    orderType: o.orderType === 'SO' ? 'SO' : 'PO',
                    orderNumber: o.orderNumber || '',
                  }))
                : [
                    {
                      id: `ord-${idx}-1`,
                      orderType: (it.orderType === 'SO' ? 'SO' : it.orderType || fallbackOrderType) as OrderType,
                      orderNumber: it.orderNumber || fallbackOrderNumber,
                    },
                  ];
            return {
              id: it.id || `item-${idx + 1}`,
              companyName: it.companyName || fallbackCompanyName,
              purposeItemDescription:
                itemPurposes.map((d) => (d || '').trim()).filter(Boolean).join(' / ') ||
                it.purposeItemDescription ||
                fallbackPurpose,
              purposeDescriptions: itemPurposes,
              docType: itemDocs[0]?.docType || it.docType || fallbackDocType,
              docNumber: itemDocs[0]?.docNumber || it.docNumber || fallbackDocNumber,
              documents: itemDocs,
              orderType: itemOrders[0]?.orderType || it.orderType || fallbackOrderType,
              orderNumber: formatOrdersSummary(itemOrders) || it.orderNumber || fallbackOrderNumber,
              orders: itemOrders,
            };
          })
        : [
            {
              id: 'item-1',
              companyName: fallbackCompanyName,
              purposeItemDescription: fallbackPurpose,
              purposeDescriptions: [fallbackPurpose],
              docType: fallbackDocType,
              docNumber: fallbackDocNumber,
              documents:
                Array.isArray(route.documents) && route.documents.length > 0
                  ? route.documents.map((d, dIdx) => ({
                      id: d.id || `doc-1-${dIdx + 1}`,
                      docType: d.docType || fallbackDocType,
                      docNumber: d.docNumber || '',
                    }))
                  : [
                      {
                        id: 'doc-1-1',
                        docType: fallbackDocType,
                        docNumber: fallbackDocNumber,
                      },
                    ],
              orderType: fallbackOrderType,
              orderNumber: fallbackOrderNumber,
              orders: [
                {
                  id: 'ord-1-1',
                  orderType: fallbackOrderType,
                  orderNumber: fallbackOrderNumber,
                },
              ],
            },
          ];

    statusManuallySetRef.current = false;
    autoStatusActiveRef.current = false;
    setStatusManuallySet(false);
    setAutoStatusActive(false);
    setFormData({
      category: inferRouteCategory(route),
      deliveryVehicle: route.deliveryVehicle || '',
      assignedDriverId: route.assignedDriverId || '',
      assignedStaffId: route.assignedStaffId || '',
      companyName: fallbackCompanyName,
      purposeItemDescription: fallbackPurpose,
      docType: fallbackDocType,
      docNumber: fallbackDocNumber,
      orderType: fallbackOrderType,
      orderNumber: fallbackOrderNumber,
      items: routeItems,
      receivedReleasedBy: route.receivedReleasedBy || '',
      remarks: normalizeDeliveryRemark(route.remarks),
      delayedReason: route.delayedReason || '',
      driverTimeIn: route.driverTimeIn || '',
      driverTimeOut: route.driverTimeOut || '',
      staffTimeIn: route.staffTimeIn || '',
      staffTimeOut: route.staffTimeOut || '',
      deliveryPictures: Array.isArray(route.deliveryPictures)
        ? route.deliveryPictures.filter((p) => typeof p === 'string')
        : [],
      uploadedDocuments: Array.isArray(route.uploadedDocuments)
        ? route.uploadedDocuments.filter((d) => typeof d === 'string')
        : [],
      kmBattType: route.kmBattType === 'Batt%' ? 'Batt%' : 'KM',
      kmBattValue: route.kmBattValue || '',
      kmReading: getRouteKmReading(route),
      batteryPercent: getRouteBatteryPercent(route),
      scheduleDate: route.scheduleDate || getPresentDayDateStr(),
      address: route.address || '',
      contactPerson1: route.contactPerson1 || '',
      contactNumber1: route.contactNumber1 || '',
      contactPerson2: route.contactPerson2 || '',
      contactNumber2: route.contactNumber2 || '',
      notes: route.notes || '',
      endorsedDocsTo: route.endorsedDocsTo || '',
      endorsedDocsDepartment: route.endorsedDocsDepartment || '',
      endorsedDocsDate: route.endorsedDocsDate || '',
      endorsedDocsChecklist: sanitizeChecklist(route.endorsedDocsChecklist),
      endorsedCollectionSymbol: route.endorsedCollectionSymbol || '',
      endorsedCollectionTo: route.endorsedCollectionTo || '',
      endorsedCollectionDepartment: route.endorsedCollectionDepartment || '',
      endorsedCollectionDate: route.endorsedCollectionDate || '',
    });
    setShowAddressSuggestions(false);
    setActiveCompanySuggestIdx(null);
    setActivePurposeSuggestKey(null);
    setIsFormOpen(true);
  };

  const handleOpenCopy = (route: DeliveryRoute) => {
    if (!isAdmin) return;
    setFormError(null);
    setEditingRoute(null);
    const now = Date.now();
    const todayStr = getPresentDayDateStr();
    const fallbackDocType: DocType = route.docType || 'DR';
    const fallbackOrderType: OrderType = route.orderType === 'SO' ? 'SO' : 'PO';
    const fallbackCompanyName = route.companyName || '';
    const fallbackPurpose = route.purposeItemDescription || '';
    const fallbackDocNumber = route.docNumber || '';
    const fallbackOrderNumber = route.orderNumber || '';

    const copiedItems: RouteItemEntry[] =
      Array.isArray(route.items) && route.items.length > 0
        ? route.items.map((it, idx) => {
            const itemDocs: DocumentEntry[] =
              Array.isArray(it.documents) && it.documents.length > 0
                ? it.documents.map((d, dIdx) => ({
                    id: `doc-${now}-${idx}-${dIdx + 1}`,
                    docType: d.docType || fallbackDocType,
                    docNumber: d.docNumber || '',
                  }))
                : [
                    {
                      id: `doc-${now}-${idx}-1`,
                      docType: it.docType || fallbackDocType,
                      docNumber: it.docNumber || fallbackDocNumber,
                    },
                  ];
            const itemPurposes =
              Array.isArray(it.purposeDescriptions) && it.purposeDescriptions.length > 0
                ? it.purposeDescriptions.map((d) => d || '')
                : [it.purposeItemDescription || fallbackPurpose];
            const itemOrders: OrderEntry[] =
              Array.isArray(it.orders) && it.orders.length > 0
                ? it.orders.map((o, oIdx) => ({
                    id: `ord-${now}-${idx}-${oIdx + 1}`,
                    orderType: o.orderType === 'SO' ? 'SO' : 'PO',
                    orderNumber: o.orderNumber || '',
                  }))
                : [
                    {
                      id: `ord-${now}-${idx}-1`,
                      orderType: (it.orderType === 'SO' ? 'SO' : it.orderType || fallbackOrderType) as OrderType,
                      orderNumber: it.orderNumber || fallbackOrderNumber,
                    },
                  ];
            return {
              id: `item-${now}-${idx + 1}`,
              companyName: it.companyName || fallbackCompanyName,
              purposeItemDescription:
                itemPurposes.map((d) => (d || '').trim()).filter(Boolean).join(' / ') ||
                it.purposeItemDescription ||
                fallbackPurpose,
              purposeDescriptions: itemPurposes,
              docType: itemDocs[0]?.docType || it.docType || fallbackDocType,
              docNumber: itemDocs[0]?.docNumber || it.docNumber || fallbackDocNumber,
              documents: itemDocs,
              orderType: itemOrders[0]?.orderType || it.orderType || fallbackOrderType,
              orderNumber: formatOrdersSummary(itemOrders) || it.orderNumber || fallbackOrderNumber,
              orders: itemOrders,
            };
          })
        : [
            {
              id: `item-${now}-1`,
              companyName: fallbackCompanyName,
              purposeItemDescription: fallbackPurpose,
              purposeDescriptions: [fallbackPurpose],
              docType: fallbackDocType,
              docNumber: fallbackDocNumber,
              documents:
                Array.isArray(route.documents) && route.documents.length > 0
                  ? route.documents.map((d, dIdx) => ({
                      id: `doc-${now}-1-${dIdx + 1}`,
                      docType: d.docType || fallbackDocType,
                      docNumber: d.docNumber || '',
                    }))
                  : [
                      {
                        id: `doc-${now}-1-1`,
                        docType: fallbackDocType,
                        docNumber: fallbackDocNumber,
                      },
                    ],
              orderType: fallbackOrderType,
              orderNumber: fallbackOrderNumber,
              orders: [
                {
                  id: `ord-${now}-1-1`,
                  orderType: fallbackOrderType,
                  orderNumber: fallbackOrderNumber,
                },
              ],
            },
          ];

    statusManuallySetRef.current = false;
    autoStatusActiveRef.current = false;
    setStatusManuallySet(false);
    setAutoStatusActive(false);
    setCopiedFromLabel(
      `${fallbackCompanyName || 'Route'}${fallbackOrderNumber ? ` (${fallbackOrderType} #${fallbackOrderNumber})` : ''}`
    );
    setFormData({
      category: inferRouteCategory(route),
      deliveryVehicle: route.deliveryVehicle || '',
      assignedDriverId: route.assignedDriverId || '',
      assignedStaffId: route.assignedStaffId || '',
      companyName: fallbackCompanyName,
      purposeItemDescription: fallbackPurpose,
      docType: fallbackDocType,
      docNumber: fallbackDocNumber,
      orderType: fallbackOrderType,
      orderNumber: fallbackOrderNumber,
      items: copiedItems,
      receivedReleasedBy: '',
      remarks: 'Scheduled',
      delayedReason: '',
      driverTimeIn: '',
      driverTimeOut: '',
      staffTimeIn: '',
      staffTimeOut: '',
      deliveryPictures: [],
      uploadedDocuments: [],
      kmBattType: 'KM',
      kmBattValue: '',
      kmReading: '',
      batteryPercent: '',
      scheduleDate: route.scheduleDate && route.scheduleDate > todayStr ? route.scheduleDate : todayStr,
      address: route.address || '',
      contactPerson1: route.contactPerson1 || '',
      contactNumber1: route.contactNumber1 || '',
      contactPerson2: route.contactPerson2 || '',
      contactNumber2: route.contactNumber2 || '',
      notes: route.notes || '',
      endorsedDocsTo: '',
      endorsedDocsDepartment: '',
      endorsedDocsDate: '',
      endorsedDocsChecklist: createEmptyEndorsedDocsChecklist(),
      endorsedCollectionSymbol: '',
      endorsedCollectionTo: '',
      endorsedCollectionDepartment: '',
      endorsedCollectionDate: '',
    });
    setShowAddressSuggestions(false);
    setActiveCompanySuggestIdx(null);
    setActivePurposeSuggestKey(null);
    setIsFormOpen(true);
  };

  const getCurrentTimeFormatted = () => {
    const now = new Date();
    const hours24 = now.getHours();
    const minutes = now.getMinutes();
    const period: 'AM' | 'PM' = hours24 >= 12 ? 'PM' : 'AM';
    const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
    return `${String(hours12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}`;
  };

  const canUseInAppCamera = (): boolean =>
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices) &&
    typeof navigator.mediaDevices.getUserMedia === 'function';

  const compressFilesInBatches = async (
    filesToProcess: File[],
    maxChars: number,
    maxDim: number
  ): Promise<string[]> => {
    const out: string[] = [];
    // Process one photo at a time and yield briefly so mobile GC reclaims decoded image bitmaps
    for (let i = 0; i < filesToProcess.length; i += 1) {
      const item = await readAndCompressImageFile(filesToProcess[i], maxChars, maxDim).catch(
        () => null
      );
      if (typeof item === 'string' && item.length > 0) {
        out.push(item);
      }
      if (i + 1 < filesToProcess.length) {
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    }
    return out;
  };

  const offloadCapturedImages = async (
    dataUrls: string[],
    routeId: string,
    kind: 'pic' | 'doc'
  ): Promise<string[]> => {
    const out: string[] = [];
    for (const item of dataUrls) {
      if (typeof item !== 'string' || !item) continue;
      if (item.startsWith('data:')) {
        const ref = await offloadDataUrlToLocalRef(item, routeId, kind).catch(() => item);
        out.push(ref);
      } else {
        out.push(item);
      }
    }
    return out;
  };

  // Handle Photo Capture (up to 100 photos, compressed sequentially & offloaded immediately for mobile stability)
  const handlePhotoCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const currentCount = formData.deliveryPictures.length;
    const remainingSlots = MAX_DELIVERY_PICTURES - currentCount;

    if (remainingSlots <= 0) {
      e.target.value = '';
      setFormError(`Maximum of ${MAX_DELIVERY_PICTURES} delivery pictures allowed.`);
      return;
    }

    const filesToProcess = Array.from(files).slice(0, remainingSlots);
    e.target.value = '';

    setIsProcessingPhotos(true);
    try {
      const valid = await compressFilesInBatches(filesToProcess, 220000, 1080);
      if (valid.length > 0) {
        const offloaded = await offloadCapturedImages(
          valid,
          editingRoute?.id || 'draft-new-route',
          'pic'
        );
        setFormData((prev) => ({
          ...prev,
          deliveryPictures: [...prev.deliveryPictures, ...offloaded].slice(0, MAX_DELIVERY_PICTURES),
        }));
      }
    } finally {
      setIsProcessingPhotos(false);
    }
  };

  // Handle Document Upload (up to 100 documents, compressed sequentially & offloaded immediately)
  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const currentCount = formData.uploadedDocuments.length;
    const remainingSlots = MAX_UPLOADED_DOCUMENTS - currentCount;

    if (remainingSlots <= 0) {
      e.target.value = '';
      setFormError(`Maximum of ${MAX_UPLOADED_DOCUMENTS} uploaded documents allowed.`);
      return;
    }

    const filesToProcess = Array.from(files).slice(0, remainingSlots);
    e.target.value = '';

    setIsProcessingDocs(true);
    try {
      const valid = await compressFilesInBatches(filesToProcess, 240000, 1150);
      if (valid.length > 0) {
        const offloaded = await offloadCapturedImages(
          valid,
          editingRoute?.id || 'draft-new-route',
          'doc'
        );
        setFormData((prev) => ({
          ...prev,
          uploadedDocuments: [...prev.uploadedDocuments, ...offloaded].slice(
            0,
            MAX_UPLOADED_DOCUMENTS
          ),
        }));
      }
    } finally {
      setIsProcessingDocs(false);
    }
  };

  const handleRemovePhoto = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      deliveryPictures: prev.deliveryPictures.filter((_, i) => i !== index),
    }));
  };

  const handleRemoveDocument = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      uploadedDocuments: prev.uploadedDocuments.filter((_, i) => i !== index),
    }));
  };

  // Download media helper (resolves media:// references when needed)
  const handleDownloadMedia = async (src: string, fileName: string) => {
    const resolved = await resolveMediaUrl(src);
    if (!resolved) return;
    const link = document.createElement('a');
    link.href = resolved;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const saveQuickCapturedPhotos = async (route: DeliveryRoute, photos: string[]) => {
    if (photos.length === 0) return;
    const latestRoute = routes.find((r) => r.id === route.id) || route;
    const remainingSlots = MAX_DELIVERY_PICTURES - (latestRoute.deliveryPictures?.length || 0);
    if (remainingSlots <= 0) {
      setAdminRestrictedAlert(`This route already has the maximum of ${MAX_DELIVERY_PICTURES} photos.`);
      return;
    }

    setQuickCapturingRouteId(latestRoute.id);
    try {
      const offloaded = await offloadCapturedImages(
        photos.slice(0, remainingSlots),
        latestRoute.id,
        'pic'
      );
      if (offloaded.length > 0) {
        await Promise.resolve(
          onUpdateRoute({
            ...latestRoute,
            deliveryPictures: [...(latestRoute.deliveryPictures || []), ...offloaded].slice(
              0,
              MAX_DELIVERY_PICTURES
            ),
            updatedAt: new Date().toISOString(),
          })
        );
      }
    } catch (err: any) {
      setAdminRestrictedAlert(err?.message || 'Unable to save captured photos. Please try again.');
    } finally {
      setQuickCapturingRouteId(null);
    }
  };

  const handleQuickCaptureOnRoute = (route: DeliveryRoute) => {
    if (!isAdmin && !isRouteAssignedToUser(route, currentUserName, matchedMemberIds, currentUserPosition)) {
      setAdminRestrictedAlert('You can only add delivery pictures on routes assigned to you.');
      return;
    }
    const remainingSlots = MAX_DELIVERY_PICTURES - (route.deliveryPictures?.length || 0);
    if (remainingSlots <= 0) {
      setAdminRestrictedAlert(`This route already has the maximum of ${MAX_DELIVERY_PICTURES} photos.`);
      return;
    }

    if (canUseInAppCamera()) {
      setCameraModalContext({
        mode: 'quick',
        route,
        remaining: remainingSlots,
      });
      return;
    }

    quickCaptureRouteRef.current = route;
    if (quickCaptureInputRef.current) {
      quickCaptureInputRef.current.value = '';
      quickCaptureInputRef.current.click();
    }
  };

  const handleQuickCaptureFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const targetRoute = quickCaptureRouteRef.current;
    const selected = files && files.length > 0 ? Array.from(files) : [];
    e.target.value = '';
    quickCaptureRouteRef.current = null;

    if (selected.length === 0 || !targetRoute) return;

    const latestRoute = routes.find((r) => r.id === targetRoute.id) || targetRoute;
    const remainingSlots = MAX_DELIVERY_PICTURES - (latestRoute.deliveryPictures?.length || 0);
    if (remainingSlots <= 0) {
      setAdminRestrictedAlert(`This route already has the maximum of ${MAX_DELIVERY_PICTURES} photos.`);
      return;
    }

    setQuickCapturingRouteId(latestRoute.id);
    try {
      const toAdd = await compressFilesInBatches(selected.slice(0, remainingSlots), 220000, 1080);
      if (toAdd.length > 0) {
        await saveQuickCapturedPhotos(latestRoute, toAdd);
      }
    } catch (err: any) {
      setAdminRestrictedAlert(err?.message || 'Unable to save captured photos. Please try again.');
    } finally {
      setQuickCapturingRouteId(null);
    }
  };

  const handleAttemptDelete = (routeId: string) => {
    if (!isAdmin) return;
    setConfirmDeleteId(routeId);
  };

  const ensureSavedRouteVisible = (savedDate: string, savedRemark: DeliveryRemark) => {
    if (selectedRemark !== 'all' && selectedRemark !== savedRemark) {
      setSelectedRemark('all');
    }
    if (showAllDates) return;
    if (dateFrom && savedDate < dateFrom) {
      setDateFrom(savedDate);
    }
    if (dateTo && savedDate > dateTo) {
      setDateTo(savedDate);
    }
    if (!dateFrom && !dateTo && savedDate !== presentDayDate) {
      setDateFrom(savedDate < presentDayDate ? savedDate : presentDayDate);
      setDateTo(savedDate > presentDayDate ? savedDate : presentDayDate);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingForm) return;
    setFormError(null);

    if (!isAdmin) {
      if (!editingRoute) {
        setFormError('Only administrators can create new routes.');
        return;
      }
      if (!isRouteAssignedToUser(editingRoute, currentUserName, matchedMemberIds, currentUserPosition)) {
        setFormError('You can only edit delivery routes assigned to you.');
        return;
      }
    }

    setIsSavingForm(true);
    try {
      if (!isAdmin && editingRoute) {
        const upperReceivedBy = (formData.receivedReleasedBy || '').trim().toUpperCase();
        const nextDriverIn = canEditDriverTime
          ? formatTimeWithAutoPeriod(formData.driverTimeIn || '')
          : editingRoute.driverTimeIn || '';
        const nextDriverOut = canEditDriverTime
          ? formatTimeWithAutoPeriod(formData.driverTimeOut || '')
          : editingRoute.driverTimeOut || '';
        const nextStaffIn = canEditStaffTime
          ? formatTimeWithAutoPeriod(formData.staffTimeIn || '')
          : editingRoute.staffTimeIn || '';
        const nextStaffOut = canEditStaffTime
          ? formatTimeWithAutoPeriod(formData.staffTimeOut || '')
          : editingRoute.staffTimeOut || '';

        const routeCategory = inferRouteCategory(editingRoute);
        const previousStatus = normalizeDeliveryRemark(editingRoute.remarks);
        const hadAnyTimeOutBefore = Boolean(
          (editingRoute.driverTimeOut || '').trim() || (editingRoute.staffTimeOut || '').trim()
        );
        const nextHasAnyTimeOut = Boolean(nextDriverOut || nextStaffOut);
        const shouldRevertFromClearedTimeOut =
          hadAnyTimeOutBefore && !nextHasAnyTimeOut && COMPLETED_STATUSES.includes(previousStatus);

        let autoStatus: DeliveryRemark = shouldRevertFromClearedTimeOut
          ? 'Scheduled'
          : computeAutoStatus(
              previousStatus,
              routeCategory,
              nextDriverIn,
              nextDriverOut,
              nextStaffIn,
              nextStaffOut,
              false
            ).remarks;
        if (USER_HIDDEN_STATUSES.includes(autoStatus)) {
          autoStatus = 'Delivered';
        }

        const isEvVehicle = isElectricVehicle(editingRoute.deliveryVehicle);
        const nextKmReading = canEditKmBattery
          ? (formData.kmReading || '').trim().toUpperCase()
          : getRouteKmReading(editingRoute);
        const nextBatteryPercent = canEditKmBattery
          ? isEvVehicle
            ? (formData.batteryPercent || '').trim().toUpperCase()
            : ''
          : getRouteBatteryPercent(editingRoute);
        const nextKmBattType: 'KM' | 'Batt%' = canEditKmBattery
          ? isEvVehicle && nextBatteryPercent && !nextKmReading
            ? 'Batt%'
            : 'KM'
          : editingRoute.kmBattType === 'Batt%'
          ? 'Batt%'
          : 'KM';
        const nextKmBattValue = canEditKmBattery
          ? nextKmReading && nextBatteryPercent
            ? `${nextKmReading} | ${nextBatteryPercent}`
            : nextKmReading || nextBatteryPercent
          : editingRoute.kmBattValue || '';

        const updatedRoutePayload: DeliveryRoute = {
          ...editingRoute,
          receivedReleasedBy: upperReceivedBy,
          remarks: autoStatus,
          driverTimeIn: nextDriverIn,
          driverTimeOut: nextDriverOut,
          staffTimeIn: nextStaffIn,
          staffTimeOut: nextStaffOut,
          timeIn: undefined,
          timeOut: undefined,
          kmBattType: nextKmBattType,
          kmBattValue: nextKmBattValue,
          kmReading: nextKmReading,
          batteryPercent: nextBatteryPercent || undefined,
          deliveryPictures: Array.isArray(formData.deliveryPictures)
            ? formData.deliveryPictures
            : editingRoute.deliveryPictures || [],
          updatedAt: new Date().toISOString(),
        };

        const previousEffectiveStatus = getEffectiveUserRouteStatus(
          editingRoute,
          false,
          currentUserName,
          matchedMemberIds,
          currentUserPosition
        );
        const nextEffectiveStatus = getEffectiveUserRouteStatus(
          updatedRoutePayload,
          false,
          currentUserName,
          matchedMemberIds,
          currentUserPosition
        );

        await Promise.resolve(onUpdateRoute(updatedRoutePayload));
        if (previousEffectiveStatus !== nextEffectiveStatus && nextEffectiveStatus !== 'Scheduled') {
          setUserRouteMovedNotice({
            companyName: editingRoute.companyName,
            targetStatus: nextEffectiveStatus,
          });
        } else if (previousEffectiveStatus !== 'Scheduled' && nextEffectiveStatus === 'Scheduled') {
          setUserRouteMovedNotice(null);
        }
        closeFormModal();
        return;
      }

      const normalizedItems: RouteItemEntry[] = (Array.isArray(formData.items) ? formData.items : []).map((it) => {
        const cleanPurposes =
          Array.isArray(it.purposeDescriptions) && it.purposeDescriptions.length > 0
            ? it.purposeDescriptions.map((d) => (d || '').trim().toUpperCase()).filter(Boolean)
            : (it.purposeItemDescription || '').trim()
            ? [(it.purposeItemDescription || '').trim().toUpperCase()]
            : [];
        const upperDocs = (Array.isArray(it.documents) && it.documents.length > 0
          ? it.documents
          : [{ id: `doc-${Date.now()}-1`, docType: it.docType || 'DR', docNumber: it.docNumber || '' }]
        ).map((d) => ({
          ...d,
          docType: d.docType || 'DR',
          docNumber: (d.docNumber || '').trim().toUpperCase(),
        }));
        const upperOrdersRaw: OrderEntry[] = (Array.isArray(it.orders) && it.orders.length > 0
          ? it.orders
          : [{ id: `ord-${Date.now()}-1`, orderType: it.orderType || 'PO', orderNumber: it.orderNumber || '' }]
        ).map((o) => ({
          ...o,
          orderType: (o.orderType === 'SO' ? 'SO' : 'PO') as OrderType,
          orderNumber: (o.orderNumber || '').trim().toUpperCase(),
        }));
        const nonEmptyOrders = upperOrdersRaw.filter((o) => Boolean(o.orderNumber));
        const upperOrders = nonEmptyOrders.length > 0 ? nonEmptyOrders : [upperOrdersRaw[0]];
        const primaryOrdType: OrderType = upperOrders[0]?.orderType === 'SO' ? 'SO' : (it.orderType === 'SO' ? 'SO' : 'PO');
        const joinedOrdNumber = formatOrdersSummary(upperOrders);
        return {
          ...it,
          companyName: (it.companyName || '').trim().toUpperCase(),
          purposeDescriptions: cleanPurposes.length > 0 ? cleanPurposes : [''],
          purposeItemDescription: cleanPurposes.join(' / ') || (it.purposeItemDescription || '').trim().toUpperCase(),
          documents: upperDocs,
          docType: upperDocs[0]?.docType || it.docType || 'DR',
          docNumber: upperDocs.map((d) => d.docNumber).filter(Boolean).join(', ') || upperDocs[0]?.docNumber || '',
          orders: upperOrders,
          orderType: primaryOrdType,
          orderNumber: joinedOrdNumber || upperOrders[0]?.orderNumber || (it.orderNumber || '').trim().toUpperCase(),
        };
      });

      const primaryItem = normalizedItems[0];
      const topCompanyName = ((primaryItem?.companyName || '').trim() || (formData.companyName || '').trim()).toUpperCase();
      if (!topCompanyName) {
        setFormError('Please enter a Company Name / Client Destination before saving.');
        return;
      }

      const rawTopOrderNumber = ((primaryItem?.orderNumber || '').trim() || (formData.orderNumber || '').trim()).toUpperCase();
      const topOrderNumber = rawTopOrderNumber || 'N/A';

      const driverObj = teamMembers.find((m) => m.id === formData.assignedDriverId);
      const staffObj = teamMembers.find((m) => m.id === formData.assignedStaffId);

      const driverName = formData.assignedDriverId ? (driverObj?.fullName || 'N/A').toUpperCase() : 'N/A';
      const staffName = formData.assignedStaffId ? (staffObj?.fullName || 'N/A').toUpperCase() : 'N/A';

      const topPurpose =
        normalizedItems.length > 1
          ? normalizedItems.map((it, i) => `#${i + 1}: ${(it.purposeItemDescription || '').trim()}`).join(' | ')
          : ((primaryItem?.purposeItemDescription || '').trim() || (formData.purposeItemDescription || '').trim().toUpperCase());
      const allRouteDocuments: DocumentEntry[] = [];
      normalizedItems.forEach((it) => {
        if (it.documents && it.documents.length > 0) {
          it.documents.forEach((d) => allRouteDocuments.push(d));
        } else if (it.docType) {
          allRouteDocuments.push({ docType: it.docType, docNumber: (it.docNumber || '').trim().toUpperCase() });
        }
      });

      const topDocType =
        primaryItem?.documents?.[0]?.docType || primaryItem?.docType || formData.docType || 'DR';
      const topDocNumber =
        primaryItem?.documents && primaryItem.documents.length > 0
          ? primaryItem.documents.map((d) => d.docNumber).filter(Boolean).join(', ') || primaryItem.documents[0].docNumber
          : ((primaryItem?.docNumber || '').trim() || (formData.docNumber || '').trim()).toUpperCase();
      const topOrderType: OrderType =
        (primaryItem?.orders?.[0]?.orderType || primaryItem?.orderType || formData.orderType) === 'SO' ? 'SO' : 'PO';

      const resolvedStatus = normalizeDeliveryRemark(
        statusManuallySetRef.current
          ? formData.remarks
          : computeAutoStatus(
              formData.remarks,
              formData.category,
              canEditDriverTime ? formData.driverTimeIn || '' : editingRoute?.driverTimeIn || '',
              canEditDriverTime ? formData.driverTimeOut || '' : editingRoute?.driverTimeOut || '',
              canEditStaffTime ? formData.staffTimeIn || '' : editingRoute?.staffTimeIn || '',
              canEditStaffTime ? formData.staffTimeOut || '' : editingRoute?.staffTimeOut || '',
              autoStatusActiveRef.current
            ).remarks
      );

      const upperVehicle = (formData.deliveryVehicle || '').trim().toUpperCase();
      const upperReceivedBy = (formData.receivedReleasedBy || '').trim().toUpperCase();
      const upperDelayedReason = (formData.delayedReason || '').trim().toUpperCase();
      if (resolvedStatus === 'Delayed' && !upperDelayedReason) {
        setFormError('Please enter a Delayed Reason when status is set to Delayed.');
        delayedReasonInputRef.current?.focus();
        return;
      }

      const upperDriverIn = canEditDriverTime
        ? formatTimeWithAutoPeriod(formData.driverTimeIn || '')
        : editingRoute?.driverTimeIn || '';
      const upperDriverOut = canEditDriverTime
        ? formatTimeWithAutoPeriod(formData.driverTimeOut || '')
        : editingRoute?.driverTimeOut || '';
      const upperStaffIn = canEditStaffTime
        ? formatTimeWithAutoPeriod(formData.staffTimeIn || '')
        : editingRoute?.staffTimeIn || '';
      const upperStaffOut = canEditStaffTime
        ? formatTimeWithAutoPeriod(formData.staffTimeOut || '')
        : editingRoute?.staffTimeOut || '';
      const isEvVehicle = isElectricVehicle(upperVehicle);
      const upperKmReading = (formData.kmReading || '').trim().toUpperCase();
      const upperBatteryPercent = isEvVehicle ? (formData.batteryPercent || '').trim().toUpperCase() : '';
      const legacyKmBattType: 'KM' | 'Batt%' =
        isEvVehicle && upperBatteryPercent && !upperKmReading ? 'Batt%' : 'KM';
      const legacyKmBattValue =
        upperKmReading && upperBatteryPercent
          ? `${upperKmReading} | ${upperBatteryPercent}`
          : upperKmReading || upperBatteryPercent;
      const upperAddress = (formData.address || '').trim().toUpperCase();
      const upperContactPerson1 = (formData.contactPerson1 || '').trim().toUpperCase();
      const upperContactNumber1 = (formData.contactNumber1 || '').trim().toUpperCase();
      const upperContactPerson2 = (formData.contactPerson2 || '').trim().toUpperCase();
      const upperContactNumber2 = (formData.contactNumber2 || '').trim().toUpperCase();
      const upperNotes = (formData.notes || '').trim().toUpperCase();
      const upperEndorsedDocsTo = (formData.endorsedDocsTo || '').trim().toUpperCase();
      const upperEndorsedCollectionTo = (formData.endorsedCollectionTo || '').trim().toUpperCase();
      const cleanChecklist = sanitizeChecklist(formData.endorsedDocsChecklist);
      const resolvedScheduleDate = formData.scheduleDate || getPresentDayDateStr();

      if (editingRoute) {
        await Promise.resolve(
          onUpdateRoute({
            ...editingRoute,
            category: formData.category,
            deliveryVehicle: upperVehicle || undefined,
            assignedDriverId: formData.assignedDriverId || '',
            assignedDriverName: driverName,
            assignedStaffId: formData.assignedStaffId || '',
            assignedStaffName: staffName,
            companyName: topCompanyName,
            purposeItemDescription: topPurpose,
            docType: topDocType,
            docNumber: topDocNumber,
            documents: allRouteDocuments,
            orderType: topOrderType,
            orderNumber: topOrderNumber,
            items: normalizedItems,
            receivedReleasedBy: upperReceivedBy,
            remarks: resolvedStatus,
            delayedReason: resolvedStatus === 'Delayed' ? upperDelayedReason : editingRoute.delayedReason,
            delayedResolved: editingRoute.delayedResolved,
            resolvedNotes: editingRoute.resolvedNotes,
            resolvedDate: editingRoute.resolvedDate,
            driverTimeIn: upperDriverIn,
            driverTimeOut: upperDriverOut,
            staffTimeIn: upperStaffIn,
            staffTimeOut: upperStaffOut,
            timeIn: undefined,
            timeOut: undefined,
            deliveryPictures: Array.isArray(formData.deliveryPictures) ? formData.deliveryPictures : [],
            uploadedDocuments: Array.isArray(formData.uploadedDocuments) ? formData.uploadedDocuments : [],
            kmBattType: legacyKmBattType,
            kmBattValue: legacyKmBattValue,
            kmReading: upperKmReading,
            batteryPercent: upperBatteryPercent || undefined,
            scheduleDate: resolvedScheduleDate,
            address: upperAddress,
            contactPerson1: upperContactPerson1,
            contactNumber1: upperContactNumber1,
            contactPerson2: upperContactPerson2,
            contactNumber2: upperContactNumber2,
            notes: upperNotes,
            endorsedDocsTo: upperEndorsedDocsTo || undefined,
            endorsedDocsDepartment: formData.endorsedDocsDepartment || undefined,
            endorsedDocsDate: formData.endorsedDocsDate || undefined,
            sortOrder: editingRoute.sortOrder,
            endorsedDocsChecklist: cleanChecklist,
            endorsedCollectionSymbol: formData.endorsedCollectionSymbol || undefined,
            endorsedCollectionTo: upperEndorsedCollectionTo || undefined,
            endorsedCollectionDepartment: formData.endorsedCollectionDepartment || undefined,
            endorsedCollectionDate: formData.endorsedCollectionDate || undefined,
            createdAt: editingRoute.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        );
      } else {
        const newRoute: DeliveryRoute = {
          id: `route-${Date.now()}`,
          category: formData.category,
          deliveryVehicle: upperVehicle || undefined,
          assignedDriverId: formData.assignedDriverId || '',
          assignedDriverName: driverName,
          assignedStaffId: formData.assignedStaffId || '',
          assignedStaffName: staffName,
          companyName: topCompanyName,
          purposeItemDescription: topPurpose,
          docType: topDocType,
          docNumber: topDocNumber,
          documents: allRouteDocuments,
          orderType: topOrderType,
          orderNumber: topOrderNumber,
          items: normalizedItems,
          receivedReleasedBy: upperReceivedBy,
          remarks: resolvedStatus,
          delayedReason: resolvedStatus === 'Delayed' ? upperDelayedReason : undefined,
          driverTimeIn: '',
          driverTimeOut: '',
          staffTimeIn: '',
          staffTimeOut: '',
          timeIn: undefined,
          timeOut: undefined,
          deliveryPictures: Array.isArray(formData.deliveryPictures) ? formData.deliveryPictures : [],
          uploadedDocuments: Array.isArray(formData.uploadedDocuments) ? formData.uploadedDocuments : [],
          kmBattType: legacyKmBattType,
          kmBattValue: legacyKmBattValue,
          kmReading: upperKmReading,
          batteryPercent: upperBatteryPercent || undefined,
          scheduleDate: resolvedScheduleDate,
          address: upperAddress,
          contactPerson1: upperContactPerson1,
          contactNumber1: upperContactNumber1,
          contactPerson2: upperContactPerson2,
          contactNumber2: upperContactNumber2,
          notes: upperNotes,
          endorsedDocsTo: upperEndorsedDocsTo || undefined,
          endorsedDocsDepartment: formData.endorsedDocsDepartment || undefined,
          endorsedDocsDate: formData.endorsedDocsDate || undefined,
          endorsedDocsChecklist: cleanChecklist,
          endorsedCollectionSymbol: formData.endorsedCollectionSymbol || undefined,
          endorsedCollectionTo: upperEndorsedCollectionTo || undefined,
          endorsedCollectionDepartment: formData.endorsedCollectionDepartment || undefined,
          endorsedCollectionDate: formData.endorsedCollectionDate || undefined,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        await Promise.resolve(onAddRoute(newRoute));
      }

      ensureSavedRouteVisible(resolvedScheduleDate, resolvedStatus);
      closeFormModal();
    } catch (err: any) {
      console.error('Error saving route form:', err);
      setFormError(err?.message || 'Unable to save delivery route. Please review all fields and try again.');
    } finally {
      setIsSavingForm(false);
    }
  };

  // FILTERING LOGIC + AUTO ARRANGE FROM LATEST DATE TO OLDEST DATE
  const filteredRoutes = useMemo(() => {
    const q = deferredSearch.toLowerCase();

    const filtered = roleScopedRoutes.filter((r) => {
      let matchesMember = true;
      if (isAdmin) {
        if (filterMemberId !== 'all') {
          matchesMember = r.assignedDriverId === filterMemberId || r.assignedStaffId === filterMemberId;
        } else if (filterPosition !== 'all') {
          const driverMember = teamMembers.find((m) => m.id === r.assignedDriverId);
          const staffMember = teamMembers.find((m) => m.id === r.assignedStaffId);

          if (filterPosition === 'Driver') {
            matchesMember = driverMember?.position === 'Driver' || driverMember?.position === 'Hybrid';
          } else if (filterPosition === 'Del. Staff') {
            matchesMember = staffMember?.position === 'Del. Staff' || staffMember?.position === 'Hybrid';
          } else {
            matchesMember =
              driverMember?.position === filterPosition || staffMember?.position === filterPosition;
          }
        }
      }

      const effectiveRouteRemark = getEffectiveUserRouteStatus(
        r,
        isAdmin,
        currentUserName,
        matchedMemberIds,
        currentUserPosition
      );
      const matchesRemark =
        selectedRemark === 'all' ||
        (isAdmin ? r.remarks === selectedRemark : effectiveRouteRemark === selectedRemark);
      const routeCategory = inferRouteCategory(r);
      const matchesCategory = !isAdmin || selectedCategory === 'all' || routeCategory === selectedCategory;
      const matchesDoc =
        !isAdmin ||
        selectedDocType === 'all' ||
        r.docType === selectedDocType ||
        r.documents?.some((d) => d.docType === selectedDocType) ||
        r.items?.some(
          (it) =>
            it.docType === selectedDocType ||
            it.documents?.some((d) => d.docType === selectedDocType)
        );
      const isCustomDateRange = Boolean(dateFrom || dateTo);
      const matchesDate = isCustomDateRange
        ? (!dateFrom || r.scheduleDate >= dateFrom) && (!dateTo || r.scheduleDate <= dateTo)
        : showAllDates
        ? true
        : r.scheduleDate === presentDayDate;
      const matchesSearch =
        !q ||
        routeCategory.toLowerCase().includes(q) ||
        (r.deliveryVehicle && r.deliveryVehicle.toLowerCase().includes(q)) ||
        r.companyName.toLowerCase().includes(q) ||
        r.orderNumber.toLowerCase().includes(q) ||
        (r.docNumber && r.docNumber.toLowerCase().includes(q)) ||
        r.documents?.some((d) => d.docNumber && d.docNumber.toLowerCase().includes(q)) ||
        r.purposeItemDescription.toLowerCase().includes(q) ||
        r.receivedReleasedBy.toLowerCase().includes(q) ||
        r.assignedDriverName.toLowerCase().includes(q) ||
        r.assignedStaffName.toLowerCase().includes(q) ||
        (r.delayedReason && r.delayedReason.toLowerCase().includes(q)) ||
        (r.endorsedDocsTo && r.endorsedDocsTo.toLowerCase().includes(q)) ||
        (r.endorsedDocsDepartment && r.endorsedDocsDepartment.toLowerCase().includes(q)) ||
        (r.endorsedCollectionTo && r.endorsedCollectionTo.toLowerCase().includes(q)) ||
        (r.endorsedCollectionDepartment && r.endorsedCollectionDepartment.toLowerCase().includes(q)) ||
        (r.address && r.address.toLowerCase().includes(q)) ||
        (r.contactPerson1 && r.contactPerson1.toLowerCase().includes(q)) ||
        (r.contactNumber1 && r.contactNumber1.toLowerCase().includes(q)) ||
        (r.contactPerson2 && r.contactPerson2.toLowerCase().includes(q)) ||
        (r.contactNumber2 && r.contactNumber2.toLowerCase().includes(q)) ||
        r.items?.some(
          (it) =>
            it.companyName.toLowerCase().includes(q) ||
            it.purposeItemDescription.toLowerCase().includes(q) ||
            it.docNumber.toLowerCase().includes(q) ||
            it.documents?.some((d) => d.docNumber && d.docNumber.toLowerCase().includes(q)) ||
            it.orderNumber.toLowerCase().includes(q) ||
            it.orders?.some((o) => o.orderNumber && o.orderNumber.toLowerCase().includes(q))
        );

      return matchesMember && matchesRemark && matchesCategory && matchesDoc && matchesDate && matchesSearch;
    });

    // Respect custom drag-and-drop sortOrder first, then Assigned Del. Staff (A-Z), then latest date
    return filtered.sort((a, b) => {
      const hasOrderA = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
      const hasOrderB = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
      if (hasOrderA && hasOrderB && a.sortOrder !== b.sortOrder) {
        return (a.sortOrder as number) - (b.sortOrder as number);
      }
      if (!hasOrderA && hasOrderB) return -1;
      if (hasOrderA && !hasOrderB) return 1;

      const staffA = (a.assignedStaffName || 'ZZZ').trim().toLowerCase();
      const staffB = (b.assignedStaffName || 'ZZZ').trim().toLowerCase();
      const staffDiff = staffA.localeCompare(staffB);
      if (staffDiff !== 0) return staffDiff;

      const dateComparison = b.scheduleDate.localeCompare(a.scheduleDate);
      if (dateComparison !== 0) return dateComparison;
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [isAdmin, roleScopedRoutes, presentDayDate, showAllDates, filterPosition, filterMemberId, teamMembers, selectedRemark, selectedCategory, selectedDocType, dateFrom, dateTo, deferredSearch, currentUserName, matchedMemberIds, currentUserPosition]);

  const hasCustomOrder = useMemo(
    () => filteredRoutes.some((r) => typeof r.sortOrder === 'number' && Number.isFinite(r.sortOrder)),
    [filteredRoutes]
  );

  const hasElectricVehicleInView = useMemo(
    () => filteredRoutes.some((r) => isElectricVehicle(r.deliveryVehicle)),
    [filteredRoutes]
  );

  const commitReorderedList = (nextOrdered: DeliveryRoute[]) => {
    if (!onReorderRoutes || nextOrdered.length === 0) return;
    const updates = nextOrdered.map((r, index) => ({
      id: r.id,
      sortOrder: (index + 1) * 10,
    }));
    void Promise.resolve(onReorderRoutes(updates));
  };

  const moveRouteByIndices = (fromIdx: number, toIdx: number) => {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= filteredRoutes.length ||
      toIdx >= filteredRoutes.length
    ) {
      return;
    }
    const next = [...filteredRoutes];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    commitReorderedList(next);
  };

  const moveRouteByIds = (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const fromIdx = filteredRoutes.findIndex((r) => r.id === sourceId);
    const toIdx = filteredRoutes.findIndex((r) => r.id === targetId);
    moveRouteByIndices(fromIdx, toIdx);
  };

  const handleResetRouteOrder = () => {
    if (!onReorderRoutes || filteredRoutes.length === 0) return;
    const updates = filteredRoutes
      .filter((r) => typeof r.sortOrder === 'number' && Number.isFinite(r.sortOrder))
      .map((r) => ({ id: r.id, sortOrder: null }));
    if (updates.length > 0) {
      void Promise.resolve(onReorderRoutes(updates));
    }
  };

  const handleDragHandleTouchStart = (routeId: string, e: React.TouchEvent) => {
    e.stopPropagation();
    touchDraggingIdRef.current = routeId;
    setDraggedRouteId(routeId);
    setDragOverRouteId(routeId);
  };

  const handleDragHandleTouchMove = (e: React.TouchEvent) => {
    const srcId = touchDraggingIdRef.current;
    if (!srcId || e.touches.length === 0) return;
    const touch = e.touches[0];
    const el = document.elementFromPoint(touch.clientX, touch.clientY) as HTMLElement | null;
    const targetRow = el?.closest('[data-route-drag-id]') as HTMLElement | null;
    const targetId = targetRow?.getAttribute('data-route-drag-id') || null;
    if (targetId && targetId !== dragOverRouteId) {
      setDragOverRouteId(targetId);
    }
  };

  const handleDragHandleTouchEnd = () => {
    const srcId = touchDraggingIdRef.current;
    const targetId = dragOverRouteId;
    touchDraggingIdRef.current = null;
    setDraggedRouteId(null);
    setDragOverRouteId(null);
    setDragArmedRouteId(null);
    if (srcId && targetId && srcId !== targetId) {
      moveRouteByIds(srcId, targetId);
    }
  };

  // Summarized counts with total percentages across all statuses for status summary ribbon
  const statusSummary = useMemo(() => {
    const q = deferredSearch.toLowerCase();
    const baseRoutes = roleScopedRoutes.filter((r) => {
      let matchesMember = true;
      if (isAdmin) {
        if (filterMemberId !== 'all') {
          matchesMember = r.assignedDriverId === filterMemberId || r.assignedStaffId === filterMemberId;
        } else if (filterPosition !== 'all') {
          const driverMember = teamMembers.find((m) => m.id === r.assignedDriverId);
          const staffMember = teamMembers.find((m) => m.id === r.assignedStaffId);
          if (filterPosition === 'Driver') {
            matchesMember = driverMember?.position === 'Driver' || driverMember?.position === 'Hybrid';
          } else if (filterPosition === 'Del. Staff') {
            matchesMember = staffMember?.position === 'Del. Staff' || staffMember?.position === 'Hybrid';
          } else {
            matchesMember =
              driverMember?.position === filterPosition || staffMember?.position === filterPosition;
          }
        }
      }
      const routeCategory = inferRouteCategory(r);
      const matchesCategory = !isAdmin || selectedCategory === 'all' || routeCategory === selectedCategory;
      const matchesDoc =
        !isAdmin ||
        selectedDocType === 'all' ||
        r.docType === selectedDocType ||
        r.documents?.some((d) => d.docType === selectedDocType) ||
        r.items?.some(
          (it) =>
            it.docType === selectedDocType ||
            it.documents?.some((d) => d.docType === selectedDocType)
        );
      const isCustomDateRange = Boolean(dateFrom || dateTo);
      const matchesDate = isCustomDateRange
        ? (!dateFrom || r.scheduleDate >= dateFrom) && (!dateTo || r.scheduleDate <= dateTo)
        : showAllDates
        ? true
        : r.scheduleDate === presentDayDate;
      const matchesSearch =
        !q ||
        routeCategory.toLowerCase().includes(q) ||
        (r.deliveryVehicle && r.deliveryVehicle.toLowerCase().includes(q)) ||
        r.companyName.toLowerCase().includes(q) ||
        r.orderNumber.toLowerCase().includes(q) ||
        (r.docNumber && r.docNumber.toLowerCase().includes(q)) ||
        r.documents?.some((d) => d.docNumber && d.docNumber.toLowerCase().includes(q)) ||
        r.purposeItemDescription.toLowerCase().includes(q) ||
        r.receivedReleasedBy.toLowerCase().includes(q) ||
        r.assignedDriverName.toLowerCase().includes(q) ||
        r.assignedStaffName.toLowerCase().includes(q) ||
        (r.delayedReason && r.delayedReason.toLowerCase().includes(q)) ||
        (r.endorsedDocsTo && r.endorsedDocsTo.toLowerCase().includes(q)) ||
        (r.endorsedDocsDepartment && r.endorsedDocsDepartment.toLowerCase().includes(q)) ||
        (r.endorsedCollectionTo && r.endorsedCollectionTo.toLowerCase().includes(q)) ||
        (r.endorsedCollectionDepartment && r.endorsedCollectionDepartment.toLowerCase().includes(q)) ||
        (r.address && r.address.toLowerCase().includes(q)) ||
        (r.contactPerson1 && r.contactPerson1.toLowerCase().includes(q)) ||
        (r.contactNumber1 && r.contactNumber1.toLowerCase().includes(q)) ||
        (r.contactPerson2 && r.contactPerson2.toLowerCase().includes(q)) ||
        (r.contactNumber2 && r.contactNumber2.toLowerCase().includes(q)) ||
        r.items?.some(
          (it) =>
            it.companyName.toLowerCase().includes(q) ||
            it.purposeItemDescription.toLowerCase().includes(q) ||
            it.docNumber.toLowerCase().includes(q) ||
            it.documents?.some((d) => d.docNumber && d.docNumber.toLowerCase().includes(q)) ||
            it.orderNumber.toLowerCase().includes(q) ||
            it.orders?.some((o) => o.orderNumber && o.orderNumber.toLowerCase().includes(q))
        );
      return matchesMember && matchesCategory && matchesDoc && matchesDate && matchesSearch;
    });

    const orderedStatuses: DeliveryRemark[] = isAdmin
      ? [
          'Scheduled',
          'Delivered',
          'Done Pull-out/Pick-up',
          'Done Collection',
          'Done Countering',
          'Done Del. c/o 3rd Party',
          'Done Pick-up c/o Sales/NTI Employee',
          'Done Pick-up c/o Client',
          'Delayed',
        ]
      : [
          'Scheduled',
          'Delivered',
          'Done Pull-out/Pick-up',
          'Done Collection',
          'Done Countering',
          'Delayed',
        ];

    const counts: Record<DeliveryRemark, number> = {
      'Delivered': 0,
      'Delayed': 0,
      'Done Pull-out/Pick-up': 0,
      'Done Collection': 0,
      'Done Countering': 0,
      'Done Del. c/o 3rd Party': 0,
      'Done Pick-up c/o Sales/NTI Employee': 0,
      'Done Pick-up c/o Client': 0,
      'In Transit': 0,
      'Scheduled': 0,
    };

    baseRoutes.forEach((r) => {
      const effectiveStatus = getEffectiveUserRouteStatus(
        r,
        isAdmin,
        currentUserName,
        matchedMemberIds,
        currentUserPosition
      );
      if (counts[effectiveStatus] !== undefined) {
        counts[effectiveStatus]++;
      }
    });

    const total = baseRoutes.length;
    const items = orderedStatuses.map((status) => ({
      status,
      count: counts[status],
      pct: total > 0 ? ((counts[status] / total) * 100).toFixed(1) : '0.0',
    }));

    return {
      total,
      items,
    };
  }, [isAdmin, roleScopedRoutes, presentDayDate, showAllDates, filterPosition, filterMemberId, teamMembers, selectedCategory, selectedDocType, dateFrom, dateTo, deferredSearch, currentUserName, matchedMemberIds, currentUserPosition]);

  const currentFilterSummary: RouteFilterSummary = useMemo(() => {
    const selectedMember = teamMembers.find((m) => m.id === filterMemberId);
    const dateLabel =
      dateFrom && dateTo
        ? `${dateFrom} to ${dateTo}`
        : dateFrom
        ? `From ${dateFrom}`
        : dateTo
        ? `To ${dateTo}`
        : showAllDates
        ? 'All Dates'
        : presentDayDate;
    return {
      driverName: selectedMember?.position === 'Driver' ? selectedMember.fullName : undefined,
      staffName: selectedMember?.position === 'Del. Staff' ? selectedMember.fullName : undefined,
      category: selectedCategory !== 'all' ? selectedCategory : undefined,
      remark: selectedRemark !== 'all' ? selectedRemark : undefined,
      docType: selectedDocType !== 'all' ? selectedDocType : undefined,
      date: dateLabel,
      searchQuery: deferredSearch || undefined,
    };
  }, [teamMembers, filterMemberId, selectedCategory, selectedRemark, selectedDocType, dateFrom, dateTo, showAllDates, presentDayDate, deferredSearch]);

  const handleExportExcel = () => {
    exportRouteManifestExcel(filteredRoutes, currentFilterSummary, currentUserEmail, teamMembers);
  };

  const handleResetFilters = () => {
    setFilterPosition('all');
    setFilterMemberId('all');
    setSelectedCategory('all');
    setSelectedRemark(isAdmin ? 'all' : 'Scheduled');
    setSelectedDocType('all');
    setDateFrom('');
    setDateTo('');
    setShowAllDates(false);
    handleSearchChange('');
  };

  const hasActiveFilters =
    filterPosition !== 'all' ||
    filterMemberId !== 'all' ||
    selectedCategory !== 'all' ||
    (isAdmin ? selectedRemark !== 'all' : selectedRemark !== 'Scheduled') ||
    selectedDocType !== 'all' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    showAllDates ||
    searchInput !== '';

  const docTypesList: DocType[] = ['DR', 'SI', 'CR', 'RR', 'RC', 'LAF', 'AR', 'POR', 'SAR', 'NO DOCS'];

  return (
    <div className="space-y-5 text-slate-100">
      {/* Top Banner and Actions */}
      <div className="bg-[#10141D] rounded-xl p-5 border border-white/[0.07] flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
              Scheduled Delivery Route
            </h1>
            <span className="text-[11px] font-semibold bg-sky-500/10 text-sky-300 px-2.5 py-0.5 rounded-md border border-sky-500/25 tabular-nums">
              {isAdmin
                ? dateFrom || dateTo
                  ? `${filteredRoutes.length} of ${statusSummary.total} Filtered • Custom Date`
                  : showAllDates
                  ? `${filteredRoutes.length} of ${statusSummary.total} Filtered • All Dates`
                  : `${filteredRoutes.length} of ${statusSummary.total} Filtered • Present Day (${presentDayDate})`
                : dateFrom || dateTo
                ? `${filteredRoutes.length} of ${statusSummary.total} Assigned • ${dateFrom || dateTo} • ${currentUserPosition}`
                : showAllDates
                ? `${filteredRoutes.length} of ${statusSummary.total} Assigned • All Dates • ${currentUserPosition}`
                : `${filteredRoutes.length} of ${statusSummary.total} Assigned • Present Day (${presentDayDate}) • ${currentUserPosition}`}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            {isAdmin
              ? 'Tap any data record to view details with edit button. Segregated driver & staff time logs, up to 100 delivery photos & 100 documents.'
              : currentUserPosition === 'Driver'
              ? 'Assigned Driver routes only. Tap a route to view details or edit Receiver/Released By, Driver Time In/Out, KM Reading / Battery %, and Delivery Pictures.'
              : currentUserPosition === 'Del. Staff'
              ? 'Assigned Delivery Staff routes only. Tap a route to view details or edit Receiver/Released By, Del. Staff Time In/Out, and Delivery Pictures.'
              : 'Assigned routes only. Tap a route to view details or update logs and delivery pictures.'}
          </p>
        </div>

        {/* Action Buttons */}
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsImportModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-[#171C28] hover:bg-[#1E2535] text-indigo-300 border border-indigo-500/30 rounded-lg text-xs sm:text-sm font-semibold transition-colors"
              title="Import PDF/CSV/JSON and automatically distribute across drivers & staff"
            >
              <UploadCloud className="h-4 w-4 text-indigo-400" />
              <span>Import &amp; Distribute</span>
            </button>

            <button
              type="button"
              onClick={() => setShowManifestPrintModal(true)}
              className="flex items-center gap-1.5 px-3 py-2 bg-[#171C28] hover:bg-[#1E2535] text-slate-200 rounded-lg text-xs sm:text-sm font-semibold transition-colors border border-white/[0.08]"
              title="Open Print Manifest (Select & Re-arrange Columns)"
            >
              <Printer className="h-4 w-4 text-slate-400" />
              <span className="hidden sm:inline">Print Manifest</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="flex items-center gap-2 px-3.5 py-2 bg-[#171C28] hover:bg-[#1E2535] text-emerald-300 border border-emerald-500/30 rounded-lg text-xs sm:text-sm font-semibold transition-colors"
              title="Export filtered delivery routes to Excel (.xlsx) file"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
              <span>Export Route Excel</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setResetUserUpdatesTarget({
                  scope:
                    filteredRoutes.length < routes.length &&
                    filteredRoutes.some((r) => hasUserUpdatedData(r))
                      ? 'filtered'
                      : 'all',
                })
              }
              disabled={!routes.some((r) => hasUserUpdatedData(r))}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs sm:text-sm font-semibold border transition-colors ${
                routes.some((r) => hasUserUpdatedData(r))
                  ? 'bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border-amber-500/30 cursor-pointer'
                  : 'bg-[#171C28] text-slate-500 border-white/[0.06] cursor-not-allowed'
              }`}
              title="Reset user-updated data (Receiver/Released By, Time In/Out, KM/Batt %, Delivery Pictures, and Status back to Scheduled)"
            >
              <RotateCcw className="h-4 w-4" />
              <span>
                Reset User Data
                {routes.filter((r) => hasUserUpdatedData(r)).length > 0
                  ? ` (${routes.filter((r) => hasUserUpdatedData(r)).length})`
                  : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={handleOpenAdd}
              className="flex items-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs sm:text-sm font-semibold transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span>Schedule Route</span>
            </button>
          </div>
        )}
      </div>

      {isAdmin && adminResetBanner && (
        <div className="px-4 py-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-xs flex items-center justify-between gap-2 animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{adminResetBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setAdminResetBanner(null)}
            className="text-slate-400 hover:text-white p-1 cursor-pointer"
            aria-label="Dismiss reset message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Role Capabilities Strip */}
      {isAdmin && (
        <div className="px-4 py-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-emerald-500/[0.07] border-emerald-500/25 text-emerald-200">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="text-white">Full Data Entry Access ({currentUserName.trim() || currentUserEmail}):</strong>{' '}
              Schedule, edit, delete, log Driver &amp; Del. Staff Time In/Out, upload up to 100 photos &amp; 100 documents, and manage endorsements.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-400 hidden md:inline">View Perspective:</span>
            <div className="inline-flex flex-wrap rounded-lg bg-[#0C0F16] border border-white/[0.08] p-0.5 text-[10px] gap-0.5">
              <button
                type="button"
                onClick={() => setPerspectiveMode('auto')}
                className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                  perspectiveMode === 'auto' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Auto ({currentUserPosition})
              </button>
              <button
                type="button"
                onClick={() => setPerspectiveMode('Driver')}
                className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                  perspectiveMode === 'Driver' ? 'bg-[#171C28] text-sky-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                Driver View
              </button>
              <button
                type="button"
                onClick={() => setPerspectiveMode('Del. Staff')}
                className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                  perspectiveMode === 'Del. Staff' ? 'bg-[#171C28] text-violet-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                Del. Staff View
              </button>
              <button
                type="button"
                onClick={() => setPerspectiveMode('All')}
                className={`px-2 py-0.5 rounded-md font-semibold transition-colors ${
                  perspectiveMode === 'All' ? 'bg-[#171C28] text-emerald-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                All Columns
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FILTERING BAR: Full filters for Admin, Search Bar ONLY for Users */}
      {isAdmin ? (
        <div className="bg-[#10141D] rounded-xl p-4 border border-white/[0.07] space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300 flex-wrap">
              <Filter className="h-3.5 w-3.5 text-sky-400" />
              <span>Filter Route Manifest by Crew Position &amp; Team Member</span>
              {!dateFrom && !dateTo && (
                <>
                  <span className="text-[10px] font-mono normal-case bg-sky-500/10 text-sky-300 border border-sky-500/25 px-2 py-0.5 rounded-md tabular-nums">
                    {showAllDates
                      ? 'Showing All Dates'
                      : `Showing Present Day: ${presentDayDate}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllDates((prev) => !prev)}
                    className="text-[10px] font-semibold normal-case px-2 py-0.5 rounded-md bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 transition-colors cursor-pointer"
                  >
                    {showAllDates ? `Back to Today (${presentDayDate})` : 'Show All Dates'}
                  </button>
                </>
              )}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 font-semibold"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-xs">
            {/* 1st Filter: Position (Driver, Del. Staff, Hybrid) */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                1. Position Dropdown
              </label>
              <select
                value={filterPosition}
                onChange={(e) => handlePositionFilterChange(e.target.value as any)}
                className="w-full px-2.5 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg font-semibold text-sky-300 focus:outline-none focus:border-sky-500"
              >
                <option value="all">All Positions</option>
                <option value="Driver">Driver</option>
                <option value="Del. Staff">Del. Staff</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Team Leader">Team Leader</option>
                <option value="Supervisor">Supervisor</option>
                <option value="Messenger/Collector">Messenger/Collector</option>
              </select>
            </div>

            {/* 2nd Filter: Logistics Team Member Name (Populated based on Position) */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                2. Logistics Team Member
              </label>
              <select
                value={filterMemberId}
                onChange={(e) => setFilterMemberId(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg font-medium text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="all">
                  {filterPosition === 'all'
                    ? 'All Crew Members'
                    : `All ${filterPosition} Personnel (${teamMembersForFilter.length})`}
                </option>
                {teamMembersForFilter.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.fullName} ({member.position})
                  </option>
                ))}
              </select>
            </div>

            {/* Route Category Filter */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                Route Category
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg font-semibold text-indigo-300 focus:outline-none focus:border-sky-500"
              >
                <option value="all">All Categories</option>
                {ROUTE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Status Filter */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                Status
              </label>
              <select
                value={selectedRemark}
                onChange={(e) => setSelectedRemark(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg font-medium text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="all">All Status</option>
                <option value="Scheduled">Scheduled</option>
                <option value="Delivered">Delivered</option>
                <option value="Done Pull-out/Pick-up">Done Pull-out/Pick-up</option>
                <option value="Done Collection">Done Collection</option>
                <option value="Done Countering">Done Countering</option>
                <option value="Done Del. c/o 3rd Party">Done Del. c/o 3rd Party</option>
                <option value="Done Pick-up c/o Sales/NTI Employee">Done Pick-up c/o Sales/NTI Employee</option>
                <option value="Done Pick-up c/o Client">Done Pick-up c/o Client</option>
                <option value="Delayed">Delayed (With Reason)</option>
              </select>
            </div>

            {/* Doc Type Filter */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                Type of Document
              </label>
              <select
                value={selectedDocType}
                onChange={(e) => setSelectedDocType(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg font-medium text-slate-200 focus:outline-none focus:border-sky-500"
              >
                <option value="all">All Types (DR/SI/...)</option>
                {docTypesList.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt} — {DOC_TYPE_LABELS[dt]?.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Date Range: Date From */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                Date From:
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setShowAllDates(false);
                  setDateFrom(e.target.value);
                }}
                className="w-full px-2 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 text-xs tabular-nums"
              />
            </div>

            {/* Date Range: Date To */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                Date To:
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setShowAllDates(false);
                  setDateTo(e.target.value);
                }}
                className="w-full px-2 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-slate-200 focus:outline-none focus:border-sky-500 text-xs tabular-nums"
              />
            </div>

            {/* Search Bar */}
            <div>
              <label className="block text-slate-400 font-medium mb-1 text-[11px]">
                Search Keyword
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  placeholder="Company, PO/SO, Reason..."
                  className="w-full pl-7 pr-2 py-1.5 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 text-xs"
                />
                <Search className="h-3 w-3 text-slate-500 absolute left-2 top-2.5" />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-[#10141D] rounded-xl p-3.5 border border-white/[0.07] space-y-2.5">
          <div className="relative flex items-center gap-2">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder="Search assigned routes (Company, PO/SO #, Document #, Item)..."
              aria-label="Search assigned routes"
              className="w-full min-h-[42px] pl-9 pr-20 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                className="absolute right-2.5 px-2.5 py-1 rounded-md bg-[#171C28] hover:bg-[#1E2535] text-xs font-semibold text-slate-300 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Calendar className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="font-mono text-sky-300 bg-sky-500/10 border border-sky-500/25 px-2 py-0.5 rounded-md tabular-nums">
                {dateFrom || dateTo
                  ? `Date: ${dateFrom || dateTo}`
                  : showAllDates
                  ? 'Showing All Dates'
                  : `Present Day: ${presentDayDate}`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                  setShowAllDates(false);
                }}
                className={`px-2 py-0.5 rounded-md font-semibold border transition-colors cursor-pointer ${
                  !showAllDates && !dateFrom && !dateTo
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                    : 'bg-[#171C28] hover:bg-[#1E2535] border-white/[0.1] text-slate-300'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => {
                  setDateFrom('');
                  setDateTo('');
                  setShowAllDates(true);
                }}
                className={`px-2 py-0.5 rounded-md font-semibold border transition-colors cursor-pointer ${
                  showAllDates && !dateFrom && !dateTo
                    ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                    : 'bg-[#171C28] hover:bg-[#1E2535] border-white/[0.1] text-slate-300'
                }`}
              >
                All Dates
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <label className="text-slate-400 font-medium">Pick Date:</label>
              <input
                type="date"
                value={dateFrom || (!showAllDates ? presentDayDate : '')}
                onChange={(e) => {
                  const val = e.target.value;
                  setShowAllDates(false);
                  if (!val || val === presentDayDate) {
                    setDateFrom('');
                    setDateTo('');
                  } else {
                    setDateFrom(val);
                    setDateTo(val);
                  }
                }}
                aria-label="Filter assigned routes by date"
                className="px-2 py-1 bg-[#0C0F16] border border-white/[0.1] rounded-md text-slate-200 focus:outline-none focus:border-sky-500 text-[11px] tabular-nums"
              />
            </div>
          </div>
        </div>
      )}

      {/* SUMMARY OF STATUS */}
      <div className="bg-[#10141D] rounded-xl p-3.5 border border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Summary of Status</span>
            <span className="text-[10px] font-mono text-slate-400 normal-case tabular-nums">
              ({filteredRoutes.length} shown of {statusSummary.total}{' '}
              {isAdmin
                ? `${
                    dateFrom || dateTo
                      ? 'routes'
                      : showAllDates
                      ? 'all-date routes'
                      : `present-day routes (${presentDayDate})`
                  } • Sorted: Assigned Del. Staff A-Z`
                : dateFrom || dateTo
                ? `assigned routes (${dateFrom || dateTo})`
                : showAllDates
                ? 'all-date assigned routes'
                : `present-day assigned routes (${presentDayDate})`})
            </span>
          </span>
          {isAdmin ? (
            selectedRemark !== 'all' && (
              <button
                type="button"
                onClick={() => setSelectedRemark('all')}
                className="text-[11px] text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
              >
                Show All Status
              </button>
            )
          ) : (
            selectedRemark !== 'Scheduled' && (
              <button
                type="button"
                onClick={() => setSelectedRemark('Scheduled')}
                className="text-[11px] text-sky-400 hover:text-sky-300 font-semibold cursor-pointer"
              >
                Back to Scheduled View
              </button>
            )
          )}
        </div>

        {isAdmin ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            <button
              type="button"
              onClick={() => setSelectedRemark('all')}
              className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                selectedRemark === 'all'
                  ? 'bg-sky-500/15 border-sky-500/40 text-white'
                  : 'bg-[#0C0F16] border-white/[0.06] text-slate-300 hover:border-white/[0.12]'
              }`}
            >
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 truncate">
                All Status
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-base font-bold text-white tabular-nums">{statusSummary.total}</span>
                <span className="text-[10px] font-mono text-sky-300 tabular-nums">100%</span>
              </div>
            </button>

            {statusSummary.items.map(({ status, count, pct }) => {
              const cfg = REMARK_CONFIG[status];
              const isSelected = selectedRemark === status;
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => setSelectedRemark(isSelected ? 'all' : status)}
                  className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? `${cfg.bg} ${cfg.border} ring-1 ring-white/25`
                      : 'bg-[#0C0F16] border-white/[0.06] hover:border-white/[0.12]'
                  }`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`}></span>
                    <span
                      className={`text-[10px] font-semibold truncate ${
                        isSelected ? cfg.text : 'text-slate-300'
                      }`}
                      title={status}
                    >
                      {status}
                    </span>
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <span className="text-base font-bold text-white tabular-nums">{count}</span>
                    <span className="text-[10px] font-mono text-slate-400 tabular-nums">{pct}%</span>
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Default View: Scheduled Routes */}
            {statusSummary.items
              .filter(({ status }) => status === 'Scheduled')
              .map(({ status, count, pct }) => {
                const isSelected = selectedRemark === 'Scheduled';
                return (
                  <div key={status} className="lg:col-span-3 flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/90 mb-1.5">
                      Default View
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedRemark('Scheduled')}
                      className={`flex-1 text-left px-3 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-sky-500/15 border-sky-500/45 ring-1 ring-sky-400/35'
                          : 'bg-[#0C0F16] border-white/[0.06] hover:border-white/[0.14]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-sky-400"></span>
                          <span
                            className={`text-xs font-semibold truncate ${
                              isSelected ? 'text-sky-200' : 'text-slate-300'
                            }`}
                          >
                            Scheduled Routes
                          </span>
                        </div>
                      </div>
                      <div className="mt-1.5 flex items-baseline justify-between">
                        <span className="text-lg font-bold text-white tabular-nums">{count}</span>
                        <span className="text-[10px] font-mono text-slate-400 tabular-nums">{pct}%</span>
                      </div>
                    </button>
                  </div>
                );
              })}

            {/* Updated View: Delivered, Done Pull-out/Pick-up, Done Collection, Done Countering, Delayed */}
            <div className="lg:col-span-9 flex flex-col">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/90 mb-1.5">
                Updated View
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 flex-1">
                {statusSummary.items
                  .filter(({ status }) => status !== 'Scheduled')
                  .map(({ status, count, pct }) => {
                    const cfg = REMARK_CONFIG[status];
                    const isSelected = selectedRemark === status;
                    return (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setSelectedRemark(isSelected ? 'Scheduled' : status)}
                        className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                          isSelected
                            ? `${cfg.bg} ${cfg.border} ring-1 ring-white/25`
                            : 'bg-[#0C0F16] border-white/[0.06] hover:border-white/[0.12]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`}></span>
                          <span
                            className={`text-[10px] font-semibold truncate ${
                              isSelected ? cfg.text : 'text-slate-300'
                            }`}
                            title={status}
                          >
                            {status}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-baseline justify-between">
                          <span className="text-base font-bold text-white tabular-nums">{count}</span>
                          <span className="text-[10px] font-mono text-slate-400 tabular-nums">{pct}%</span>
                        </div>
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        )}
      </div>

      {!isAdmin && userRouteMovedNotice && (
        <div className="px-4 py-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200 text-xs flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              <strong>{userRouteMovedNotice.companyName}</strong> has been updated and moved to{' '}
              <strong>{userRouteMovedNotice.targetStatus}</strong>.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedRemark(userRouteMovedNotice.targetStatus);
                setUserRouteMovedNotice(null);
              }}
              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors cursor-pointer"
            >
              Open {userRouteMovedNotice.targetStatus}
            </button>
            <button
              type="button"
              onClick={() => setUserRouteMovedNotice(null)}
              className="text-slate-400 hover:text-white p-1 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* SCHEDULED ROUTES DISPLAY - RESPONSIVE CARDS ON MOBILE/TABLET + TABLE ON DESKTOP */}
      <div className="bg-[#10141D] rounded-xl border border-white/[0.07] overflow-hidden">
        <div className="p-3 bg-[#0C0F16] border-b border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-400">
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400 shrink-0" />
            <span>
              {isAdmin ? (
                isReorderMode ? (
                  <>
                    <strong className="text-sky-300">Rearrange Mode Active:</strong> Drag any row or card (or use the up/down arrows) to set delivery route order.
                  </>
                ) : (
                  <>
                    Drag the <GripVertical className="inline h-3.5 w-3.5 text-sky-400 align-text-bottom" /> handle to rearrange routes, or tap any route to view details.
                  </>
                )
              ) : (
                <>Tap any assigned route to view details or edit your logs and photos.</>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
            {isAdmin && filteredRoutes.length > 1 && (
              <button
                type="button"
                onClick={() => setIsReorderMode((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                  isReorderMode
                    ? 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-300 hover:text-white hover:border-sky-500/40'
                }`}
                title="Toggle full-row drag and arrow reordering"
              >
                <GripVertical className="h-3.5 w-3.5" />
                <span>{isReorderMode ? 'Done Rearranging' : 'Rearrange'}</span>
              </button>
            )}
            {isAdmin && hasCustomOrder && (
              <button
                type="button"
                onClick={handleResetRouteOrder}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[11px] font-semibold transition-colors cursor-pointer"
                title="Reset custom drag order back to default sort"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Order</span>
              </button>
            )}
            <div className="inline-flex rounded-lg bg-[#10141D] border border-white/[0.08] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewLayout('auto')}
                className={`px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  viewLayout === 'auto' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
                title="Cards on Mobile/Tablet, Table on Desktop"
              >
                Auto
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('cards')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  viewLayout === 'cards' ? 'bg-[#171C28] text-sky-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="h-3 w-3" />
                <span>Cards</span>
              </button>
              <button
                type="button"
                onClick={() => setViewLayout('table')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                  viewLayout === 'table' ? 'bg-[#171C28] text-sky-300' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Table2 className="h-3 w-3" />
                <span>Table</span>
              </button>
            </div>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {filteredRoutes.length} {filteredRoutes.length === 1 ? 'Record' : 'Records'}
            </span>
          </div>
        </div>

        {/* MOBILE & TABLET CARD VIEW (Default < lg, or whenever Cards selected) */}
        <div
          className={
            viewLayout === 'cards'
              ? 'p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-3'
              : viewLayout === 'table'
              ? 'hidden'
              : 'lg:hidden p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-3'
          }
        >
          {filteredRoutes.length === 0 ? (
            <div className="md:col-span-2 py-10 text-center text-xs text-slate-400 space-y-2">
              <p className="text-slate-300 font-semibold">
                {!isAdmin
                  ? selectedRemark === 'Scheduled'
                    ? !showAllDates && !dateFrom && !dateTo
                      ? `No pending scheduled routes for today (${presentDayDate}).`
                      : 'No pending scheduled routes remaining.'
                    : `No routes in ${selectedRemark} matching your search.`
                  : !showAllDates && !dateFrom && !dateTo
                  ? `No scheduled delivery routes dated today (${presentDayDate}) match the current filters.`
                  : 'No scheduled delivery routes match the current search or status filter.'}
              </p>
              {!showAllDates && !dateFrom && !dateTo && roleScopedRoutes.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllDates(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-sky-300 text-xs font-semibold cursor-pointer"
                >
                  Show All Dates ({roleScopedRoutes.length})
                </button>
              )}
            </div>
          ) : (
            filteredRoutes.map((route, idx) => {
              const displayRemark = getEffectiveUserRouteStatus(
                route,
                isAdmin,
                currentUserName,
                matchedMemberIds,
                currentUserPosition
              );
              const remarkStyle = REMARK_CONFIG[displayRemark] || REMARK_CONFIG['Delivered'];
              const cat = inferRouteCategory(route);
              const catCfg = ROUTE_CATEGORY_CONFIG[cat];
              const isHighlighted = highlightedRouteId === route.id;
              const photoCount = route.deliveryPictures ? route.deliveryPictures.length : 0;
              const docCount = route.uploadedDocuments ? route.uploadedDocuments.length : 0;

              const docsList: { docType: DocType; docNumber: string }[] = [];
              if (route.items && route.items.length > 0) {
                route.items.forEach((it) => {
                  if (it.documents && it.documents.length > 0) {
                    it.documents.forEach((d) => docsList.push(d));
                  } else if (it.docType) {
                    docsList.push({ docType: it.docType, docNumber: it.docNumber || '' });
                  }
                });
              } else if (route.documents && route.documents.length > 0) {
                route.documents.forEach((d) => docsList.push(d));
              } else {
                docsList.push({ docType: route.docType, docNumber: route.docNumber || '' });
              }

              const isBeingDragged = draggedRouteId === route.id;
              const isDropTarget = dragOverRouteId === route.id && draggedRouteId !== route.id;
              const routeContact = getRouteContactInfo(route);

              return (
                <div
                  key={`card-${route.id}`}
                  data-route-drag-id={route.id}
                  draggable={isAdmin && (isReorderMode || dragArmedRouteId === route.id)}
                  onDragStart={(e) => {
                    if (!isAdmin) return;
                    setDraggedRouteId(route.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', route.id);
                  }}
                  onDragOver={(e) => {
                    if (!isAdmin || !draggedRouteId || draggedRouteId === route.id) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverRouteId !== route.id) {
                      setDragOverRouteId(route.id);
                    }
                  }}
                  onDrop={(e) => {
                    if (!isAdmin) return;
                    e.preventDefault();
                    const srcId = draggedRouteId || e.dataTransfer.getData('text/plain');
                    if (srcId && srcId !== route.id) {
                      moveRouteByIds(srcId, route.id);
                    }
                    setDraggedRouteId(null);
                    setDragOverRouteId(null);
                    setDragArmedRouteId(null);
                  }}
                  onDragEnd={() => {
                    setDraggedRouteId(null);
                    setDragOverRouteId(null);
                    setDragArmedRouteId(null);
                  }}
                  onClick={() => {
                    if (!isReorderMode) setViewingRoute(route);
                  }}
                  className={`bg-[#0C0F16] rounded-xl border p-3.5 sm:p-4 space-y-3 transition-all ${
                    isAdmin && isReorderMode ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer hover:border-sky-500/40'
                  } ${
                    isBeingDragged
                      ? 'opacity-50 border-sky-400 ring-1 ring-sky-400/60'
                      : isDropTarget
                      ? 'border-sky-400 ring-2 ring-sky-400 bg-sky-500/15'
                      : isHighlighted
                      ? 'border-sky-500/70 ring-1 ring-sky-500/50 bg-sky-500/[0.06]'
                      : 'border-white/[0.08]'
                  }`}
                >
                  {/* Top Row: Drag Handle, Index, Status, Schedule Date, Category */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isAdmin && (
                        <button
                          type="button"
                          aria-label="Drag to reorder route"
                          title="Drag to rearrange route"
                          onClick={(e) => e.stopPropagation()}
                          onMouseDown={() => setDragArmedRouteId(route.id)}
                          onMouseUp={() => setDragArmedRouteId(null)}
                          onTouchStart={(e) => handleDragHandleTouchStart(route.id, e)}
                          onTouchMove={handleDragHandleTouchMove}
                          onTouchEnd={handleDragHandleTouchEnd}
                          className="p-1 -ml-1 rounded text-slate-500 hover:text-sky-300 hover:bg-white/[0.06] cursor-grab active:cursor-grabbing touch-none"
                        >
                          <GripVertical className="h-4 w-4" />
                        </button>
                      )}
                      <span className="text-[11px] font-mono font-bold text-slate-500 tabular-nums">
                        #{idx + 1}
                      </span>
                      {isAdmin && isReorderMode && (
                        <div
                          className="inline-flex items-center gap-0.5 mr-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveRouteByIndices(idx, idx - 1)}
                            aria-label="Move route up"
                            title="Move Up"
                            className="p-1 rounded bg-[#171C28] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === filteredRoutes.length - 1}
                            onClick={() => moveRouteByIndices(idx, idx + 1)}
                            aria-label="Move route down"
                            title="Move Down"
                            className="p-1 rounded bg-[#171C28] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold border ${remarkStyle.bg} ${remarkStyle.text} ${remarkStyle.border}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${remarkStyle.dot}`}></span>
                        <span>{displayRemark}</span>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${catCfg.bg} ${catCfg.text} ${catCfg.border}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${catCfg.dot}`}></span>
                        <span>{cat}</span>
                      </span>
                    </div>
                    <span className="text-xs font-mono font-semibold text-sky-300 tabular-nums">
                      {route.scheduleDate}
                    </span>
                  </div>

                  {/* Delayed Reason if Delayed */}
                  {displayRemark === 'Delayed' && route.delayedReason && (
                    <div className="flex items-start gap-1.5 text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0 mt-0.5" />
                      <span>{route.delayedReason}</span>
                    </div>
                  )}

                  {/* Company Name, Address & Item Description */}
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      {route.items && route.items.length > 1 ? (
                        <div className="space-y-1 flex-1 min-w-0">
                          {route.items.map((it, sIdx) => (
                            <div key={sIdx} className="flex items-start gap-1.5">
                              <span className="text-[10px] font-bold text-sky-300 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/25 shrink-0 tabular-nums">
                                {sIdx + 1}.
                              </span>
                              <h3 className="font-bold text-white text-sm leading-snug">
                                {it.companyName || route.companyName}
                              </h3>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <h3 className="font-bold text-white text-sm leading-snug">{route.companyName}</h3>
                      )}
                      {route.deliveryVehicle && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 bg-sky-500/10 border border-sky-500/25 px-2 py-0.5 rounded shrink-0">
                          <Truck className="h-3 w-3" />
                          <span>{route.deliveryVehicle}</span>
                        </span>
                      )}
                    </div>
                    {routeContact.address && (
                      <p className="text-[11px] text-slate-400">{routeContact.address}</p>
                    )}
                    {(!isAdmin ||
                      routeContact.contactPerson1 ||
                      routeContact.contactNumber1 ||
                      routeContact.contactPerson2 ||
                      routeContact.contactNumber2) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        <div className="px-2.5 py-1.5 rounded-lg bg-[#10141D] border border-white/[0.08] space-y-0.5">
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-200 font-medium">
                            <User className="h-3 w-3 text-slate-400 shrink-0" />
                            <span className="text-slate-400 font-normal">Contact Person:</span>
                            <span className="font-semibold text-white truncate">
                              {routeContact.contactPerson1 || '—'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-mono">
                            <Phone className="h-3 w-3 text-emerald-400 shrink-0" />
                            <span className="font-sans text-slate-400 font-normal">Contact #:</span>
                            {routeContact.contactNumber1 ? (
                              <a
                                href={`tel:${routeContact.contactNumber1.replace(/[^+\d]/g, '')}`}
                                onClick={(e) => e.stopPropagation()}
                                className="font-semibold text-emerald-300 hover:text-emerald-200 underline decoration-emerald-500/40"
                              >
                                {routeContact.contactNumber1}
                              </a>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                        </div>
                        {(routeContact.contactPerson2 || routeContact.contactNumber2) && (
                          <div className="px-2.5 py-1.5 rounded-lg bg-[#10141D] border border-white/[0.08] space-y-0.5">
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-200 font-medium">
                              <User className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="text-slate-400 font-normal">Contact Person 2:</span>
                              <span className="font-semibold text-white truncate">
                                {routeContact.contactPerson2 || '—'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-sky-300 font-mono">
                              <Phone className="h-3 w-3 text-sky-400 shrink-0" />
                              <span className="font-sans text-slate-400 font-normal">Contact #:</span>
                              {routeContact.contactNumber2 ? (
                                <a
                                  href={`tel:${routeContact.contactNumber2.replace(/[^+\d]/g, '')}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-semibold text-sky-300 hover:text-sky-200 underline decoration-sky-500/40"
                                >
                                  {routeContact.contactNumber2}
                                </a>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {route.items && route.items.length > 1 ? (
                      <div className="space-y-1 pt-0.5">
                        {route.items.map((it, sIdx) => (
                          <div key={sIdx} className="text-xs text-slate-300 leading-snug flex items-start gap-1.5">
                            <span className="text-[10px] font-bold text-sky-300 shrink-0 tabular-nums">
                              {sIdx + 1}.
                            </span>
                            <span>
                              {it.purposeDescriptions && it.purposeDescriptions.length > 1
                                ? it.purposeDescriptions.join(' / ')
                                : it.purposeItemDescription}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-300 leading-snug pt-0.5">
                        {route.purposeItemDescription}
                      </p>
                    )}
                  </div>

                  {/* Documents & PO/SO (Numbered per set) */}
                  {route.items && route.items.length > 1 ? (
                    <div className="space-y-1.5">
                      {route.items.map((it, sIdx) => {
                        const setDocs =
                          it.documents && it.documents.length > 0
                            ? it.documents
                            : [{ docType: it.docType, docNumber: it.docNumber || '' }];
                        return (
                          <div key={sIdx} className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] font-bold text-sky-300 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/25 tabular-nums">
                              {sIdx + 1}.
                            </span>
                            {setDocs.map((d, dIdx) => (
                              <span
                                key={dIdx}
                                className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#10141D] px-2 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                              >
                                <span
                                  className={`text-[9px] font-bold px-1 rounded ${
                                    d.docType === 'NO DOCS'
                                      ? 'bg-slate-500/20 text-slate-300'
                                      : 'bg-sky-500/20 text-sky-300'
                                  }`}
                                >
                                  {d.docType}
                                </span>
                                {d.docType === 'NO DOCS' ? (
                                  d.docNumber && d.docNumber !== 'N/A' ? (
                                    <span>· {d.docNumber}</span>
                                  ) : null
                                ) : (
                                  <span>#{d.docNumber || '—'}</span>
                                )}
                              </span>
                            ))}
                            {(it.orders && it.orders.length > 0
                              ? it.orders
                              : [{ orderType: it.orderType, orderNumber: it.orderNumber }]
                            ).map((ord, oIdx) => (
                              <span
                                key={`ord-${oIdx}`}
                                className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#10141D] px-2 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                              >
                                <span
                                  className={`text-[9px] font-bold px-1 rounded ${
                                    ord.orderType === 'PO'
                                      ? 'bg-indigo-500/20 text-indigo-300'
                                      : 'bg-teal-500/20 text-teal-300'
                                  }`}
                                >
                                  {ord.orderType}
                                </span>
                                <span>#{ord.orderNumber}</span>
                              </span>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {docsList.map((d, dIdx) => (
                        <span
                          key={dIdx}
                          className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#10141D] px-2 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                        >
                          {docsList.length > 1 && (
                            <span className="text-[9px] font-bold text-slate-400 tabular-nums">
                              {dIdx + 1}.
                            </span>
                          )}
                          <span
                            className={`text-[9px] font-bold px-1 rounded ${
                              d.docType === 'NO DOCS'
                                ? 'bg-slate-500/20 text-slate-300'
                                : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {d.docType}
                          </span>
                          {d.docType === 'NO DOCS' ? (
                            d.docNumber && d.docNumber !== 'N/A' ? (
                              <span>· {d.docNumber}</span>
                            ) : null
                          ) : (
                            <span>#{d.docNumber || '—'}</span>
                          )}
                        </span>
                      ))}
                      {(route.items?.[0]?.orders && route.items[0].orders.length > 0
                        ? route.items[0].orders
                        : [{ orderType: route.orderType, orderNumber: route.orderNumber }]
                      ).map((ord, oIdx, ordArr) => (
                        <span
                          key={`s-ord-${oIdx}`}
                          className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#10141D] px-2 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                        >
                          {ordArr.length > 1 && (
                            <span className="text-[9px] font-bold text-slate-400 tabular-nums">
                              {oIdx + 1}.
                            </span>
                          )}
                          <span
                            className={`text-[9px] font-bold px-1 rounded ${
                              ord.orderType === 'PO'
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : 'bg-teal-500/20 text-teal-300'
                            }`}
                          >
                            {ord.orderType}
                          </span>
                          <span>#{ord.orderNumber}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Crew & Time Logs Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-[11px]">
                    {effectivePerspective !== 'Driver' && effectivePerspective !== 'Del. Staff' && (
                      <div className="bg-[#10141D] rounded-lg p-2 border border-white/[0.06] sm:col-span-2 grid grid-cols-2 gap-2">
                        <div>
                          <span className="text-[10px] text-slate-400 block">Driver</span>
                          <span className="font-semibold text-slate-200 truncate block">
                            {route.assignedDriverName || 'N/A'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Del. Staff</span>
                          <span className="font-semibold text-slate-200 truncate block">
                            {route.assignedStaffName || 'N/A'}
                          </span>
                        </div>
                      </div>
                    )}

                    {effectivePerspective !== 'Del. Staff' && (
                      <div className="bg-sky-500/[0.05] rounded-lg p-2 border border-sky-500/20 font-mono tabular-nums">
                        <div className="text-[10px] font-sans font-semibold text-sky-300 mb-0.5">
                          Driver Time &amp; Readings
                        </div>
                        <div className="text-slate-200 flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>In: {route.driverTimeIn || '—'}</span>
                          <span>Out: {route.driverTimeOut || '—'}</span>
                        </div>
                        {(getRouteKmReading(route) || isElectricVehicle(route.deliveryVehicle)) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1 pt-1 border-t border-sky-500/15">
                            {getRouteKmReading(route) && (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-[#0C0F16] border border-white/[0.08] text-sky-300 font-semibold">
                                <Gauge className="h-2.5 w-2.5" />
                                KM: {getRouteKmReading(route)}
                              </span>
                            )}
                            {isElectricVehicle(route.deliveryVehicle) && (
                              <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-semibold">
                                <BatteryCharging className="h-2.5 w-2.5" />
                                Batt: {getRouteBatteryPercent(route) || '—'}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {effectivePerspective !== 'Driver' && (
                      <div className="bg-violet-500/[0.05] rounded-lg p-2 border border-violet-500/20 font-mono tabular-nums">
                        <div className="text-[10px] font-sans font-semibold text-violet-300 mb-0.5">
                          Del. Staff Time
                        </div>
                        <div className="text-slate-200 flex flex-wrap gap-x-3 gap-y-0.5">
                          <span>In: {route.staffTimeIn || '—'}</span>
                          <span>Out: {route.staffTimeOut || '—'}</span>
                        </div>
                      </div>
                    )}

                    <div className="bg-[#10141D] rounded-lg p-2 border border-white/[0.06] sm:col-span-2">
                      <span className="text-[10px] text-slate-400 block">Receiver / Released by</span>
                      <span className="font-semibold text-slate-200 block">
                        {route.receivedReleasedBy || (
                          <span className="text-slate-500 italic font-normal">Pending</span>
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Document & Collection Endorsements */}
                  {isAdmin && (effectivePerspective === 'Admin' || effectivePerspective === 'All') && (
                    <div
                      className="flex flex-wrap gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => setEndorsementRoute(route)}
                        className={`flex-1 min-w-[140px] text-left px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                          isRouteEndorsed(route)
                            ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                            : 'bg-[#10141D] border-amber-500/25 text-amber-300'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                        <span className="truncate">
                          {isRouteEndorsed(route)
                            ? `Docs: ${route.endorsedDocsTo || route.endorsedDocsDepartment || 'Endorsed'}`
                            : 'Endorse Docs'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCollectionEndorsementRoute(route)}
                        className={`flex-1 min-w-[140px] text-left px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer ${
                          isCollectionEndorsed(route)
                            ? 'bg-teal-500/10 border-teal-500/30 text-teal-200'
                            : 'bg-[#10141D] border-teal-500/25 text-teal-300'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                        <span className="truncate">
                          {isCollectionEndorsed(route)
                            ? `Coll: ${route.endorsedCollectionTo || route.endorsedCollectionDepartment || 'Endorsed'}`
                            : 'Endorse Collection'}
                        </span>
                      </button>
                    </div>
                  )}

                  {/* Footer Actions & Media */}
                  <div
                    className="pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center gap-1.5">
                      {photoCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setMediaViewerData({
                              title: `Delivery Proof Photos • ${route.companyName}`,
                              items: route.deliveryPictures,
                              currentIndex: 0,
                              docLabelPrefix: 'Delivery Proof Photo',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-500/10 text-sky-300 border border-sky-500/25 text-[11px] font-semibold tabular-nums"
                        >
                          <ImageIcon className="h-3 w-3" />
                          <span>{photoCount}</span>
                        </button>
                      )}
                      {docCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setMediaViewerData({
                              title: `Official Uploaded Documents • ${route.companyName}`,
                              items: route.uploadedDocuments || [],
                              currentIndex: 0,
                              docLabelPrefix: 'Document Scan',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-indigo-500/10 text-indigo-300 border border-indigo-500/25 text-[11px] font-semibold tabular-nums"
                        >
                          <FileText className="h-3 w-3" />
                          <span>{docCount}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleQuickCaptureOnRoute(route)}
                        disabled={photoCount >= MAX_DELIVERY_PICTURES || quickCapturingRouteId === route.id}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-[11px] font-semibold cursor-pointer"
                        title="Capture delivery photo"
                      >
                        <Camera className="h-3 w-3" />
                        <span>{quickCapturingRouteId === route.id ? 'Saving...' : 'Photo'}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingRoute(route)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#171C28] hover:bg-[#1E2535] text-slate-200 border border-white/[0.08] text-[11px] font-semibold cursor-pointer"
                      >
                        <Eye className="h-3 w-3" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(route)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30 text-[11px] font-semibold cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>Edit</span>
                      </button>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleOpenCopy(route)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold cursor-pointer"
                          title="Copy route to create & finalize a new route"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => handleAttemptDelete(route.id)}
                          className="p-1.5 rounded-md border transition-colors cursor-pointer text-rose-400 border-rose-500/25 hover:bg-rose-600 hover:text-white"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div
          className={
            viewLayout === 'cards'
              ? 'hidden'
              : viewLayout === 'table'
              ? 'overflow-x-auto'
              : 'hidden lg:block overflow-x-auto'
          }
        >
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#0C0F16] text-slate-400 font-semibold uppercase tracking-wider text-[11px] border-b border-white/[0.07]">
                <th className="py-3 px-2.5 text-center w-16">#</th>
                {/* STATUS IS FIRST COLUMN BEFORE DATE */}
                <th className="py-3 px-3.5 min-w-[140px] bg-[#10141D]/80 text-emerald-400">
                  Status
                </th>
                <th className="py-3 px-3 min-w-[100px] text-sky-400">
                  Schedule Date
                </th>
                <th className="py-3 px-3 min-w-[165px] text-indigo-300">
                  Category
                </th>
                <th className="py-3 px-3 min-w-[135px] text-sky-300">
                  Del. Vehicle
                </th>

                {/* If perspective is NOT restricted to Driver or Del. Staff, show Assigned Crew */}
                {effectivePerspective !== 'Driver' && effectivePerspective !== 'Del. Staff' && (
                  <>
                    <th className="py-3 px-3 min-w-[130px]">Assigned Driver</th>
                    <th className="py-3 px-3 min-w-[130px]">Assigned Staff</th>
                  </>
                )}

                <th className="py-3 px-4 min-w-[160px]">Company Name</th>
                <th className="py-3 px-3.5 min-w-[175px] text-emerald-300">Contact Person &amp; Number</th>
                <th className="py-3 px-4 min-w-[180px]">Item Description</th>
                <th className="py-3 px-3 min-w-[110px] bg-[#10141D]/80 text-sky-400">
                  Type of Document
                </th>
                <th className="py-3 px-3 min-w-[110px]">P.O. / S.O. #</th>
                <th className="py-3 px-3 min-w-[140px]">Receiver / Released by</th>

                {/* Driver Time In/Out: shown for Driver, Admin, or All */}
                {effectivePerspective !== 'Del. Staff' && (
                  <th className="py-3 px-2.5 text-center min-w-[125px] bg-sky-500/[0.05] text-sky-300 border-x border-white/[0.06]">
                    Driver Time In / Out
                  </th>
                )}

                {/* Del Staff Time In/Out: shown for Del. Staff, Admin, or All */}
                {effectivePerspective !== 'Driver' && (
                  <th className="py-3 px-2.5 text-center min-w-[125px] bg-violet-500/[0.05] text-violet-300 border-r border-white/[0.06]">
                    Del. Staff Time In / Out
                  </th>
                )}

                {/* KM Reading & conditional EV Battery %: shown for Driver, Admin, or All */}
                {effectivePerspective !== 'Del. Staff' && (
                  <>
                    <th className="py-3 px-3 text-center min-w-[110px] bg-[#10141D]/80 text-sky-300">
                      KM Reading
                    </th>
                    {hasElectricVehicleInView && (
                      <th className="py-3 px-3 text-center min-w-[100px] bg-emerald-500/[0.05] text-emerald-300 border-r border-white/[0.06]">
                        Battery % (EV)
                      </th>
                    )}
                  </>
                )}

                {/* Delivery Pictures & Uploaded Docs */}
                <th className="py-3 px-3 text-center min-w-[130px]">
                  Photos &amp; Documents
                </th>

                {/* Endorsed Docs & Collection */}
                {isAdmin && (effectivePerspective === 'Admin' || effectivePerspective === 'All') && (
                  <>
                    <th className="py-3 px-3 min-w-[180px] bg-amber-500/[0.05] text-amber-300">
                      Document Endorsement
                    </th>
                    <th className="py-3 px-3 min-w-[170px] bg-teal-500/[0.05] text-teal-300">
                      Collection Endorsement
                    </th>
                  </>
                )}

                <th className="py-3 px-3 text-right min-w-[90px]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {filteredRoutes.length === 0 ? (
                <tr>
                  <td colSpan={19} className="py-10 px-4 text-center text-xs text-slate-400 space-y-2">
                    <div>
                      {!isAdmin
                        ? selectedRemark === 'Scheduled'
                          ? !showAllDates && !dateFrom && !dateTo
                            ? `No pending scheduled routes for today (${presentDayDate}).`
                            : 'No pending scheduled routes remaining.'
                          : `No routes in ${selectedRemark} matching your search.`
                        : !showAllDates && !dateFrom && !dateTo
                        ? `No scheduled delivery routes dated today (${presentDayDate}) match the current filters.`
                        : 'No scheduled delivery routes match the current search or status filter.'}
                    </div>
                    {!showAllDates && !dateFrom && !dateTo && roleScopedRoutes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllDates(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-sky-300 text-xs font-semibold cursor-pointer"
                      >
                        Show All Dates ({roleScopedRoutes.length})
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredRoutes.map((route, idx) => {
                const displayRemark = getEffectiveUserRouteStatus(
                  route,
                  isAdmin,
                  currentUserName,
                  matchedMemberIds,
                  currentUserPosition
                );
                const remarkStyle = REMARK_CONFIG[displayRemark] || REMARK_CONFIG['Delivered'];
                const isHighlighted = highlightedRouteId === route.id;
                const photoCount = route.deliveryPictures ? route.deliveryPictures.length : 0;
                const docCount = route.uploadedDocuments ? route.uploadedDocuments.length : 0;

                const isBeingDragged = draggedRouteId === route.id;
                const isDropTarget = dragOverRouteId === route.id && draggedRouteId !== route.id;
                const routeContact = getRouteContactInfo(route);

                return (
                  <tr
                    key={route.id}
                    data-route-drag-id={route.id}
                    draggable={isAdmin && (isReorderMode || dragArmedRouteId === route.id)}
                    onDragStart={(e) => {
                      if (!isAdmin) return;
                      setDraggedRouteId(route.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', route.id);
                    }}
                    onDragOver={(e) => {
                      if (!isAdmin || !draggedRouteId || draggedRouteId === route.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverRouteId !== route.id) {
                        setDragOverRouteId(route.id);
                      }
                    }}
                    onDrop={(e) => {
                      if (!isAdmin) return;
                      e.preventDefault();
                      const srcId = draggedRouteId || e.dataTransfer.getData('text/plain');
                      if (srcId && srcId !== route.id) {
                        moveRouteByIds(srcId, route.id);
                      }
                      setDraggedRouteId(null);
                      setDragOverRouteId(null);
                      setDragArmedRouteId(null);
                    }}
                    onDragEnd={() => {
                      setDraggedRouteId(null);
                      setDragOverRouteId(null);
                      setDragArmedRouteId(null);
                    }}
                    onClick={() => {
                      if (!isReorderMode) setViewingRoute(route);
                    }}
                    className={`transition-colors group ${
                      isAdmin && isReorderMode ? 'cursor-grab active:cursor-grabbing' : 'hover:bg-[#171C28]/70 cursor-pointer'
                    } ${
                      isBeingDragged
                        ? 'opacity-45 bg-sky-500/10'
                        : isDropTarget
                        ? 'bg-sky-500/15 ring-2 ring-inset ring-sky-400'
                        : isHighlighted
                        ? 'bg-sky-500/10 ring-1 ring-inset ring-sky-500/60'
                        : ''
                    }`}
                    title={
                      isAdmin
                        ? isReorderMode
                          ? 'Drag row or use arrows to reorder delivery route'
                          : 'Drag handle to reorder, or tap row to view full route details'
                        : 'Tap row to view full route details'
                    }
                  >
                    <td
                      className="py-3 px-2 text-center font-semibold text-slate-500 tabular-nums"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        {isAdmin && (
                          <button
                            type="button"
                            aria-label="Drag to reorder route"
                            title="Drag to rearrange route"
                            onMouseDown={() => setDragArmedRouteId(route.id)}
                            onMouseUp={() => setDragArmedRouteId(null)}
                            onTouchStart={(e) => handleDragHandleTouchStart(route.id, e)}
                            onTouchMove={handleDragHandleTouchMove}
                            onTouchEnd={handleDragHandleTouchEnd}
                            className="p-1 rounded text-slate-500 hover:text-sky-300 hover:bg-white/[0.06] cursor-grab active:cursor-grabbing touch-none"
                          >
                            <GripVertical className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <span className="min-w-[16px] text-center">{idx + 1}</span>
                        {isAdmin && isReorderMode && (
                          <div className="inline-flex flex-col gap-0.5 ml-0.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveRouteByIndices(idx, idx - 1)}
                              aria-label="Move route up"
                              title="Move Up"
                              className="p-0.5 rounded bg-[#171C28] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowUp className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === filteredRoutes.length - 1}
                              onClick={() => moveRouteByIndices(idx, idx + 1)}
                              aria-label="Move route down"
                              title="Move Down"
                              className="p-0.5 rounded bg-[#171C28] border border-white/[0.08] text-slate-300 hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <ArrowDown className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 1. STATUS / REMARKS (FIRST COLUMN BEFORE DATE) */}
                    <td className="py-3 px-3.5 bg-[#0C0F16]/40">
                      <div>
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${remarkStyle.bg} ${remarkStyle.text} ${remarkStyle.border}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${remarkStyle.dot}`}></span>
                          <span>{displayRemark}</span>
                        </span>
                        {/* DELAYED REASON IF DELAYED */}
                        {displayRemark === 'Delayed' && route.delayedReason && (
                          <div className="mt-1 flex items-start gap-1 text-[10px] text-rose-400 font-medium leading-tight max-w-[150px]">
                            <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                            <span>{route.delayedReason}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* 2. SCHEDULE DATE (AFTER STATUS) */}
                    <td className="py-3 px-3 font-mono font-semibold text-slate-200 tabular-nums">
                      {route.scheduleDate}
                    </td>

                    {/* 3. ROUTE CATEGORY */}
                    <td className="py-3 px-3">
                      {(() => {
                        const cat = inferRouteCategory(route);
                        const catCfg = ROUTE_CATEGORY_CONFIG[cat];
                        return (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap ${catCfg.bg} ${catCfg.text} ${catCfg.border}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${catCfg.dot}`}></span>
                            <span>{cat}</span>
                          </span>
                        );
                      })()}
                    </td>

                    {/* 4. DELIVERY VEHICLE */}
                    <td className="py-3 px-3">
                      {route.deliveryVehicle ? (
                        <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium text-[11px]">
                          <Truck className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                          <span>{route.deliveryVehicle}</span>
                        </span>
                      ) : (
                        <span className="text-slate-500 text-[10px]">—</span>
                      )}
                    </td>

                    {/* Driver & Staff Names if not in Driver/Staff restricted mode */}
                    {effectivePerspective !== 'Driver' && effectivePerspective !== 'Del. Staff' && (
                      <>
                        <td className="py-3 px-3">
                          <span className="font-semibold text-slate-200 leading-tight block">
                            {route.assignedDriverName || 'N/A'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-medium text-slate-300 leading-tight block">
                            {route.assignedStaffName || 'N/A'}
                          </span>
                        </td>
                      </>
                    )}

                    {/* Company Name */}
                    <td className="py-3 px-4">
                      {route.items && route.items.length > 1 ? (
                        <div className="space-y-1.5 max-w-[210px]">
                          {route.items.map((it, sIdx) => (
                            <div key={sIdx} className="flex items-start gap-1.5">
                              <span className="text-[9px] font-bold text-sky-300 bg-sky-500/10 px-1 rounded border border-sky-500/25 shrink-0 mt-0.5 tabular-nums">
                                #{sIdx + 1}
                              </span>
                              <span className="font-semibold text-white group-hover:text-sky-300 transition-colors leading-snug text-xs">
                                {it.companyName || route.companyName}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="font-semibold text-white group-hover:text-sky-300 transition-colors leading-snug">
                          {route.companyName}
                        </div>
                      )}
                      {routeContact.address && (
                        <div className="text-[10px] text-slate-400 truncate max-w-[180px] mt-1">
                          {routeContact.address}
                        </div>
                      )}
                    </td>

                    {/* Contact Person & Number */}
                    <td className="py-3 px-3.5">
                      <div className="space-y-1 max-w-[200px]">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-white">
                            <User className="h-3 w-3 text-slate-400 shrink-0" />
                            <span className="truncate">{routeContact.contactPerson1 || '—'}</span>
                          </div>
                          <div className="flex items-center gap-1 text-[11px] font-mono text-emerald-300">
                            <Phone className="h-3 w-3 text-emerald-400 shrink-0" />
                            {routeContact.contactNumber1 ? (
                              <a
                                href={`tel:${routeContact.contactNumber1.replace(/[^+\d]/g, '')}`}
                                onClick={(e) => e.stopPropagation()}
                                className="hover:text-emerald-200 underline decoration-emerald-500/40"
                              >
                                {routeContact.contactNumber1}
                              </a>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                        </div>
                        {(routeContact.contactPerson2 || routeContact.contactNumber2) && (
                          <div className="space-y-0.5 pt-1 border-t border-white/[0.06]">
                            <div className="flex items-center gap-1 text-[10px] font-medium text-slate-200">
                              <User className="h-2.5 w-2.5 text-slate-400 shrink-0" />
                              <span className="truncate">{routeContact.contactPerson2 || '—'}</span>
                            </div>
                            <div className="flex items-center gap-1 text-[10px] font-mono text-sky-300">
                              <Phone className="h-2.5 w-2.5 text-sky-400 shrink-0" />
                              {routeContact.contactNumber2 ? (
                                <a
                                  href={`tel:${routeContact.contactNumber2.replace(/[^+\d]/g, '')}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="hover:text-sky-200 underline decoration-sky-500/40"
                                >
                                  {routeContact.contactNumber2}
                                </a>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Item Description */}
                    <td className="py-3 px-4">
                      {route.items && route.items.length > 1 ? (
                        <div className="space-y-1.5 max-w-[220px]">
                          {route.items.map((it, i) => (
                            <div key={i} className="text-slate-300 text-xs flex items-start gap-1.5">
                              <span className="text-[9px] font-bold text-sky-300 bg-sky-500/10 px-1 rounded border border-sky-500/25 shrink-0 mt-0.5 tabular-nums">
                                #{i + 1}
                              </span>
                              <div className="leading-tight space-y-0.5">
                                {it.purposeDescriptions && it.purposeDescriptions.length > 1 ? (
                                  it.purposeDescriptions.map((d, dIdx) => (
                                    <div key={dIdx} className="line-clamp-2">
                                      &bull; {d}
                                    </div>
                                  ))
                                ) : (
                                  <span className="line-clamp-2">{it.purposeItemDescription}</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : route.items?.[0]?.purposeDescriptions && route.items[0].purposeDescriptions.length > 1 ? (
                        <div className="space-y-1 max-w-[210px] text-slate-300 text-xs">
                          {route.items[0].purposeDescriptions.map((d, dIdx) => (
                            <div key={dIdx} className="flex items-start gap-1 leading-tight">
                              <span className="text-[9px] font-bold text-emerald-400 shrink-0 mt-0.5 tabular-nums">
                                {dIdx + 1}.
                              </span>
                              <span className="line-clamp-2">{d}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-slate-300 font-medium leading-snug max-w-[200px]">
                          {route.purposeItemDescription}
                        </div>
                      )}
                    </td>

                    {/* Type of Document (Numbered per set) */}
                    <td className="py-3 px-3 bg-[#0C0F16]/40">
                      {(() => {
                        if (route.items && route.items.length > 1) {
                          return (
                            <div className="flex flex-col gap-1.5 max-w-[200px]">
                              {route.items.map((it, sIdx) => {
                                const setDocs =
                                  it.documents && it.documents.length > 0
                                    ? it.documents
                                    : [{ docType: it.docType, docNumber: it.docNumber || '' }];
                                return (
                                  <div key={sIdx} className="flex items-start gap-1.5">
                                    <span className="text-[9px] font-bold text-sky-300 bg-sky-500/10 px-1 rounded border border-sky-500/25 shrink-0 mt-0.5 tabular-nums">
                                      #{sIdx + 1}
                                    </span>
                                    <div className="flex flex-col gap-1 min-w-0">
                                      {setDocs.map((d, dIdx) => (
                                        <span
                                          key={dIdx}
                                          className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-1.5 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                                        >
                                          <span
                                            className={`text-[9px] font-bold px-1 rounded border ${
                                              d.docType === 'NO DOCS'
                                                ? 'bg-slate-500/20 text-slate-300 border-slate-500/30'
                                                : 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                                            }`}
                                          >
                                            {d.docType}
                                          </span>
                                          {d.docType === 'NO DOCS' ? (
                                            d.docNumber && d.docNumber !== 'N/A' ? (
                                              <span className="truncate">· {d.docNumber}</span>
                                            ) : null
                                          ) : (
                                            <span className="truncate">#{d.docNumber || '—'}</span>
                                          )}
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        }

                        const singleSetDocs: { docType: DocType; docNumber: string }[] = [];
                        if (route.items?.[0]?.documents && route.items[0].documents.length > 0) {
                          route.items[0].documents.forEach((d) => singleSetDocs.push(d));
                        } else if (route.documents && route.documents.length > 0) {
                          route.documents.forEach((d) => singleSetDocs.push(d));
                        } else {
                          singleSetDocs.push({ docType: route.docType, docNumber: route.docNumber || '' });
                        }

                        if (singleSetDocs.length > 1) {
                          return (
                            <div className="flex flex-col gap-1 max-w-[170px]">
                              {singleSetDocs.map((d, i) => (
                                <span
                                  key={i}
                                  className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-1.5 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                                >
                                  <span className="text-[9px] font-bold text-slate-400 tabular-nums">
                                    {i + 1}.
                                  </span>
                                  <span
                                    className={`text-[9px] font-bold px-1 rounded border ${
                                      d.docType === 'NO DOCS'
                                        ? 'bg-slate-500/20 text-slate-300 border-slate-500/30'
                                        : 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                                    }`}
                                  >
                                    {d.docType}
                                  </span>
                                  {d.docType === 'NO DOCS' ? (
                                    d.docNumber && d.docNumber !== 'N/A' ? (
                                      <span className="truncate">· {d.docNumber}</span>
                                    ) : null
                                  ) : (
                                    <span className="truncate">#{d.docNumber || '—'}</span>
                                  )}
                                </span>
                              ))}
                            </div>
                          );
                        }

                        const single = singleSetDocs[0] || { docType: route.docType, docNumber: route.docNumber };
                        return (
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-2 py-0.5 rounded-md border border-white/[0.08] tabular-nums">
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${
                                single.docType === 'NO DOCS'
                                  ? 'bg-slate-500/20 text-slate-300 border-slate-500/30'
                                  : 'bg-sky-500/20 text-sky-300 border-sky-500/30'
                              }`}
                            >
                              {single.docType}
                            </span>
                            {single.docType === 'NO DOCS' ? (
                              single.docNumber && single.docNumber !== 'N/A' ? (
                                <span>· {single.docNumber}</span>
                              ) : null
                            ) : (
                              <span>#{single.docNumber || '—'}</span>
                            )}
                          </span>
                        );
                      })()}
                    </td>

                    {/* PO/SO Number */}
                    <td className="py-3 px-3">
                      {route.items && route.items.length > 1 ? (
                        <div className="flex flex-col gap-1.5">
                          {route.items.map((it, i) => {
                            const setOrders =
                              it.orders && it.orders.length > 0
                                ? it.orders
                                : [{ orderType: it.orderType, orderNumber: it.orderNumber }];
                            return (
                              <div key={i} className="flex items-start gap-1.5">
                                <span className="text-[9px] font-bold text-sky-300 bg-sky-500/10 px-1 rounded border border-sky-500/25 shrink-0 mt-0.5 tabular-nums">
                                  #{i + 1}
                                </span>
                                <div className="flex flex-wrap gap-1">
                                  {setOrders.map((ord, oIdx) => (
                                    <span
                                      key={oIdx}
                                      className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-1.5 py-0.5 rounded-md border border-white/[0.08] text-[10px] tabular-nums"
                                    >
                                      <span
                                        className={`text-[9px] font-bold px-1 rounded border ${
                                          ord.orderType === 'PO'
                                            ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                                            : 'bg-teal-500/20 text-teal-300 border-teal-500/30'
                                        }`}
                                      >
                                        {ord.orderType}
                                      </span>
                                      <span>#{ord.orderNumber}</span>
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (() => {
                        const singleOrders =
                          route.items?.[0]?.orders && route.items[0].orders.length > 0
                            ? route.items[0].orders
                            : [{ orderType: route.orderType, orderNumber: route.orderNumber }];
                        return singleOrders.length > 1 ? (
                          <div className="flex flex-col gap-1">
                            {singleOrders.map((ord, oIdx) => (
                              <span
                                key={oIdx}
                                className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-2 py-0.5 rounded-md border border-white/[0.08] text-[10px] w-fit tabular-nums"
                              >
                                <span className="text-[9px] font-bold text-slate-400 tabular-nums">
                                  {oIdx + 1}.
                                </span>
                                <span
                                  className={`text-[9px] font-bold px-1 rounded border ${
                                    ord.orderType === 'PO'
                                      ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                                      : 'bg-teal-500/20 text-teal-300 border-teal-500/30'
                                  }`}
                                >
                                  {ord.orderType}
                                </span>
                                <span>#{ord.orderNumber}</span>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-2 py-0.5 rounded-md border border-white/[0.08] tabular-nums">
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.2 rounded border ${
                                singleOrders[0].orderType === 'PO'
                                  ? 'bg-indigo-500/20 text-indigo-300 border-indigo-500/30'
                                  : 'bg-teal-500/20 text-teal-300 border-teal-500/30'
                              }`}
                            >
                              {singleOrders[0].orderType}
                            </span>
                            <span>#{singleOrders[0].orderNumber}</span>
                          </span>
                        );
                      })()}
                    </td>

                    {/* Receiver / Released By */}
                    <td className="py-3 px-3">
                      {route.receivedReleasedBy ? (
                        <span className="font-semibold text-slate-200 text-xs leading-snug block max-w-[160px]">
                          {route.receivedReleasedBy}
                        </span>
                      ) : (
                        <span className="text-slate-500 text-[10px] italic">Pending</span>
                      )}
                    </td>

                    {/* Driver Time */}
                    {effectivePerspective !== 'Del. Staff' && (
                      <td className="py-3 px-2.5 text-center font-mono text-[11px] bg-sky-500/[0.03] border-x border-white/[0.06] tabular-nums">
                        <div className="flex flex-col gap-0.5">
                          <div className="text-slate-300">
                            <span className="text-[9px] text-sky-400 font-bold uppercase mr-1">In:</span>
                            {route.driverTimeIn || '—'}
                          </div>
                          <div className="text-slate-300">
                            <span className="text-[9px] text-sky-400 font-bold uppercase mr-1">Out:</span>
                            {route.driverTimeOut || '—'}
                          </div>
                        </div>
                      </td>
                    )}

                    {/* Staff Time */}
                    {effectivePerspective !== 'Driver' && (
                      <td className="py-3 px-2.5 text-center font-mono text-[11px] bg-violet-500/[0.03] border-r border-white/[0.06] tabular-nums">
                        <div className="flex flex-col gap-0.5">
                          <div className="text-slate-300">
                            <span className="text-[9px] text-violet-400 font-bold uppercase mr-1">In:</span>
                            {route.staffTimeIn || '—'}
                          </div>
                          <div className="text-slate-300">
                            <span className="text-[9px] text-violet-400 font-bold uppercase mr-1">Out:</span>
                            {route.staffTimeOut || '—'}
                          </div>
                        </div>
                      </td>
                    )}

                    {/* KM Reading & conditional EV Battery % */}
                    {effectivePerspective !== 'Del. Staff' && (
                      <>
                        <td className="py-3 px-3 text-center bg-[#0C0F16]/40">
                          {getRouteKmReading(route) ? (
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0C0F16] border border-white/[0.08] text-slate-200 font-mono text-[11px] font-semibold tabular-nums">
                              <Gauge className="h-3 w-3 text-sky-400" />
                              <span>{getRouteKmReading(route)}</span>
                            </div>
                          ) : (
                            <span className="text-slate-500 text-[10px] italic">Not logged</span>
                          )}
                        </td>
                        {hasElectricVehicleInView && (
                          <td className="py-3 px-3 text-center bg-emerald-500/[0.02] border-r border-white/[0.06]">
                            {isElectricVehicle(route.deliveryVehicle) ? (
                              getRouteBatteryPercent(route) ? (
                                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-mono text-[11px] font-semibold tabular-nums">
                                  <BatteryCharging className="h-3 w-3 text-emerald-400" />
                                  <span>{getRouteBatteryPercent(route)}</span>
                                </div>
                              ) : (
                                <span className="text-slate-500 text-[10px] italic">Not logged</span>
                              )
                            ) : (
                              <span className="text-slate-600 text-[11px]">—</span>
                            )}
                          </td>
                        )}
                      </>
                    )}

                    {/* Delivery Pictures & Uploaded Documents */}
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {/* Photos button */}
                        {photoCount > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setMediaViewerData({
                                title: `Delivery Proof Photos • ${route.companyName}`,
                                items: route.deliveryPictures,
                                currentIndex: 0,
                                docLabelPrefix: 'Delivery Proof Photo',
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 font-semibold border border-sky-500/25 transition-colors text-[11px] tabular-nums"
                            title="View delivery photos (Downloadable)"
                          >
                            <ImageIcon className="h-3 w-3" />
                            <span>{photoCount}</span>
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-500 italic">0 photos</span>
                        )}

                        {/* Documents button */}
                        {docCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setMediaViewerData({
                                title: `Official Uploaded Documents • ${route.companyName}`,
                                items: route.uploadedDocuments || [],
                                currentIndex: 0,
                                docLabelPrefix: 'Document Scan',
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 font-semibold border border-indigo-500/25 transition-colors text-[11px] tabular-nums"
                            title="View uploaded paperwork & gate passes (Downloadable)"
                          >
                            <FileText className="h-3 w-3" />
                            <span>{docCount}</span>
                          </button>
                        )}

                        {/* Quick camera button */}
                        <button
                          type="button"
                          onClick={() => handleQuickCaptureOnRoute(route)}
                          disabled={photoCount >= MAX_DELIVERY_PICTURES || quickCapturingRouteId === route.id}
                          className={`p-1.5 rounded-md transition-colors ${
                            photoCount >= MAX_DELIVERY_PICTURES || quickCapturingRouteId === route.id
                              ? 'text-slate-400 bg-[#171C28] cursor-not-allowed'
                              : 'text-white bg-sky-600 hover:bg-sky-500'
                          }`}
                          title="Quick tap to capture cargo/delivery picture"
                        >
                          <Camera className="h-3 w-3" />
                        </button>
                      </div>
                    </td>

                    {/* Endorsed Docs & Collection */}
                    {isAdmin && (effectivePerspective === 'Admin' || effectivePerspective === 'All') && (
                      <>
                        <td
                          className="py-3 px-3 bg-amber-500/[0.03]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isRouteEndorsed(route) ? (
                            <button
                              type="button"
                              onClick={() => setEndorsementRoute(route)}
                              className="text-left w-full p-1.5 rounded-lg hover:bg-amber-500/10 border border-transparent hover:border-amber-500/30 transition-colors cursor-pointer"
                              title="Tap to edit Admin Clearance"
                            >
                              <div className="text-[11px]">
                                <div className="font-semibold text-amber-300 truncate max-w-[160px]">
                                  {route.endorsedDocsTo || route.endorsedDocsDepartment || 'Endorsed'}
                                </div>
                                {route.endorsedDocsDepartment && (
                                  <div className="text-[10px] font-semibold text-sky-300 truncate max-w-[160px]">
                                    {route.endorsedDocsDepartment}
                                  </div>
                                )}
                                <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                                  {route.endorsedDocsDate || 'No date'}
                                </div>
                              </div>
                              <AdminClearanceSummaryBadges checklist={route.endorsedDocsChecklist} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setEndorsementRoute(route)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 hover:text-amber-200 border border-amber-500/35 font-semibold text-[11px] transition-colors cursor-pointer"
                            >
                              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                              <span>Endorse Docs</span>
                            </button>
                          )}
                        </td>

                        {/* Collection Clearance: Admin Only */}
                        <td
                          className="py-3 px-3 bg-teal-500/[0.03]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isCollectionEndorsed(route) ? (
                            <button
                              type="button"
                              onClick={() => setCollectionEndorsementRoute(route)}
                              className="text-left w-full p-1.5 rounded-lg hover:bg-teal-500/10 border border-transparent hover:border-teal-500/30 transition-colors cursor-pointer"
                              title="Tap to edit Collection Clearance"
                            >
                              <div className="text-[11px]">
                                <div className="font-semibold text-teal-300 truncate max-w-[150px]">
                                  {route.endorsedCollectionTo || route.endorsedCollectionDepartment || 'Endorsed'}
                                </div>
                                {route.endorsedCollectionDepartment && (
                                  <div className="text-[10px] font-semibold text-sky-300 truncate max-w-[150px]">
                                    {route.endorsedCollectionDepartment}
                                  </div>
                                )}
                                <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                                  {route.endorsedCollectionDate || 'No date'}
                                </div>
                              </div>
                              <CollectionClearanceSummaryBadge symbol={route.endorsedCollectionSymbol} />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setCollectionEndorsementRoute(route)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 hover:text-teal-200 border border-teal-500/35 font-semibold text-[11px] transition-colors cursor-pointer"
                            >
                              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                              <span>Endorse Collection</span>
                            </button>
                          )}
                        </td>
                      </>
                    )}

                    {/* Actions */}
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setViewingRoute(route)}
                          className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#1E2535] transition-colors"
                          title="View route dispatch record"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleOpenEdit(route)}
                          className="p-1.5 rounded-md text-sky-400 hover:text-sky-300 hover:bg-sky-500/15 transition-colors"
                          title="Edit route details"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleOpenCopy(route)}
                            className="p-1.5 rounded-md text-emerald-400 hover:text-emerald-300 hover:bg-emerald-500/15 transition-colors"
                            title="Copy route & finalize details"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}

                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleAttemptDelete(route.id)}
                            className="p-1.5 rounded-md transition-colors text-rose-400 hover:text-white hover:bg-rose-600"
                            title="Delete delivery route"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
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

      {/* SCHEDULE / EDIT MODAL - FULLY SCROLLABLE WITH STICKY HEADER & FOOTER */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#10141D] rounded-xl max-w-3xl w-full p-4 sm:p-6 shadow-2xl border border-white/[0.09] animate-in fade-in zoom-in-95 duration-150 text-slate-100 flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-sky-500/10 text-sky-400 border border-sky-500/25 flex items-center justify-center">
                  <CalendarDays className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-white tracking-tight">
                    {editingRoute
                      ? 'Edit Scheduled Delivery Route'
                      : copiedFromLabel
                      ? 'Copy & Finalize Delivery Route'
                      : 'Schedule New Delivery Route'}
                  </h2>
                  <p className="text-[11px] text-slate-400">
                    {copiedFromLabel
                      ? `Copied from ${copiedFromLabel}. Change schedule date, documents, crew, or other details and save as a new route.`
                      : isAdmin
                      ? 'Input or update route details, status, assigned personnel, time logs, endorsements, and up to 100 photos & 100 docs.'
                      : currentUserPosition === 'Driver'
                      ? 'Driver Edit Mode: Update Received/Released By, Driver Time In & Out, KM Reading / Battery %, and Delivery Pictures.'
                      : currentUserPosition === 'Del. Staff'
                      ? 'Delivery Staff Edit Mode: Update Received/Released By, Del. Staff Time In & Out, and Delivery Pictures.'
                      : 'Update Received/Released By, assigned Time In & Out, KM Reading / Battery %, and Delivery Pictures.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeFormModal}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.05] transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {copiedFromLabel && !editingRoute && (
              <div className="mt-3 px-3 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-200 text-xs flex items-center gap-2 shrink-0">
                <Copy className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  Creating a new copy from <strong>{copiedFromLabel}</strong> — review, modify, and click{' '}
                  <strong>Save Copied Route</strong> to finalize.
                </span>
              </div>
            )}

            <form onSubmit={handleSubmitForm} noValidate className="flex flex-col flex-1 min-h-0 mt-3">
              <div className="space-y-4 text-xs overflow-y-auto flex-1 pr-1.5 sm:pr-2.5 py-1">
                {!isAdmin && editingRoute && (() => {
                  const editingContact = getRouteContactInfo(editingRoute);
                  return (
                    <div className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                            Assigned Delivery Route (Read-Only Details)
                          </span>
                          <div className="text-sm font-bold text-white mt-0.5">
                            {editingRoute.companyName}
                          </div>
                        </div>
                        <span className="text-xs font-mono font-semibold text-sky-300 tabular-nums">
                          {editingRoute.scheduleDate}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                        <span className="px-2 py-0.5 rounded bg-[#10141D] border border-white/[0.08]">
                          {inferRouteCategory(editingRoute)}
                        </span>
                        {editingRoute.deliveryVehicle && (
                          <span className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/25 text-sky-300 font-medium">
                            {editingRoute.deliveryVehicle}
                          </span>
                        )}
                        {editingRoute.docNumber && (
                          <span className="px-2 py-0.5 rounded bg-[#10141D] border border-white/[0.08] font-mono">
                            {editingRoute.docType} #{editingRoute.docNumber}
                          </span>
                        )}
                        {editingRoute.orderNumber && (
                          <span className="px-2 py-0.5 rounded bg-[#10141D] border border-white/[0.08] font-mono">
                            {editingRoute.orderType} #{editingRoute.orderNumber}
                          </span>
                        )}
                      </div>
                      {editingContact.address && (
                        <div className="text-[11px] text-slate-400">
                          <strong className="text-slate-300">Address:</strong> {editingContact.address}
                        </div>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1.5 border-t border-white/[0.06]">
                        <div className="bg-[#10141D] rounded-lg p-2 border border-white/[0.06]">
                          <span className="text-[10px] text-emerald-400 font-semibold block mb-0.5">
                            Contact Person &amp; Number {editingContact.contactPerson2 || editingContact.contactNumber2 ? '#1' : ''}
                          </span>
                          <div className="flex items-center gap-1.5 text-white font-semibold text-xs">
                            <User className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>{editingContact.contactPerson1 || '—'}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-emerald-300 font-mono text-xs mt-0.5">
                            <Phone className="h-3 w-3 text-emerald-400 shrink-0" />
                            {editingContact.contactNumber1 ? (
                              <a
                                href={`tel:${editingContact.contactNumber1.replace(/[^+\d]/g, '')}`}
                                className="hover:text-emerald-200 underline decoration-emerald-500/40"
                              >
                                {editingContact.contactNumber1}
                              </a>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </div>
                        </div>
                        {(editingContact.contactPerson2 || editingContact.contactNumber2) && (
                          <div className="bg-[#10141D] rounded-lg p-2 border border-white/[0.06]">
                            <span className="text-[10px] text-sky-400 font-semibold block mb-0.5">
                              Contact Person &amp; Number #2
                            </span>
                            <div className="flex items-center gap-1.5 text-white font-semibold text-xs">
                              <User className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>{editingContact.contactPerson2 || '—'}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-sky-300 font-mono text-xs mt-0.5">
                              <Phone className="h-3 w-3 text-sky-400 shrink-0" />
                              {editingContact.contactNumber2 ? (
                                <a
                                  href={`tel:${editingContact.contactNumber2.replace(/[^+\d]/g, '')}`}
                                  className="hover:text-sky-200 underline decoration-sky-500/40"
                                >
                                  {editingContact.contactNumber2}
                                </a>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {isAdmin && (
                <>
                {/* ASSIGNED CREW: ALL PROFILES + N/A */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07]">
                {/* Assigned Driver */}
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Assigned Driver <span className="text-slate-400 font-normal">(All Team Profiles)</span>
                  </label>
                  <select
                    value={formData.assignedDriverId}
                    onChange={(e) => {
                      const nextDriverId = e.target.value;
                      const prevDriverVehicle =
                        (teamMembers.find((m) => m.id === formData.assignedDriverId)?.vehicleAssigned?.trim() || '').toUpperCase();
                      const nextDriverVehicle =
                        (teamMembers.find((m) => m.id === nextDriverId)?.vehicleAssigned?.trim() || '').toUpperCase();
                      setFormData((prev) => {
                        const currentVehicle = (prev.deliveryVehicle || '').trim().toUpperCase();
                        const shouldAutoFill =
                          Boolean(nextDriverVehicle) &&
                          (!currentVehicle || currentVehicle === prevDriverVehicle);
                        return {
                          ...prev,
                          assignedDriverId: nextDriverId,
                          deliveryVehicle: shouldAutoFill ? nextDriverVehicle : prev.deliveryVehicle,
                        };
                      });
                    }}
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-medium focus:outline-none focus:border-sky-500"
                  >
                    <option value="">N/A (No Driver Assigned)</option>
                    {teamMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.position})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Assigned Delivery Staff */}
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Assigned Delivery Staff <span className="text-slate-400 font-normal">(All Team Profiles)</span>
                  </label>
                  <select
                    value={formData.assignedStaffId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData((prev) => ({ ...prev, assignedStaffId: val }));
                    }}
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-medium focus:outline-none focus:border-sky-500"
                  >
                    <option value="">N/A (No Staff Assigned)</option>
                    {teamMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.position})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Route Category, Del. Vehicle, Schedule Date & Delivery Address */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07]">
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Route Category <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => {
                      const nextCat = e.target.value as RouteCategory;
                      setFormData((prev) => {
                        if (statusManuallySetRef.current) {
                          return { ...prev, category: nextCat };
                        }
                        const autoResult = computeAutoStatus(
                          prev.remarks,
                          nextCat,
                          prev.driverTimeIn,
                          prev.driverTimeOut,
                          prev.staffTimeIn,
                          prev.staffTimeOut,
                          autoStatusActiveRef.current
                        );
                        autoStatusActiveRef.current = autoResult.isAuto;
                        return { ...prev, category: nextCat, remarks: autoResult.remarks };
                      });
                    }}
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-indigo-300 font-semibold focus:outline-none focus:border-sky-500"
                  >
                    {ROUTE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Del. Vehicle
                  </label>
                  <input
                    type="text"
                    list="del-vehicle-options"
                    value={formData.deliveryVehicle}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setFormData((prev) => ({ ...prev, deliveryVehicle: val }));
                    }}
                    placeholder="E.G. TRAVIZ NII-9928 / DFSK EC75/NJW-4754"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                  {isElectricVehicle(formData.deliveryVehicle) && (
                    <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300">
                      <BatteryCharging className="h-3 w-3 text-emerald-400" />
                      <span>Electric Vehicle — Battery % field enabled</span>
                    </div>
                  )}
                  <datalist id="del-vehicle-options">
                    {vehicleSuggestions.map((vehicle) => (
                      <option key={vehicle} value={vehicle} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Schedule Date <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="date"
                    value={formData.scheduleDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFormData((prev) => ({ ...prev, scheduleDate: val }));
                    }}
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white tabular-nums focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div className="sm:col-span-3 relative">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block font-semibold text-slate-300">
                      Delivery Address / Drop-off Hub
                    </label>
                    {companySuggestionsPool.some((c) => c.address) && (
                      <span className="text-[10px] text-sky-400 flex items-center gap-1">
                        <Building2 className="h-3 w-3" />
                        <span>Suggestions from Company DB</span>
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={formData.address}
                    onFocus={() => setShowAddressSuggestions(true)}
                    onBlur={() => setTimeout(() => setShowAddressSuggestions(false), 150)}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setFormData((prev) => ({ ...prev, address: val }));
                      setShowAddressSuggestions(true);
                    }}
                    placeholder="E.G. LIGHT INDUSTRY &amp; SCIENCE PARK II, CALAMBA, LAGUNA"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                  {showAddressSuggestions && addressSuggestionMatches.length > 0 && (
                    <div className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-[#171C28] border border-sky-500/35 rounded-xl shadow-2xl divide-y divide-white/[0.06]">
                      <div className="px-3 py-1.5 bg-[#0C0F16] text-[10px] font-semibold uppercase tracking-wider text-sky-300 flex items-center justify-between">
                        <span>Company Database Address Suggestions</span>
                        <span className="text-slate-400">Tap to auto-fill</span>
                      </div>
                      {addressSuggestionMatches.map((rec) => (
                        <button
                          key={`addr-sugg-${rec.id}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleSelectAddressSuggestion(rec);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-sky-500/15 transition-colors flex flex-col gap-0.5 cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white flex items-center gap-1.5 truncate">
                              <MapPin className="h-3 w-3 text-sky-400 shrink-0" />
                              <span className="truncate">{rec.address}</span>
                            </span>
                            <span className="text-[10px] font-semibold text-sky-300 bg-sky-500/10 border border-sky-500/25 px-1.5 py-0.5 rounded shrink-0 truncate max-w-[170px]">
                              {rec.companyName}
                            </span>
                          </div>
                          {(rec.contactPerson1 || rec.contactNumber1 || rec.contactPerson2 || rec.contactNumber2) && (
                            <span className="text-[10px] text-slate-400 truncate pl-4">
                              {[
                                [rec.contactPerson1, rec.contactNumber1].filter(Boolean).join(' • '),
                                [rec.contactPerson2, rec.contactNumber2].filter(Boolean).join(' • '),
                              ]
                                .filter(Boolean)
                                .join('  |  ')}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2 Contact Persons & 2 Contact Numbers */}
                <div className="sm:col-span-3 pt-2 border-t border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Contact Person 1
                    </label>
                    <input
                      type="text"
                      value={formData.contactPerson1}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFormData((prev) => ({ ...prev, contactPerson1: val }));
                      }}
                      placeholder="E.G. JUAN DELA CRUZ"
                      className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Contact Number 1
                    </label>
                    <input
                      type="text"
                      value={formData.contactNumber1}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFormData((prev) => ({ ...prev, contactNumber1: val }));
                      }}
                      placeholder="E.G. 0917-123-4567"
                      className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Contact Person 2
                    </label>
                    <input
                      type="text"
                      value={formData.contactPerson2}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFormData((prev) => ({ ...prev, contactPerson2: val }));
                      }}
                      placeholder="E.G. MARIA SANTOS (OPTIONAL)"
                      className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">
                      Contact Number 2
                    </label>
                    <input
                      type="text"
                      value={formData.contactNumber2}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFormData((prev) => ({ ...prev, contactNumber2: val }));
                      }}
                      placeholder="E.G. 0918-765-4321 (OPTIONAL)"
                      className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* PURPOSE / ITEM DESCRIPTION & ORDER DETAILS: MULTIPLE SETS SUPPORT */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between pb-1">
                  <div className="flex items-center gap-2">
                    <Package className="h-4 w-4 text-sky-400" />
                    <div>
                      <span className="font-semibold text-white text-xs block tabular-nums">
                        Item Description, Company, Document &amp; PO Sets ({formData.items.length} {formData.items.length === 1 ? 'Set' : 'Sets'})
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Add another set of item description, company name, type of document, and PO
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddItemSet}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold text-xs transition-colors shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>+ Add Another Set</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {formData.items.map((item, idx) => {
                    const companySuggestions = getCompanySuggestionsForQuery(item.companyName);
                    return (
                    <div
                      key={item.id || idx}
                      className="p-3.5 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-3 relative group hover:border-white/[0.12] transition-colors"
                    >
                      <div className="flex items-center justify-between border-b border-white/[0.06] pb-2">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center justify-center text-[10px] font-bold tabular-nums">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-sky-400 text-xs uppercase tracking-wider tabular-nums">
                            Item &amp; Order Set #{idx + 1}
                          </span>
                        </div>
                        {formData.items.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItemSet(idx)}
                            className="text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1 px-2 py-0.5 rounded hover:bg-rose-500/10 transition-colors"
                            title="Remove this set"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remove Set</span>
                          </button>
                        )}
                      </div>

                      {/* Company Name with Database Suggestions */}
                      <div className="relative">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label className="block font-semibold text-slate-300">
                            Company Name / Client Destination <span className="text-rose-500">*</span>
                          </label>
                          {companySuggestionsPool.length > 0 && (
                            <span className="text-[10px] text-sky-400 flex items-center gap-1">
                              <Building2 className="h-3 w-3" />
                              <span>Suggestions from Company DB</span>
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          value={item.companyName}
                          onFocus={() => setActiveCompanySuggestIdx(idx)}
                          onBlur={() =>
                            setTimeout(() => {
                              setActiveCompanySuggestIdx((curr) => (curr === idx ? null : curr));
                            }, 150)
                          }
                          onChange={(e) => {
                            handleUpdateItemSet(idx, 'companyName', e.target.value.toUpperCase());
                            setActiveCompanySuggestIdx(idx);
                          }}
                          placeholder="E.G. APEX PRECISION ENGINEERING CORP."
                          className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                        />
                        {activeCompanySuggestIdx === idx && companySuggestions.length > 0 && (
                          <div className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-[#171C28] border border-sky-500/35 rounded-xl shadow-2xl divide-y divide-white/[0.06]">
                            <div className="px-3 py-1.5 bg-[#0C0F16] text-[10px] font-semibold uppercase tracking-wider text-sky-300 flex items-center justify-between">
                              <span>Company Database Suggestions</span>
                              <span className="text-slate-400">Tap to auto-fill address &amp; contacts</span>
                            </div>
                            {companySuggestions.map((rec) => (
                              <button
                                key={`comp-sugg-${idx}-${rec.id}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectCompanySuggestion(idx, rec);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-sky-500/15 transition-colors flex flex-col gap-0.5 cursor-pointer"
                              >
                                <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                                  <Building2 className="h-3 w-3 text-sky-400 shrink-0" />
                                  <span className="truncate">{rec.companyName}</span>
                                </span>
                                {rec.address && (
                                  <span className="text-[10px] text-slate-300 truncate pl-4">
                                    {rec.address}
                                  </span>
                                )}
                                {(rec.contactPerson1 || rec.contactNumber1 || rec.contactPerson2 || rec.contactNumber2) && (
                                  <span className="text-[10px] text-emerald-300/90 truncate pl-4">
                                    {[
                                      [rec.contactPerson1, rec.contactNumber1].filter(Boolean).join(' • '),
                                      [rec.contactPerson2, rec.contactNumber2].filter(Boolean).join(' • '),
                                    ]
                                      .filter(Boolean)
                                      .join('  |  ')}
                                  </span>
                                )}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Purpose / Item Description (Supports multiple lines with same Company & PO #) */}
                      <div className="space-y-2 p-3 bg-[#10141D] rounded-xl border border-white/[0.07]">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Package className="h-4 w-4 text-emerald-400" />
                            <label className="font-semibold text-slate-200 text-xs sm:text-sm">
                              Purpose / Item Description <span className="text-rose-500">*</span>
                            </label>
                            <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                              ({(item.purposeDescriptions?.length || 1)}{' '}
                              {(item.purposeDescriptions?.length || 1) === 1 ? 'item' : 'items'})
                            </span>
                            {purposeSuggestionsPool.length > 0 && (
                              <span className="text-[10px] text-emerald-400 flex items-center gap-1 ml-1">
                                <Clock className="h-3 w-3" />
                                <span>Suggestions from Previous Routes</span>
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddPurposeToItem(idx)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 hover:border-emerald-400/50 rounded-lg transition-colors cursor-pointer"
                            title="Add another Purpose/Item Description sharing the same Company Name and PO #"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>+ Add Purpose / Item Description (Same Company &amp; PO #)</span>
                          </button>
                        </div>

                        <div className="space-y-2">
                          {(item.purposeDescriptions && item.purposeDescriptions.length > 0
                            ? item.purposeDescriptions
                            : [item.purposeItemDescription || '']
                          ).map((desc, pIdx, descArr) => {
                            const suggestKey = `${idx}-${pIdx}`;
                            const purposeSuggestions =
                              activePurposeSuggestKey === suggestKey
                                ? getPurposeSuggestionsForQuery(desc, item.companyName)
                                : [];
                            const compKey = normalizeCompanyKey(item.companyName);
                            return (
                              <div
                                key={`purpose-${idx}-${pIdx}`}
                                className="flex items-start gap-2 bg-[#0C0F16] p-1.5 rounded-lg border border-white/[0.06]"
                              >
                                <span className="text-[10px] font-bold text-emerald-400 font-mono w-5 text-center shrink-0 mt-2.5 tabular-nums">
                                  #{pIdx + 1}
                                </span>
                                <div className="relative flex-1">
                                  <textarea
                                    rows={2}
                                    value={desc}
                                    onFocus={() => setActivePurposeSuggestKey(suggestKey)}
                                    onBlur={() =>
                                      setTimeout(() => {
                                        setActivePurposeSuggestKey((curr) =>
                                          curr === suggestKey ? null : curr
                                        );
                                      }, 150)
                                    }
                                    onChange={(e) => {
                                      handleUpdatePurposeInItem(idx, pIdx, e.target.value.toUpperCase());
                                      setActivePurposeSuggestKey(suggestKey);
                                    }}
                                    placeholder={`ITEM #${pIdx + 1} E.G. 12 CRATES CNC SPARE PARTS & MACHINE BEARINGS`}
                                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 text-xs sm:text-sm focus:outline-none focus:border-sky-500 uppercase"
                                  />
                                  {activePurposeSuggestKey === suggestKey &&
                                    purposeSuggestions.length > 0 && (
                                      <div className="absolute z-30 left-0 right-0 mt-1 max-h-56 overflow-y-auto bg-[#171C28] border border-emerald-500/35 rounded-xl shadow-2xl divide-y divide-white/[0.06]">
                                        <div className="px-3 py-1.5 bg-[#0C0F16] text-[10px] font-semibold uppercase tracking-wider text-emerald-300 flex items-center justify-between">
                                          <span>Previous Route Suggestions</span>
                                          <span className="text-slate-400">Tap to auto-fill</span>
                                        </div>
                                        {purposeSuggestions.map((sugg, sIdx) => {
                                          const matchedComp = compKey
                                            ? sugg.companies.has(compKey)
                                            : false;
                                          return (
                                            <button
                                              key={`purpose-sugg-${suggestKey}-${sIdx}`}
                                              type="button"
                                              onMouseDown={(e) => {
                                                e.preventDefault();
                                                handleUpdatePurposeInItem(idx, pIdx, sugg.text);
                                                setActivePurposeSuggestKey(null);
                                              }}
                                              className="w-full text-left px-3 py-2 hover:bg-emerald-500/15 transition-colors flex items-start justify-between gap-2 cursor-pointer"
                                            >
                                              <span className="text-xs font-semibold text-white flex items-start gap-1.5 min-w-0">
                                                <Package className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                                <span className="break-words">{sugg.text}</span>
                                              </span>
                                              <span className="flex items-center gap-1.5 shrink-0">
                                                {matchedComp && (
                                                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                                    Same Company
                                                  </span>
                                                )}
                                                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                                  {sugg.count}×
                                                </span>
                                              </span>
                                            </button>
                                          );
                                        })}
                                      </div>
                                    )}
                                </div>
                                {descArr.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemovePurposeFromItem(idx, pIdx)}
                                    title="Remove this item description"
                                    className="p-2 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/25 rounded-lg transition-colors shrink-0 mt-1"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Type of Document + PO/SO Number */}
                      <div className="space-y-3 p-3 bg-[#10141D] rounded-xl border border-white/[0.07]">
                        {/* Type of Document Section */}
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-2">
                            <div className="flex items-center gap-1.5">
                              <FileText className="h-4 w-4 text-sky-400" />
                              <label className="font-semibold text-slate-200 text-xs sm:text-sm">
                                Type of Document &amp; Doc # <span className="text-rose-500">*</span>
                              </label>
                              <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                                ({(item.documents?.length || 1)} {(item.documents?.length || 1) === 1 ? 'doc' : 'docs'})
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddDocumentToItem(idx)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 hover:border-sky-400/50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>+ Add Another Type of Document</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            {(item.documents && item.documents.length > 0
                              ? item.documents
                              : [{ id: 'doc-1', docType: item.docType || 'DR', docNumber: item.docNumber || '' }]
                            ).map((doc, dIdx, docArr) => (
                              <div
                                key={doc.id || `doc-${dIdx}`}
                                className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-[#0C0F16] p-1.5 rounded-lg border border-white/[0.06]"
                              >
                                <span className="text-[10px] font-bold text-slate-400 font-mono w-5 text-center shrink-0 tabular-nums">
                                  #{dIdx + 1}
                                </span>
                                <select
                                  value={doc.docType}
                                  onChange={(e) =>
                                    handleUpdateDocumentInItem(idx, dIdx, 'docType', e.target.value as DocType)
                                  }
                                  className="w-full sm:w-48 px-2.5 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-semibold text-xs focus:outline-none focus:border-sky-500"
                                >
                                  <option value="DR">DR - DELIVERY RECEIPT</option>
                                  <option value="SI">SI - SALES INVOICE</option>
                                  <option value="CR">CR - COLLECTION RECEIPT</option>
                                  <option value="RR">RR - RECEIVING REPORT</option>
                                  <option value="RC">RC - RECEIVING COPY</option>
                                  <option value="LAF">LAF - LOAN AGREEMENT FORM</option>
                                  <option value="AR">AR - ACKNOWLEDGEMENT RECEIPT</option>
                                  <option value="POR">POR - PULL OUT RECEIPT</option>
                                  <option value="SAR">SAR - SUPPLIER ACKNOWLEDGEMENT RECEIPT</option>
                                  <option value="NO DOCS">NO DOCS - NO DOCUMENTS</option>
                                </select>
                                <input
                                  type="text"
                                  value={doc.docNumber}
                                  onChange={(e) => handleUpdateDocumentInItem(idx, dIdx, 'docNumber', e.target.value.toUpperCase())}
                                  placeholder={
                                    doc.docType === 'NO DOCS'
                                      ? 'NO DOC # REQUIRED (OPTIONAL NOTE)'
                                      : `DOC #${dIdx + 1} NUMBER (E.G. 4190)`
                                  }
                                  className="flex-1 px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 font-mono text-xs sm:text-sm focus:outline-none focus:border-sky-500 uppercase"
                                />
                                {docArr.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveDocumentFromItem(idx, dIdx)}
                                    title="Remove this document"
                                    className="p-2 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/25 rounded-lg transition-colors shrink-0"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* PO / SO Number (Supports multiple PO#/SO# for same company) */}
                        <div className="pt-2 border-t border-white/[0.06] space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                            <div className="flex items-center gap-1.5">
                              <label className="font-semibold text-slate-200 text-xs sm:text-sm">
                                P.O. / S.O. Number <span className="text-rose-500">*</span>
                              </label>
                              <span className="text-[10px] text-slate-400 font-mono tabular-nums">
                                ({item.orders?.length || 1} {(item.orders?.length || 1) === 1 ? 'order' : 'orders'})
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddOrderToItem(idx)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-300 bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 hover:border-indigo-400/50 rounded-lg transition-colors cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>+ Add Another PO# / SO# (Same Company)</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            {(item.orders && item.orders.length > 0
                              ? item.orders
                              : [{ id: 'ord-1', orderType: item.orderType || 'PO', orderNumber: item.orderNumber || '' }]
                            ).map((ord, oIdx, ordArr) => (
                              <div
                                key={ord.id || `ord-${oIdx}`}
                                className="flex flex-wrap sm:flex-nowrap items-center gap-2 bg-[#0C0F16] p-1.5 rounded-lg border border-white/[0.06]"
                              >
                                <span className="text-[10px] font-bold text-indigo-400 font-mono w-5 text-center shrink-0 tabular-nums">
                                  #{oIdx + 1}
                                </span>
                                <select
                                  value={ord.orderType}
                                  onChange={(e) =>
                                    handleUpdateOrderInItem(idx, oIdx, 'orderType', e.target.value as OrderType)
                                  }
                                  className="w-24 px-2.5 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-semibold text-xs focus:outline-none focus:border-sky-500"
                                >
                                  <option value="PO">PO #</option>
                                  <option value="SO">SO #</option>
                                </select>
                                <input
                                  type="text"
                                  value={ord.orderNumber}
                                  onChange={(e) =>
                                    handleUpdateOrderInItem(idx, oIdx, 'orderNumber', e.target.value.toUpperCase())
                                  }
                                  placeholder={`ORDER #${oIdx + 1} E.G. 84920`}
                                  className="flex-1 px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 font-mono text-xs sm:text-sm focus:outline-none focus:border-sky-500 uppercase"
                                />
                                {ordArr.length > 1 && (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveOrderFromItem(idx, oIdx)}
                                    title="Remove this PO/SO number"
                                    className="p-2 text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 border border-rose-500/25 rounded-lg transition-colors shrink-0"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                  })}
                </div>

                {/* Bottom Add Set Button */}
                <button
                  type="button"
                  onClick={handleAddItemSet}
                  className="w-full py-2.5 px-3 border border-dashed border-sky-500/40 hover:border-sky-400/70 bg-sky-500/[0.06] hover:bg-sky-500/10 rounded-lg text-sky-300 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <Plus className="h-4 w-4" />
                  <span>+ Add Another Set of Item Description, Company Name, Type of Document &amp; PO</span>
                </button>
              </div>

              </>
              )}

              {/* Received/Released by + Remarks / Status (Admin) */}
              <div className={`grid gap-3 ${isAdmin ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className="block font-semibold text-slate-300 mb-1">
                    Received / Released By:
                  </label>
                  <input
                    type="text"
                    value={formData.receivedReleasedBy}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setFormData((prev) => ({ ...prev, receivedReleasedBy: val }));
                    }}
                    placeholder="E.G. ENGR. MANUEL SORIANO (QA LEAD)"
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                  />
                </div>

                {isAdmin && (
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block font-semibold text-slate-300 shrink-0">
                      Status
                    </label>
                    <span className="text-[10px] text-emerald-400 font-medium truncate">
                      Auto-updates with Time In &amp; Out
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <select
                      value={formData.remarks}
                      onChange={(e) => {
                        const nextRemarks = e.target.value as DeliveryRemark;
                        statusManuallySetRef.current = true;
                        autoStatusActiveRef.current = false;
                        setStatusManuallySet(true);
                        setAutoStatusActive(false);
                        setFormData((prev) => ({ ...prev, remarks: nextRemarks }));
                        if (nextRemarks === 'Delayed') {
                          setTimeout(() => delayedReasonInputRef.current?.focus(), 20);
                        }
                      }}
                      className="min-w-0 flex-1 px-2.5 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white font-semibold text-xs truncate focus:outline-none focus:border-sky-500"
                    >
                      <option value="Scheduled">Scheduled</option>
                      <option value="Delivered">Delivered</option>
                      <option value="Done Pull-out/Pick-up">Done Pull-out/Pick-up</option>
                      <option value="Done Collection">Done Collection</option>
                      <option value="Done Countering">Done Countering</option>
                      <option value="Done Del. c/o 3rd Party">Done Del. c/o 3rd Party</option>
                      <option value="Done Pick-up c/o Sales/NTI Employee">Done Pick-up c/o Sales/NTI Employee</option>
                      <option value="Done Pick-up c/o Client">Done Pick-up c/o Client</option>
                      <option value="Delayed">Delayed</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        if (formData.remarks === 'Delayed') {
                          statusManuallySetRef.current = false;
                          setStatusManuallySet(false);
                          setFormData((prev) => {
                            const autoResult = computeAutoStatus(
                              'Scheduled',
                              prev.category,
                              prev.driverTimeIn,
                              prev.driverTimeOut,
                              prev.staffTimeIn,
                              prev.staffTimeOut,
                              true
                            );
                            autoStatusActiveRef.current = autoResult.isAuto;
                            return { ...prev, remarks: autoResult.remarks };
                          });
                        } else {
                          statusManuallySetRef.current = true;
                          autoStatusActiveRef.current = false;
                          setStatusManuallySet(true);
                          setAutoStatusActive(false);
                          setFormData((prev) => ({ ...prev, remarks: 'Delayed' }));
                          setTimeout(() => delayedReasonInputRef.current?.focus(), 20);
                        }
                      }}
                      className={`px-2 py-2 rounded-lg text-[11px] font-semibold border whitespace-nowrap shrink-0 flex items-center gap-1 transition-colors cursor-pointer ${
                        formData.remarks === 'Delayed'
                          ? 'bg-rose-600 text-white border-rose-400'
                          : 'bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border-rose-500/35'
                      }`}
                      title={
                        formData.remarks === 'Delayed'
                          ? 'Tap to revert Delayed status back to auto status'
                          : 'Tap to mark route as Delayed and fill up delay reason'
                      }
                    >
                      <AlertTriangle className="h-3 w-3 shrink-0" />
                      <span>{formData.remarks === 'Delayed' ? 'Delayed ✓' : 'Mark Delayed'}</span>
                    </button>
                  </div>
                </div>
                )}
              </div>

              {/* INPUT DATA IF DELAYED: DELAYED REASON */}
              {isAdmin && formData.remarks === 'Delayed' && (
                <div className="p-3 bg-rose-500/10 rounded-xl border border-rose-500/30 space-y-2 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <label className="block text-rose-300 font-semibold text-xs flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-rose-400" />
                      <span>Delayed Reason: (Required for Delayed Delivery)</span>
                    </label>
                    <span className="text-[10px] text-rose-300/80">Log precise delay cause</span>
                  </div>
                  <input
                    ref={delayedReasonInputRef}
                    type="text"
                    value={formData.delayedReason}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setFormData((prev) => ({ ...prev, delayedReason: val }));
                    }}
                    placeholder="E.G. SEVERE EDSA HIGHWAY TRAFFIC, LOADING BAY OCCUPIED, CUSTOMER LUNCH BREAK"
                    className="w-full px-3 py-2 bg-[#0C0F16] border border-rose-500/35 rounded-lg text-white placeholder-slate-500 font-medium focus:outline-none focus:border-rose-400 uppercase"
                  />
                  {/* Quick suggestion chips */}
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[10px]">
                    <span className="text-slate-400">Suggestions:</span>
                    {[
                      'TRAFFIC EXPRESSWAY CONGESTION',
                      'LOADING BAY QUEUE OCCUPIED',
                      'CUSTOMER WAREHOUSE CLOSED FOR LUNCH',
                      'SEVERE WEATHER / FLOODED ACCESS ROAD',
                      'VEHICLE MECHANICAL MAINTENANCE',
                    ].map((sug) => (
                      <button
                        type="button"
                        key={sug}
                        onClick={() => setFormData((prev) => ({ ...prev, delayedReason: sug }))}
                        className="px-2 py-0.5 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 rounded border border-rose-500/30 transition-colors"
                      >
                        + {sug}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* SEGREGATED TIME IN & TIME OUT */}
              {(isAdmin || canEditDriverTime || canEditStaffTime) && (
                <div
                  className={`grid gap-3 ${
                    (isAdmin || canEditDriverTime) && (isAdmin || canEditStaffTime)
                      ? 'grid-cols-1 sm:grid-cols-2'
                      : 'grid-cols-1'
                  }`}
                >
                  {/* Driver Time */}
                  {(isAdmin || canEditDriverTime) && (
                    <div className="p-3 rounded-xl border bg-sky-500/[0.06] border-sky-500/25">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="font-semibold text-sky-300 text-xs flex items-center gap-1.5">
                          <Truck className="h-3.5 w-3.5 text-sky-400" />
                          <span>Driver Time In &amp; Out</span>
                        </span>
                        {!canEditDriverTime && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                            <Lock className="h-3 w-3 text-slate-400" />
                            Assigned Driver Only
                          </span>
                        )}
                      </div>

                      {canEditDriverTime ? (
                        <>
                          <div className="space-y-2.5">
                            <TimePeriodInput
                              label="Driver Time In:"
                              value={formData.driverTimeIn}
                              onChange={(val) => updateTimeFieldsWithAutoStatus({ driverTimeIn: val })}
                              accent="sky"
                            />
                            <TimePeriodInput
                              label="Driver Time Out:"
                              value={formData.driverTimeOut}
                              onChange={(val) => updateTimeFieldsWithAutoStatus({ driverTimeOut: val })}
                              accent="sky"
                            />
                          </div>
                          <div className="flex gap-1.5 mt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateTimeFieldsWithAutoStatus({ driverTimeIn: getCurrentTimeFormatted() })
                              }
                              className="text-[10px] px-2 py-0.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/25 text-sky-200 rounded transition-colors cursor-pointer"
                            >
                              Set In (Now)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateTimeFieldsWithAutoStatus({ driverTimeOut: getCurrentTimeFormatted() })
                              }
                              className="text-[10px] px-2 py-0.5 bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/25 text-sky-200 rounded transition-colors cursor-pointer"
                            >
                              Set Out (Now)
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-1.5 font-mono text-xs tabular-nums">
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.06]">
                            <span className="font-sans text-[11px] text-slate-400">Driver Time In:</span>
                            <span className={formData.driverTimeIn ? 'text-white font-semibold' : 'text-slate-500 italic'}>
                              {formData.driverTimeIn || 'Blank'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.06]">
                            <span className="font-sans text-[11px] text-slate-400">Driver Time Out:</span>
                            <span className={formData.driverTimeOut ? 'text-white font-semibold' : 'text-slate-500 italic'}>
                              {formData.driverTimeOut || 'Blank'}
                            </span>
                          </div>
                          <p className="font-sans text-[10px] text-slate-400 pt-0.5">
                            Only the assigned driver can update these fields. Leaves blank if not updated by the driver.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Del Staff Time */}
                  {(isAdmin || canEditStaffTime) && (
                    <div className="p-3 rounded-xl border bg-violet-500/[0.06] border-violet-500/25">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="font-semibold text-violet-300 text-xs flex items-center gap-1.5">
                          <Package className="h-3.5 w-3.5 text-violet-400" />
                          <span>Del. Staff Time In &amp; Out</span>
                        </span>
                        {!canEditStaffTime && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-400">
                            <Lock className="h-3 w-3 text-slate-400" />
                            Assigned Del. Staff Only
                          </span>
                        )}
                      </div>

                      {canEditStaffTime ? (
                        <>
                          <div className="space-y-2.5">
                            <TimePeriodInput
                              label="Staff Time In:"
                              value={formData.staffTimeIn}
                              onChange={(val) => updateTimeFieldsWithAutoStatus({ staffTimeIn: val })}
                              accent="violet"
                            />
                            <TimePeriodInput
                              label="Staff Time Out:"
                              value={formData.staffTimeOut}
                              onChange={(val) => updateTimeFieldsWithAutoStatus({ staffTimeOut: val })}
                              accent="violet"
                            />
                          </div>
                          <div className="flex gap-1.5 mt-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateTimeFieldsWithAutoStatus({ staffTimeIn: getCurrentTimeFormatted() })
                              }
                              className="text-[10px] px-2 py-0.5 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/25 text-violet-200 rounded transition-colors cursor-pointer"
                            >
                              Set In (Now)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateTimeFieldsWithAutoStatus({ staffTimeOut: getCurrentTimeFormatted() })
                              }
                              className="text-[10px] px-2 py-0.5 bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/25 text-violet-200 rounded transition-colors cursor-pointer"
                            >
                              Set Out (Now)
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="space-y-1.5 font-mono text-xs tabular-nums">
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.06]">
                            <span className="font-sans text-[11px] text-slate-400">Staff Time In:</span>
                            <span className={formData.staffTimeIn ? 'text-white font-semibold' : 'text-slate-500 italic'}>
                              {formData.staffTimeIn || 'Blank'}
                            </span>
                          </div>
                          <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0C0F16] border border-white/[0.06]">
                            <span className="font-sans text-[11px] text-slate-400">Staff Time Out:</span>
                            <span className={formData.staffTimeOut ? 'text-white font-semibold' : 'text-slate-500 italic'}>
                              {formData.staffTimeOut || 'Blank'}
                            </span>
                          </div>
                          <p className="font-sans text-[10px] text-slate-400 pt-0.5">
                            Only the assigned Del. Staff can update these fields. Leaves blank if not updated by Del. Staff.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* SEPARATE KM READING & ELECTRIC VEHICLE BATTERY % */}
              {canEditKmBattery && (
              <div
                className={`grid gap-3 ${
                  isElectricVehicle(formData.deliveryVehicle) ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                <div className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-2">
                  <label className="flex items-center gap-1.5 font-semibold text-slate-300 text-xs">
                    <Gauge className="h-3.5 w-3.5 text-sky-400" />
                    <span>KM Reading</span>
                  </label>
                  <input
                    type="text"
                    value={formData.kmReading}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setFormData((prev) => ({ ...prev, kmReading: val }));
                    }}
                    placeholder="E.G. 42,180 KM"
                    className="w-full px-3 py-2 bg-[#10141D] border border-white/[0.1] rounded-lg text-white font-mono placeholder-slate-500 tabular-nums focus:outline-none focus:border-sky-500 uppercase"
                  />
                </div>

                {isElectricVehicle(formData.deliveryVehicle) && (
                  <div className="p-3 bg-emerald-500/[0.05] rounded-xl border border-emerald-500/25 space-y-2 animate-in fade-in">
                    <label className="flex items-center justify-between gap-1.5 font-semibold text-emerald-300 text-xs">
                      <span className="flex items-center gap-1.5">
                        <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />
                        <span>Battery %</span>
                      </span>
                      <span className="text-[10px] font-medium text-emerald-400/90">
                        Electric Vehicle
                      </span>
                    </label>
                    <input
                      type="text"
                      value={formData.batteryPercent}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setFormData((prev) => ({ ...prev, batteryPercent: val }));
                      }}
                      placeholder="E.G. 84%"
                      className="w-full px-3 py-2 bg-[#10141D] border border-emerald-500/30 rounded-lg text-white font-mono placeholder-slate-500 tabular-nums focus:outline-none focus:border-emerald-400 uppercase"
                    />
                  </div>
                )}
              </div>
              )}

              {/* UPLOAD SECTION 1: DELIVERY PICTURES (MAX 100) */}
              <div className="p-3.5 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Camera className="h-4 w-4 text-sky-400" />
                    <div>
                      <span className="font-semibold text-white text-xs block">
                        Delivery Pictures (Tap to Capture / Add)
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Cargo loading, client handover, proof of delivery. Saved &amp; downloadable.
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-md tabular-nums ${
                      formData.deliveryPictures.length >= MAX_DELIVERY_PICTURES
                        ? 'bg-rose-500/10 text-rose-300 border border-rose-500/25'
                        : 'bg-sky-500/10 text-sky-300 border border-sky-500/25'
                    }`}
                  >
                    {formData.deliveryPictures.length} / {MAX_DELIVERY_PICTURES} Photos
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const remaining = MAX_DELIVERY_PICTURES - formData.deliveryPictures.length;
                      if (remaining <= 0) return;
                      if (canUseInAppCamera()) {
                        setCameraModalContext({ mode: 'form', remaining });
                        return;
                      }
                      if (photoCaptureInputRef.current) {
                        photoCaptureInputRef.current.value = '';
                        photoCaptureInputRef.current.click();
                      }
                    }}
                    disabled={formData.deliveryPictures.length >= MAX_DELIVERY_PICTURES || isProcessingPhotos}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-4 rounded-lg font-semibold text-xs transition-colors ${
                      formData.deliveryPictures.length >= MAX_DELIVERY_PICTURES || isProcessingPhotos
                        ? 'bg-[#171C28] text-slate-500 cursor-not-allowed'
                        : 'bg-sky-600 hover:bg-sky-500 text-white'
                    }`}
                  >
                    <Camera className="h-4 w-4" />
                    <span>
                      {isProcessingPhotos
                        ? 'Processing Photo...'
                        : formData.deliveryPictures.length >= MAX_DELIVERY_PICTURES
                        ? 'Max 100 Photos Reached'
                        : 'Take Photo (Camera)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (photoGalleryInputRef.current) {
                        photoGalleryInputRef.current.value = '';
                        photoGalleryInputRef.current.click();
                      }
                    }}
                    disabled={formData.deliveryPictures.length >= MAX_DELIVERY_PICTURES || isProcessingPhotos}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-4 rounded-lg font-semibold text-xs transition-colors border ${
                      formData.deliveryPictures.length >= MAX_DELIVERY_PICTURES || isProcessingPhotos
                        ? 'bg-[#171C28] border-white/[0.05] text-slate-500 cursor-not-allowed'
                        : 'bg-[#171C28] hover:bg-[#1E2535] border-sky-500/35 text-sky-300'
                    }`}
                  >
                    <ImageIcon className="h-4 w-4" />
                    <span>Choose from Gallery</span>
                  </button>

                  {/* Camera-only input (single capture, no multiple conflict on Android/iOS) */}
                  <input
                    ref={photoCaptureInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={handlePhotoCapture}
                  />

                  {/* Gallery input (supports selecting multiple existing photos) */}
                  <input
                    ref={photoGalleryInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={handlePhotoCapture}
                  />
                </div>

                {formData.deliveryPictures.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 pt-2 border-t border-white/[0.06] max-h-56 overflow-y-auto p-1">
                    {formData.deliveryPictures.map((photo, pIdx) => (
                      <div
                        key={pIdx}
                        className="relative group rounded-lg overflow-hidden border border-white/[0.1] aspect-square bg-[#10141D]"
                      >
                        <ResolvedMediaImage
                          src={photo}
                          alt={`Delivery ${pIdx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemovePhoto(pIdx)}
                          className="absolute top-0.5 right-0.5 bg-rose-600 text-white p-0.5 rounded-md opacity-90 hover:opacity-100 transition-opacity"
                          title="Remove photo"
                        >
                          <X className="h-3 w-3" />
                        </button>
                        <span className="absolute bottom-0.5 left-0.5 text-[8px] font-bold text-white bg-black/75 px-1 rounded tabular-nums">
                          #{pIdx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* UPLOAD SECTION 2: UPLOADED DOCUMENTS (MAX 100) */}
              {isAdmin && (
              <>
              <div className="p-3.5 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-indigo-400" />
                    <div>
                      <span className="font-semibold text-white text-xs block">
                        Uploaded Documents (DR, SI, Gate Pass, Invoices - Tap to Upload)
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Signed physical paperwork, gate clearance, invoices. Saved &amp; downloadable.
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-md tabular-nums ${
                      formData.uploadedDocuments.length >= MAX_UPLOADED_DOCUMENTS
                        ? 'bg-rose-500/10 text-rose-300 border border-rose-500/25'
                        : 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/25'
                    }`}
                  >
                    {formData.uploadedDocuments.length} / {MAX_UPLOADED_DOCUMENTS} Documents
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (docUploadInputRef.current) {
                        docUploadInputRef.current.value = '';
                        docUploadInputRef.current.click();
                      }
                    }}
                    disabled={formData.uploadedDocuments.length >= MAX_UPLOADED_DOCUMENTS || isProcessingDocs}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 px-4 rounded-lg font-semibold text-xs transition-colors ${
                      formData.uploadedDocuments.length >= MAX_UPLOADED_DOCUMENTS || isProcessingDocs
                        ? 'bg-[#171C28] text-slate-500 cursor-not-allowed'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                    }`}
                  >
                    <UploadCloud className="h-4 w-4" />
                    <span>
                      {isProcessingDocs
                        ? 'Processing Documents...'
                        : formData.uploadedDocuments.length >= MAX_UPLOADED_DOCUMENTS
                        ? 'Max 100 Documents Reached'
                        : 'Tap to Upload / Capture Document Photos'}
                    </span>
                  </button>

                  <input
                    ref={docUploadInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    multiple
                    className="hidden"
                    onChange={handleDocumentUpload}
                  />
                </div>

                {formData.uploadedDocuments.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2 pt-2 border-t border-white/[0.06] max-h-56 overflow-y-auto p-1">
                    {formData.uploadedDocuments.map((doc, dIdx) => (
                      <div
                        key={dIdx}
                        className="relative group rounded-lg overflow-hidden border border-indigo-500/35 aspect-square bg-[#10141D]"
                      >
                        <ResolvedMediaImage
                          src={doc}
                          alt={`Document ${dIdx + 1}`}
                          fallbackLabel={`Doc #${dIdx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveDocument(dIdx)}
                          className="absolute top-0.5 right-0.5 bg-rose-600 text-white p-0.5 rounded-md opacity-90 hover:opacity-100 transition-opacity"
                          title="Remove document"
                        >
                          <X className="h-3 w-3" />
                        </button>
                        <span className="absolute bottom-0.5 left-0.5 text-[8px] font-bold text-white bg-black/75 px-1 rounded tabular-nums">
                          Doc #{dIdx + 1}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* ENDORSED DOCS CHECKLIST, NAME, DEPARTMENT & DATE */}
              <div className="p-3.5 bg-amber-500/[0.05] rounded-xl border border-amber-500/25 space-y-3">
                <div className="flex items-center gap-1.5 text-amber-300 font-semibold text-xs">
                  <ShieldCheck className="h-4 w-4 text-amber-400" />
                  <span>Document Endorsement Tracking</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Select endorsed document copies, recipient name, department, and endorsement date.
                </p>
                <AdminClearanceFields
                  endorsedDocsTo={formData.endorsedDocsTo}
                  endorsedDocsDepartment={formData.endorsedDocsDepartment}
                  endorsedDocsDate={formData.endorsedDocsDate}
                  checklist={formData.endorsedDocsChecklist}
                  routes={routes}
                  onChangeName={(val) => setFormData((prev) => ({ ...prev, endorsedDocsTo: val }))}
                  onChangeDepartment={(dept) =>
                    setFormData((prev) => ({ ...prev, endorsedDocsDepartment: dept }))
                  }
                  onChangeDate={(date) => setFormData((prev) => ({ ...prev, endorsedDocsDate: date }))}
                  onChangeChecklist={(next) =>
                    setFormData((prev) => ({ ...prev, endorsedDocsChecklist: next }))
                  }
                />
              </div>

              {/* COLLECTION ENDORSEMENT */}
              <div className="p-3.5 bg-teal-500/[0.05] rounded-xl border border-teal-500/25 space-y-3">
                <div className="flex items-center gap-1.5 text-teal-300 font-semibold text-xs">
                  <ShieldCheck className="h-4 w-4 text-teal-400" />
                  <span>Collection Endorsement</span>
                </div>
                <p className="text-[10px] text-slate-400">
                  Mark collection status, recipient name, department, and endorsement date.
                </p>
                <CollectionClearanceFields
                  collectionSymbol={formData.endorsedCollectionSymbol}
                  endorsedCollectionTo={formData.endorsedCollectionTo}
                  endorsedCollectionDepartment={formData.endorsedCollectionDepartment}
                  endorsedCollectionDate={formData.endorsedCollectionDate}
                  routes={routes}
                  onChangeSymbol={(val) =>
                    setFormData((prev) => ({ ...prev, endorsedCollectionSymbol: val }))
                  }
                  onChangeName={(val) =>
                    setFormData((prev) => ({ ...prev, endorsedCollectionTo: val }))
                  }
                  onChangeDepartment={(dept) =>
                    setFormData((prev) => ({ ...prev, endorsedCollectionDepartment: dept }))
                  }
                  onChangeDate={(date) =>
                    setFormData((prev) => ({ ...prev, endorsedCollectionDate: date }))
                  }
                />
              </div>

              {/* Route Notes */}
              <div>
                <label className="block font-semibold text-slate-300 mb-1">
                  Delivery Route Notes / Gate Pass Instructions (Optional)
                </label>
                <textarea
                  rows={2}
                  value={formData.notes}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    setFormData((prev) => ({ ...prev, notes: val }));
                  }}
                  placeholder="E.G. GATE PASS ENDORSED BY SECURITY GUARD ON DUTY."
                  className="w-full px-3 py-2 bg-[#0C0F16] border border-white/[0.1] rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 uppercase"
                />
              </div>
              </>
              )}
              </div>

              {formError && (
                <div className="mt-2 p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-center gap-2 shrink-0">
                  <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Form Buttons - Sticky to bottom of modal */}
              <div className="flex items-center justify-between pt-3 mt-2 border-t border-white/[0.07] shrink-0 bg-[#10141D]">
                <span className="text-[11px] text-slate-400">
                  Logged by: <strong className="text-slate-200">{currentUserEmail}</strong>
                </span>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSavingForm}
                    onClick={closeFormModal}
                    className="px-4 py-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/[0.05] font-semibold transition-colors disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingForm}
                    className="px-6 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold transition-colors disabled:opacity-60"
                  >
                    {isSavingForm
                      ? 'Saving...'
                      : editingRoute
                      ? 'Update Delivery Route'
                      : copiedFromLabel
                      ? 'Save Copied Route'
                      : 'Save Delivery Route'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DETAIL VIEW MODAL - VIEW INPUTTED DETAILS WITH EDIT BUTTON - SCROLLABLE */}
      {viewingRoute && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="bg-[#10141D] rounded-xl max-w-2xl w-full p-4 sm:p-6 shadow-2xl border border-white/[0.09] animate-in fade-in zoom-in-95 duration-150 text-slate-100 flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.07] shrink-0">
              <div>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Delivery Route Dispatch Record
                </span>
                <h2 className="text-lg font-bold text-white tracking-tight">{viewingRoute.companyName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setViewingRoute(null)}
                className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.05] transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-3 my-3 text-xs overflow-y-auto flex-1 pr-1.5 sm:pr-2.5">
              {/* CATEGORY, STATUS & DATE BADGE */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07]">
                <div>
                  <span className="text-slate-400 text-[10px] block">Schedule Date</span>
                  <span className="font-mono font-bold text-white text-sm tabular-nums">{viewingRoute.scheduleDate}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block mb-0.5">Category</span>
                  {(() => {
                    const cat = inferRouteCategory(viewingRoute);
                    const catCfg = ROUTE_CATEGORY_CONFIG[cat];
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border ${catCfg.bg} ${catCfg.text} ${catCfg.border}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${catCfg.dot}`}></span>
                        <span>{cat}</span>
                      </span>
                    );
                  })()}
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block mb-0.5">Del. Vehicle</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-sky-300 text-xs">
                    <Truck className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                    <span>{viewingRoute.deliveryVehicle || '—'}</span>
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 text-[10px] block mb-0.5">Status</span>
                  {(() => {
                    const viewingDisplayRemark = getEffectiveUserRouteStatus(
                      viewingRoute,
                      isAdmin,
                      currentUserName,
                      matchedMemberIds,
                      currentUserPosition
                    );
                    const viewingRemarkCfg =
                      REMARK_CONFIG[viewingDisplayRemark] || REMARK_CONFIG['Delivered'];
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border ${viewingRemarkCfg.bg} ${viewingRemarkCfg.text} ${viewingRemarkCfg.border}`}
                      >
                        <span className={`w-2 h-2 rounded-full ${viewingRemarkCfg.dot}`}></span>
                        <span>{viewingDisplayRemark}</span>
                      </span>
                    );
                  })()}
                </div>
              </div>

              {/* DELAYED REASON BANNER */}
              {viewingRoute.remarks === 'Delayed' && viewingRoute.delayedReason && (
                <div className="p-3 bg-rose-500/10 rounded-xl border border-rose-500/25 text-rose-300">
                  <div className="font-semibold text-[10px] uppercase flex items-center gap-1 mb-1 text-rose-400">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>Reported Delay Reason:</span>
                  </div>
                  <p className="font-semibold">{viewingRoute.delayedReason}</p>
                </div>
              )}

              {/* DELAY RESOLUTION BANNER */}
              {(viewingRoute.delayedResolved || viewingRoute.resolvedNotes || viewingRoute.resolvedDate) && (
                <div className="p-3 bg-emerald-500/10 rounded-xl border border-emerald-500/25 text-emerald-200">
                  <div className="font-semibold text-[10px] uppercase flex items-center justify-between gap-2 mb-1 text-emerald-400">
                    <span>Delay Resolved</span>
                    {viewingRoute.resolvedDate && (
                      <span className="font-mono">{viewingRoute.resolvedDate}</span>
                    )}
                  </div>
                  {viewingRoute.resolvedNotes && (
                    <p className="font-medium text-xs">{viewingRoute.resolvedNotes}</p>
                  )}
                </div>
              )}

              {/* ASSIGNED CREW */}
              <div className="grid grid-cols-2 gap-2 p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07]">
                <div>
                  <span className="text-slate-400 text-[10px] block">Assigned Driver</span>
                  <span className="font-semibold text-white text-sm">{viewingRoute.assignedDriverName || 'N/A'}</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[10px] block">Assigned Del. Staff</span>
                  <span className="font-semibold text-white text-sm">{viewingRoute.assignedStaffName || 'N/A'}</span>
                </div>
              </div>

              {/* DELIVERY ADDRESS & CLIENT CONTACTS */}
              {(() => {
                const viewingContact = getRouteContactInfo(viewingRoute);
                const hasAnyContact = Boolean(
                  viewingContact.contactPerson1 ||
                    viewingContact.contactNumber1 ||
                    viewingContact.contactPerson2 ||
                    viewingContact.contactNumber2
                );
                if (!viewingContact.address && !hasAnyContact && isAdmin) return null;
                return (
                  <div className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-2">
                    {viewingContact.address && (
                      <div>
                        <span className="text-slate-400 text-[10px] flex items-center gap-1 mb-0.5">
                          <MapPin className="h-3 w-3 text-sky-400" />
                          <span>Delivery Address / Drop-off Hub</span>
                        </span>
                        <span className="font-semibold text-slate-100 text-xs">{viewingContact.address}</span>
                      </div>
                    )}
                    {(!isAdmin || hasAnyContact) && (
                      <div
                        className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${
                          viewingContact.address ? 'pt-1.5 border-t border-white/[0.06]' : ''
                        }`}
                      >
                        <div className="bg-[#10141D] rounded-lg p-2 border border-white/[0.06]">
                          <span className="text-[10px] text-emerald-400 font-semibold block mb-0.5">
                            Contact Person &amp; Number #1
                          </span>
                          <div className="flex items-center gap-1.5 text-white font-semibold text-xs">
                            <User className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>{viewingContact.contactPerson1 || '—'}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-emerald-300 font-mono text-xs mt-0.5">
                            <Phone className="h-3 w-3 text-emerald-400 shrink-0" />
                            {viewingContact.contactNumber1 ? (
                              <a
                                href={`tel:${viewingContact.contactNumber1.replace(/[^+\d]/g, '')}`}
                                className="hover:text-emerald-200 underline decoration-emerald-500/40"
                              >
                                {viewingContact.contactNumber1}
                              </a>
                            ) : (
                              <span>—</span>
                            )}
                          </div>
                        </div>
                        <div className="bg-[#10141D] rounded-lg p-2 border border-white/[0.06]">
                          <span className="text-[10px] text-sky-400 font-semibold block mb-0.5">
                            Contact Person &amp; Number #2
                          </span>
                          <div className="flex items-center gap-1.5 text-white font-semibold text-xs">
                            <User className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>{viewingContact.contactPerson2 || '—'}</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-sky-300 font-mono text-xs mt-0.5">
                            <Phone className="h-3 w-3 text-sky-400 shrink-0" />
                            {viewingContact.contactNumber2 ? (
                              <a
                                href={`tel:${viewingContact.contactNumber2.replace(/[^+\d]/g, '')}`}
                                className="hover:text-sky-200 underline decoration-sky-500/40"
                              >
                                {viewingContact.contactNumber2}
                              </a>
                            ) : (
                              <span>—</span>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* DETAILS LIST / MULTI-ITEM SETS */}
              <div className="space-y-2">
                {viewingRoute.items && viewingRoute.items.length > 1 ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between pb-1">
                      <span className="font-semibold text-sky-400 text-xs flex items-center gap-1.5 tabular-nums">
                        <Package className="h-3.5 w-3.5" />
                        <span>Manifest Cargo &amp; Document Sets ({viewingRoute.items.length} Sets)</span>
                      </span>
                    </div>
                    {viewingRoute.items.map((it, idx) => (
                      <div
                        key={idx}
                        className="p-3 bg-[#0C0F16] rounded-xl border border-white/[0.07] space-y-2"
                      >
                        <div className="flex items-start justify-between border-b border-white/[0.06] pb-1.5 text-[10px] gap-2">
                          <span className="font-semibold text-sky-400 uppercase tracking-wider flex items-center gap-1 shrink-0 tabular-nums">
                            <span className="w-4 h-4 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 flex items-center justify-center text-[9px]">
                              {idx + 1}
                            </span>
                            <span>Set #{idx + 1}</span>
                          </span>
                          <div className="flex flex-wrap justify-end gap-1">
                            {(it.orders && it.orders.length > 0
                              ? it.orders
                              : [{ orderType: it.orderType, orderNumber: it.orderNumber }]
                            ).map((ord, oIdx) => (
                              <span
                                key={oIdx}
                                className="font-mono text-slate-200 bg-[#10141D] px-2 py-0.5 rounded border border-white/[0.1] font-semibold tabular-nums"
                              >
                                {ord.orderType} #{ord.orderNumber}
                              </span>
                            ))}
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Company Destination:</span>
                          <span className="font-semibold text-white text-xs">{it.companyName}</span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 block">Purpose / Item Description:</span>
                          {it.purposeDescriptions && it.purposeDescriptions.length > 1 ? (
                            <ul className="space-y-0.5 text-slate-200 text-xs mt-0.5">
                              {it.purposeDescriptions.map((d, dIdx) => (
                                <li key={dIdx}>
                                  {dIdx + 1}. {d}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <span className="text-slate-200 text-xs">{it.purposeItemDescription}</span>
                          )}
                        </div>
                        <div className="flex items-start justify-between pt-1 border-t border-white/[0.06] text-[10px] gap-2">
                          <span className="text-slate-400 shrink-0">Type of Document:</span>
                          <div className="flex flex-wrap justify-end gap-1">
                            {(it.documents && it.documents.length > 0
                              ? it.documents
                              : [{ docType: it.docType, docNumber: it.docNumber }]
                            ).map((d, dIdx) => (
                              <span
                                key={dIdx}
                                className={`font-mono font-semibold px-2 py-0.5 rounded border tabular-nums ${
                                  d.docType === 'NO DOCS'
                                    ? 'text-slate-300 bg-slate-500/10 border-slate-500/25'
                                    : 'text-sky-300 bg-sky-500/10 border-sky-500/25'
                                }`}
                              >
                                {d.docType === 'NO DOCS'
                                  ? d.docNumber && d.docNumber !== 'N/A'
                                    ? `NO DOCS · ${d.docNumber}`
                                    : 'NO DOCS'
                                  : `${d.docType} #${d.docNumber || '—'}`}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="flex items-start justify-between py-1.5 border-b border-white/[0.06] gap-2">
                      <span className="text-slate-400 shrink-0">Purpose / Item Description:</span>
                      {viewingRoute.items?.[0]?.purposeDescriptions &&
                      viewingRoute.items[0].purposeDescriptions.length > 1 ? (
                        <div className="text-right space-y-0.5 max-w-[260px]">
                          {viewingRoute.items[0].purposeDescriptions.map((d, dIdx) => (
                            <div key={dIdx} className="font-semibold text-slate-200">
                              {dIdx + 1}. {d}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="font-semibold text-slate-200 text-right max-w-[240px]">
                          {viewingRoute.purposeItemDescription}
                        </span>
                      )}
                    </div>
                    <div className="flex items-start justify-between py-1.5 border-b border-white/[0.06] gap-2">
                      <span className="text-slate-400 shrink-0">Type of Document:</span>
                      <div className="flex flex-wrap justify-end gap-1">
                        {(viewingRoute.documents && viewingRoute.documents.length > 0
                          ? viewingRoute.documents
                          : [{ docType: viewingRoute.docType, docNumber: viewingRoute.docNumber }]
                        ).map((d, dIdx) => (
                          <span
                            key={dIdx}
                            className={`font-mono font-semibold px-2 py-0.5 rounded border tabular-nums ${
                              d.docType === 'NO DOCS'
                                ? 'text-slate-300 bg-slate-500/10 border-slate-500/25'
                                : 'text-sky-300 bg-sky-500/10 border-sky-500/25'
                            }`}
                          >
                            {d.docType === 'NO DOCS'
                              ? d.docNumber && d.docNumber !== 'N/A'
                                ? `NO DOCS · ${d.docNumber}`
                                : 'NO DOCS'
                              : `${d.docType} #${d.docNumber || '—'}`}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-start justify-between py-1.5 border-b border-white/[0.06] gap-2">
                      <span className="text-slate-400 shrink-0">P.O. / S.O. Number:</span>
                      <div className="flex flex-wrap justify-end gap-1">
                        {(viewingRoute.items?.[0]?.orders && viewingRoute.items[0].orders.length > 0
                          ? viewingRoute.items[0].orders
                          : [{ orderType: viewingRoute.orderType, orderNumber: viewingRoute.orderNumber }]
                        ).map((ord, oIdx) => (
                          <span
                            key={oIdx}
                            className="font-mono font-semibold text-slate-200 bg-[#0C0F16] px-2 py-0.5 rounded border border-white/[0.08] tabular-nums"
                          >
                            {ord.orderType} #{ord.orderNumber}
                          </span>
                        ))}
                      </div>
                    </div>
                  </>
                )}
                <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                  <span className="text-slate-400">Received / Released By:</span>
                  <span className="font-semibold text-slate-200">
                    {viewingRoute.receivedReleasedBy || <span className="text-slate-500 italic">Pending</span>}
                  </span>
                </div>

                {/* SEGREGATED TIME LOGS */}
                <div
                  className={`grid gap-2 pt-1 ${
                    effectivePerspective === 'Driver' || effectivePerspective === 'Del. Staff'
                      ? 'grid-cols-1'
                      : 'grid-cols-2'
                  }`}
                >
                  {effectivePerspective !== 'Del. Staff' && (
                    <div className="p-2.5 bg-sky-500/[0.06] rounded-xl border border-sky-500/25 text-sky-200">
                      <div className="font-semibold text-[10px] uppercase mb-1 flex items-center gap-1.5 text-sky-300">
                        <Truck className="h-3 w-3 text-sky-400" />
                        <span>Driver Time:</span>
                      </div>
                      <div className="font-mono text-[11px] tabular-nums">
                        <div>In: <strong className="text-white">{viewingRoute.driverTimeIn || '—'}</strong></div>
                        <div>Out: <strong className="text-white">{viewingRoute.driverTimeOut || '—'}</strong></div>
                      </div>
                    </div>
                  )}

                  {effectivePerspective !== 'Driver' && (
                    <div className="p-2.5 bg-violet-500/[0.06] rounded-xl border border-violet-500/25 text-violet-200">
                      <div className="font-semibold text-[10px] uppercase mb-1 flex items-center gap-1.5 text-violet-300">
                        <Package className="h-3 w-3 text-violet-400" />
                        <span>Del. Staff Time:</span>
                      </div>
                      <div className="font-mono text-[11px] tabular-nums">
                        <div>In: <strong className="text-white">{viewingRoute.staffTimeIn || '—'}</strong></div>
                        <div>Out: <strong className="text-white">{viewingRoute.staffTimeOut || '—'}</strong></div>
                      </div>
                    </div>
                  )}
                </div>

                {effectivePerspective !== 'Del. Staff' && (
                  <>
                    <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                      <span className="text-slate-400">KM Reading:</span>
                      <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-slate-200 bg-[#0C0F16] px-2 py-0.5 rounded border border-white/[0.08] tabular-nums">
                        <Gauge className="h-3 w-3 text-sky-400" />
                        <span>{getRouteKmReading(viewingRoute) || 'Not logged'}</span>
                      </span>
                    </div>

                    {isElectricVehicle(viewingRoute.deliveryVehicle) && (
                      <div className="flex items-center justify-between py-1.5 border-b border-white/[0.06]">
                        <span className="text-emerald-300">Battery % (Electric Vehicle):</span>
                        <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-300 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/25 tabular-nums">
                          <BatteryCharging className="h-3 w-3 text-emerald-400" />
                          <span>{getRouteBatteryPercent(viewingRoute) || 'Not logged'}</span>
                        </span>
                      </div>
                    )}
                  </>
                )}

                {/* ENDORSED DOCS & COLLECTION SECTIONS */}
                {isAdmin && (
                <div className="space-y-2.5">
                  <div className="p-3 bg-amber-500/[0.05] rounded-xl border border-amber-500/25 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-amber-300 uppercase text-[10px] flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Document Endorsement</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEndorsementRoute(viewingRoute)}
                        className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer ${
                          isRouteEndorsed(viewingRoute)
                            ? 'bg-[#171C28] hover:bg-[#1E2535] text-amber-300 border border-amber-500/35'
                            : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{isRouteEndorsed(viewingRoute) ? 'Update Endorsement' : 'Endorse Docs'}</span>
                      </button>
                    </div>
                    {isRouteEndorsed(viewingRoute) ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-200">
                          <div>
                            Endorsed Docs to:{' '}
                            <strong className="text-white">{viewingRoute.endorsedDocsTo || '—'}</strong>
                          </div>
                          <div>
                            Department:{' '}
                            <strong className="text-sky-300">
                              {viewingRoute.endorsedDocsDepartment || '—'}
                            </strong>
                          </div>
                          <div>
                            Endorsed docs Date:{' '}
                            <strong className="text-white tabular-nums">{viewingRoute.endorsedDocsDate || '—'}</strong>
                          </div>
                        </div>
                        <AdminClearanceSummaryBadges checklist={viewingRoute.endorsedDocsChecklist} />
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-400 italic">
                        Not yet endorsed. Tap <strong className="text-slate-200">Endorse Docs</strong> to complete the document checklist and select recipient &amp; department.
                      </p>
                    )}
                  </div>

                  {/* Collection Endorsement Section */}
                  <div className="p-3 bg-teal-500/[0.05] rounded-xl border border-teal-500/25 text-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-teal-300 uppercase text-[10px] flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>Collection Endorsement</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCollectionEndorsementRoute(viewingRoute)}
                        className={`px-2.5 py-1 rounded-lg font-semibold text-[11px] flex items-center gap-1 transition-colors cursor-pointer ${
                          isCollectionEndorsed(viewingRoute)
                            ? 'bg-[#171C28] hover:bg-[#1E2535] text-teal-300 border border-teal-500/35'
                            : 'bg-teal-400 hover:bg-teal-300 text-slate-950'
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>
                          {isCollectionEndorsed(viewingRoute)
                            ? 'Update Collection'
                            : 'Endorse Collection'}
                        </span>
                      </button>
                    </div>
                    {isCollectionEndorsed(viewingRoute) ? (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-200">
                          <div>
                            Endorse to:{' '}
                            <strong className="text-white">
                              {viewingRoute.endorsedCollectionTo || '—'}
                            </strong>
                          </div>
                          <div>
                            Department:{' '}
                            <strong className="text-sky-300">
                              {viewingRoute.endorsedCollectionDepartment || '—'}
                            </strong>
                          </div>
                          <div>
                            Endorsed Date:{' '}
                            <strong className="text-white tabular-nums">
                              {viewingRoute.endorsedCollectionDate || '—'}
                            </strong>
                          </div>
                        </div>
                        <CollectionClearanceSummaryBadge
                          symbol={viewingRoute.endorsedCollectionSymbol}
                        />
                      </>
                    ) : (
                      <p className="text-[11px] text-slate-400 italic">
                        Not yet endorsed. Tap <strong className="text-slate-200">Endorse Collection</strong> to mark collection status, recipient &amp; department.
                      </p>
                    )}
                  </div>
                </div>
                )}
              </div>

              {/* DELIVERY PICTURES (VIEW & DOWNLOAD) */}
              {viewingRoute.deliveryPictures && viewingRoute.deliveryPictures.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-300 text-[11px] tabular-nums">
                      Delivery Pictures ({viewingRoute.deliveryPictures.length} of {MAX_DELIVERY_PICTURES}):
                    </span>
                    <span className="text-[10px] text-sky-400">Tap thumbnail to view full &amp; download</span>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-72 overflow-y-auto pr-1">
                    {viewingRoute.deliveryPictures.map((pic, idx) => (
                      <div key={idx} className="relative group rounded-lg overflow-hidden border border-white/[0.1] bg-[#0C0F16] aspect-square">
                        <ResolvedMediaImage
                          src={pic}
                          alt={`Proof ${idx + 1}`}
                          onClick={() =>
                            setMediaViewerData({
                              title: `Delivery Proof Photo • ${viewingRoute.companyName}`,
                              items: viewingRoute.deliveryPictures,
                              currentIndex: idx,
                              docLabelPrefix: 'Delivery Proof Photo',
                            })
                          }
                          className="w-full h-full object-cover cursor-pointer hover:opacity-85 transition-opacity"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadMedia(
                              pic,
                              `NTI_Delivery_Photo_${viewingRoute.orderNumber}_${idx + 1}.png`
                            )
                          }
                          className="absolute bottom-1 right-1 bg-black/80 text-white p-1 rounded hover:bg-sky-600 transition-colors"
                          title="Download photo"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* UPLOADED DOCUMENTS (VIEW & DOWNLOAD) */}
              {viewingRoute.uploadedDocuments &&
                viewingRoute.uploadedDocuments.length > 0 && (
                <div className="space-y-1.5 pt-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-indigo-300 text-[11px] tabular-nums">
                      Uploaded Documents ({viewingRoute.uploadedDocuments.length} of {MAX_UPLOADED_DOCUMENTS}):
                    </span>
                    <span className="text-[10px] text-indigo-400">Tap document scan to view &amp; download</span>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-72 overflow-y-auto pr-1">
                    {viewingRoute.uploadedDocuments.map((doc, idx) => (
                      <div key={idx} className="relative group rounded-lg overflow-hidden border border-indigo-500/35 bg-[#0C0F16] aspect-square">
                        <ResolvedMediaImage
                          src={doc}
                          alt={`Document ${idx + 1}`}
                          fallbackLabel={`Doc #${idx + 1}`}
                          onClick={() =>
                            setMediaViewerData({
                              title: `Official Uploaded Document • ${viewingRoute.companyName}`,
                              items: viewingRoute.uploadedDocuments || [],
                              currentIndex: idx,
                              docLabelPrefix: 'Official Document Scan',
                            })
                          }
                          className="w-full h-full object-cover cursor-pointer hover:opacity-85 transition-opacity"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadMedia(
                              doc,
                              `NTI_Document_${viewingRoute.docType}_${viewingRoute.orderNumber}_${idx + 1}.png`
                            )
                          }
                          className="absolute bottom-1 right-1 bg-black/80 text-white p-1 rounded hover:bg-indigo-600 transition-colors"
                          title="Download document"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>

            {/* MODAL BOTTOM BUTTONS WITH EDIT BUTTON - STICKY FOOTER */}
            <div className="flex items-center justify-between pt-3 mt-1 border-t border-white/[0.07] shrink-0 bg-[#10141D]">
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const toDel = viewingRoute.id;
                        setViewingRoute(null);
                        handleAttemptDelete(toDel);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 rounded-lg font-semibold border border-rose-500/25 transition-colors text-xs"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>Delete</span>
                    </button>
                    {hasUserUpdatedData(viewingRoute) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = viewingRoute;
                          setViewingRoute(null);
                          setResetUserUpdatesTarget({ scope: 'single', route: target });
                        }}
                        className="flex items-center gap-1.5 px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 rounded-lg font-semibold border border-amber-500/25 transition-colors text-xs cursor-pointer"
                        title="Reset user-updated fields on this route back to Scheduled"
                      >
                        <RotateCcw className="h-4 w-4" />
                        <span>Reset User Data</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div></div>
                )}

                <div className="flex gap-2">
                  {/* COPY BUTTON */}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        const toCopy = viewingRoute;
                        setViewingRoute(null);
                        handleOpenCopy(toCopy);
                      }}
                      className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold text-xs transition-colors"
                    >
                      <Copy className="h-4 w-4" />
                      <span>Copy Route</span>
                    </button>
                  )}

                  {/* EDIT BUTTON */}
                  <button
                    type="button"
                    onClick={() => {
                      const toEdit = viewingRoute;
                      setViewingRoute(null);
                      handleOpenEdit(toEdit);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-semibold text-xs transition-colors"
                  >
                    <Edit3 className="h-4 w-4" />
                    <span>Edit Route</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewingRoute(null)}
                    className="px-4 py-2 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-300 rounded-lg font-semibold text-xs transition-colors"
                  >
                    Close
                  </button>
                </div>
              </div>
          </div>
        </div>
      )}

      {/* FULL SCREEN MEDIA LIGHTBOX & DOWNLOAD MODAL */}
      <PhotoLightboxModal
        isOpen={Boolean(mediaViewerData)}
        title={mediaViewerData?.title || ''}
        docLabelPrefix={mediaViewerData?.docLabelPrefix || 'Photo'}
        items={mediaViewerData?.items || []}
        currentIndex={mediaViewerData?.currentIndex || 0}
        onIndexChange={(nextIndex) =>
          setMediaViewerData((prev) => (prev ? { ...prev, currentIndex: nextIndex } : prev))
        }
        onClose={() => setMediaViewerData(null)}
        onDownload={(src, idx) => {
          if (!mediaViewerData) return;
          void handleDownloadMedia(
            src,
            `NTI_${mediaViewerData.docLabelPrefix.replace(/\s+/g, '_')}_${idx + 1}.png`
          );
        }}
      />

      {/* IMPORT & AUTO-DISTRIBUTE MODAL */}
      {isImportModalOpen && (
        <ImportDistributionModal
          isOpen={isImportModalOpen}
          onClose={() => setIsImportModalOpen(false)}
          teamMembers={teamMembers}
          onImportRoutes={(newRoutes) => {
            if (onAddRoutes) {
              void Promise.resolve(onAddRoutes(newRoutes)).catch((err: any) => {
                setAdminRestrictedAlert(err?.message || 'Unable to sync imported routes.');
              });
            } else {
              newRoutes.forEach((route) => {
                void Promise.resolve(onAddRoute(route)).catch((err: any) => {
                  setAdminRestrictedAlert(err?.message || 'Unable to sync imported route.');
                });
              });
            }
          }}
        />
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDeleteId && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#10141D] rounded-xl max-w-md w-full p-6 shadow-2xl border border-white/[0.09] text-slate-100">
            <div className="flex items-center gap-3 text-rose-400 mb-3">
              <AlertTriangle className="h-5 w-5" />
              <h3 className="text-base font-bold text-white">Confirm Route Deletion</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              Are you sure you want to permanently delete this scheduled delivery route? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-4 py-2 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-300 rounded-lg font-semibold transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteRoute(confirmDeleteId);
                  setConfirmDeleteId(null);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-semibold transition-colors"
              >
                Delete Route
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADMIN RESET USER-UPDATED DATA CONFIRMATION MODAL */}
      {isAdmin && resetUserUpdatesTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#10141D] rounded-xl max-w-lg w-full p-6 shadow-2xl border border-white/[0.09] text-slate-100 space-y-4">
            <div className="flex items-center gap-3 text-amber-400">
              <RotateCcw className="h-5 w-5 shrink-0" />
              <h3 className="text-base font-bold text-white">
                {resetUserUpdatesTarget.scope === 'single'
                  ? `Reset User Updates — ${resetUserUpdatesTarget.route?.companyName}`
                  : 'Reset All User-Updated Route Data'}
              </h3>
            </div>

            <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
              <p>
                This resets user-updated progress fields back to their initial{' '}
                <strong className="text-white">Scheduled</strong> state:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-slate-300">
                <li>
                  <strong className="text-amber-300">Cleared:</strong> Receiver / Released By, Driver Time In &amp; Out, Del. Staff Time In &amp; Out, KM Reading &amp; Battery %, Delivery Pictures, Delayed Reason, and Status (reset to <span className="text-white font-semibold">Scheduled</span>).
                </li>
                <li>
                  <strong className="text-emerald-300">Kept Intact:</strong> Assigned Driver &amp; Del. Staff, Vehicle, Company, Items, Documents, Addresses, Contacts, Uploaded Docs, and Endorsements.
                </li>
              </ul>
            </div>

            {resetUserUpdatesTarget.scope !== 'single' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setResetUserUpdatesTarget({ scope: 'filtered' })}
                  disabled={!filteredRoutes.some((r) => hasUserUpdatedData(r))}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    resetUserUpdatesTarget.scope === 'filtered'
                      ? 'bg-amber-500/15 border-amber-500/45 text-white'
                      : 'bg-[#0C0F16] border-white/[0.08] text-slate-300 hover:border-white/[0.16] disabled:opacity-45 disabled:cursor-not-allowed'
                  }`}
                >
                  <div className="font-semibold">Currently Shown Routes</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    {filteredRoutes.filter((r) => hasUserUpdatedData(r)).length} route(s) with updates
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setResetUserUpdatesTarget({ scope: 'all' })}
                  className={`p-3 rounded-lg border text-left transition-colors ${
                    resetUserUpdatesTarget.scope === 'all'
                      ? 'bg-amber-500/15 border-amber-500/45 text-white'
                      : 'bg-[#0C0F16] border-white/[0.08] text-slate-300 hover:border-white/[0.16]'
                  }`}
                >
                  <div className="font-semibold">All Routes</div>
                  <div className="text-[11px] text-slate-400 mt-0.5 tabular-nums">
                    {routes.filter((r) => hasUserUpdatedData(r)).length} route(s) with updates
                  </div>
                </button>
              </div>
            )}

            <div className="flex justify-end gap-2 text-xs pt-2 border-t border-white/[0.07]">
              <button
                type="button"
                disabled={isResettingUserUpdates}
                onClick={() => setResetUserUpdatesTarget(null)}
                className="px-4 py-2 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-300 rounded-lg font-semibold transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isResettingUserUpdates}
                onClick={async () => {
                  const targets =
                    resetUserUpdatesTarget.scope === 'single' && resetUserUpdatesTarget.route
                      ? [resetUserUpdatesTarget.route]
                      : (resetUserUpdatesTarget.scope === 'filtered' ? filteredRoutes : routes).filter(
                          (r) => hasUserUpdatedData(r)
                        );
                  if (targets.length === 0) {
                    setResetUserUpdatesTarget(null);
                    return;
                  }
                  setIsResettingUserUpdates(true);
                  try {
                    const resetPayload = targets.map(resetUserUpdatedFieldsOnRoute);
                    if (onUpdateRoutesBatch) {
                      await Promise.resolve(onUpdateRoutesBatch(resetPayload));
                    } else {
                      for (const item of resetPayload) {
                        await Promise.resolve(onUpdateRoute(item));
                      }
                    }
                    setAdminResetBanner(
                      `Reset user-updated data on ${resetPayload.length} ${
                        resetPayload.length === 1 ? 'route' : 'routes'
                      } back to Scheduled.`
                    );
                    setResetUserUpdatesTarget(null);
                  } catch (err: any) {
                    setAdminRestrictedAlert(
                      err?.message || 'Failed to reset user-updated route data. Please try again.'
                    );
                  } finally {
                    setIsResettingUserUpdates(false);
                  }
                }}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-semibold transition-colors disabled:opacity-60 cursor-pointer"
              >
                {isResettingUserUpdates
                  ? 'Resetting...'
                  : resetUserUpdatesTarget.scope === 'single'
                  ? 'Reset This Route'
                  : `Reset ${
                      (resetUserUpdatesTarget.scope === 'filtered' ? filteredRoutes : routes).filter(
                        (r) => hasUserUpdatedData(r)
                      ).length
                    } Route(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESTRICTED PERMISSION ALERT MODAL */}
      {adminRestrictedAlert && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#10141D] rounded-xl max-w-md w-full p-6 shadow-2xl border border-white/[0.09] text-slate-100">
            <div className="flex items-center gap-3 text-amber-400 mb-3">
              <Lock className="h-5 w-5" />
              <h3 className="text-base font-bold text-white">Permission Restricted</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed mb-4">
              {adminRestrictedAlert}
            </p>
            <div className="flex justify-end text-xs">
              <button
                type="button"
                onClick={() => setAdminRestrictedAlert(null)}
                className="px-4 py-2 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-slate-200 rounded-lg font-semibold transition-colors"
              >
                Understood
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRINT MANIFEST PREVIEW MODAL */}
      <PrintManifestModal
        isOpen={showManifestPrintModal}
        onClose={() => setShowManifestPrintModal(false)}
        routes={filteredRoutes}
        teamMembers={teamMembers}
        currentUserEmail={currentUserEmail}
        isAdmin={isAdmin}
        filterSummary={currentFilterSummary}
      />

      {/* QUICK DOCUMENT ENDORSEMENT MODAL */}
      {endorsementRoute && (
        <AdminClearanceModal
          route={endorsementRoute}
          routes={routes}
          onClose={() => setEndorsementRoute(null)}
          onSave={async (updatedRoute) => {
            await Promise.resolve(onUpdateRoute(updatedRoute));
            if (viewingRoute && viewingRoute.id === updatedRoute.id) {
              setViewingRoute(updatedRoute);
            }
            setEndorsementRoute(null);
          }}
        />
      )}

      {/* QUICK COLLECTION ENDORSEMENT MODAL */}
      {collectionEndorsementRoute && (
        <CollectionClearanceModal
          route={collectionEndorsementRoute}
          routes={routes}
          onClose={() => setCollectionEndorsementRoute(null)}
          onSave={async (updatedRoute) => {
            await Promise.resolve(onUpdateRoute(updatedRoute));
            if (viewingRoute && viewingRoute.id === updatedRoute.id) {
              setViewingRoute(updatedRoute);
            }
            setCollectionEndorsementRoute(null);
          }}
        />
      )}

      {/* IN-APP CAMERA MODAL (avoids mobile OS camera intent tab reloads) */}
      <CameraCaptureModal
        isOpen={Boolean(cameraModalContext)}
        title={
          cameraModalContext?.mode === 'quick'
            ? `Photo • ${cameraModalContext.route.companyName}`
            : 'Take Delivery Photo'
        }
        maxPhotos={cameraModalContext?.remaining || 1}
        onClose={() => setCameraModalContext(null)}
        onConfirmPhotos={async (dataUrls) => {
          const ctx = cameraModalContext;
          if (!ctx || dataUrls.length === 0) return;
          if (ctx.mode === 'form') {
            const offloaded = await offloadCapturedImages(
              dataUrls,
              editingRoute?.id || 'draft-new-route',
              'pic'
            );
            setFormData((prev) => ({
              ...prev,
              deliveryPictures: [...prev.deliveryPictures, ...offloaded].slice(
                0,
                MAX_DELIVERY_PICTURES
              ),
            }));
          } else {
            await saveQuickCapturedPhotos(ctx.route, dataUrls);
          }
        }}
        onFallbackGallery={() => {
          const ctx = cameraModalContext;
          if (!ctx) return;
          if (ctx.mode === 'form') {
            if (photoGalleryInputRef.current) {
              photoGalleryInputRef.current.value = '';
              photoGalleryInputRef.current.click();
            }
          } else {
            quickCaptureRouteRef.current = ctx.route;
            if (quickGalleryFallbackInputRef.current) {
              quickGalleryFallbackInputRef.current.value = '';
              quickGalleryFallbackInputRef.current.click();
            }
          }
        }}
        onFallbackDeviceCamera={() => {
          const ctx = cameraModalContext;
          if (!ctx) return;
          if (ctx.mode === 'form') {
            if (photoCaptureInputRef.current) {
              photoCaptureInputRef.current.value = '';
              photoCaptureInputRef.current.click();
            }
          } else {
            quickCaptureRouteRef.current = ctx.route;
            if (quickCaptureInputRef.current) {
              quickCaptureInputRef.current.value = '';
              quickCaptureInputRef.current.click();
            }
          }
        }}
      />

      {/* DOM-mounted inputs for quick route photo capture & gallery fallback */}
      <input
        ref={quickCaptureInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleQuickCaptureFileChange}
      />
      <input
        ref={quickGalleryFallbackInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleQuickCaptureFileChange}
      />
    </div>
  );
};
