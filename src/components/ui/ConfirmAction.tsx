"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";
import styles from "./ConfirmAction.module.css";

interface Props {
  title: string;
  description: string;
  action: string;
  onDismiss: () => void;
  onConfirm: () => void;
}

export default function ConfirmAction({ title, description, action, onDismiss, onConfirm }: Props) {
  return (
    <AlertDialog.Root defaultOpen onOpenChange={open => { if (!open) onDismiss(); }}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={styles.backdrop} />
        <AlertDialog.Popup className={styles.popup}>
          <AlertDialog.Title>{title}</AlertDialog.Title>
          <AlertDialog.Description>{description}</AlertDialog.Description>
          <div className={styles.actions}>
            <AlertDialog.Close>Go back</AlertDialog.Close>
            <button type="button" onClick={() => { onDismiss(); onConfirm(); }}>{action}</button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
