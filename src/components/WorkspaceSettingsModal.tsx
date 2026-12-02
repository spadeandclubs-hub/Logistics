import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Link2,
  RefreshCw,
  Share2,
  UploadCloud,
  X,
} from 'lucide-react';
import { WorkspaceConnectionConfig, extractSpreadsheetId } from '../services/googleWorkspaceSync';
import { TeamMember } from '../types/logistics';

interface WorkspaceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: WorkspaceConnectionConfig | null;
  hasAccessToken: boolean;
  isAdmin: boolean;
  teamMembers: TeamMember[];
  pendingDirtyCount: number;
  onConnectGoogleAuth: () => Promise<void>;
  onInitializeWorkspace: (explicitSpreadsheetId?: string) => Promise<void>;
  onRefreshFromSheets: () => Promise<void>;
  onPushDirtyToSheets: () => Promise<void>;
  onShareWithTeam: (emails: string[]) => Promise<void>;
}

export const WorkspaceSettingsModal: React.FC<WorkspaceSettingsModalProps> = ({
  isOpen,
  onClose,
  config,
  hasAccessToken,
  isAdmin,
  teamMembers,
  pendingDirtyCount,
  onConnectGoogleAuth,
  onInitializeWorkspace,
  onRefreshFromSheets,
  onPushDirtyToSheets,
  onShareWithTeam,
}) => {
  const [sheetInput, setSheetInput] = useState('');
  const [shareEmailsInput, setShareEmailsInput] = useState(() =>
    teamMembers
      .map((m) => m.email || '')
      .filter((e) => /^[^\s@]+@gmail\.com$/i.test(e.trim()))
      .join(', ')
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  if (!isOpen) return null;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setBusyAction(label);
    setStatusNote(null);
    try {
      await fn();
    } catch (err: any) {
      setStatusNote(err?.message || 'Action could not be completed.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLinkSheet = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractSpreadsheetId(sheetInput);
    if (!id) {
      setStatusNote('Please paste a valid Google Sheets URL or Spreadsheet ID.');
      return;
    }
    await runAction('link', async () => {
      await onInitializeWorkspace(id);
      setSheetInput('');
      setStatusNote('Connected to shared Google Sheet & Drive media folder.');
    });
  };

  const handleShare = async () => {
    const parsed = shareEmailsInput
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    await runAction('share', async () => {
      await onShareWithTeam(parsed);
      setStatusNote('Permissions updated on Google Sheet & Drive folder.');
    });
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Google Sheets and Drive Database Settings"
    >
      <div className="bg-[#10141D] border border-white/[0.1] rounded-xl max-w-xl w-full p-5 shadow-2xl text-slate-100 flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between pb-3 border-b border-white/[0.08] shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Google Sheets &amp; Drive Database</h2>
              <p className="text-[11px] text-slate-400">
                Records sync to Google Sheets; delivery photos, IDs &amp; PDFs save to Google Drive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 space-y-4 py-4 pr-1 text-xs">
          {!hasAccessToken && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
              <p className="text-amber-100 font-medium leading-relaxed">
                Your session token expired or the page was reloaded. Sign in with Google to authorize live access to Google Sheets and Google Drive.
              </p>
              <button
                type="button"
                onClick={() => void runAction('auth', onConnectGoogleAuth)}
                disabled={busyAction !== null}
                className="gsi-material-button"
              >
                <div className="gsi-material-button-state" />
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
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
                  <span className="gsi-material-button-contents">Sign in with Google</span>
                </div>
              </button>
            </div>
          )}

          {statusNote && (
            <div className="p-3 rounded-lg bg-[#0C0F16] border border-sky-500/30 text-sky-200 font-medium">
              {statusNote}
            </div>
          )}

          {/* Connected Workspace Summary */}
          <div className="p-3.5 rounded-xl bg-[#0C0F16] border border-white/[0.08] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">Active Google Workspace Target</span>
              {config ? (
                <span className="text-[11px] font-semibold text-emerald-400">Connected</span>
              ) : (
                <span className="text-[11px] font-semibold text-amber-400">Not Initialized</span>
              )}
            </div>

            {config ? (
              <div className="space-y-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 bg-[#10141D] p-2.5 rounded-lg border border-white/[0.06]">
                  <div className="min-w-0">
                    <div className="text-slate-400">Google Spreadsheet ({config.spreadsheetTitle})</div>
                    <div className="font-mono text-slate-200 truncate mt-0.5">{config.spreadsheetId}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyText('sheet', config.spreadsheetId)}
                      className="p-1.5 rounded-md bg-[#171C28] hover:bg-[#1E2535] text-slate-200 cursor-pointer"
                      title="Copy Spreadsheet ID"
                    >
                      {copiedKey === 'sheet' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <a
                      href={config.spreadsheetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 font-semibold border border-emerald-500/30"
                    >
                      <span>Open Sheet</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>

                {config.mediaFolderId && (
                  <div className="flex items-center justify-between gap-2 bg-[#10141D] p-2.5 rounded-lg border border-white/[0.06]">
                    <div className="min-w-0">
                      <div className="text-slate-400">Google Drive Media Folder (Photos &amp; Documents)</div>
                      <div className="font-mono text-slate-200 truncate mt-0.5">{config.mediaFolderId}</div>
                    </div>
                    <a
                      href={`https://drive.google.com/drive/folders/${encodeURIComponent(config.mediaFolderId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-sky-600/20 hover:bg-sky-600/30 text-sky-300 font-semibold border border-sky-500/30 shrink-0"
                    >
                      <FolderOpen className="h-3 w-3" />
                      <span>Open Drive</span>
                    </a>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-400">
                Create the <strong className="text-slate-200">NTI Logistics Database</strong> Google Sheet and{' '}
                <strong className="text-slate-200">NTI Logistics Operations</strong> Drive folder, or paste an existing shared Spreadsheet link below.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {!config ? (
                <button
                  type="button"
                  disabled={!hasAccessToken || busyAction !== null}
                  onClick={() => void runAction('init', () => onInitializeWorkspace())}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>
                    {busyAction === 'init' ? 'Setting up...' : 'Create NTI Google Sheet & Drive Folder'}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={!hasAccessToken || busyAction !== null}
                    onClick={() => void runAction('refresh', onRefreshFromSheets)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] disabled:opacity-50 text-slate-200 font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 text-sky-400 ${busyAction === 'refresh' ? 'animate-spin' : ''}`} />
                    <span>Reload from Sheets</span>
                  </button>

                  <button
                    type="button"
                    disabled={!hasAccessToken || busyAction !== null}
                    onClick={() => void runAction('push', onPushDirtyToSheets)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    <span>
                      {pendingDirtyCount > 0
                        ? `Push Pending (${pendingDirtyCount})`
                        : 'Push Local Data to Sheets'}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Connect to Shared Spreadsheet by URL / ID */}
          <form onSubmit={handleLinkSheet} className="p-3.5 rounded-xl bg-[#0C0F16] border border-white/[0.08] space-y-2.5">
            <label className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-sky-400" />
              <span>Connect to Shared Team Google Sheet (URL or ID)</span>
            </label>
            <p className="text-[11px] text-slate-400">
              Drivers &amp; Delivery Staff can paste the shared Google Sheet link or ID from Admin here to sync to the exact same database and Drive photo folder.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={sheetInput}
                onChange={(e) => setSheetInput(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/... or Sheet ID"
                className="flex-1 px-3 py-2 rounded-lg bg-[#10141D] border border-white/[0.1] text-white placeholder-slate-500 text-xs"
              />
              <button
                type="submit"
                disabled={!hasAccessToken || busyAction !== null || !sheetInput.trim()}
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold whitespace-nowrap cursor-pointer"
              >
                {busyAction === 'link' ? 'Linking...' : 'Link Sheet'}
              </button>
            </div>
          </form>

          {/* Admin Multi-User Sharing Helper */}
          {isAdmin && config && (
            <div className="p-3.5 rounded-xl bg-[#0C0F16] border border-white/[0.08] space-y-2.5">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Share2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>Share Database &amp; Photo Folder with Crew (@gmail.com)</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Grant Editor access on both the Google Sheet and Drive Media folder to team Gmail accounts so drivers and delivery staff can update routes and upload photos.
              </p>
              <textarea
                rows={2}
                value={shareEmailsInput}
                onChange={(e) => setShareEmailsInput(e.target.value)}
                placeholder="driver1@gmail.com, staff1@gmail.com"
                className="w-full px-3 py-2 rounded-lg bg-[#10141D] border border-white/[0.1] text-white placeholder-slate-500 text-xs"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!hasAccessToken || busyAction !== null}
                  onClick={() => void handleShare()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{busyAction === 'share' ? 'Sharing...' : 'Grant Team Access'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-white/[0.08] flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] text-xs font-semibold text-slate-200 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
