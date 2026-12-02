import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
] as const;

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => {
  googleProvider.addScope(scope);
});
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedWorkspaceAccessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

const notifyTokenListeners = () => {
  tokenListeners.forEach((listener) => {
    try {
      listener(cachedWorkspaceAccessToken);
    } catch {
      // ignore listener errors
    }
  });
};

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function setWorkspaceAccessToken(token: string | null): void {
  const next = token && token.trim() ? token.trim() : null;
  if (cachedWorkspaceAccessToken === next) return;
  cachedWorkspaceAccessToken = next;
  notifyTokenListeners();
}

export function clearWorkspaceAccessToken(): void {
  setWorkspaceAccessToken(null);
}

export function subscribeWorkspaceTokenChange(
  listener: (token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

let pendingSignInPromise: Promise<{ user: User; accessToken: string | null }> | null = null;

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  if (pendingSignInPromise) {
    return pendingSignInPromise;
  }

  pendingSignInPromise = (async () => {
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken || null;
    setWorkspaceAccessToken(token);
    return { user: result.user, accessToken: token };
  })().finally(() => {
    pendingSignInPromise = null;
  });

  return pendingSignInPromise;
}

export async function signOutGoogleWorkspace(): Promise<void> {
  clearWorkspaceAccessToken();
  await signOut(auth);
}

// Automatically clear in-memory token whenever Firebase Auth signs out
onAuthStateChanged(auth, (user) => {
  if (!user) {
    clearWorkspaceAccessToken();
  }
});

export function isWorkspaceAuthError(error: unknown): boolean {
  if (!error) return false;
  const raw =
    typeof error === 'string'
      ? error
      : error instanceof Error
      ? error.message
      : JSON.stringify(error);
  const lower = raw.toLowerCase();
  return (
    lower.includes('401') ||
    lower.includes('unauthenticated') ||
    lower.includes('invalid credentials') ||
    lower.includes('access token') ||
    lower.includes('insufficient authentication scopes')
  );
}
