'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest } from '@/lib/api';
import { formatRetryAfter, type ApiError } from '@/lib/result';
import type { IAddress } from '@/types';

export interface AuthUser {
  _id: string;
  name: string;
  email: string;
  role: 'admin' | 'customer';
  emailVerified?: boolean;
  phone?: string;
  addresses?: IAddress[];
  createdAt?: string;
}

export interface AuthActionResult {
  success: boolean;
  error?: string;
  code?: ApiError['code'];
  email?: string;
  retryAfter?: number;
  requiresVerification?: boolean;
  emailSent?: boolean;
  alreadyVerified?: boolean;
  message?: string;
}

interface AuthApiPayload {
  success: boolean;
  data?: AuthUser;
  requiresVerification?: boolean;
  emailSent?: boolean;
  alreadyVerified?: boolean;
  message?: string;
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string) => Promise<AuthActionResult>;
  register: (name: string, email: string, password: string) => Promise<AuthActionResult>;
  resendVerification: (email: string) => Promise<AuthActionResult>;
  verifyEmail: (token: string) => Promise<AuthActionResult>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapApiError(error: ApiError): AuthActionResult {
  if (error.code === 'RATE_LIMITED') {
    return {
      success: false,
      code: error.code,
      retryAfter: error.retryAfter,
      error: `${error.message} Try again in ${formatRetryAfter(error.retryAfter)}.`,
    };
  }
  if (error.code === 'EMAIL_NOT_VERIFIED' || error.code === 'TOKEN_EXPIRED') {
    return {
      success: false,
      code: error.code,
      email: error.email,
      error: error.message,
    };
  }
  return {
    success: false,
    code: error.code,
    error: error.message,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const refreshInFlight = useRef<Promise<void> | null>(null);

  const refreshUser = useCallback(async () => {
    if (refreshInFlight.current) {
      return refreshInFlight.current;
    }

    const job = (async () => {
      const result = await apiRequest<AuthApiPayload>('/api/auth/me', { method: 'GET' });
      if (result.ok && result.value.data) {
        setUser(result.value.data);
      } else {
        setUser(null);
      }
      setIsLoading(false);
    })();

    refreshInFlight.current = job;
    try {
      await job;
    } finally {
      refreshInFlight.current = null;
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string): Promise<AuthActionResult> => {
    const result = await apiRequest<AuthApiPayload>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    if (!result.ok) {
      return mapApiError(result.error);
    }

    if (result.value.data) {
      setUser(result.value.data);
    }
    return { success: true, message: 'Signed in successfully.' };
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string): Promise<AuthActionResult> => {
      const result = await apiRequest<AuthApiPayload>('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });

      if (!result.ok) {
        return mapApiError(result.error);
      }

      const payload = result.value;
      // Only set authenticated user if the server did not require email verification.
      if (!payload.requiresVerification && payload.data) {
        setUser(payload.data);
      }

      return {
        success: true,
        requiresVerification: Boolean(payload.requiresVerification),
        emailSent: payload.emailSent,
        email: payload.data?.email ?? email,
        message:
          payload.message ||
          'Account created! Please check your email to verify your address.',
      };
    },
    [],
  );

  const resendVerification = useCallback(async (email: string): Promise<AuthActionResult> => {
    const result = await apiRequest<AuthApiPayload>('/api/auth/resend-verification', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });

    if (!result.ok) {
      return mapApiError(result.error);
    }

    return {
      success: true,
      emailSent: result.value.emailSent,
      alreadyVerified: result.value.alreadyVerified,
      message: result.value.message || 'Verification email sent.',
    };
  }, []);

  const verifyEmail = useCallback(async (token: string): Promise<AuthActionResult> => {
    const result = await apiRequest<AuthApiPayload>('/api/auth/verify-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    if (!result.ok) {
      return mapApiError(result.error);
    }

    if (result.value.data) {
      setUser(result.value.data);
    }

    return {
      success: true,
      message: result.value.message || 'Email verified successfully!',
    };
  }, []);

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        isAdmin: user?.role === 'admin',
        login,
        register,
        resendVerification,
        verifyEmail,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
