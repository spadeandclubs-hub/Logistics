/**
 * Dev Machine Keep-Alive & Screen Wake Lock Service
 * Ensures the dev session, connection, and screen remain awake continuously.
 */

let wakeLockSentinel: any = null;
let heartbeatInterval: any = null;

export const initKeepAlive = (onStatusChange?: (status: boolean) => void) => {
  // 1. Request Screen Wake Lock if available
  const requestWakeLock = async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
        if (onStatusChange) onStatusChange(true);

        wakeLockSentinel.addEventListener('release', () => {
          if (onStatusChange) onStatusChange(false);
          // Re-acquire wake lock only when page is visible (not when camera/other app is foreground)
          setTimeout(() => {
            if (document.visibilityState === 'visible') {
              void requestWakeLock();
            }
          }, 2000);
        });
      }
    } catch (err) {
      // Wake lock might be rejected if browser tab is backgrounded
      if (onStatusChange) onStatusChange(true); // Still keep background heartbeat active
    }
  };

  requestWakeLock();

  // 2. Re-acquire on tab visibility change
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      requestWakeLock();
    }
  };
  document.addEventListener('visibilitychange', handleVisibilityChange);

  // 3. Periodic Keep-Alive Heartbeat (every 25 seconds)
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(() => {
    // Keep dev server network socket and thread awake
    try {
      window.dispatchEvent(new CustomEvent('dev-machine-heartbeat', { detail: { timestamp: Date.now() } }));
    } catch (e) {
      // ignore
    }
  }, 25000);

  return () => {
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (heartbeatInterval) clearInterval(heartbeatInterval);
    if (wakeLockSentinel) {
      wakeLockSentinel.release().catch(() => {});
      wakeLockSentinel = null;
    }
  };
};
