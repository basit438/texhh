"use client";

import React, { createContext, useContext, useState, useCallback, useRef } from "react";
import styles from "./Toast.module.css";

export type ToastType = "success" | "error" | "warning" | "info";

interface Toast {
  id: string;
  message: string;
  type: ToastType;
  exiting?: boolean;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);
const MAX_TOASTS = 4;

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const recentRef = useRef<Map<string, number>>(new Map());
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const removeToast = useCallback((id: string) => {
    const existingTimer = timersRef.current.get(id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      timersRef.current.delete(id);
    }
    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)),
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 200);
  }, []);

  const scheduleDismiss = useCallback(
    (id: string, durationMs: number) => {
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing);
      timersRef.current.set(
        id,
        setTimeout(() => removeToast(id), durationMs),
      );
    },
    [removeToast],
  );

  const showToast = useCallback(
    (message: string, type: ToastType = "info", durationMs?: number) => {
      const trimmed = message.trim();
      if (!trimmed) return;

      // Deduplicate identical toasts fired within 1.5s.
      const dedupeKey = `${type}:${trimmed}`;
      const now = Date.now();
      const last = recentRef.current.get(dedupeKey) ?? 0;
      if (now - last < 1500) return;
      recentRef.current.set(dedupeKey, now);

      const id = `toast-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const ttl = durationMs ?? (type === "error" || type === "warning" ? 5500 : 4000);

      setToasts((prev) => {
        const next = [...prev, { id, message: trimmed, type }];
        return next.length > MAX_TOASTS ? next.slice(next.length - MAX_TOASTS) : next;
      });
      scheduleDismiss(id, ttl);
    },
    [scheduleDismiss],
  );

  const pauseToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className={styles.toastContainer} aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.type === "error" || toast.type === "warning" ? "alert" : "status"}
            onMouseEnter={() => pauseToast(toast.id)}
            onMouseLeave={() => scheduleDismiss(toast.id, 2500)}
            className={`${styles.toast} ${styles[toast.type]} ${
              toast.exiting ? styles.toastExiting : ""
            }`}
          >
            <span className={`${styles.icon} ${styles[`${toast.type}Icon`]}`} aria-hidden="true">
              {toast.type === "success" && (
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <path
                    d="M6.5 10.2l2.3 2.3 4.7-4.8"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              {toast.type === "error" && (
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M10 6.5v4.2m0 2.8h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              )}
              {toast.type === "warning" && (
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <path
                    d="M8.6 3.6 2.1 15a1.5 1.5 0 0 0 1.3 2.25h13.2a1.5 1.5 0 0 0 1.3-2.25L11.4 3.6a1.5 1.5 0 0 0-2.8 0Z"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinejoin="round"
                  />
                  <path d="M10 7.5v3.5m0 2.7h.01" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
              )}
              {toast.type === "info" && (
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
                  <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.8" />
                  <path d="M10 9v4.5m0-7h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              )}
            </span>
            <span className={styles.message}>{toast.message}</span>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={() => removeToast(toast.id)}
              aria-label="Dismiss notification"
              id={`toast-close-${toast.id}`}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
