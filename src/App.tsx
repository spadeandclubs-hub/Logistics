import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { RefreshCw, AlertTriangle, FileSpreadsheet, FolderOpen, CheckCircle2 } from 'lucide-react';
import {
  auth,
  getWorkspaceAccessToken,
  isWorkspaceAuthError,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
  subscribeWorkspaceTokenChange,
} from './firebase';
import {
  WorkspaceConnectionConfig,
  discoverExistingWorkspace,
  initializeWorkspaceSheetsAndDrive,
  fetchWorkspaceSnapshotFromSheets,
  upsertTeamMemberSheet,
  upsertTeamMembersBatchSheet,
  deleteTeamMemberSheet,
  upsertDeliveryRouteSheet,
  upsertDeliveryRoutesBatchSheet,
  deleteDeliveryRouteSheet,
  upsertCompanySheet,
  upsertCompaniesBatchSheet,
  deleteCompanySheet,
  resetWorkspaceSheets,
  shareWorkspaceWithEmails,
} from './services/googleWorkspaceSync';
import {
  offloadDataUrlToLocalRef,
  saveOfflineSnapshotIdb,
  loadOfflineSnapshotIdb,
} from './services/routeMediaStore';
import { clearStoredAuthSession } from './services/authService';
import {
  safeLocalStorageGet,
  safeLocalStorageSet,
  safeLocalStorageRemove,
  compactTeamMembersForLocalStorage,
  compactRoutesForLocalStorage,
} from './utils/safeStorage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginPage } from './components/LoginPage';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { TeamInfo } from './components/TeamInfo';
import { CompanyDatabase } from './components/CompanyDatabase';
import { ScheduledRoutes } from './components/ScheduledRoutes';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  WorkspaceConfirmModal,
  WorkspaceConfirmRequest,
} from './components/WorkspaceConfirmModal';
import { WorkspaceSettingsModal } from './components/WorkspaceSettingsModal';
import {
  TeamMember,
  DeliveryRoute,
  CompanyRecord,
  ADMIN_EMAIL,
  UserRolePosition,
  isAllowedGmailEmail,
  normalizeDeliveryRemark,
  mapTeamPositionToUserRolePosition,
} from './types/logistics';
import { syncCompaniesFromRoutes } from './utils/companyDb';
import { INITIAL_TEAM_MEMBERS, INITIAL_DELIVERY_ROUTES } from './data/mockData';
import { initKeepAlive } from './utils/keepAlive';
import {
  getMatchedTeamMemberIds,
  isRouteAssignedToUser,
  personNamesMatch,
} from './utils/personnelMatch';
import {
  createTeamMemberFromGmailUser,
  getGmailTeamMemberId,
} from './utils/teamPlaceholders';

const TEAM_STORAGE_KEY = 'nti_logistics_team_v1';
const ROUTES_STORAGE_KEY = 'nti_logistics_routes_v1';
const COMPANIES_STORAGE_KEY = 'nti_logistics_companies_v1';
const USER_EMAIL_STORAGE_KEY = 'nti_logistics_user_email_v1';
const USER_POSITION_STORAGE_KEY = 'nti_logistics_user_pos_v1';
const ACTIVE_TAB_SESSION_KEY = 'nti_active_tab_v1';

const isLocalMediaUploadNeeded = (val?: string): boolean =>
  Boolean(val && (val.startsWith('data:') || val.startsWith('media://')));

