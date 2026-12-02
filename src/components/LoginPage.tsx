import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  HelpCircle,
  MailCheck,
  ShieldAlert,
} from 'lucide-react';
import firebaseConfig from '../../firebase-applet-config.json';
import { ADMIN_EMAIL } from '../types/logistics';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginPageProps {
  onSignInWithGoogle: () => Promise<void> | void;
  isGoogleSigningIn: boolean;
  externalError?: string | null;
}

const ROUTE_STOPS = [
  { cx: 238.1, cy: 200.5, delayClass: 'nti-delay-1' },
  { cx: 735.4, cy: 264.5, delayClass: 'nti-delay-2' },
  { cx: 1171.2, cy: 164.3, delayClass: 'nti-delay-3' },
  { cx: 225.8, cy: 582.2, delayClass: 'nti-delay-4' },
  { cx: 657.4, cy: 590.3, delayClass: 'nti-delay-5' },
  { cx: 1204.7, cy: 535.6, delayClass: 'nti-delay-6' },
  { cx: 376.6, cy: 755.8, delayClass: 'nti-delay-7' },
  { cx: 712.7, cy: 495.6, delayClass: 'nti-delay-8' },
  { cx: 1129.4, cy: 274.0, delayClass: 'nti-delay-9' },
] as const;

