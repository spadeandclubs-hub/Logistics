import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Truck,
  LayoutDashboard,
  Users,
  CalendarDays,
  ShieldCheck,
  UserCheck,
  RotateCcw,
  ChevronDown,
  Activity,
  Package,
  Zap,
  Cloud,
  RefreshCw,
  LogOut,
  Building2,
  FileSpreadsheet,
} from 'lucide-react';
import { ADMIN_EMAIL, PositionType, UserRolePosition } from '../types/logistics';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderProps {
  activeTab: 'dashboard' | 'team' | 'companies' | 'routes';
  setActiveTab: (tab: 'dashboard' | 'team' | 'companies' | 'routes') => void;
  currentUserEmail: string;
  currentUserName?: string;
  currentUserPosition: UserRolePosition;
  setCurrentUserPosition: (position: UserRolePosition) => void;
  teamPosition?: PositionType;
  onResetData: () => void;
  teamCount: number;
  companyCount: number;
  routesCount: number;
  isAwake?: boolean;
  firebaseUser?: User | null;
  cloudStatus?: 'local' | 'syncing' | 'synced' | 'error';
  hasWorkspaceToken?: boolean;
  workspaceSheetConfigured?: boolean;
  onForceCloudResync?: () => void;
  onOpenWorkspaceSettings?: () => void;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  setActiveTab,
  currentUserEmail,
  currentUserName,
  currentUserPosition,
  setCurrentUserPosition,
  teamPosition,
  onResetData,
  teamCount,
  companyCount,
  routesCount,
  isAwake = true,
  firebaseUser,
  cloudStatus = 'local',
  hasWorkspaceToken = false,
  workspaceSheetConfigured = false,
  onForceCloudResync,
  onOpenWorkspaceSettings,
  onLogout,
}) => {
  const [showUserDropdown, setShowUserDropdown] = useState(false);

  const isAdmin = currentUserEmail.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
  const displayPrimaryName =
    currentUserName?.trim() || firebaseUser?.displayName?.trim() || currentUserEmail;
  const displaySubRole = isAdmin
    ? 'Admin · Full Access'
    : `${teamPosition || currentUserPosition} · Edit Only`;
  const canSwitchOperationalView =
    !isAdmin &&
    (teamPosition === 'Hybrid' || teamPosition === 'Team Leader' || teamPosition === 'Supervisor');

  return (
    <header className="bg-[#0B0E15]/90 text-slate-100 border-b border-white/[0.07] sticky top-0 z-40 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        {/* Top Row: Brand & Workspace Actions */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between py-2.5 sm:py-3 gap-2.5 sm:gap-3 border-b border-white/[0.06]">
          {/* Brand */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <div className="h-9 w-9 rounded-lg bg-[#171C28] border border-white/[0.1] flex items-center justify-center text-sky-400 shrink-0">
                <Truck className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <span className="font-bold text-base sm:text-lg tracking-tight text-white whitespace-nowrap block leading-tight">
                  NTI Logistics
                </span>
                <p className="text-[11px] text-slate-400 font-medium truncate">
                  Dispatch Management &middot; Driver Tracking &middot; Route Manifests
                </p>
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 justify-end">
            {/* PWA Install App / Shortcut Button */}
            <PWAInstallButton variant="header" />

            {/* Google Sheets & Drive Sync Action Button */}
            {firebaseUser && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onForceCloudResync}
                  title={
                    !hasWorkspaceToken
                      ? 'Reconnect Google Sheets & Drive access'
                      : `Synced to Google Sheets & Drive (${firebaseUser.email || 'Gmail User'}) — tap to refresh`
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    !hasWorkspaceToken
                      ? 'bg-amber-500/15 border-amber-500/35 text-amber-200 hover:bg-amber-500/20'
                      : cloudStatus === 'error'
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                      : cloudStatus === 'synced'
                      ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300 hover:bg-emerald-500/15'
                      : 'bg-sky-500/10 border-sky-500/25 text-sky-300 hover:bg-sky-500/15'
                  }`}
                >
                  {cloudStatus === 'syncing' ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-400" />
                  ) : (
                    <Cloud className="h-3.5 w-3.5" />
                  )}
                  <span className="font-semibold">
                    {!hasWorkspaceToken
                      ? 'Connect Sheets'
                      : cloudStatus === 'syncing'
                      ? 'Syncing'
                      : cloudStatus === 'error'
                      ? 'Retry Sync'
                      : workspaceSheetConfigured
                      ? 'Sheets Synced'
                      : 'Setup Sheets'}
                  </span>
                </button>

                {onOpenWorkspaceSettings && (
                  <button
                    type="button"
                    onClick={onOpenWorkspaceSettings}
                    title="Google Sheets & Drive settings"
                    className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#10141D] hover:bg-[#171C28] border border-white/[0.08] text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="hidden xl:inline">Database</span>
                  </button>
                )}
              </div>
            )}

            {/* Keep-Alive status */}
            <div
              className="flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-[#10141D] border border-white/[0.07] text-xs font-medium text-slate-300"
              title="Keep-alive heartbeat & screen wake lock active"
            >
              <Activity className={`h-3.5 w-3.5 ${isAwake ? 'text-emerald-400' : 'text-amber-400'}`} />
              <span className="hidden md:inline text-slate-400">Session:</span>
              <span className={isAwake ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                {isAwake ? 'Awake 24/7' : 'Standby'}
              </span>
            </div>

            {/* Reset Demo Data button (Admin Only) */}
            {isAdmin && (
              <button
                type="button"
                onClick={onResetData}
                title="Reset to default seed data"
                className="text-xs text-slate-400 hover:text-slate-100 px-2 sm:px-2.5 py-1.5 rounded-lg border border-white/[0.07] hover:bg-[#171C28] hover:border-white/[0.12] transition-colors flex items-center gap-1.5 bg-[#10141D] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">Reset Demo</span>
              </button>
            )}

            {/* Role / Current User dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowUserDropdown(!showUserDropdown)}
                className={`flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isAdmin
                    ? 'bg-[#10141D] border-emerald-500/25 text-slate-100 hover:bg-[#171C28]'
                    : 'bg-[#10141D] border-white/[0.08] text-slate-200 hover:bg-[#171C28]'
                }`}
              >
                {isAdmin ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                ) : (
                  <UserCheck className="h-4 w-4 text-sky-400 shrink-0" />
                )}
                <div className="text-left max-w-[125px] sm:max-w-[200px] truncate">
                  <div className="font-semibold truncate text-slate-100 leading-tight">
                    {displayPrimaryName}
                  </div>
                  <div className="text-[10px] text-slate-400 flex items-center gap-1 leading-tight mt-0.5">
                    {isAdmin ? (
                      <span className="text-emerald-400 font-semibold">{displaySubRole}</span>
                    ) : (
                      <span className="text-amber-300 font-medium truncate">{displaySubRole}</span>
                    )}
                  </div>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400 ml-0.5 shrink-0" />
              </button>

              {/* Account Dropdown Menu */}
              {showUserDropdown && (
                <div className="absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] bg-[#10141D] border border-white/[0.1] rounded-xl shadow-2xl p-2 z-50">
                  <div className="px-3 py-2.5 border-b border-white/[0.07]">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Signed-In Gmail Account
                    </p>
                    <div className="mt-1.5 flex items-start gap-2.5">
                      {isAdmin ? (
                        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <UserCheck className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-xs text-white truncate">
                          {displayPrimaryName}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate mt-0.5">
                          {firebaseUser?.email || currentUserEmail}
                        </div>
                        <div className="text-[10px] text-emerald-300 truncate mt-0.5">
                          {isAdmin
                            ? 'Workspace Administrator'
                            : `Team Position: ${teamPosition || currentUserPosition}`}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="p-1 space-y-1.5 mt-1">
                    {/* Quick active operational view selector for Hybrid / Team Leader / Supervisor accounts */}
                    {canSwitchOperationalView && (
                      <div className="px-2 py-2 bg-[#0C0F16] rounded-lg border border-white/[0.06]">
                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                          Operational Role
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          <button
                            type="button"
                            onClick={() => setCurrentUserPosition('Driver')}
                            className={`py-1.5 px-1.5 rounded-md text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                              currentUserPosition === 'Driver'
                                ? 'bg-sky-600 text-white'
                                : 'bg-[#171C28] text-slate-300 hover:text-white'
                            }`}
                          >
                            <Truck className="h-3 w-3" />
                            <span>Driver</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCurrentUserPosition('Del. Staff')}
                            className={`py-1.5 px-1.5 rounded-md text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                              currentUserPosition === 'Del. Staff'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-[#171C28] text-slate-300 hover:text-white'
                            }`}
                          >
                            <Package className="h-3 w-3" />
                            <span>Del. Staff</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCurrentUserPosition('Hybrid')}
                            className={`py-1.5 px-1.5 rounded-md text-[11px] font-semibold transition-colors flex items-center justify-center gap-1 cursor-pointer ${
                              currentUserPosition === 'Hybrid'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#171C28] text-slate-300 hover:text-white'
                            }`}
                          >
                            <Zap className="h-3 w-3" />
                            <span>Hybrid</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {onLogout && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowUserDropdown(false);
                          onLogout();
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-rose-300 hover:text-rose-200 hover:bg-rose-500/10 border border-transparent hover:border-rose-500/20 transition-colors cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Log Out</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title="Log out and return to Sign In page"
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#10141D] hover:bg-rose-500/15 border border-white/[0.07] hover:border-rose-500/30 text-xs font-semibold text-slate-300 hover:text-rose-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Log Out</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab Navigation */}
        <nav className="flex items-center gap-1 overflow-x-auto py-2 scrollbar-none" aria-label="Main navigation">
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'dashboard'
                    ? 'bg-[#171C28] text-white border border-white/[0.1]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <LayoutDashboard className={`h-4 w-4 ${activeTab === 'dashboard' ? 'text-sky-400' : ''}`} />
                <span>Dashboard</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('team')}
                className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'team'
                    ? 'bg-[#171C28] text-white border border-white/[0.1]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Users className={`h-4 w-4 ${activeTab === 'team' ? 'text-sky-400' : ''}`} />
                <span>Logistics Team Info</span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 ml-0.5">
                  ({teamCount})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('companies')}
                className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'companies'
                    ? 'bg-[#171C28] text-white border border-white/[0.1]'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Building2 className={`h-4 w-4 ${activeTab === 'companies' ? 'text-sky-400' : ''}`} />
                <span>Company Database</span>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 ml-0.5">
                  ({companyCount})
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('routes')}
            className={`flex items-center gap-2 px-3 sm:px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'routes'
                ? 'bg-[#171C28] text-white border border-white/[0.1]'
                : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.04] border border-transparent'
            }`}
          >
            <CalendarDays className={`h-4 w-4 ${activeTab === 'routes' ? 'text-sky-400' : ''}`} />
            <span>Scheduled Delivery Route</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400 ml-0.5">
              ({routesCount})
            </span>
          </button>
        </nav>
      </div>
    </header>
  );
};
