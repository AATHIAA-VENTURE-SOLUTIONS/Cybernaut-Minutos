import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { PermissionCode, RoleCode } from '@cybernaut/shared';
import { apiRequest } from '../lib/api';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  timezone: string;
  mfaEnabled: boolean;
  organization: {
    id: string;
    name: string;
    slug: string;
    timezone: string;
  };
  employee: {
    id: string;
    employeeCode: string;
    employmentType: string;
    employmentStatus: string;
    onboardingStatus: string;
    department?: { id: string; name: string; code: string } | null;
    designation?: { id: string; title: string } | null;
  } | null;
  roles: RoleCode[];
  permissions: PermissionCode[];
  featureFlags?: Record<string, unknown>;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  socket: Socket | null;
  unreadNotifications: number;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
  refreshUser: () => Promise<void>;
  login: (
    email: string,
    password: string,
    mfaCode?: string,
  ) => Promise<{ mfaRequired?: boolean }>;
  logout: () => Promise<void>;
  hasPermission: (perm: PermissionCode) => boolean;
  hasAnyPermission: (...perms: PermissionCode[]) => boolean;
  hasRole: (role: RoleCode) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiRequest<{ user: AuthUser }>('/auth/me');
      setUser(data.user);
      const notif = await apiRequest<{ unreadCount: number }>('/notifications').catch(() => ({
        unreadCount: 0,
      }));
      setUnreadNotifications(notif.unreadCount);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (!user) {
      setSocket((prev) => {
        prev?.disconnect();
        return null;
      });
      return;
    }

    const s = io('/', {
      withCredentials: true,
      transports: ['websocket', 'polling'],
    });
    s.on('notification:new', () => {
      setUnreadNotifications((c) => c + 1);
    });
    setSocket(s);

    return () => {
      s.disconnect();
    };
  }, [user]);

  const login = useCallback(
    async (email: string, password: string, mfaCode?: string) => {
      const res = await apiRequest<{ mfaRequired?: boolean; user?: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, ...(mfaCode ? { mfaCode } : {}) }),
      });
      if (res.mfaRequired) {
        return { mfaRequired: true };
      }
      await refreshUser();
      return {};
    },
    [refreshUser],
  );

  const logout = useCallback(async () => {
    await apiRequest('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setUser(null);
    setUnreadNotifications(0);
  }, []);

  const hasPermission = useCallback(
    (perm: PermissionCode) => Boolean(user?.permissions.includes(perm)),
    [user],
  );

  const hasAnyPermission = useCallback(
    (...perms: PermissionCode[]) => Boolean(user && perms.some((p) => user.permissions.includes(p))),
    [user],
  );

  const hasRole = useCallback(
    (role: RoleCode) => Boolean(user?.roles.includes(role)),
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        socket,
        unreadNotifications,
        setUnreadNotifications,
        refreshUser,
        login,
        logout,
        hasPermission,
        hasAnyPermission,
        hasRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
