"use client";

import { useCallback, useState } from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
import styles from "./Select.module.css";

interface SelectProps {
  id?: string;
  name?: string;
  value: string;
  options: { value: string; label: string }[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  "aria-label"?: string;
  error?: string;
  compact?: boolean;
}

export default function Select({ options, value, onValueChange, name, disabled, error, compact, ...trigger }: SelectProps) {
  // Native modal dialogs sit above body portals, even at the highest z-index.
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const attach = useCallback((node: HTMLButtonElement | null) => {
    if (node) setDialog(node.closest("dialog"));
  }, []);
  return (
    <BaseSelect.Root items={options} value={value} name={name} disabled={disabled}
      onValueChange={next => { if (next !== null) onValueChange(next); }}>
      <BaseSelect.Trigger {...trigger} ref={attach}
        className={styles.trigger} data-compact={compact}
        aria-invalid={!!error} aria-describedby={error ? trigger.id + "-error" : undefined}>
        <BaseSelect.Value className={styles.value} />
        <BaseSelect.Icon className={styles.icon}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </BaseSelect.Icon>
      </BaseSelect.Trigger>
      <BaseSelect.Portal container={dialog ?? undefined}>
        <BaseSelect.Positioner className={styles.positioner} sideOffset={6} align="start" alignItemWithTrigger={false}>
          <BaseSelect.Popup className={styles.popup}>
            <BaseSelect.List>
              {options.map(option => (
                <BaseSelect.Item key={option.value} value={option.value} className={styles.item}>
                  <BaseSelect.ItemText>{option.label}</BaseSelect.ItemText>
                  <BaseSelect.ItemIndicator aria-hidden="true">✓</BaseSelect.ItemIndicator>
                </BaseSelect.Item>
              ))}
            </BaseSelect.List>
          </BaseSelect.Popup>
        </BaseSelect.Positioner>
      </BaseSelect.Portal>
    </BaseSelect.Root>
  );
}
