import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleAuthProvider } from './firebase';
import type { AppLang, DbUserProfile, SystemCapabilities } from '../types/comic';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: DbUserProfile | null;
  idToken: string | null;
  loading: boolean;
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
  const [lang, setLangState] = useState<AppLang>('id');
  const [capabilities, setCapabilities] = useState<SystemCapabilities>(DEFAULT_CAPABILITIES);

  const refreshCapabilities = useCallback(async () => {
    try {
      const res = await fetch('/api/system/capabilities');
      if (res.ok) {
        const data = await res.json();
        if (data.capabilities) {
          setCapabilities(data.capabilities);
        }
      }
    } catch (err) {
      console.error('Failed to fetch system capabilities:', err);
    }
  }, []);

  const syncWithServer = useCallback(async (user: User | null) => {
    if (!user) {
      setIdToken(null);
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      const token = await user.getIdToken();
      setIdToken(token);
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setProfile(data.user);
        if (data.user?.preferredLang === 'en' || data.user?.preferredLang === 'id') {
          setLangState(data.user.preferredLang);
        }
      } else if (res.status === 401) {
        setIdToken(null);
        setProfile(null);
      }
    } catch (err) {
      console.error('Failed to sync auth profile:', err);
      setIdToken(null);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshCapabilities();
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
    await signInWithPopup(auth, googleAuthProvider);
  }, []);

  const logout = useCallback(async () => {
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

