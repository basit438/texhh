"use client";

import { Input } from "@base-ui/react/input";
import { useId, useState, type ComponentProps } from "react";
import styles from "./Fields.module.css";

type Props = ComponentProps<"input"> & { error?: string };

export function TextField({ error, className, onChange, id, ...props }: Props) {
  const generated = useId();
  const [constraint, setConstraint] = useState("");
  const message = error || constraint;
  const errorId = (id ?? generated) + "-error";
  return (
    <>
      <Input {...props} id={id ?? generated} className={`${styles.control} ${className ?? ""}`}
        aria-invalid={message ? true : undefined}
        aria-describedby={message ? errorId : props["aria-describedby"]}
        onInvalid={event => {
          event.preventDefault();
          const field = event.currentTarget;
          setConstraint(field.validationMessage);
          if (field.form?.querySelector(":invalid") === field) field.focus();
        }}
        onChange={event => {
          if (constraint) setConstraint(event.currentTarget.validationMessage);
          onChange?.(event);
        }} />
      {message && <span className={styles.error} id={errorId} role="alert">{message}</span>}
    </>
  );
}

export function TextArea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea {...props} className={`${styles.control} ${className ?? ""}`} />;
}
