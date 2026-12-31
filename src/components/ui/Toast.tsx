"use client";

import { toast, Toaster } from "sonner";
import styles from "./Toast.module.css";

export type ToastType = "success" | "error" | "warning" | "info";

function showToast(message: string, type: ToastType = "info", durationMs?: number) {
  const text = message.trim();
  if (!text) return;
  toast[type](text, {
    id: `${type}:${text}`,
    duration: durationMs ?? (type === "error" || type === "warning" ? 7000 : 4000),
  });
}

export function useToast() {
  return { showToast };
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Toaster className={styles.toaster} position="bottom-right" closeButton visibleToasts={3}
        mobileOffset={{ bottom: "calc(16px + env(safe-area-inset-bottom))", left: 16, right: 16 }}
        toastOptions={{ classNames: { toast: styles.toast, icon: styles.icon, closeButton: styles.close } }} />
    </>
  );
}
