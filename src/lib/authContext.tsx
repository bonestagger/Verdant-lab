import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import type { AuthStatus, UserRole } from '../types/greenhouse';
import { auth, googleProvider } from './firebase';
import { ApiError, fetchMe } from './apiClient';

interface AuthContextValue {
  user: User | null;
  role: UserRole | null;
  status: AuthStatus;
  firstName: string;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: (reasonMessage?: string) => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function extractFirstName(user: User | null): string {
  if (!user) return 'demo';
  const display = (user.displayName || '').trim();
  if (display) {
    return display.split(/\s+/)[0] || display;
  }
  const email = (user.email || '').trim();
  if (email.includes('@')) {
    return email.split('@')[0];
  }
  return 'Member';
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code ?? '')
      : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');

  if (code === 'auth/popup-closed-by-user') {
    return 'You closed the sign-in window. Try again.';
  }
  if (
    code === 'auth/popup-blocked' ||
    code === 'auth/cancelled-popup-request'
  ) {
    return 'The sign-in popup was blocked by your browser. Please allow popups or try again.';
  }
  if (code === 'auth/network-request-failed' || msg.includes('network')) {
    return 'No internet connection. Check your network and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This website address is not approved for login yet. The owner must add it in Firebase > Authentication > Settings > Authorized domains.';
  }
  if (code === 'auth/user-token-expired' || code === 'auth/id-token-expired') {
    return 'Your sign-in session expired. Please sign in again.';
  }
  return 'Could not sign in with Google right now. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Capture any error returned from a redirect sign-in fallback
  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      setAuthError(mapFirebaseAuthError(err));
    });
  }, []);

  useEffect(() => {
    let active = true;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        if (!active) return;
        setUser(null);
        setRole(null);
        setStatus('signed-out');
        return;
      }

      if (!active) return;
      setUser(firebaseUser);
      setStatus('loading');
      setAuthError(null);

      try {
        const me = await fetchMe();
        if (!active) return;
        setRole(me.role);
        setStatus('approved');
      } catch (err) {
        if (!active) return;
        if (err instanceof ApiError) {
          if (err.status === 503 && err.code === 'owner_not_configured') {
            setRole(null);
            setStatus('owner-not-configured');
            return;
          }
          if (err.status === 403 && err.code === 'not_approved') {
            setRole(null);
            setStatus('pending');
            return;
          }
          if (err.status === 401) {
            setRole(null);
            setStatus('signed-out');
            setAuthError('Your sign-in session expired. Please sign in again.');
            void signOut(auth).catch(() => {});
            return;
          }
        }
        setAuthError(
          'Cannot reach the greenhouse server right now. Check your connection and reload.',
        );
        setRole(null);
        setStatus('pending');
      }
    });

    return () => {
      active = false;
      unsubAuth();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      // Fall back to redirect if popup is blocked or unsupported in embedded preview
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/web-storage-unsupported'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setAuthError(mapFirebaseAuthError(redirectErr));
        }
      } else {
        setAuthError(mapFirebaseAuthError(err));
      }
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async (reasonMessage?: string) => {
    setRole(null);
    setStatus('signed-out');
    setAuthError(reasonMessage ?? null);
    try {
      await signOut(auth);
    } catch {
      // Even if signOut fails offline, local state is cleared
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      role,
      status,
      firstName: extractFirstName(user),
      authError,
      signingIn,
      signInWithGoogle,
      signOutUser,
      clearAuthError: () => setAuthError(null),
    }),
    [
      user,
      role,
      status,
      authError,
      signingIn,
      signInWithGoogle,
      signOutUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
