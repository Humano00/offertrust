import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Company, UserProfile } from '../../../shared/types';
import { api, getStoredToken, setStoredToken } from '../lib/api';
import {
  firebaseLogout,
  firebaseRegisterEmail,
  firebaseSignInEmail,
  firebaseSignInGoogle,
  isFirebaseWebConfigured,
} from '../lib/firebaseClient';

interface AuthContextValue {
  user: UserProfile | null;
  company: Company | null;
  mode: 'firebase' | 'local-demo';
  aiConfigured: boolean;
  firebaseWebConfigured: boolean;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  demoSignIn: (email: string, displayName?: string) => Promise<void>;
  firebaseEmailSignIn: (email: string, password: string) => Promise<void>;
  firebaseEmailRegister: (email: string, password: string) => Promise<void>;
  firebaseGoogleSignIn: () => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [mode, setMode] = useState<'firebase' | 'local-demo'>('local-demo');
  const [aiConfigured, setAiConfigured] = useState(false);
  const [loading, setLoading] = useState(true);

  const refreshAuth = useCallback(async () => {
    try {
      const cfg = await api.getConfig();
      setMode(cfg.mode);
      setAiConfigured(cfg.aiConfigured);

      const token = getStoredToken();
      if (!token) {
        setUser(null);
        setCompany(null);
        return;
      }

      const me = await api.getMe();
      setUser(me.user);
      setCompany(me.company);
    } catch {
      setStoredToken(null);
      setUser(null);
      setCompany(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
  }, [refreshAuth]);

  const demoSignIn = useCallback(async (email: string, displayName?: string) => {
    const res = await api.demoLogin(email, displayName);
    setStoredToken(res.token);
    setUser(res.user);
    setCompany(res.company);
  }, []);

  const firebaseEmailSignIn = useCallback(
    async (email: string, password: string) => {
      const idToken = await firebaseSignInEmail(email, password);
      setStoredToken(idToken);
      await refreshAuth();
    },
    [refreshAuth]
  );

  const firebaseEmailRegister = useCallback(async (email: string, password: string) => {
    await firebaseRegisterEmail(email, password);
  }, []);

  const firebaseGoogleSignIn = useCallback(async () => {
    const idToken = await firebaseSignInGoogle();
    setStoredToken(idToken);
    await refreshAuth();
  }, [refreshAuth]);

  const signOut = useCallback(() => {
    setStoredToken(null);
    setUser(null);
    setCompany(null);
    void firebaseLogout();
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        company,
        mode,
        aiConfigured,
        firebaseWebConfigured: isFirebaseWebConfigured,
        loading,
        refreshAuth,
        demoSignIn,
        firebaseEmailSignIn,
        firebaseEmailRegister,
        firebaseGoogleSignIn,
        signOut,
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
