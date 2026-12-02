import React, { useState } from 'react';
import { Download, Smartphone, X, MoreVertical, Share, PlusSquare } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'login';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'header' }) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState<'ios' | 'chrome' | null>(null);

  // Hide automatically when already running in standalone installed PWA mode
  if (isInstalled) {
    return null;
  }

  // Show button when native install prompt is ready, or on mobile browsers so users can easily install/add shortcut
  const shouldShowButton = isInstallable || isIOS || isAndroid;
  if (!shouldShowButton) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    if (isIOS) {
      setShowGuideModal('ios');
      return;
    }
    setShowGuideModal('chrome');
  };

  const buttonClasses =
    variant === 'login'
      ? 'w-full flex items-center justify-center gap-2 rounded-[10px] border border-[#6db1ff]/35 bg-[#0f4c86]/10 hover:bg-[#0f4c86]/20 px-3.5 py-2 text-[12.5px] font-semibold text-[#0f4c86] dark:text-[#6db1ff] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6db1ff]'
      : 'flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 border border-sky-400/40 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={
          isInstallable
            ? 'Install NTI Logistics as an app on your device'
            : 'Add NTI Logistics app shortcut to your mobile home screen'
        }
        className={buttonClasses}
      >
        {isInstallable ? (
          <Download className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Smartphone className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{isInstallable ? 'Install App' : 'Add to Home Screen'}</span>
      </button>

      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-white/[0.1] bg-[#10141D] p-5 text-slate-100 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="NTI Logistics"
                  className="h-10 w-10 rounded-xl border border-white/10 bg-white object-contain"
                />
                <div>
                  <h3 id="pwa-install-guide-title" className="text-sm font-bold text-white">
                    {showGuideModal === 'ios'
                      ? 'Install on iPhone / iPad'
                      : 'Install in Google Chrome'}
                  </h3>
                  <p className="text-[11px] text-slate-400">NTI Logistics Operations</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(null)}
                aria-label="Close install instructions"
                className="rounded-lg p-1 text-slate-400 hover:bg-white/[0.06] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {showGuideModal === 'ios' ? (
              <ol className="mt-4 space-y-2.5 text-xs text-slate-300">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[11px] font-bold text-sky-300">
                    1
                  </span>
                  <span>
                    Tap the <strong className="inline-flex items-center gap-1 text-white"><Share className="h-3.5 w-3.5 text-sky-400" /> Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[11px] font-bold text-sky-300">
                    2
                  </span>
                  <span>
                    Scroll down and tap <strong className="inline-flex items-center gap-1 text-white"><PlusSquare className="h-3.5 w-3.5 text-sky-400" /> Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[11px] font-bold text-sky-300">
                    3
                  </span>
                  <span>
                    Tap <strong className="text-white">Add</strong> to create the app icon on your home screen.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-xs text-slate-300">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[11px] font-bold text-sky-300">
                    1
                  </span>
                  <span>
                    Open the app directly in Chrome (outside embedded previews if viewing inside a frame) and tap the <strong className="inline-flex items-center gap-0.5 text-white"><MoreVertical className="h-3.5 w-3.5 text-sky-400" /> Menu</strong> icon in the top-right.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[11px] font-bold text-sky-300">
                    2
                  </span>
                  <span>
                    Tap <strong className="text-white">Add to home screen</strong>, then choose <strong className="text-white">Install</strong> (full app) or <strong className="text-white">Create shortcut</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-500/20 text-[11px] font-bold text-sky-300">
                    3
                  </span>
                  <span>
                    Confirm <strong className="text-white">Install / Add</strong> to launch NTI Dispatch directly from your home screen.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(null)}
              className="mt-5 w-full rounded-xl bg-sky-600 hover:bg-sky-500 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
