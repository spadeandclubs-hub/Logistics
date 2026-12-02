import React from 'react';
import { AlertTriangle, FileSpreadsheet, HardDrive, Trash2, X } from 'lucide-react';

export interface WorkspaceConfirmRequest {
  title: string;
  description: string;
  targetSummary?: string;
  items?: string[];
  confirmLabel?: string;
  tone?: 'primary' | 'danger' | 'warning';
}

interface WorkspaceConfirmModalProps {
  request: WorkspaceConfirmRequest | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const WorkspaceConfirmModal: React.FC<WorkspaceConfirmModalProps> = ({
  request,
  onConfirm,
  onCancel,
}) => {
  if (!request) return null;

  const tone = request.tone || 'primary';
  const badgeStyle =
    tone === 'danger'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
      : tone === 'warning'
      ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
      : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

  const confirmBtnStyle =
    tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-500 text-white'
      : tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-500 text-white'
      : 'bg-sky-600 hover:bg-sky-500 text-white';

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-confirm-title"
    >
      <div className="bg-[#10141D] border border-white/[0.12] rounded-xl max-w-md w-full p-5 shadow-2xl text-slate-100">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${badgeStyle}`}>
              {tone === 'danger' ? (
                <Trash2 className="h-4 w-4" />
              ) : tone === 'warning' ? (
                <AlertTriangle className="h-4 w-4" />
              ) : (
                <FileSpreadsheet className="h-4 w-4" />
              )}
            </div>
            <div>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <HardDrive className="h-3 w-3 text-sky-400" />
                <span>Google Sheets &amp; Drive Confirmation</span>
              </span>
              <h3 id="workspace-confirm-title" className="text-base font-bold text-white leading-snug mt-0.5">
                {request.title}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/[0.06] cursor-pointer"
            aria-label="Cancel action"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed mt-3">{request.description}</p>

        {request.targetSummary && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-[#0C0F16] border border-white/[0.07] text-[11px] text-slate-300 font-medium break-all">
            {request.targetSummary}
          </div>
        )}

        {request.items && request.items.length > 0 && (
          <ul className="mt-3 space-y-1 max-h-36 overflow-y-auto px-3 py-2 rounded-lg bg-[#0C0F16] border border-white/[0.07] text-[11px] text-slate-300 list-disc list-inside">
            {request.items.map((item, idx) => (
              <li key={idx} className="truncate">
                {item}
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2 mt-5 pt-3 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-200 bg-[#171C28] hover:bg-[#1E2535] border border-white/[0.08] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${confirmBtnStyle}`}
          >
            {request.confirmLabel || 'Confirm & Save'}
          </button>
        </div>
      </div>
    </div>
  );
};
