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

  return (
    <dialog
      className={styles.focus}
      ref={dialog}
      aria-label={label}
      onCancel={event => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      onClick={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <button type="button" className={styles.close} aria-label={`Close ${label.toLowerCase()}`} onClick={onClose}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M5 5l14 14M19 5 5 19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      </button>
      <div className={wide ? styles.wide : styles.content}>{children}</div>
    </dialog>
  );
}
