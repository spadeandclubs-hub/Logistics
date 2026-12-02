import { AuthUser, PositionType } from '../types/logistics';

const AUTH_SESSION_STORAGE_KEY = 'nti_logistics_auth_session_v1';

export interface StoredAuthSession {
  token: string;
  user: AuthUser;
}

export interface RegisterPayload {
  fullName: string;
  username: string;
  position: PositionType;
  email?: string;
  password: string;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export const getStoredAuthSession = (): StoredAuthSession | null => {
  try {
    const raw =
      localStorage.getItem(AUTH_SESSION_STORAGE_KEY) ||
      sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAuthSession;
    if (parsed && typeof parsed.token === 'string' && parsed.user && typeof parsed.user.username === 'string') {
      return parsed;
    }
  } catch {
    // ignore malformed session
  }
  return null;
};

export const saveStoredAuthSession = (session: StoredAuthSession, remember = true): void => {
  try {
    const serialized = JSON.stringify(session);
    if (remember) {
      localStorage.setItem(AUTH_SESSION_STORAGE_KEY, serialized);
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, serialized);
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
};

export const clearStoredAuthSession = (): void => {
  try {
    localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
  } catch {
    // ignore
  }
};

export async function registerWithUsername(payload: RegisterPayload): Promise<StoredAuthSession> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: AuthUser;
    error?: string;
  };

  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Unable to create account. Please check your inputs.');
  }

  const session: StoredAuthSession = { token: data.token, user: data.user };
  saveStoredAuthSession(session, true);
  return session;
}

export async function loginWithUsername(
  payload: LoginPayload,
  remember = true
): Promise<StoredAuthSession> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    user?: AuthUser;
    error?: string;
  };

  if (!res.ok || !data.token || !data.user) {
    throw new Error(data.error || 'Invalid username or password.');
  }

  const session: StoredAuthSession = { token: data.token, user: data.user };
  saveStoredAuthSession(session, remember);
  return session;
}

export async function fetchCurrentSessionUser(token: string): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as { user?: AuthUser };
    return data.user || null;
  } catch {
    return null;
  }
}

export async function logoutUsernameSession(): Promise<void> {
  const current = getStoredAuthSession();
  clearStoredAuthSession();
  if (!current?.token) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${current.token}`,
      },
    });
  } catch {
    // ignore network failure on logout
  }
}

export async function fetchRegisteredUsers(idToken: string): Promise<AuthUser[]> {
  const res = await fetch('/api/auth/users', {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as {
    users?: AuthUser[];
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Unable to load registered users.');
  }
  return Array.isArray(data.users) ? data.users : [];
}

export async function updateRegisteredUserAccount(
  id: string,
  patch: {
    position?: PositionType;
    fullName?: string;
    email?: string;
  },
  idToken: string
): Promise<AuthUser> {
  const res = await fetch(`/api/auth/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(patch),
  });
  const data = (await res.json().catch(() => ({}))) as {
    user?: AuthUser;
    error?: string;
  };
  if (!res.ok || !data.user) {
    throw new Error(data.error || 'Failed to update registered user profile.');
  }
  return data.user;
}

export async function deleteRegisteredUserAccount(id: string, idToken: string): Promise<void> {
  const res = await fetch(`/api/auth/users/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Failed to remove registered user account.');
  }
}

