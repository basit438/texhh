"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import styles from "./FocusMode.module.css";

interface FocusModeProps {
  label: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}

export default function FocusMode({ label, children, onClose, wide }: FocusModeProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const origin = useRef(pathname);

  useLayoutEffect(() => {
    if (origin.current !== pathname) onClose();
  }, [pathname, onClose]);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const field = node.querySelector<HTMLInputElement>('input:not([type="hidden"]):not(:disabled)');
    if (field) field.autofocus = true;
    node.showModal();
    const viewport = window.visualViewport;
    const fit = () => {
      if (viewport && viewport.scale === 1) {
        node.style.height = viewport.height + "px";
        node.style.top = viewport.offsetTop + "px";
      }
    };
    fit();
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    return () => {
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      node.close();
    };
  }, []);

  async function dismiss() {
    const node = dialog.current;
    if (!node || node.dataset.closing) return;
    node.dataset.closing = "true";
    // An empty animation list (including disabled CSS) must still close the dialog.
    const animations = panel.current?.getAnimations() ?? [];
    await Promise.allSettled(animations.map(animation => animation.finished));
    if (node.open) onClose();
  }

  return (
    <dialog
      className={styles.focus}
      ref={dialog}
      aria-label={label}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        void dismiss();
      }}
      onClick={event => { if (event.target === event.currentTarget) void dismiss(); }}
    >
      <div ref={panel} className={wide ? styles.wide : styles.content}>
        <button type="button" className={styles.close} aria-label={`Close ${label.toLowerCase()}`} onClick={dismiss}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M5 5l14 14M19 5 5 19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </button>
        <div className={styles.scroll}>{children}</div>
      </div>
    </dialog>
  );
}
