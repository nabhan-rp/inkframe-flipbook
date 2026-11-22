import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { auth, googleAuthProvider } from './firebase';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AppLang, DbUserProfile, SystemCapabilities } from '../types/comic';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: DbUserProfile | null;
  idToken: string | null;
  loading: boolean;
  authError: string | null;
  clearAuthError: () => void;
  lang: AppLang;
  capabilities: SystemCapabilities;
  setLang: (lang: AppLang) => void;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  refreshCapabilities: () => Promise<void>;
  getAuthHeaders: () => Promise<Record<string, string>>;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

const DEFAULT_CAPABILITIES: SystemCapabilities = {
  aiMasterEnabled: true,
  aiDocSummaryEnabled: true,
  effectiveDocAiEnabled: true,
  bookPublishPolicy: 'moderation_first',
  blogCreatePolicy: 'admin_dev',
  commentPolicy: 'open_logged_in',
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<DbUserProfile | null>(null);
  const [idToken, setIdToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [lang, setLangState] = useState<AppLang>('id');
  const [capabilities, setCapabilities] = useState<SystemCapabilities>(DEFAULT_CAPABILITIES);
  const loginInFlightRef = useRef(false);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const refreshCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/system/capabilities');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.capabilities) {
          setCapabilities(data.capabilities);
        }
      }
    } catch (err) {
      console.error('Failed to fetch system capabilities:', err);
    }
  }, []);

  const syncWithServer = useCallback(async (user: User | null, forceRefresh = false) => {
    if (!user) {
      setIdToken(null);
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      let token = await user.getIdToken(forceRefresh);
      setIdToken(token);
      let res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });

      // Retry once with forced token refresh in case the cached ID token belonged to an earlier project/session
      if (res.status === 401 && !forceRefresh) {
        token = await user.getIdToken(true);
        setIdToken(token);
        res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
      }

      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json();
        if (data.user) {
          setProfile(data.user);
          setAuthError(null);
          if (data.user?.preferredLang === 'en' || data.user?.preferredLang === 'id') {
            setLangState(data.user.preferredLang);
          }
          return;
        }
      }

      const errPayload = contentType.includes('application/json')
        ? await res.json().catch(() => ({}))
        : {};
      const detail =
        typeof errPayload?.error === 'string' && errPayload.error
          ? errPayload.error
          : `HTTP ${res.status} (endpoint /api/auth/me tidak mengembalikan profil JSON)`;
      setAuthError(
        `Akun Google (${user.email || user.uid}) berhasil masuk di Firebase, namun sinkronisasi profil server gagal: ${detail}`,
      );
      setIdToken(null);
      setProfile(null);
    } catch (err) {
      console.error('Failed to sync auth profile:', err);
      setAuthError(
        `Gagal menautkan akun Google ke server aplikasi (${err instanceof Error ? err.message : 'network error'}).`,
      );
      setIdToken(null);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCapabilities();
    getRedirectResult(auth)
      .then((cred) => {
        if (cred?.user) {
          setFirebaseUser(cred.user);
          void syncWithServer(cred.user, true);
        }
      })
      .catch((err: unknown) => {
        const code = (err as { code?: string })?.code || '';
        if (code && code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
          const host = typeof window !== 'undefined' ? window.location.hostname : 'unknown-host';
          setAuthError(
            code === 'auth/unauthorized-domain'
              ? `Domain "${host}" belum didaftarkan di Authorized Domains Firebase Authentication (proyek aktif: ${firebaseConfig.projectId}).`
              : `Gagal menyelesaikan redirect login Google (${code}).`,
          );
        }
      });

    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      void syncWithServer(user);
    });
    return () => unsub();
  }, [syncWithServer, refreshCapabilities]);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (auth.currentUser) {
        try {
          const freshToken = await auth.currentUser.getIdToken();
          setIdToken(freshToken);
          headers.set('Authorization', `Bearer ${freshToken}`);
        } catch (tokenErr) {
          console.warn('Unable to refresh Firebase token for request:', tokenErr);
          if (idToken) {
            headers.set('Authorization', `Bearer ${idToken}`);
          }
        }
      } else if (idToken) {
        headers.set('Authorization', `Bearer ${idToken}`);
      }
      if (!headers.has('Content-Type') && init.body && typeof init.body === 'string') {
        headers.set('Content-Type', 'application/json');
      }

      const method = (init.method || 'GET').toUpperCase();
      try {
        return await fetch(url, { ...init, headers });
      } catch (err) {
        if (method === 'GET' || method === 'HEAD') {
          await new Promise((resolve) => setTimeout(resolve, 350));
          return fetch(url, { ...init, headers });
        }
        throw err;
      }
    },
    [idToken],
  );

  const setLang = useCallback(
    (nextLang: AppLang) => {
      setLangState(nextLang);
      if (auth.currentUser) {
        void authFetch('/api/auth/preferences', {
          method: 'PATCH',
          body: JSON.stringify({ preferredLang: nextLang }),
        });
      }
    },
    [authFetch],
  );

  const loginWithGoogle = useCallback(async () => {
    if (loginInFlightRef.current) return;
    loginInFlightRef.current = true;
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      if (cred?.user) {
        setFirebaseUser(cred.user);
        await syncWithServer(cred.user, true);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      // User closed or cancelled the popup — expected interactive cancellation, never throw uncaught error.
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleAuthProvider);
          return;
        } catch {
          setAuthError(
            lang === 'en'
              ? 'Google sign-in popup was blocked by your browser. Please allow popups and try again.'
              : 'Popup login Google diblokir peramban. Izinkan popup untuk situs ini lalu coba lagi.',
          );
          return;
        }
      }
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'unknown-host';
        setAuthError(
          lang === 'en'
            ? `Domain "${host}" is not authorized in Firebase Authentication (active project: ${firebaseConfig.projectId}).`
            : `Domain "${host}" belum didaftarkan di Authorized Domains Firebase Authentication (proyek aktif: ${firebaseConfig.projectId}).`,
        );
        return;
      }
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          lang === 'en'
            ? `Google Sign-In is not enabled in Firebase Authentication for project ${firebaseConfig.projectId}.`
            : `Metode login Google belum diaktifkan di Firebase Authentication untuk proyek ${firebaseConfig.projectId}.`,
        );
        return;
      }
      setAuthError(
        lang === 'en'
          ? `Unable to complete Google sign-in (${code || 'error'}). Please try again.`
          : `Gagal menyelesaikan proses masuk dengan Google (${code || 'error'}). Silakan coba lagi.`,
      );
    } finally {
      loginInFlightRef.current = false;
    }
  }, [lang, syncWithServer]);

  const logout = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setProfile(null);
    setIdToken(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    await syncWithServer(auth.currentUser);
  }, [syncWithServer]);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (auth.currentUser) {
      try {
        const freshToken = await auth.currentUser.getIdToken();
        return { Authorization: `Bearer ${freshToken}` };
      } catch {
        // fallback below
      }
    }
    return idToken ? { Authorization: `Bearer ${idToken}` } : {};
  }, [idToken]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        idToken,
        loading,
        authError,
        clearAuthError,
        lang,
        capabilities,
        setLang,
        loginWithGoogle,
        logout,
        refreshProfile,
        refreshCapabilities,
        getAuthHeaders,
        authFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

