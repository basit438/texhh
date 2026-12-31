"use client";

import { useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import styles from "./DateField.module.css";

interface Props {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export default function DateField({ id, value, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const date = value ? new Date(value + "T00:00:00") : undefined;

  function select(day?: Date) {
    // A delivery date is a local calendar day, not a UTC timestamp.
    onChange(day ? [day.getFullYear(), day.getMonth() + 1, day.getDate()]
      .map(n => String(n).padStart(2, "0")).join("-") : "");
    setOpen(false);
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger id={id} disabled={disabled} className={styles.trigger}>
        {date ? date.toLocaleDateString("en-IN", { dateStyle: "medium" }) : "Choose date"}
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <rect x="2" y="4" width="16" height="14" rx="3" /><path d="M6 2v4m8-4v4M2 9h16" />
        </svg>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className={styles.positioner} sideOffset={6}>
          <Popover.Popup className={styles.calendar} aria-label="Estimated delivery">
            <DayPicker mode="single" selected={date} defaultMonth={date} onSelect={select} />
            {date && <button type="button" onClick={() => select()}>Clear date</button>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
