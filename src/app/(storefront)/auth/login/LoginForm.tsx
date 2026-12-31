"use client";

import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ui/Toast";
import Input from "@/components/ui/Input";
import StatusNotice from "@/components/ui/StatusNotice";
import {
  fieldErrorsToMap,
  getPasswordStrength,
  validateLoginForm,
  validateRegisterForm,
} from "@/lib/validation";
import styles from "./page.module.css";

interface PendingVerification {
  email: string;
  emailSent: boolean;
  message: string;
}

export default function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Only same-site paths: `//evil.com` and absolute URLs would navigate off-site.
  const redirectParam = searchParams.get("redirect") || "";
  const redirect =
    redirectParam.startsWith("/") && !redirectParam.startsWith("//")
      ? redirectParam
      : "/account";
  const initialMode = searchParams.get("mode") === "register" ? "register" : "login";

  const { login, register, resendVerification } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<{
    variant: "error" | "warning" | "info" | "success";
    title: string;
    message: string;
    unverifiedEmail?: string;
  } | null>(null);
  const [pendingVerification, setPendingVerification] =
    useState<PendingVerification | null>(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const clearFieldError = (field: string) => {
    if (fieldErrors[field]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const switchMode = (nextMode: "login" | "register") => {
    setMode(nextMode);
    setFieldErrors({});
    setBanner(null);
    setPendingVerification(null);
  };

  const handleResend = async (targetEmail: string) => {
    if (!targetEmail || resending || cooldown > 0) return;
    setResending(true);
    const result = await resendVerification(targetEmail);
    setResending(false);

    if (result.success) {
      if (result.alreadyVerified) {
        showToast(result.message || "Email is already verified. You can sign in.", "info");
        setPendingVerification(null);
        setMode("login");
        setBanner({
          variant: "success",
          title: "Already verified",
          message: result.message || "Your email is already verified. Sign in below.",
        });
        return;
      }
      setCooldown(60);
      showToast(result.message || `Verification email sent to ${targetEmail}`, "success");
      setPendingVerification((prev) =>
        prev
          ? {
              ...prev,
              emailSent: true,
              message:
                result.message ||
                `A fresh verification link has been sent to ${targetEmail}.`,
            }
          : prev,
      );
      setBanner((prev) =>
        prev?.unverifiedEmail
          ? {
              variant: "success",
              title: "Verification email sent",
              message: `Check ${targetEmail} (and your spam folder) for the link, then sign in.`,
            }
          : prev,
      );
    } else {
      showToast(result.error || "Could not resend verification email.", "error");
      setBanner({
        variant: "error",
        title: "Could not send email",
        message: result.error || "Please try again in a moment.",
        unverifiedEmail: targetEmail,
      });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    const form = e.currentTarget;
    const focusInvalid = () => requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    e.preventDefault();
    setBanner(null);

    if (mode === "login") {
      const validation = validateLoginForm({ email, password });
      if (!validation.ok) {
        const map = fieldErrorsToMap(validation.error);
        setFieldErrors(map);
        focusInvalid();
        showToast("Please check the highlighted fields.", "warning");
        return;
      }
      setFieldErrors({});
      setLoading(true);
      const result = await login(validation.value.email, validation.value.password);
      setLoading(false);

      if (result.success) {
        showToast("Welcome back! Signed in successfully.", "success");
        router.push(redirect);
        router.refresh();
        return;
      }

      if (result.code === "EMAIL_NOT_VERIFIED") {
        const unverifiedEmail = result.email || validation.value.email;
        setBanner({
          variant: "warning",
          title: "Verify your email to sign in",
          message:
            result.error ||
            "Your account is not verified yet. Please open the verification link in your inbox.",
          unverifiedEmail,
        });
        showToast("Please verify your email before signing in.", "warning");
        return;
      }

      const errorMsg = result.error || "Unable to sign in. Please check your credentials.";
      setBanner({
        variant: "error",
        title: result.code === "RATE_LIMITED" ? "Too many attempts" : "Sign in failed",
        message: errorMsg,
      });
      showToast(errorMsg, "error");
      return;
    }

    // Register mode — collect-all frontend validation before hitting the API.
    const validation = validateRegisterForm({
      name,
      email,
      password,
      confirmPassword,
    });
    if (!validation.ok) {
      const map = fieldErrorsToMap(validation.error);
      setFieldErrors(map);
      focusInvalid();
      showToast("Please fix the highlighted fields before creating your account.", "warning");
      return;
    }

    setFieldErrors({});
    setLoading(true);
    const result = await register(
      validation.value.name,
      validation.value.email,
      validation.value.password,
    );
    setLoading(false);

    if (result.success) {
      if (result.requiresVerification) {
        const registeredEmail = result.email || validation.value.email;
        setPendingVerification({
          email: registeredEmail,
          emailSent: result.emailSent !== false,
          message:
            result.message ||
            `We sent a verification link to ${registeredEmail}. Open it to activate your account.`,
        });
        setPassword("");
        setConfirmPassword("");
        if (result.emailSent !== false) {
          setCooldown(60);
          showToast(`Verification email sent to ${registeredEmail}!`, "success", 6000);
        } else {
          showToast(
            "Account created, but we couldn't deliver the verification email yet. Try resending.",
            "warning",
            6000,
          );
        }
        return;
      }

      showToast("Account created! Welcome to TechChasers.", "success");
      router.push(redirect);
      router.refresh();
      return;
    }

    if (result.code === "EMAIL_NOT_VERIFIED") {
      const unverifiedEmail = result.email || validation.value.email;
      setBanner({
        variant: "warning",
        title: "Account awaiting verification",
        message:
          result.error ||
          "This email is already registered but not verified yet.",
        unverifiedEmail,
      });
      showToast("This account is already registered — please verify your email.", "warning");
      return;
    }

    const errorMsg = result.error || "Registration failed. Please try again.";
    setBanner({
      variant: "error",
      title: result.code === "CONFLICT" ? "Account already exists" : "Registration failed",
      message: errorMsg,
    });
    showToast(errorMsg, "error");
  };

  if (pendingVerification) {
    return (
      <div className={styles.card}>
        <div className={styles.verifyBox} role="status" aria-live="polite">
          <div className={styles.verifyIcon} aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 7 9 6 9-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <h1 className={styles.title}>Check your email</h1>
          <p className={styles.subtitle}>
            We created your account for{" "}
            <strong className={styles.emailHighlight}>{pendingVerification.email}</strong>.
          </p>

          <StatusNotice
            variant={pendingVerification.emailSent ? "success" : "warning"}
            title={
              pendingVerification.emailSent
                ? "Verification link sent"
                : "Email delivery delayed"
            }
          >
            {pendingVerification.message}
          </StatusNotice>

          <p className={styles.verifyHint}>
            Open the link within 24 hours to activate your account and sign in automatically.
            Don&apos;t see it? Check your spam or promotions folder.
          </p>

          <div className={styles.verifyActions}>
            <button
              type="button"
              className={styles.submit}
              disabled={resending || cooldown > 0}
              onClick={() => handleResend(pendingVerification.email)}
            >
              {resending
                ? "Sending…"
                : cooldown > 0
                  ? `Resend email in ${cooldown}s`
                  : "Resend verification email"}
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                setPendingVerification(null);
                setMode("login");
                setBanner(null);
              }}
            >
              Back to sign in
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <h1 className={styles.title}>
          {mode === "login" ? "Welcome back" : "Create your account"}
        </h1>
        <p className={styles.subtitle}>
          {mode === "login"
            ? "Sign in to track orders and continue your build."
            : "Save addresses, track orders, and check out faster."}
        </p>
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Authentication mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          className={`${styles.tab} ${mode === "login" ? styles.tabActive : ""}`}
          onClick={() => switchMode("login")}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "register"}
          className={`${styles.tab} ${mode === "register" ? styles.tabActive : ""}`}
          onClick={() => switchMode("register")}
        >
          Register
        </button>
      </div>

      <form className={styles.form} onSubmit={handleSubmit} noValidate>
        {banner && (
          <StatusNotice
            variant={banner.variant}
            title={banner.title}
            action={
              banner.unverifiedEmail
                ? {
                    label: resending
                      ? "Sending…"
                      : cooldown > 0
                        ? `Wait ${cooldown}s`
                        : "Resend email",
                    onClick: () => handleResend(banner.unverifiedEmail!),
                  }
                : undefined
            }
          >
            {banner.message}
          </StatusNotice>
        )}

        {mode === "register" && (
          <Input
            label="Full name"
            type="text"
            value={name}
            error={fieldErrors.name}
            onChange={(e) => {
              setName(e.target.value);
              clearFieldError("name");
            }}
            placeholder="Your full name"
            autoComplete="name"
            disabled={loading}
          />
        )}

        <Input
          label="Email"
          type="email"
          value={email}
          error={fieldErrors.email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearFieldError("email");
          }}
          placeholder="you@example.com"
          autoComplete="email"
          disabled={loading}
        />

        <Input
          label="Password"
          type="password"
          value={password}
          error={fieldErrors.password}
          onChange={(e) => {
            setPassword(e.target.value);
            clearFieldError("password");
          }}
          placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          disabled={loading}
        />

        {mode === "register" && password.length > 0 && (
          <div className={styles.strengthWrap} aria-live="polite">
            <div className={styles.strengthBars} aria-hidden="true">
              {[1, 2, 3, 4].map((level) => (
                <span
                  key={level}
                  className={`${styles.strengthBar} ${
                    strength.score >= level ? styles[`strength${strength.score}`] : ""
                  }`}
                />
              ))}
            </div>
            <span className={styles.strengthLabel}>
              Password strength: <strong>{strength.label}</strong>
            </span>
          </div>
        )}

        {mode === "register" && (
          <Input
            label="Confirm password"
            type="password"
            value={confirmPassword}
            error={fieldErrors.confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              clearFieldError("confirmPassword");
            }}
            placeholder="Re-enter your password"
            autoComplete="new-password"
            disabled={loading}
          />
        )}

        <button type="submit" className={styles.submit} disabled={loading}>
          {loading
            ? mode === "login"
              ? "Signing in…"
              : "Creating account…"
            : mode === "login"
              ? "Sign in"
              : "Create account"}
        </button>
      </form>

      <p className={styles.footer}>
        By continuing you agree to our <Link href="/policies/terms">terms</Link> and{" "}
        <Link href="/policies/privacy">privacy policy</Link>.
      </p>
    </div>
  );
}
