import React from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import { isWorkspaceAuthError } from '../firebase';
import { clearHeavyLocalStorageCaches, isBrowserQuotaError } from '../utils/safeStorage';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isAuthIssue: boolean;
  isStorageQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isAuthIssue: false,
      isStorageQuota: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const rawMsg = error?.message || 'An unexpected application error occurred.';
    return {
      hasError: true,
      errorMessage: rawMsg,
      isAuthIssue: isWorkspaceAuthError(error) || isWorkspaceAuthError(rawMsg),
      isStorageQuota: isBrowserQuotaError(error) || isBrowserQuotaError(rawMsg),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let displayText = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed && parsed.error) {
          displayText = `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}`;
        }
      } catch {
        // Not JSON
      }

      return (
        <div className="min-h-screen bg-[#090B10] text-slate-100 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#10141D] border border-rose-500/30 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <div className="h-10 w-10 rounded-lg bg-rose-500/10 border border-rose-500/25 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">
                  {this.state.isAuthIssue
                    ? 'Google Sheets & Drive Session Expired'
                    : this.state.isStorageQuota
                    ? 'Device Storage Cache Full'
                    : 'Application Error'}
                </h2>
                <p className="text-xs text-slate-400">
                  {this.state.isAuthIssue
                    ? 'Reload the app and sign in with Google to refresh Sheets & Drive permissions.'
                    : this.state.isStorageQuota
                    ? 'Clear cached local route copies to free up browser storage space.'
                    : 'Please reload or re-authenticate your Google account.'}
                </p>
              </div>
            </div>

            <div className="p-3 bg-[#0C0F16] rounded-lg border border-white/[0.07] text-xs text-rose-200 font-mono break-words max-h-40 overflow-y-auto">
              {displayText}
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  clearHeavyLocalStorageCaches();
                  window.location.reload();
                }}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.1] text-slate-200 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="h-4 w-4 text-amber-400" />
                <span>Clear Cache &amp; Reload</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reload Application</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