export const LoginPage: React.FC<LoginPageProps> = ({
  onSignInWithGoogle,
  isGoogleSigningIn,
  externalError,
}) => {
  const [isShaking, setIsShaking] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [showAccessHelp, setShowAccessHelp] = useState(false);
  const [copiedAdminEmail, setCopiedAdminEmail] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);
  const prevErrorRef = useRef<string | null | undefined>(null);

  const gcpProjectId = firebaseConfig.projectId || 'gen-lang-client-0548048121';
  const audienceConsoleUrl = `https://console.cloud.google.com/auth/audience?project=${encodeURIComponent(
    gcpProjectId
  )}`;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncPreference = () => setPrefersReducedMotion(mediaQuery.matches);
    syncPreference();
    mediaQuery.addEventListener?.('change', syncPreference);
    return () => mediaQuery.removeEventListener?.('change', syncPreference);
  }, []);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (externalError && externalError !== prevErrorRef.current) {
      setShowAccessHelp(true);
      setIsShaking(false);
      window.requestAnimationFrame(() => {
        setIsShaking(true);
        if (shakeTimerRef.current) window.clearTimeout(shakeTimerRef.current);
        shakeTimerRef.current = window.setTimeout(() => setIsShaking(false), 480);
      });
    }
    prevErrorRef.current = externalError;
  }, [externalError]);

  const handleCopyAdminEmail = async () => {
    try {
      await navigator.clipboard.writeText(ADMIN_EMAIL);
      setCopiedAdminEmail(true);
      window.setTimeout(() => setCopiedAdminEmail(false), 2000);
    } catch {
      // ignore clipboard errors on restricted browsers
    }
  };

  return (
    <div className="nti-auth-stage relative min-h-dvh w-full overflow-x-hidden overflow-y-auto flex items-center justify-center p-4 pt-12 pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] select-none">
      {/* Animated Full-Screen Dispatch Route Network SVG */}
      <svg
        className="pointer-events-none fixed inset-0 h-full w-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <filter id="ntiVehicleGlow" x="-80%" y="-80%" width="260%" height="260%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <radialGradient id="ntiBgGridGlow" cx="50%" cy="38%" r="55%">
            <stop offset="0%" stopColor="#6db1ff" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#061830" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="1440" height="900" fill="url(#ntiBgGridGlow)" />

        {/* Subtle geometric coordinate grid */}
        <g stroke="#6db1ff" strokeOpacity="0.06" strokeWidth="1">
          <line x1="0" y1="225" x2="1440" y2="225" />
          <line x1="0" y1="450" x2="1440" y2="450" />
          <line x1="0" y1="675" x2="1440" y2="675" />
          <line x1="360" y1="0" x2="360" y2="900" />
          <line x1="720" y1="0" x2="720" y2="900" />
          <line x1="1080" y1="0" x2="1080" y2="900" />
        </g>

        {/* Three curved routes that draw sequentially */}
        <path
          id="ntiRoutePath1"
          pathLength={100}
          d="M -60 220 C 240 95, 480 365, 780 250 C 1030 155, 1240 120, 1500 245"
          className="nti-route-line nti-route-1"
        />
        <path
          id="ntiRoutePath2"
          pathLength={100}
          d="M -80 610 C 210 500, 420 695, 730 565 C 1005 450, 1215 620, 1520 470"
          className="nti-route-line nti-route-2"
        />
        <path
          id="ntiRoutePath3"
          pathLength={100}
          d="M 140 940 C 310 735, 530 740, 745 455 C 940 195, 1170 375, 1485 110"
          className="nti-route-line nti-route-3"
        />

        {/* Route stop markers with slow pulsing ping rings */}
        {ROUTE_STOPS.map((stop, idx) => (
          <g key={idx}>
            <circle cx={stop.cx} cy={stop.cy} r={7} className={`nti-stop-ping ${stop.delayClass}`} />
            <circle cx={stop.cx} cy={stop.cy} r={4.2} className={`nti-stop-core ${stop.delayClass}`} />
          </g>
        ))}

        {/* Looping vehicle dots moving continuously along the routes */}
        {!prefersReducedMotion && (
          <g className="nti-vehicle-group" filter="url(#ntiVehicleGlow)">
            <circle r="4.5" fill="#ffffff" opacity="0.95">
              <animateMotion dur="9.5s" begin="1.1s" repeatCount="indefinite" rotate="auto">
                <mpath href="#ntiRoutePath1" />
              </animateMotion>
            </circle>
            <circle r="3.4" fill="#cfe5ff" opacity="0.85">
              <animateMotion dur="12s" begin="5.4s" repeatCount="indefinite" rotate="auto">
                <mpath href="#ntiRoutePath1" />
              </animateMotion>
            </circle>
            <circle r="4.5" fill="#ffffff" opacity="0.95">
              <animateMotion dur="10.8s" begin="1.65s" repeatCount="indefinite" rotate="auto">
                <mpath href="#ntiRoutePath2" />
              </animateMotion>
            </circle>
            <circle r="4.4" fill="#ffffff" opacity="0.95">
              <animateMotion dur="10.2s" begin="2.1s" repeatCount="indefinite" rotate="auto">
                <mpath href="#ntiRoutePath3" />
              </animateMotion>
            </circle>
          </g>
        )}
      </svg>

      {/* Centered Auth Card Shell */}
      <main className="relative z-10 w-full max-w-[420px] mt-8 my-auto">
        <div
          className={`nti-card-shell relative rounded-[20px] border border-[var(--nti-card-border)] bg-[var(--nti-card-bg)] shadow-[var(--nti-card-shadow)] transition-colors ${
            isShaking ? 'nti-is-shaking' : ''
          }`}
        >
          {/* Half-above circular NTI Logo + two pulse rings */}
          <div className="pointer-events-none absolute -top-[40px] left-1/2 -translate-x-1/2 z-20 flex items-center justify-center">
            <span
              aria-hidden="true"
              className="nti-logo-ring-1 absolute h-[80px] w-[80px] rounded-full border-2 border-[#6db1ff]/80"
            />
            <span
              aria-hidden="true"
              className="nti-logo-ring-2 absolute h-[80px] w-[80px] rounded-full border border-[#6db1ff]/65"
            />
            <div className="nti-logo-badge relative h-[80px] w-[80px] rounded-full bg-white p-[3px] ring-4 ring-white shadow-lg overflow-hidden">
              <img
                src="/assets/aistudio/nti_logo_2d868f29.jpg"
                alt="NTI Logistics logo"
                className="h-full w-full rounded-full object-cover"
              />
            </div>
          </div>

          <div className="px-6 pt-[54px] pb-6 sm:px-7 sm:pb-7">
            {/* Title & Subtitle */}
            <header className="text-center mb-5">
              <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--nti-text-primary)] leading-tight">
                NTI Logistics
              </h1>
              <p className="mt-1 text-[13px] font-medium text-[var(--nti-text-secondary)]">
                Operations &amp; Route Dispatch
              </p>
            </header>

            <div className="border-t border-[var(--nti-divider)] pt-5 space-y-4">
              {/* External Google / Gmail Rejection Notice */}
              {externalError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-[10px] border border-[var(--nti-error-border)] bg-[var(--nti-error-bg)] px-3.5 py-2.5 text-[12.5px] font-medium text-[var(--nti-error-text)]"
                >
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{externalError}</span>
                </div>
              )}

              {/* Gmail-only access guidance */}
              <div className="rounded-[12px] border border-[var(--nti-info-border)] bg-[var(--nti-info-bg)] px-3.5 py-3 text-[12.5px] leading-relaxed text-[var(--nti-info-text)]">
                <div className="flex items-center gap-2 font-semibold mb-1">
                  <MailCheck className="h-4 w-4 shrink-0" />
                  <span>Gmail + Google Sheets &amp; Drive</span>
                </div>
                <p className="text-[12px] opacity-90">
                  Sign in with an <strong className="font-semibold">@gmail.com</strong> account to access NTI Logistics and save routes, team info, and delivery photos to Google Sheets &amp; Google Drive.
                </p>
              </div>

              {/* Official Sign in with Google Button */}
              <button
                type="button"
                onClick={onSignInWithGoogle}
                disabled={isGoogleSigningIn}
                className="gsi-material-button w-full"
              >
                <div className="gsi-material-button-state" />
                <div className="gsi-material-button-content-wrapper">
                  <div className="gsi-material-button-icon">
                    <svg
                      version="1.1"
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      style={{ display: 'block' }}
                      aria-hidden="true"
                    >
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
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  </div>
                  <span className="gsi-material-button-contents">
                    {isGoogleSigningIn ? 'Signing in with Google…' : 'Sign in with Google'}
                  </span>
                </div>
              </button>

              {/* Expandable Error 403: access_denied Fix Guide */}
              <div className="rounded-[12px] border border-[var(--nti-divider)] bg-[var(--nti-input-bg)]/80 select-text">
                <button
                  type="button"
                  onClick={() => setShowAccessHelp((v) => !v)}
                  aria-expanded={showAccessHelp}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-semibold text-[var(--nti-text-secondary)] hover:text-[var(--nti-text-primary)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <HelpCircle className="h-3.5 w-3.5 text-sky-500 shrink-0" />
                    <span>Seeing &ldquo;Error 403: access_denied&rdquo;? How to fix</span>
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${
                      showAccessHelp ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {showAccessHelp && (
                  <div className="px-3.5 pb-3.5 pt-2 border-t border-[var(--nti-divider)] space-y-2.5 text-[11.5px] leading-relaxed text-[var(--nti-text-secondary)]">
                    <p>
                      Google blocks sign-in with <strong className="font-semibold text-[var(--nti-text-primary)]">Error 403: access_denied</strong> when OAuth project{' '}
                      <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-[var(--nti-divider)] text-[var(--nti-text-primary)]">
                        {gcpProjectId}
                      </code>{' '}
                      is still in <strong className="font-semibold text-[var(--nti-text-primary)]">Testing</strong> mode and your Gmail is not listed under <strong className="font-semibold text-[var(--nti-text-primary)]">Test users</strong>.
                    </p>
                    <ol className="list-decimal pl-4 space-y-1">
                      <li>Open Google Cloud Audience settings signed in as the project owner.</li>
                      <li>
                        Under <strong className="font-semibold text-[var(--nti-text-primary)]">Test users</strong>, click <strong className="font-semibold text-[var(--nti-text-primary)]">+ Add users</strong> and add{' '}
                        <span className="font-mono text-[11px] text-[var(--nti-text-primary)]">{ADMIN_EMAIL}</span> plus driver &amp; delivery staff Gmail accounts (or click <strong className="font-semibold text-[var(--nti-text-primary)]">Publish App</strong>).
                      </li>
                      <li>Click Save, then return here and tap Sign in with Google.</li>
                    </ol>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <a
                        href={audienceConsoleUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#0f4c86] hover:bg-[#0c3d70] text-white text-[11.5px] font-semibold transition-colors"
                      >
                        <span>Open Google Cloud Audience</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyAdminEmail()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-[var(--nti-input-border)] bg-[var(--nti-card-bg)] text-[var(--nti-text-primary)] text-[11.5px] font-medium hover:border-[var(--nti-input-hover)] cursor-pointer"
                      >
                        {copiedAdminEmail ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-500 shrink-0" />
                            <span>Copied admin Gmail</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3 shrink-0" />
                            <span>Copy {ADMIN_EMAIL}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <p className="text-center text-[11.5px] text-[var(--nti-text-muted)] leading-snug">
                Non-Gmail domains are not permitted. Admins assign operational roles inside Logistics Team Info.
              </p>

              <div className="pt-1">
                <PWAInstallButton variant="login" />
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
