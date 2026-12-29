"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import Input from "@/components/ui/Input";
import LoadingState from "@/components/ui/LoadingState";
import StatusNotice from "@/components/ui/StatusNotice";
import { validateEmailField } from "@/lib/validation";
import styles from "../login/page.module.css";

type VerifyState = "verifying" | "success" | "error" | "missing";

export default function VerifyEmailClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() || "";

  const { verifyEmail, resendVerification } = useAuth();
  const { showToast } = useToast();

  const [state, setState] = useState<VerifyState>(token ? "verifying" : "missing");
  const [message, setMessage] = useState("");
  const [resendEmail, setResendEmail] = useState("");
  const [emailError, setEmailError] = useState("");
  const [resending, setResending] = useState(false);
  const [resendDone, setResendDone] = useState(false);

  const startedRef = useRef(false);

  useEffect(() => {
    if (!token || startedRef.current) return;
    startedRef.current = true;

    let active = true;
    verifyEmail(token).then((result) => {
      if (!active) return;
      if (result.success) {
        setState("success");
        setMessage(result.message || "Your email is verified and you are now signed in.");
        showToast("Email verified! Welcome to TechChasers.", "success");
        setTimeout(() => {
          router.push("/account");
          router.refresh();
        }, 1800);
      } else {
        setState("error");
        setMessage(
          result.error || "This verification link is invalid or has expired.",
        );
        if (result.email) setResendEmail(result.email);
        showToast(result.error || "Email verification failed.", "error");
      }
    });

    return () => {
      active = false;
    };
  }, [token, verifyEmail, router, showToast]);

  const handleResendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateEmailField(resendEmail);
    if (!check.ok) {
      setEmailError(check.error.message);
      return;
    }
    setEmailError("");
    setResending(true);
    const result = await resendVerification(check.value);
    setResending(false);

    if (result.success) {
      setResendDone(true);
      showToast(result.message || "Verification email sent!", "success");
    } else {
      showToast(result.error || "Could not send verification email.", "error");
    }
  };

  if (state === "verifying") {
    return (
      <div className={styles.card}>
        <LoadingState label="Verifying your email address…" compact />
      </div>
    );
  }

  if (state === "success") {
    return (
      <div className={styles.card}>
        <div className={styles.verifyBox} role="status" aria-live="polite">
          <div className={styles.verifyIcon} aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <h1 className={styles.title}>Email verified</h1>
          <StatusNotice variant="success" title="You're all set">
            {message} Redirecting to your account…
          </StatusNotice>
          <div className={styles.verifyActions}>
            <Link href="/account" className={styles.submit} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>
              Go to my account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.verifyBox}>
        <h1 className={styles.title}>
          {state === "missing" ? "Verification link required" : "Link expired or invalid"}
        </h1>
        <StatusNotice variant="error" title="Could not verify email">
          {state === "missing"
            ? "No verification token was found in this link. Enter your email below to receive a fresh verification link."
            : message}
        </StatusNotice>

        {resendDone ? (
          <StatusNotice variant="success" title="New link sent">
            Check your inbox (and spam folder) for a fresh verification link.
          </StatusNotice>
        ) : (
          <form className={styles.form} style={{ width: "100%", textAlign: "left" }} onSubmit={handleResendSubmit} noValidate>
            <Input
              label="Email address"
              type="email"
              value={resendEmail}
              error={emailError}
              onChange={(e) => {
                setResendEmail(e.target.value);
                if (emailError) setEmailError("");
              }}
              placeholder="you@example.com"
              autoComplete="email"
              disabled={resending}
            />
            <button type="submit" className={styles.submit} disabled={resending}>
              {resending ? "Sending…" : "Send new verification link"}
            </button>
          </form>
        )}

        <Link href="/auth/login" className={styles.secondaryBtn} style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>
          Back to sign in
        </Link>
      </div>
    </div>
  );
}
