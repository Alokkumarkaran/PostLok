"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  apiFetch,
  setAuthToken,
  subscribeUnauthorized,
} from "@frontend/lib/apiClient";
import type { AuthSessionResponse, AuthUserDTO } from "@shared/types";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: AuthUserDTO | null;
  hasUsers: boolean | null;
  dbConfigured: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [user, setUser] = useState<AuthUserDTO | null>(null);
  const [hasUsers, setHasUsers] = useState<boolean | null>(null);
  const [dbConfigured, setDbConfigured] = useState<boolean>(true);

  const loadAuthStatus = useCallback(async () => {
    try {
      const sRes = await apiFetch("/api/auth/status", { cache: "no-store" });
      if (sRes.ok) {
        const sData = (await sRes.json()) as {
          dbConfigured?: boolean;
          hasUsers?: boolean;
        };
        setDbConfigured(sData.dbConfigured ?? true);
        setHasUsers(typeof sData.hasUsers === "boolean" ? sData.hasUsers : true);
      }
    } catch {
      // ignore transient status failure
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const res = await apiFetch("/api/auth/session", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as AuthSessionResponse;
        if (data.authenticated && data.user) {
          setUser(data.user);
          setHasUsers(true);
          setStatus("authenticated");
          return;
        }
      }
      setAuthToken(null);
      setUser(null);
      setStatus("unauthenticated");
      await loadAuthStatus();
    } catch {
      setUser(null);
      setStatus("unauthenticated");
      await loadAuthStatus();
    }
  }, [loadAuthStatus]);

  useEffect(() => {
    void refreshSession();
    return subscribeUnauthorized(() => {
      setUser(null);
      setStatus("unauthenticated");
      void loadAuthStatus();
    });
  }, [refreshSession, loadAuthStatus]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      user?: AuthUserDTO;
      token?: string;
    };
    if (!res.ok || !data.user) {
      throw new Error(data.error || "Sign in failed. Please check credentials.");
    }
    if (data.token) setAuthToken(data.token);
    setUser(data.user);
    setHasUsers(true);
    setStatus("authenticated");
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      const res = await apiFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        user?: AuthUserDTO;
        token?: string;
      };
      if (!res.ok || !data.user) {
        throw new Error(data.error || "Could not create workspace account.");
      }
      if (data.token) setAuthToken(data.token);
      setUser(data.user);
      setHasUsers(true);
      setStatus("authenticated");
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // clear local session regardless
    }
    setAuthToken(null);
    setUser(null);
    setStatus("unauthenticated");
    await loadAuthStatus();
  }, [loadAuthStatus]);

  return (
    <AuthContext.Provider
      value={{
        status,
        user,
        hasUsers,
        dbConfigured,
        login,
        register,
        logout,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
