"use client";

import React, { createContext, useContext } from "react";
import Link from "next/link";
import styles from "./ErrorBoundary.module.css";

interface ErrorBoundaryContextValue {
  showBoundary: (error: unknown) => void;
  resetBoundary: () => void;
}

const ErrorBoundaryContext = createContext<ErrorBoundaryContextValue | null>(null);

/**
 * Route async or event-handler errors into the nearest `<ErrorBoundary>`.
 * Use only when the failure should replace the wrapped subtree; keep inline
 * validation/form errors inline.
 */
export function useErrorBoundary(): ErrorBoundaryContextValue {
  const ctx = useContext(ErrorBoundaryContext);
  if (!ctx) {
    return {
      showBoundary: (error: unknown) => {
        throw error instanceof Error ? error : new Error(String(error));
      },
      resetBoundary: () => {},
    };
  }
  return ctx;
}

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  title?: string;
  description?: string;
  compact?: boolean;
  showHomeLink?: boolean;
  /** Shallow-compared primitive keys; changing any key resets the boundary. */
  resetKeys?: ReadonlyArray<string | number | boolean | null | undefined>;
  onError?: (error: Error, errorInfo: React.ErrorInfo) => void;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

function areResetKeysChanged(
  prev?: ReadonlyArray<string | number | boolean | null | undefined>,
  next?: ReadonlyArray<string | number | boolean | null | undefined>,
): boolean {
  if (!prev || !next) return prev !== next;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

const isDev = process.env.NODE_ENV !== "production";

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error("ErrorBoundary caught render error:", error, errorInfo.componentStack);
    this.props.onError?.(error, errorInfo);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && areResetKeysChanged(prevProps.resetKeys, this.props.resetKeys)) {
      this.resetBoundary();
    }
  }

  showBoundary = (error: unknown): void => {
    const normalized = error instanceof Error ? error : new Error(String(error));
    this.setState({ hasError: true, error: normalized });
  };

  resetBoundary = (): void => {
    this.props.onReset?.();
    this.setState({ hasError: false, error: null });
  };

  render(): React.ReactNode {
    const { hasError, error } = this.state;
    const {
      children,
      title = "Something went wrong",
      description = "We ran into an unexpected problem loading this section. You can try again without losing your place.",
      compact = false,
      showHomeLink = true,
    } = this.props;

    const contextValue: ErrorBoundaryContextValue = {
      showBoundary: this.showBoundary,
      resetBoundary: this.resetBoundary,
    };

    if (hasError) {
      return (
        <ErrorBoundaryContext.Provider value={contextValue}>
          <div
            role="alert"
            className={`${styles.fallback} ${compact ? styles.compact : ""}`}
          >
            <div className={styles.icon} aria-hidden="true">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" strokeLinecap="round" />
                <line x1="12" y1="16" x2="12.01" y2="16" strokeLinecap="round" />
              </svg>
            </div>
            <h2 className={styles.title}>{title}</h2>
            <p className={styles.description}>{description}</p>
            {isDev && error?.message && (
              <pre className={styles.devDetail}>{error.message}</pre>
            )}
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={this.resetBoundary}
              >
                Try again
              </button>
              {showHomeLink && (
                <Link href="/" className={styles.secondaryLink}>
                  Back to store
                </Link>
              )}
            </div>
          </div>
        </ErrorBoundaryContext.Provider>
      );
    }

    return (
      <ErrorBoundaryContext.Provider value={contextValue}>
        {children}
      </ErrorBoundaryContext.Provider>
    );
  }
}

export default ErrorBoundary;
