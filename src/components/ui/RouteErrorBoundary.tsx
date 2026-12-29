"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { ErrorBoundary, type ErrorBoundaryProps } from "./ErrorBoundary";

/**
 * Navigation-aware ErrorBoundary that automatically resets whenever the route
 * pathname changes so users are never stuck on a stale error screen.
 */
export default function RouteErrorBoundary({
  children,
  ...props
}: Omit<ErrorBoundaryProps, "resetKeys">) {
  const pathname = usePathname();
  return (
    <ErrorBoundary {...props} resetKeys={[pathname]}>
      {children}
    </ErrorBoundary>
  );
}