export default function App() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'team' | 'companies' | 'routes'>(() => {
    try {
      const saved = sessionStorage.getItem(ACTIVE_TAB_SESSION_KEY);
      if (saved === 'dashboard' || saved === 'team' || saved === 'companies' || saved === 'routes') {
        return saved;
      }
    } catch {
      // ignore sessionStorage access errors
    }
    return 'dashboard';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(ACTIVE_TAB_SESSION_KEY, activeTab);
    } catch {
      // ignore sessionStorage write errors
    }
  }, [activeTab]);

  const [highlightedRouteId, setHighlightedRouteId] = useState<string | null>(null);
  const [isAwake, setIsAwake] = useState(true);

  // Firebase Auth & Google Workspace (Sheets + Drive) Sync state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [workspaceConfig, setWorkspaceConfig] = useState<WorkspaceConnectionConfig | null>(null);
  const [needsWorkspaceInit, setNeedsWorkspaceInit] = useState(false);
  const [isWorkspaceSettingsOpen, setIsWorkspaceSettingsOpen] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<'local' | 'syncing' | 'synced' | 'error'>('local');
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [syncSessionNonce, setSyncSessionNonce] = useState(0);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [cloudMembersSyncedFromServer, setCloudMembersSyncedFromServer] = useState(false);

  const dirtyRouteIdsRef = useRef<Set<string>>(new Set());
  const dirtyMemberIdsRef = useRef<Set<string>>(new Set());
  const dirtyCompanyIdsRef = useRef<Set<string>>(new Set());
  const [dirtyCount, setDirtyCount] = useState(0);
  const hasHydratedCloudRef = useRef(false);

  const refreshDirtyCount = useCallback(() => {
    setDirtyCount(
      dirtyRouteIdsRef.current.size +
        dirtyMemberIdsRef.current.size +
        dirtyCompanyIdsRef.current.size
    );
  }, []);

  // Mandatory explicit confirmation modal queue for all Google Sheets / Drive mutations
  const [pendingConfirm, setPendingConfirm] = useState<{
    request: WorkspaceConfirmRequest;
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const confirmQueueRef = useRef<
    Array<{ request: WorkspaceConfirmRequest; resolve: (confirmed: boolean) => void }>
  >([]);

  const showNextConfirmIfIdle = useCallback(() => {
    setPendingConfirm((curr) => {
      if (curr) return curr;
      const next = confirmQueueRef.current.shift() || null;
      return next;
    });
  }, []);

  const requestWorkspaceConfirm = useCallback(
    (request: WorkspaceConfirmRequest): Promise<boolean> => {
      return new Promise<boolean>((resolve) => {
        confirmQueueRef.current.push({ request, resolve });
        showNextConfirmIfIdle();
      });
    },
    [showNextConfirmIfIdle]
  );

  const handleConfirmModalResolve = useCallback(
    (confirmed: boolean) => {
      setPendingConfirm((curr) => {
        if (curr) {
          curr.resolve(confirmed);
        }
        return confirmQueueRef.current.shift() || null;
      });
    },
    []
  );

  // Subscribe to in-memory OAuth token changes
  useEffect(() => {
    return subscribeWorkspaceTokenChange((nextToken) => {
      setWorkspaceToken(nextToken);
    });
  }, []);

  // Initialize 24/7 Keep-Alive heartbeat and screen wake lock
  useEffect(() => {
    const cleanup = initKeepAlive((awake) => setIsAwake(awake));
    return cleanup;
  }, []);

  // Clear any legacy non-Gmail session storage on load
  useEffect(() => {
    clearStoredAuthSession();
  }, []);

  // Current active user email (verified @gmail.com)
  const [currentUserEmail, setCurrentUserEmail] = useState<string>(() => {
    const saved = safeLocalStorageGet(USER_EMAIL_STORAGE_KEY);
    return isAllowedGmailEmail(saved) ? saved!.trim().toLowerCase() : '';
  });

  // Current active staff position (Admin, Driver, Del. Staff, or Hybrid)
  const [currentUserPosition, setCurrentUserPosition] = useState<UserRolePosition>(() => {
    const saved = safeLocalStorageGet(USER_POSITION_STORAGE_KEY);
    if (saved === 'Admin' || saved === 'Driver' || saved === 'Del. Staff' || saved === 'Hybrid') {
      return saved;
    }
    return 'Driver';
  });

  // Listen to Firebase Auth state and enforce verified @gmail.com accounts only
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const emailLower = (user.email || '').trim().toLowerCase();
        if (!user.emailVerified || !isAllowedGmailEmail(emailLower)) {
          try {
            await signOutGoogleWorkspace();
          } catch (err) {
            console.error('Failed to sign out non-Gmail account:', err);
          }
          setFirebaseUser(null);
          setWorkspaceConfig(null);
          setCloudMembersSyncedFromServer(false);
          setCloudStatus('local');
          setCloudError(
            'Only @gmail.com Google accounts are allowed to sign in. Please choose a valid Gmail account.'
          );
          setAuthReady(true);
          return;
        }

        setFirebaseUser(user);
        setAuthReady(true);
        setCurrentUserEmail(emailLower);
        if (emailLower === ADMIN_EMAIL.toLowerCase()) {
          setCurrentUserPosition('Admin');
        } else {
          setCurrentUserPosition((prev) => (prev === 'Admin' ? 'Driver' : prev));
        }
      } else {
        setFirebaseUser(null);
        setWorkspaceConfig(null);
        setNeedsWorkspaceInit(false);
        setCloudMembersSyncedFromServer(false);
        setAuthReady(true);
        setCloudStatus('local');
      }
    });
    return () => unsub();
  }, []);

  // Team Members State with compact localStorage + full IndexedDB persistence
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    const saved = safeLocalStorageGet(TEAM_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {
        console.error('Failed to parse saved team members:', e);
      }
    }
    return INITIAL_TEAM_MEMBERS;
  });

  // Delivery Routes State with compact localStorage + full IndexedDB persistence
  const [deliveryRoutes, setDeliveryRoutes] = useState<DeliveryRoute[]>(() => {
    const saved = safeLocalStorageGet(ROUTES_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as DeliveryRoute[];
        return Array.isArray(parsed)
          ? parsed.map((r) => ({ ...r, remarks: normalizeDeliveryRemark(r.remarks) }))
          : INITIAL_DELIVERY_ROUTES;
      } catch (e) {
        console.error('Failed to parse saved delivery routes:', e);
      }
    }
    return INITIAL_DELIVERY_ROUTES;
  });

  // Company Database State
  const [companies, setCompanies] = useState<CompanyRecord[]>(() => {
    let initialCompanies: CompanyRecord[] = [];
    const saved = safeLocalStorageGet(COMPANIES_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          initialCompanies = parsed;
        }
      } catch (e) {
        console.error('Failed to parse saved companies:', e);
      }
    }
    if (initialCompanies.length === 0) {
      return syncCompaniesFromRoutes(deliveryRoutes, []).nextCompanies;
    }
    return initialCompanies;
  });

  // Restore full local snapshots from IndexedDB on load
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [idbMembers, idbRoutes, idbCompanies] = await Promise.all([
        loadOfflineSnapshotIdb<TeamMember[]>('team_v1'),
        loadOfflineSnapshotIdb<DeliveryRoute[]>('routes_v1'),
        loadOfflineSnapshotIdb<CompanyRecord[]>('companies_v1'),
      ]);
      if (cancelled || hasHydratedCloudRef.current) return;
      if (Array.isArray(idbMembers) && idbMembers.length > 0) {
        setTeamMembers(idbMembers);
      }
      if (Array.isArray(idbRoutes) && idbRoutes.length > 0) {
        setDeliveryRoutes(
          idbRoutes.map((r) => ({ ...r, remarks: normalizeDeliveryRemark(r.remarks) }))
        );
      }
      if (Array.isArray(idbCompanies) && idbCompanies.length > 0) {
        setCompanies(idbCompanies);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const latestLocalMembersRef = useRef(teamMembers);
  const latestLocalRoutesRef = useRef(deliveryRoutes);
  const latestLocalCompaniesRef = useRef(companies);
  latestLocalMembersRef.current = teamMembers;
  latestLocalRoutesRef.current = deliveryRoutes;
  latestLocalCompaniesRef.current = companies;

  // Save full teamMembers to IndexedDB and compact copy to localStorage
  useEffect(() => {
    void saveOfflineSnapshotIdb('team_v1', teamMembers);
    const compactMembers = compactTeamMembersForLocalStorage(teamMembers);
    safeLocalStorageSet(TEAM_STORAGE_KEY, JSON.stringify(compactMembers));
  }, [teamMembers]);

  // Offload embedded data: media to IndexedDB and store compact routes in localStorage
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const offloadedRoutes = await Promise.all(
          deliveryRoutes.map(async (r) => ({
            ...r,
            deliveryPictures: Array.isArray(r.deliveryPictures)
              ? await Promise.all(
                  r.deliveryPictures
                    .filter((p): p is string => typeof p === 'string' && p.length > 0)
                    .map((p) =>
                      p.startsWith('data:') ? offloadDataUrlToLocalRef(p, r.id, 'pic') : p
                    )
                )
              : [],
            uploadedDocuments: Array.isArray(r.uploadedDocuments)
              ? await Promise.all(
                  r.uploadedDocuments
                    .filter((d): d is string => typeof d === 'string' && d.length > 0)
                    .map((d) =>
                      d.startsWith('data:') ? offloadDataUrlToLocalRef(d, r.id, 'doc') : d
                    )
                )
              : undefined,
          }))
        );
        if (cancelled) return;
        await saveOfflineSnapshotIdb('routes_v1', offloadedRoutes);
        const compactRoutes = compactRoutesForLocalStorage(offloadedRoutes);
        safeLocalStorageSet(ROUTES_STORAGE_KEY, JSON.stringify(compactRoutes));
      } catch (err) {
        console.warn('Route local cache persistence warning:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deliveryRoutes]);

  useEffect(() => {
    void saveOfflineSnapshotIdb('companies_v1', companies);
    safeLocalStorageSet(COMPANIES_STORAGE_KEY, JSON.stringify(companies));
  }, [companies]);

  const isAdminAccount = currentUserEmail.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const formatWorkspaceError = useCallback(
    (err: unknown, fallback: string): string => {
      const msg = err instanceof Error ? err.message : String(err || '');
      if (isWorkspaceAuthError(err)) {
        return 'Google Sheets & Drive access token expired or needs sign-in. Click "Sign in with Google" to reconnect.';
      }
      return msg || fallback;
    },
    []
  );

  // Read-only Google Sheets discovery & hydration when Firebase user + OAuth token exist
  const loadFromGoogleSheets = useCallback(
    async (token: string) => {
      setCloudStatus('syncing');
      setCloudError(null);
      try {
        const discovered = await discoverExistingWorkspace(token);
        if (!discovered.config || discovered.needsInitialization) {
          setWorkspaceConfig(discovered.config);
          setNeedsWorkspaceInit(true);
          setCloudStatus('local');
          return;
        }

        setWorkspaceConfig(discovered.config);
        setNeedsWorkspaceInit(false);

        const snapshot = await fetchWorkspaceSnapshotFromSheets(token, discovered.config);
        hasHydratedCloudRef.current = true;
        setCloudMembersSyncedFromServer(true);

        if (snapshot.teamMembers.length > 0 || snapshot.hasTeamHeader) {
          setTeamMembers(snapshot.teamMembers);
        }
        if (snapshot.deliveryRoutes.length > 0 || snapshot.hasRouteHeader) {
          setDeliveryRoutes(snapshot.deliveryRoutes);
        }
        if (snapshot.companies.length > 0) {
          setCompanies(snapshot.companies);
        } else if (snapshot.deliveryRoutes.length > 0) {
          const derived = syncCompaniesFromRoutes(snapshot.deliveryRoutes, []).nextCompanies;
          if (derived.length > 0) setCompanies(derived);
        }

        setCloudStatus('synced');
      } catch (err) {
        console.error('Google Sheets read failed:', err);
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Unable to read from Google Sheets.'));
      }
    },
    [formatWorkspaceError]
  );

  useEffect(() => {
    if (!authReady || !firebaseUser || !workspaceToken || !isAllowedGmailEmail(firebaseUser.email)) {
      return;
    }
    void loadFromGoogleSheets(workspaceToken);
  }, [authReady, firebaseUser, workspaceToken, syncSessionNonce, loadFromGoogleSheets]);

  const activeMatchEmail = useMemo(() => {
    if (isAdminAccount) return '';
    const candidate = firebaseUser?.email || currentUserEmail;
    return isAllowedGmailEmail(candidate) ? candidate.trim().toLowerCase() : '';
  }, [isAdminAccount, firebaseUser?.email, currentUserEmail]);

  const matchedActiveMember = useMemo(() => {
    if (isAdminAccount || !firebaseUser) return null;
    const targetUid = firebaseUser.uid;
    const gmailDocId = getGmailTeamMemberId(targetUid);
    const targetName = firebaseUser.displayName || '';

    return (
      teamMembers.find(
        (m) => m.registeredUserId === targetUid || m.id === gmailDocId
      ) ||
      teamMembers.find(
        (m) => activeMatchEmail && m.email && m.email.trim().toLowerCase() === activeMatchEmail
      ) ||
      teamMembers.find(
        (m) =>
          !m.registeredUserId &&
          (!m.email || !m.email.trim()) &&
          targetName &&
          personNamesMatch(targetName, m.fullName)
      ) ||
      null
    );
  }, [isAdminAccount, teamMembers, firebaseUser, activeMatchEmail]);

  const promptedGmailProfileRef = useRef<string | null>(null);

  // Prompt non-admin Gmail user (once per session) to save/link their profile into Google Sheets TeamMembers
  useEffect(() => {
    if (!firebaseUser) {
      promptedGmailProfileRef.current = null;
      return;
    }
    if (
      !authReady ||
      !workspaceToken ||
      !workspaceConfig ||
      needsWorkspaceInit ||
      !cloudMembersSyncedFromServer ||
      isAdminAccount ||
      !firebaseUser.emailVerified ||
      !isAllowedGmailEmail(firebaseUser.email)
    ) {
      return;
    }

    const gmailLower = firebaseUser.email!.trim().toLowerCase();
    const gmailPrefix = gmailLower.split('@')[0] || 'personnel';
    const displayName = (firebaseUser.displayName || '').trim();
    const photoUrl = (firebaseUser.photoURL || '').trim();
    const gmailDocId = getGmailTeamMemberId(firebaseUser.uid);

    const existing =
      teamMembers.find(
        (m) => m.registeredUserId === firebaseUser.uid || m.id === gmailDocId
      ) ||
      teamMembers.find(
        (m) => m.email && m.email.trim().toLowerCase() === gmailLower
      ) ||
      teamMembers.find(
        (m) =>
          !m.registeredUserId &&
          (!m.email || !m.email.trim()) &&
          displayName &&
          personNamesMatch(displayName, m.fullName)
      );

    let candidateMember: TeamMember | null = null;
    let actionDesc = '';

    if (existing) {
      const shouldUpgradePhoto =
        Boolean(photoUrl) &&
        (!existing.photoRef || existing.photoRef.startsWith('data:image/svg+xml'));
      const needsEmail = !existing.email || existing.email.trim().toLowerCase() !== gmailLower;
      const needsUid = existing.registeredUserId !== firebaseUser.uid;
      const needsUsername = !existing.username && Boolean(gmailPrefix);

      if (needsEmail || needsUid || needsUsername || shouldUpgradePhoto) {
        candidateMember = {
          ...existing,
          registeredUserId: firebaseUser.uid,
          username: existing.username || gmailPrefix,
          email: gmailLower,
          photoRef: shouldUpgradePhoto ? photoUrl : existing.photoRef,
        };
        actionDesc = `Update existing Logistics Team Info row for "${existing.fullName}" in Google Sheets with your Gmail (${gmailLower})?`;
      }
    } else {
      candidateMember = createTeamMemberFromGmailUser({
        uid: firebaseUser.uid,
        email: gmailLower,
        displayName: firebaseUser.displayName,
        photoURL: firebaseUser.photoURL,
      });
      actionDesc = `Add your Gmail profile (${gmailLower}) to the "TeamMembers" tab in Google Sheets?`;
    }

    if (!candidateMember) return;
    const promptKey = `${firebaseUser.uid}:${candidateMember.id}:${gmailLower}`;
    if (promptedGmailProfileRef.current === promptKey) return;
    promptedGmailProfileRef.current = promptKey;

    const targetMember = candidateMember;
    void (async () => {
      const ok = await requestWorkspaceConfirm({
        title: 'Save Gmail Profile to Google Sheets?',
        description: actionDesc,
        targetSummary: `Spreadsheet: ${workspaceConfig.spreadsheetTitle} · Tab: TeamMembers`,
        confirmLabel: 'Save Profile',
      });
      if (!ok) return;

      setCloudStatus('syncing');
      try {
        const saved = await upsertTeamMemberSheet(workspaceToken, workspaceConfig, targetMember);
        setTeamMembers((prev) =>
          prev.some((m) => m.id === saved.id)
            ? prev.map((m) => (m.id === saved.id ? saved : m))
            : [saved, ...prev]
        );
        setCloudStatus('synced');
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to save Gmail user to Google Sheets.'));
      }
    })();
  }, [
    authReady,
    firebaseUser,
    workspaceToken,
    workspaceConfig,
    needsWorkspaceInit,
    cloudMembersSyncedFromServer,
    isAdminAccount,
    teamMembers,
    requestWorkspaceConfirm,
    formatWorkspaceError,
  ]);

  const lastSyncedMemberPosRef = useRef<{ memberId: string; position: string } | null>(null);

  useEffect(() => {
    if (isAdminAccount || !matchedActiveMember) {
      if (isAdminAccount) lastSyncedMemberPosRef.current = null;
      return;
    }

    const mappedRolePos = mapTeamPositionToUserRolePosition(matchedActiveMember.position);
    const prevSynced = lastSyncedMemberPosRef.current;
    if (
      !prevSynced ||
      prevSynced.memberId !== matchedActiveMember.id ||
      prevSynced.position !== matchedActiveMember.position
    ) {
      lastSyncedMemberPosRef.current = {
        memberId: matchedActiveMember.id,
        position: matchedActiveMember.position,
      };
      setCurrentUserPosition(mappedRolePos);
    }
  }, [matchedActiveMember, isAdminAccount]);

  useEffect(() => {
    safeLocalStorageSet(USER_EMAIL_STORAGE_KEY, currentUserEmail);
    if (currentUserEmail.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
      setCurrentUserPosition('Admin');
    }
  }, [currentUserEmail]);

  useEffect(() => {
    safeLocalStorageSet(USER_POSITION_STORAGE_KEY, currentUserPosition);
  }, [currentUserPosition]);

  const handleSignInWithGoogle = async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setCloudError(null);
    setCloudNotice(null);
    try {
      const { user, accessToken } = await signInWithGoogleWorkspace();
      const signedEmail = (user?.email || '').trim().toLowerCase();
      if (!user?.emailVerified || !isAllowedGmailEmail(signedEmail)) {
        await signOutGoogleWorkspace();
        setFirebaseUser(null);
        setCloudStatus('error');
        setCloudError(
          'Only @gmail.com Google accounts are allowed to sign in. Please choose a valid Gmail account.'
        );
        return;
      }
      if (!accessToken) {
        setCloudStatus('error');
        setCloudError(
          'Signed in with Gmail, but Google Sheets & Drive permission was not granted. Please tap Sign in with Google again and allow Sheets & Drive access.'
        );
      }
    } catch (err: any) {
      const code = String(err?.code || '');
      const rawMessage = String(err?.message || '');
      const lowerCombined = `${code} ${rawMessage}`.toLowerCase();

      if (lowerCombined.includes('access_denied') || lowerCombined.includes('403')) {
        setCloudStatus('error');
        setCloudError(
          'Access blocked by Google (Error 403: access_denied). Add your @gmail.com account under Test users in Google Cloud Audience settings below, then try again.'
        );
        return;
      }

      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        const msg =
          'Google sign-in popup was closed before completing. If Google showed "Error 403: access_denied", add your @gmail.com account under Test users in Google Cloud Audience settings below and try again.';
        setCloudStatus(workspaceConfig && getWorkspaceAccessToken() ? 'synced' : 'local');
        if (!auth.currentUser) {
          setCloudError(msg);
        } else {
          setCloudNotice(msg);
        }
        return;
      }
      if (code === 'auth/popup-blocked') {
        setCloudStatus('error');
        setCloudError(
          'Sign-in popup was blocked by your browser. Please allow popups for this site and tap Sign in with Google again.'
        );
        return;
      }
      console.warn('Google Sign-In did not complete:', err);
      setCloudStatus('error');
      setCloudError(err?.message || 'Google Sign-In failed.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleLogoutAll = async () => {
    try {
      clearStoredAuthSession();
      await signOutGoogleWorkspace();
      setFirebaseUser(null);
      setWorkspaceConfig(null);
      setNeedsWorkspaceInit(false);
      setCloudMembersSyncedFromServer(false);
      setCloudStatus('local');
      setCloudError(null);
      setCloudNotice(null);
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  const handleInitializeWorkspace = useCallback(
    async (explicitSpreadsheetId?: string) => {
      const token = getWorkspaceAccessToken();
      if (!token) {
        await handleSignInWithGoogle();
        return;
      }

      const confirmed = await requestWorkspaceConfirm({
        title: explicitSpreadsheetId
          ? 'Connect & Configure Shared Google Sheet?'
          : 'Create NTI Google Sheet & Drive Folder?',
        description: explicitSpreadsheetId
          ? 'This will inspect the linked Google Spreadsheet, add any missing NTI Logistics tabs (TeamMembers, DeliveryRoutes, Companies, WorkspaceMeta), create a Media folder in Google Drive if needed, and populate empty tabs.'
          : 'This will create the "NTI Logistics Operations" folder, "NTI Logistics Media" subfolder in Google Drive, and the "NTI Logistics Database" Google Spreadsheet with your current records and photos.',
        targetSummary: explicitSpreadsheetId
          ? `Target Spreadsheet ID: ${explicitSpreadsheetId}`
          : 'Drive Folder: NTI Logistics Operations · Spreadsheet: NTI Logistics Database',
        confirmLabel: explicitSpreadsheetId ? 'Connect & Setup' : 'Create in Google Drive & Sheets',
      });
      if (!confirmed) return;

      setCloudStatus('syncing');
      setCloudError(null);
      try {
        const config = await initializeWorkspaceSheetsAndDrive(token, {
          explicitSpreadsheetId,
          seedMembers: latestLocalMembersRef.current,
          seedRoutes: latestLocalRoutesRef.current,
          seedCompanies: latestLocalCompaniesRef.current,
        });
        setWorkspaceConfig(config);
        setNeedsWorkspaceInit(false);

        const snapshot = await fetchWorkspaceSnapshotFromSheets(token, config);
        hasHydratedCloudRef.current = true;
        setCloudMembersSyncedFromServer(true);
        if (snapshot.teamMembers.length > 0) setTeamMembers(snapshot.teamMembers);
        if (snapshot.deliveryRoutes.length > 0) setDeliveryRoutes(snapshot.deliveryRoutes);
        if (snapshot.companies.length > 0) setCompanies(snapshot.companies);

        setCloudStatus('synced');
        setCloudNotice('Connected to Google Sheets & Google Drive.');
      } catch (err) {
        setCloudStatus('error');
        const msg = formatWorkspaceError(err, 'Failed to initialize Google Sheets & Drive.');
        setCloudError(msg);
        throw new Error(msg);
      }
    },
    [requestWorkspaceConfirm, formatWorkspaceError]
  );

  // Ensure token + configured Google Sheet exist before mutating Workspace data
  const ensureWorkspaceReadyForMutation = useCallback(async (): Promise<{
    token: string;
    config: WorkspaceConnectionConfig;
  }> => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setIsWorkspaceSettingsOpen(true);
      throw new Error(
        'Please click "Sign in with Google" to reconnect Google Sheets & Drive before saving changes.'
      );
    }
    if (!workspaceConfig || needsWorkspaceInit) {
      setIsWorkspaceSettingsOpen(true);
      throw new Error(
        'Please create or link your Google Sheet first in the Google Sheets & Drive Database dialog.'
      );
    }
    return { token, config: workspaceConfig };
  }, [workspaceConfig, needsWorkspaceInit]);

  const handleForcePushDirty = useCallback(async () => {
    const { token, config } = await ensureWorkspaceReadyForMutation();

    const dirtyRoutes = deliveryRoutes.filter((r) => dirtyRouteIdsRef.current.has(r.id));
    const dirtyMembers = teamMembers.filter((m) => dirtyMemberIdsRef.current.has(m.id));
    const dirtyCompanies = companies.filter((c) => dirtyCompanyIdsRef.current.has(c.id));

    const pushAll =
      dirtyRoutes.length === 0 && dirtyMembers.length === 0 && dirtyCompanies.length === 0;
    const targetRoutes = pushAll ? deliveryRoutes : dirtyRoutes;
    const targetMembers = pushAll ? teamMembers : dirtyMembers;
    const targetCompanies = pushAll ? companies : dirtyCompanies;

    const ok = await requestWorkspaceConfirm({
      title: pushAll ? 'Push All Local Data to Google Sheets?' : 'Push Pending Changes to Google Sheets?',
      description: `This will upload any pending photos/documents to Google Drive and update ${targetMembers.length} team member(s), ${targetRoutes.length} route(s), and ${targetCompanies.length} company record(s) in Google Sheets.`,
      targetSummary: `Spreadsheet: ${config.spreadsheetTitle} (${config.spreadsheetId})`,
      confirmLabel: 'Push to Google Sheets',
    });
    if (!ok) return;

    setCloudStatus('syncing');
    setCloudError(null);
    try {
      if (targetMembers.length > 0) {
        const savedMembers = await upsertTeamMembersBatchSheet(token, config, targetMembers);
        const map = new Map(savedMembers.map((m) => [m.id, m]));
        setTeamMembers((prev) => prev.map((m) => map.get(m.id) || m));
        targetMembers.forEach((m) => dirtyMemberIdsRef.current.delete(m.id));
      }
      if (targetRoutes.length > 0) {
        const savedRoutes = await upsertDeliveryRoutesBatchSheet(token, config, targetRoutes);
        const map = new Map(savedRoutes.map((r) => [r.id, r]));
        setDeliveryRoutes((prev) => prev.map((r) => map.get(r.id) || r));
        targetRoutes.forEach((r) => dirtyRouteIdsRef.current.delete(r.id));
      }
      if (targetCompanies.length > 0) {
        await upsertCompaniesBatchSheet(token, config, targetCompanies);
        targetCompanies.forEach((c) => dirtyCompanyIdsRef.current.delete(c.id));
      }
      refreshDirtyCount();
      setCloudStatus('synced');
      setCloudNotice('Synced local changes to Google Sheets & Drive.');
    } catch (err) {
      setCloudStatus('error');
      const msg = formatWorkspaceError(err, 'Failed to push changes to Google Sheets.');
      setCloudError(msg);
      throw new Error(msg);
    }
  }, [
    ensureWorkspaceReadyForMutation,
    deliveryRoutes,
    teamMembers,
    companies,
    requestWorkspaceConfirm,
    refreshDirtyCount,
    formatWorkspaceError,
  ]);

  const handleForceCloudResync = async () => {
    if (!firebaseUser || !getWorkspaceAccessToken()) {
      await handleSignInWithGoogle();
      return;
    }
    if (!workspaceConfig || needsWorkspaceInit) {
      setIsWorkspaceSettingsOpen(true);
      return;
    }

    if (
      dirtyRouteIdsRef.current.size > 0 ||
      dirtyMemberIdsRef.current.size > 0 ||
      dirtyCompanyIdsRef.current.size > 0
    ) {
      try {
        await handleForcePushDirty();
      } catch {
        // error already surfaced
      }
      return;
    }

    setCloudError(null);
    setCloudNotice(null);
    setSyncSessionNonce((n) => n + 1);
  };

  // Reset to default seed data (requires explicit confirmation)
  const handleResetData = () => {
    void (async () => {
      const token = getWorkspaceAccessToken();
      const confirmed = await requestWorkspaceConfirm({
        title: 'Reset All Logistics Data to Default Seed?',
        description:
          token && workspaceConfig
            ? 'This will overwrite TeamMembers, DeliveryRoutes, and Companies in your Google Sheet and clear local device caches back to default demo records.'
            : 'This will clear local device caches and reset records back to default demo data.',
        targetSummary: workspaceConfig
          ? `Spreadsheet: ${workspaceConfig.spreadsheetTitle} (${workspaceConfig.spreadsheetId})`
          : 'Local device storage',
        confirmLabel: 'Reset All Data',
        tone: 'danger',
      });
      if (!confirmed) return;

      const defaultCompanies = syncCompaniesFromRoutes(INITIAL_DELIVERY_ROUTES, []).nextCompanies;
      setTeamMembers(INITIAL_TEAM_MEMBERS);
      setDeliveryRoutes(INITIAL_DELIVERY_ROUTES);
      setCompanies(defaultCompanies);
      safeLocalStorageRemove(TEAM_STORAGE_KEY);
      safeLocalStorageRemove(ROUTES_STORAGE_KEY);
      safeLocalStorageRemove(COMPANIES_STORAGE_KEY);
      void saveOfflineSnapshotIdb('team_v1', null);
      void saveOfflineSnapshotIdb('routes_v1', null);
      void saveOfflineSnapshotIdb('companies_v1', null);
      dirtyRouteIdsRef.current.clear();
      dirtyMemberIdsRef.current.clear();
      dirtyCompanyIdsRef.current.clear();
      refreshDirtyCount();

      if (token && workspaceConfig) {
        setCloudStatus('syncing');
        try {
          await resetWorkspaceSheets(
            token,
            workspaceConfig,
            INITIAL_TEAM_MEMBERS,
            INITIAL_DELIVERY_ROUTES,
            defaultCompanies
          );
          setCloudStatus('synced');
          setCloudNotice('Reset Google Sheets database to default seed records.');
        } catch (err) {
          setCloudStatus('error');
          setCloudError(formatWorkspaceError(err, 'Google Sheets reset failed.'));
        }
      }
    })();
  };

  // Team Member Actions (confirmed before mutating Google Sheets & Drive)
  const handleAddMember = (newMember: TeamMember) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const mediaUploads = [
          newMember.photoRef,
          newMember.companyId,
          newMember.companyIdBack,
          newMember.validGovId,
          newMember.validGovIdBack,
        ].filter(isLocalMediaUploadNeeded).length;

        const ok = await requestWorkspaceConfirm({
          title: 'Add Team Member to Google Sheets?',
          description: `Add "${newMember.fullName}" (${newMember.position}) to the TeamMembers tab in Google Sheets${
            mediaUploads > 0 ? ` and upload ${mediaUploads} photo/ID image(s) to Google Drive` : ''
          }?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: TeamMembers`,
          confirmLabel: 'Save Member',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        const saved = await upsertTeamMemberSheet(token, config, newMember);
        setTeamMembers((prev) => [saved, ...prev]);
        dirtyMemberIdsRef.current.delete(saved.id);
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to save new team member.'));
      }
    })();
  };

  const handleUpdateMember = (updatedMember: TeamMember) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const cleanedEmail = updatedMember.email
          ? updatedMember.email.trim().toLowerCase()
          : undefined;
        const normalizedUpdatedMember: TeamMember = {
          ...updatedMember,
          email: cleanedEmail,
        };

        const affectedRoutes: DeliveryRoute[] = [];
        latestLocalRoutesRef.current.forEach((r) => {
          let changed = false;
          let driverName = r.assignedDriverName;
          let staffName = r.assignedStaffName;

          if (r.assignedDriverId === normalizedUpdatedMember.id) {
            driverName = normalizedUpdatedMember.fullName;
            changed = true;
          }
          if (r.assignedStaffId === normalizedUpdatedMember.id) {
            staffName = normalizedUpdatedMember.fullName;
            changed = true;
          }
          if (changed) {
            affectedRoutes.push({
              ...r,
              assignedDriverName: driverName,
              assignedStaffName: staffName,
              updatedAt: new Date().toISOString(),
            });
          }
        });

        const mediaUploads = [
          normalizedUpdatedMember.photoRef,
          normalizedUpdatedMember.companyId,
          normalizedUpdatedMember.companyIdBack,
          normalizedUpdatedMember.validGovId,
          normalizedUpdatedMember.validGovIdBack,
        ].filter(isLocalMediaUploadNeeded).length;

        const ok = await requestWorkspaceConfirm({
          title: 'Update Team Member in Google Sheets?',
          description: `Update "${normalizedUpdatedMember.fullName}" (${normalizedUpdatedMember.position}) in TeamMembers${
            mediaUploads > 0 ? ` and upload ${mediaUploads} updated photo/ID image(s) to Google Drive` : ''
          }${affectedRoutes.length > 0 ? `, plus update ${affectedRoutes.length} assigned route(s)` : ''}?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: TeamMembers`,
          confirmLabel: 'Save Changes',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        const savedMember = await upsertTeamMemberSheet(token, config, normalizedUpdatedMember);
        setTeamMembers((prev) =>
          prev.map((m) => (m.id === savedMember.id ? savedMember : m))
        );

        if (affectedRoutes.length > 0) {
          const savedRoutes = await upsertDeliveryRoutesBatchSheet(token, config, affectedRoutes);
          const routeMap = new Map(savedRoutes.map((r) => [r.id, r]));
          setDeliveryRoutes((prev) => prev.map((r) => routeMap.get(r.id) || r));
        }

        dirtyMemberIdsRef.current.delete(savedMember.id);
        affectedRoutes.forEach((r) => dirtyRouteIdsRef.current.delete(r.id));
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to update team member in Google Sheets.'));
      }
    })();
  };

  const handleDeleteMember = (id: string) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const target = latestLocalMembersRef.current.find((m) => m.id === id);
        const ok = await requestWorkspaceConfirm({
          title: 'Delete Team Member from Google Sheets?',
          description: `Remove "${target?.fullName || id}" from the TeamMembers tab in Google Sheets and delete any uploaded Drive credentials for this member?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: TeamMembers`,
          confirmLabel: 'Delete Member',
          tone: 'danger',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        await deleteTeamMemberSheet(token, config, target || { id });
        setTeamMembers((prev) => prev.filter((m) => m.id !== id));
        dirtyMemberIdsRef.current.delete(id);
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to delete team member in Google Sheets.'));
      }
    })();
  };

  // Manual Company DB Sync from Routes (with explicit confirmation)
  const handleSyncCompaniesFromRoutesAction = useCallback(async (): Promise<number> => {
    const { nextCompanies, changedCompanies } = syncCompaniesFromRoutes(
      latestLocalRoutesRef.current,
      latestLocalCompaniesRef.current
    );
    if (changedCompanies.length === 0) return 0;

    try {
      const { token, config } = await ensureWorkspaceReadyForMutation();
      const ok = await requestWorkspaceConfirm({
        title: 'Sync Companies to Google Sheets?',
        description: `Save ${changedCompanies.length} newly discovered or updated company record(s) from delivery routes into the Companies tab in Google Sheets?`,
        targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: Companies`,
        items: changedCompanies.slice(0, 8).map((c) => c.companyName),
        confirmLabel: 'Sync Companies',
      });
      if (!ok) return 0;

      setCloudStatus('syncing');
      await upsertCompaniesBatchSheet(token, config, changedCompanies);
      setCompanies(nextCompanies);
      changedCompanies.forEach((c) => dirtyCompanyIdsRef.current.delete(c.id));
      refreshDirtyCount();
      setCloudStatus('synced');
      setCloudError(null);
      return changedCompanies.length;
    } catch (err) {
      setCloudStatus('error');
      setCloudError(formatWorkspaceError(err, 'Failed to sync companies to Google Sheets.'));
      return 0;
    }
  }, [ensureWorkspaceReadyForMutation, requestWorkspaceConfirm, refreshDirtyCount, formatWorkspaceError]);

  // Company Database Actions
  const handleAddCompany = (newCompany: CompanyRecord) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const ok = await requestWorkspaceConfirm({
          title: 'Add Company to Google Sheets?',
          description: `Add "${newCompany.companyName}" to the Companies tab in Google Sheets?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: Companies`,
          confirmLabel: 'Save Company',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        await upsertCompanySheet(token, config, newCompany);
        setCompanies((prev) => [...prev, newCompany]);
        dirtyCompanyIdsRef.current.delete(newCompany.id);
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to add company in Google Sheets.'));
      }
    })();
  };

  const handleUpdateCompany = (updatedCompany: CompanyRecord) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const ok = await requestWorkspaceConfirm({
          title: 'Update Company in Google Sheets?',
          description: `Update details for "${updatedCompany.companyName}" in the Companies tab in Google Sheets?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: Companies`,
          confirmLabel: 'Save Changes',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        await upsertCompanySheet(token, config, updatedCompany);
        setCompanies((prev) => prev.map((c) => (c.id === updatedCompany.id ? updatedCompany : c)));
        dirtyCompanyIdsRef.current.delete(updatedCompany.id);
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to update company in Google Sheets.'));
      }
    })();
  };

  const handleDeleteCompany = (id: string) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const target = latestLocalCompaniesRef.current.find((c) => c.id === id);
        const ok = await requestWorkspaceConfirm({
          title: 'Delete Company from Google Sheets?',
          description: `Delete "${target?.companyName || id}" from the Companies tab in Google Sheets?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: Companies`,
          confirmLabel: 'Delete Company',
          tone: 'danger',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        await deleteCompanySheet(token, config, id);
        setCompanies((prev) => prev.filter((c) => c.id !== id));
        dirtyCompanyIdsRef.current.delete(id);
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to delete company in Google Sheets.'));
      }
    })();
  };

  // Route Actions (confirmed before writing to Google Sheets & uploading media to Drive)
  const handleAddRoute = async (newRoute: DeliveryRoute): Promise<void> => {
    const { token, config } = await ensureWorkspaceReadyForMutation();
    const nowIso = new Date().toISOString();
    const routeToSave: DeliveryRoute = {
      ...newRoute,
      createdAt: newRoute.createdAt || nowIso,
      updatedAt: newRoute.updatedAt || nowIso,
    };

    const uploadMediaCount =
      (routeToSave.deliveryPictures || []).filter(isLocalMediaUploadNeeded).length +
      (routeToSave.uploadedDocuments || []).filter(isLocalMediaUploadNeeded).length;

    const { nextCompanies, changedCompanies } = syncCompaniesFromRoutes(
      [routeToSave],
      latestLocalCompaniesRef.current
    );

    const ok = await requestWorkspaceConfirm({
      title: 'Save New Delivery Route to Google Sheets?',
      description: `Add "${routeToSave.companyName}" (${routeToSave.scheduleDate}) to the DeliveryRoutes tab in Google Sheets${
        uploadMediaCount > 0
          ? ` and upload ${uploadMediaCount} photo/document file(s) to Google Drive`
          : ''
      }${changedCompanies.length > 0 ? ` (also updates ${changedCompanies.length} company entry)` : ''}?`,
      targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: DeliveryRoutes`,
      confirmLabel: 'Save Route',
    });
    if (!ok) {
      throw new Error('Save cancelled before writing to Google Sheets & Drive.');
    }

    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const savedRoute = await upsertDeliveryRouteSheet(token, config, routeToSave);
      setDeliveryRoutes((prev) => [savedRoute, ...prev]);
      if (changedCompanies.length > 0) {
        await upsertCompaniesBatchSheet(token, config, changedCompanies);
        setCompanies(nextCompanies);
      }
      dirtyRouteIdsRef.current.delete(savedRoute.id);
      refreshDirtyCount();
      setCloudStatus('synced');
    } catch (err) {
      const msg = formatWorkspaceError(err, 'Failed to save route to Google Sheets & Drive.');
      setCloudStatus('error');
      setCloudError(msg);
      throw new Error(msg);
    }
  };

  const handleAddRoutes = async (newRoutes: DeliveryRoute[]): Promise<void> => {
    if (newRoutes.length === 0) return;
    const { token, config } = await ensureWorkspaceReadyForMutation();
    const { nextCompanies, changedCompanies } = syncCompaniesFromRoutes(
      newRoutes,
      latestLocalCompaniesRef.current
    );

    const ok = await requestWorkspaceConfirm({
      title: `Import ${newRoutes.length} Route(s) to Google Sheets?`,
      description: `Add ${newRoutes.length} route record(s) to DeliveryRoutes in Google Sheets${
        changedCompanies.length > 0 ? ` and update ${changedCompanies.length} company record(s)` : ''
      }?`,
      targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: DeliveryRoutes`,
      items: newRoutes.slice(0, 8).map((r) => `${r.scheduleDate} · ${r.companyName}`),
      confirmLabel: `Save ${newRoutes.length} Route(s)`,
    });
    if (!ok) {
      throw new Error('Import cancelled before writing to Google Sheets.');
    }

    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const savedRoutes = await upsertDeliveryRoutesBatchSheet(token, config, newRoutes);
      setDeliveryRoutes((prev) => [...savedRoutes, ...prev]);
      if (changedCompanies.length > 0) {
        await upsertCompaniesBatchSheet(token, config, changedCompanies);
        setCompanies(nextCompanies);
      }
      savedRoutes.forEach((r) => dirtyRouteIdsRef.current.delete(r.id));
      refreshDirtyCount();
      setCloudStatus('synced');
    } catch (err) {
      const msg = formatWorkspaceError(err, 'Failed to import routes into Google Sheets.');
      setCloudStatus('error');
      setCloudError(msg);
      throw new Error(msg);
    }
  };

  const handleUpdateRoute = async (updatedRoute: DeliveryRoute): Promise<void> => {
    const { token, config } = await ensureWorkspaceReadyForMutation();
    const existingRoute = latestLocalRoutesRef.current.find((r) => r.id === updatedRoute.id);
    const withTimestamp: DeliveryRoute = {
      ...updatedRoute,
      createdAt: updatedRoute.createdAt || existingRoute?.createdAt || new Date().toISOString(),
      updatedAt: updatedRoute.updatedAt || new Date().toISOString(),
    };

    const uploadMediaCount =
      (withTimestamp.deliveryPictures || []).filter(isLocalMediaUploadNeeded).length +
      (withTimestamp.uploadedDocuments || []).filter(isLocalMediaUploadNeeded).length;

    const { nextCompanies, changedCompanies } = syncCompaniesFromRoutes(
      [withTimestamp],
      latestLocalCompaniesRef.current
    );

    const ok = await requestWorkspaceConfirm({
      title: 'Save Route Changes to Google Sheets?',
      description: `Update "${withTimestamp.companyName}" (${withTimestamp.scheduleDate}) in DeliveryRoutes${
        uploadMediaCount > 0
          ? ` and upload ${uploadMediaCount} new photo/document file(s) to Google Drive`
          : ''
      }${changedCompanies.length > 0 ? ` (plus ${changedCompanies.length} company update)` : ''}?`,
      targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: DeliveryRoutes`,
      confirmLabel: 'Confirm Update',
    });
    if (!ok) {
      throw new Error('Update cancelled before saving to Google Sheets & Drive.');
    }

    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const savedRoute = await upsertDeliveryRouteSheet(token, config, withTimestamp);
      setDeliveryRoutes((prev) =>
        prev.map((r) => (r.id === savedRoute.id ? savedRoute : r))
      );
      if (changedCompanies.length > 0) {
        await upsertCompaniesBatchSheet(token, config, changedCompanies);
        setCompanies(nextCompanies);
      }
      dirtyRouteIdsRef.current.delete(savedRoute.id);
      refreshDirtyCount();
      setCloudStatus('synced');
    } catch (err) {
      const msg = formatWorkspaceError(err, 'Failed to update route in Google Sheets & Drive.');
      setCloudStatus('error');
      setCloudError(msg);
      throw new Error(msg);
    }
  };

  const handleUpdateRoutesBatch = async (updatedRoutes: DeliveryRoute[]): Promise<void> => {
    if (updatedRoutes.length === 0) return;
    const { token, config } = await ensureWorkspaceReadyForMutation();
    const nowIso = new Date().toISOString();
    const normalizedBatch = updatedRoutes.map((r) => ({
      ...r,
      createdAt: r.createdAt || nowIso,
      updatedAt: r.updatedAt || nowIso,
    }));

    const ok = await requestWorkspaceConfirm({
      title: `Update ${normalizedBatch.length} Route(s) in Google Sheets?`,
      description: `Write batch updates for ${normalizedBatch.length} delivery route(s) in the DeliveryRoutes tab in Google Sheets?`,
      targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: DeliveryRoutes`,
      items: normalizedBatch.slice(0, 8).map((r) => `${r.scheduleDate} · ${r.companyName}`),
      confirmLabel: 'Confirm Batch Update',
    });
    if (!ok) {
      throw new Error('Batch update cancelled before writing to Google Sheets.');
    }

    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const savedBatch = await upsertDeliveryRoutesBatchSheet(token, config, normalizedBatch);
      const batchMap = new Map(savedBatch.map((r) => [r.id, r]));
      setDeliveryRoutes((prev) => prev.map((r) => batchMap.get(r.id) || r));
      savedBatch.forEach((r) => dirtyRouteIdsRef.current.delete(r.id));
      refreshDirtyCount();
      setCloudStatus('synced');
    } catch (err) {
      const msg = formatWorkspaceError(err, 'Failed to update routes batch in Google Sheets.');
      setCloudStatus('error');
      setCloudError(msg);
      throw new Error(msg);
    }
  };

  const handleDeleteRoute = (id: string) => {
    void (async () => {
      try {
        const { token, config } = await ensureWorkspaceReadyForMutation();
        const target = latestLocalRoutesRef.current.find((r) => r.id === id);
        const mediaCount =
          (target?.deliveryPictures?.length || 0) + (target?.uploadedDocuments?.length || 0);

        const ok = await requestWorkspaceConfirm({
          title: 'Delete Route from Google Sheets & Drive?',
          description: `Delete "${target?.companyName || id}" (${target?.scheduleDate || ''}) from DeliveryRoutes in Google Sheets${
            mediaCount > 0 ? ` and remove its ${mediaCount} uploaded Drive media file(s)` : ''
          }?`,
          targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: DeliveryRoutes`,
          confirmLabel: 'Delete Route',
          tone: 'danger',
        });
        if (!ok) return;

        setCloudStatus('syncing');
        await deleteDeliveryRouteSheet(token, config, target || { id });
        setDeliveryRoutes((prev) => prev.filter((r) => r.id !== id));
        dirtyRouteIdsRef.current.delete(id);
        refreshDirtyCount();
        setCloudStatus('synced');
        setCloudError(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(formatWorkspaceError(err, 'Failed to delete route in Google Sheets.'));
      }
    })();
  };

  const handleReorderRoutes = async (
    updates: Array<{ id: string; sortOrder: number | null }>
  ): Promise<void> => {
    if (updates.length === 0) return;
    const { token, config } = await ensureWorkspaceReadyForMutation();
    const updateMap = new Map(updates.map((u) => [u.id, u.sortOrder]));
    const nowIso = new Date().toISOString();

    const routesToSave = latestLocalRoutesRef.current
      .filter((r) => updateMap.has(r.id))
      .map((r) => {
        const nextOrder = updateMap.get(r.id);
        return {
          ...r,
          sortOrder: typeof nextOrder === 'number' ? nextOrder : undefined,
          updatedAt: nowIso,
        };
      });

    const ok = await requestWorkspaceConfirm({
      title: 'Save Route Sequence Order to Google Sheets?',
      description: `Update the custom sort order for ${routesToSave.length} route(s) in Google Sheets?`,
      targetSummary: `Spreadsheet: ${config.spreadsheetTitle} · Tab: DeliveryRoutes`,
      confirmLabel: 'Save Sequence',
    });
    if (!ok) return;

    setCloudStatus('syncing');
    setCloudError(null);
    try {
      const saved = await upsertDeliveryRoutesBatchSheet(token, config, routesToSave);
      const savedMap = new Map(saved.map((r) => [r.id, r]));
      setDeliveryRoutes((prev) => prev.map((r) => savedMap.get(r.id) || r));
      setCloudStatus('synced');
    } catch (err) {
      const msg = formatWorkspaceError(err, 'Failed to save route sequence in Google Sheets.');
      setCloudStatus('error');
      setCloudError(msg);
    }
  };

  const handleShareWorkspaceWithTeam = async (emails: string[]): Promise<void> => {
    const { token, config } = await ensureWorkspaceReadyForMutation();
    const valid = emails.filter((e) => isAllowedGmailEmail(e));
    if (valid.length === 0) {
      throw new Error('Enter at least one valid @gmail.com address to share.');
    }

    const ok = await requestWorkspaceConfirm({
      title: 'Grant Google Sheets & Drive Editor Access?',
      description: `Share "${config.spreadsheetTitle}" and the "NTI Logistics Media" Drive folder as Editor with ${valid.length} Gmail account(s)?`,
      items: valid,
      confirmLabel: 'Grant Editor Access',
    });
    if (!ok) return;

    const result = await shareWorkspaceWithEmails(token, config, valid);
    if (result.errors.length > 0) {
      throw new Error(result.errors.slice(0, 3).join('; '));
    }
    setCloudNotice(`Shared Google Sheet & Drive folder with ${result.sharedCount} Gmail account(s).`);
  };

  // Count routes per member
  const routesCountByMember = useMemo(() => {
    const counts: Record<string, number> = {};
    deliveryRoutes.forEach((r) => {
      if (r.assignedDriverId) {
        counts[r.assignedDriverId] = (counts[r.assignedDriverId] || 0) + 1;
      }
      if (r.assignedStaffId) {
        counts[r.assignedStaffId] = (counts[r.assignedStaffId] || 0) + 1;
      }
    });
    return counts;
  }, [deliveryRoutes]);

  const handleNavigateToRoute = (routeId?: string) => {
    setActiveTab('routes');
    if (routeId) {
      setHighlightedRouteId(routeId);
      setTimeout(() => setHighlightedRouteId(null), 3500);
    }
  };

  const isAuthenticated = Boolean(
    firebaseUser && firebaseUser.emailVerified && isAllowedGmailEmail(firebaseUser.email)
  );
  const effectiveActiveTab: 'dashboard' | 'team' | 'companies' | 'routes' = isAdminAccount
    ? activeTab
    : 'routes';

  useEffect(() => {
    if (!isAdminAccount && activeTab !== 'routes') {
      setActiveTab('routes');
    }
  }, [isAdminAccount, activeTab]);

  const currentUserName =
    matchedActiveMember?.fullName ||
    firebaseUser?.displayName ||
    '';
  const effectiveMatchEmail = activeMatchEmail || matchedActiveMember?.email || '';
  const currentEmailPrefix = firebaseUser?.email
    ? firebaseUser.email.split('@')[0]
    : undefined;

  const matchedUserMemberIds = useMemo(
    () =>
      getMatchedTeamMemberIds(currentUserName, teamMembers, {
        userId: firebaseUser?.uid,
        username: currentEmailPrefix,
        email: effectiveMatchEmail,
      }),
    [currentUserName, teamMembers, firebaseUser?.uid, currentEmailPrefix, effectiveMatchEmail]
  );

  const headerRoutesCount = useMemo(() => {
    if (isAdminAccount) return deliveryRoutes.length;
    return deliveryRoutes.filter((r) =>
      isRouteAssignedToUser(r, currentUserName, matchedUserMemberIds, currentUserPosition)
    ).length;
  }, [
    isAdminAccount,
    deliveryRoutes,
    currentUserName,
    matchedUserMemberIds,
    currentUserPosition,
  ]);

  if (!authReady) {
    return (
      <ErrorBoundary>
        <div className="min-h-screen bg-[#090B10] text-slate-200 flex items-center justify-center p-6">
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <RefreshCw className="h-4 w-4 animate-spin text-sky-400" />
            <span>Loading NTI Logistics Operations...</span>
          </div>
        </div>
      </ErrorBoundary>
    );
  }

  if (!isAuthenticated) {
    return (
      <ErrorBoundary>
        <LoginPage
          onSignInWithGoogle={handleSignInWithGoogle}
          isGoogleSigningIn={isSigningIn}
          externalError={cloudError}
        />
        <OfflineIndicator />
      </ErrorBoundary>
    );
  }

  const needsWorkspaceAuth = !workspaceToken;

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-[#090B10] text-slate-100 flex flex-col selection:bg-sky-500/30 selection:text-sky-100">
        {/* Top Header */}
        <Header
          activeTab={effectiveActiveTab}
          setActiveTab={setActiveTab}
          currentUserEmail={currentUserEmail}
          currentUserName={currentUserName}
          currentUserPosition={currentUserPosition}
          setCurrentUserPosition={setCurrentUserPosition}
          teamPosition={matchedActiveMember?.position}
          onResetData={handleResetData}
          teamCount={teamMembers.length}
          companyCount={companies.length}
          routesCount={headerRoutesCount}
          isAwake={isAwake}
          firebaseUser={firebaseUser}
          cloudStatus={cloudStatus}
          hasWorkspaceToken={Boolean(workspaceToken)}
          workspaceSheetConfigured={Boolean(workspaceConfig && !needsWorkspaceInit)}
          onForceCloudResync={() => void handleForceCloudResync()}
          onOpenWorkspaceSettings={() => setIsWorkspaceSettingsOpen(true)}
          onLogout={handleLogoutAll}
        />

        {/* Workspace OAuth Reconnect Banner (after page reload when in-memory token is null) */}
        {needsWorkspaceAuth && (
          <div className="bg-amber-500/10 border-b border-amber-500/30">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <span className="text-amber-100">
                  Reconnect your Google account to sync records with Google Sheets &amp; load/upload photos in Google Drive.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSignInWithGoogle()}
                  disabled={isSigningIn}
                  className="gsi-material-button !h-9 !text-xs !px-3"
                >
                  <div className="gsi-material-button-state" />
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon !h-4 !w-4 !min-w-4 !mr-2">
                      <svg viewBox="0 0 48 48" style={{ display: 'block' }} aria-hidden="true">
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Connecting…' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Workspace Setup Banner (when token is active but Spreadsheet & Drive folder aren't initialized/linked yet) */}
        {!needsWorkspaceAuth && needsWorkspaceInit && (
          <div className="bg-sky-500/10 border-b border-sky-500/30">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <FileSpreadsheet className="h-4 w-4 text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
                <span className="text-sky-100">
                  No Google Sheets database linked yet. Create <strong>NTI Logistics Database</strong> in your Google Drive or link a shared team Sheet.
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleInitializeWorkspace()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Create Google Sheet &amp; Drive</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsWorkspaceSettingsOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 font-semibold cursor-pointer"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-sky-400" />
                  <span>Link Shared Sheet</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {cloudNotice && !cloudError && (
          <div className="bg-emerald-500/10 border-b border-emerald-500/25">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-2 text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{cloudNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setCloudNotice(null)}
                className="text-emerald-300 hover:text-white text-[11px] font-semibold cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {cloudError && (
          <div className="bg-rose-500/10 border-b border-rose-500/25">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-start sm:items-center gap-2 min-w-0">
                <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                <span className="text-rose-200">{cloudError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleForceCloudResync()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 text-rose-100 font-semibold cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>{needsWorkspaceAuth ? 'Connect Google' : 'Retry Sync'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6">
          {effectiveActiveTab === 'dashboard' && (
            <Dashboard
              routes={deliveryRoutes}
              teamMembers={teamMembers}
              currentUserEmail={currentUserEmail}
              onNavigateToRoute={handleNavigateToRoute}
              onUpdateRoute={handleUpdateRoute}
            />
          )}

          {effectiveActiveTab === 'team' && (
            <TeamInfo
              members={teamMembers}
              onAddMember={handleAddMember}
              onUpdateMember={handleUpdateMember}
              onDeleteMember={handleDeleteMember}
              routesCountByMember={routesCountByMember}
            />
          )}

          {effectiveActiveTab === 'companies' && (
            <CompanyDatabase
              companies={companies}
              routes={deliveryRoutes}
              onAddCompany={handleAddCompany}
              onUpdateCompany={handleUpdateCompany}
              onDeleteCompany={handleDeleteCompany}
              onSyncFromRoutes={handleSyncCompaniesFromRoutesAction}
              onNavigateToRoute={handleNavigateToRoute}
            />
          )}

          {effectiveActiveTab === 'routes' && (
            <ScheduledRoutes
              routes={deliveryRoutes}
              teamMembers={teamMembers}
              companies={companies}
              currentUserEmail={currentUserEmail}
              currentUserMatchEmail={effectiveMatchEmail}
              currentUserName={currentUserName}
              currentUserId={firebaseUser?.uid}
              currentUsername={currentEmailPrefix}
              currentUserPosition={currentUserPosition}
              onAddRoute={handleAddRoute}
              onAddRoutes={handleAddRoutes}
              onUpdateRoute={handleUpdateRoute}
              onUpdateRoutesBatch={handleUpdateRoutesBatch}
              onDeleteRoute={handleDeleteRoute}
              onReorderRoutes={handleReorderRoutes}
              highlightedRouteId={highlightedRouteId}
            />
          )}
        </main>

        {/* Footer */}
        <footer className="bg-[#0B0E15] border-t border-white/[0.06] py-4 text-xs text-slate-500">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-300">NTI Logistics Operations</span>
              <span aria-hidden="true">&middot;</span>
              <span>Google Sheets &amp; Google Drive Storage</span>
            </div>
            <div className="text-[11px] text-slate-500">
              Admin: <span className="font-mono text-slate-300">{ADMIN_EMAIL}</span>
            </div>
          </div>
        </footer>

        <OfflineIndicator />

        <WorkspaceConfirmModal
          request={pendingConfirm?.request || null}
          onConfirm={() => handleConfirmModalResolve(true)}
          onCancel={() => handleConfirmModalResolve(false)}
        />

        <WorkspaceSettingsModal
          isOpen={isWorkspaceSettingsOpen}
          onClose={() => setIsWorkspaceSettingsOpen(false)}
          config={workspaceConfig}
          hasAccessToken={Boolean(workspaceToken)}
          isAdmin={isAdminAccount}
          teamMembers={teamMembers}
          pendingDirtyCount={dirtyCount}
          onConnectGoogleAuth={handleSignInWithGoogle}
          onInitializeWorkspace={handleInitializeWorkspace}
          onRefreshFromSheets={async () => {
            const token = getWorkspaceAccessToken();
            if (!token) throw new Error('Connect Google first.');
            await loadFromGoogleSheets(token);
          }}
          onPushDirtyToSheets={handleForcePushDirty}
          onShareWithTeam={handleShareWorkspaceWithTeam}
        />
      </div>
    </ErrorBoundary>
  );
}
