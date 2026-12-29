"use client";

import React, { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error boundary:", error);
  }, [error]);

  return (
    <html lang="en-IN">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, sans-serif",
          background: "#f8f8f7",
          color: "#171717",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "100vh",
          padding: "24px",
        }}
      >
        <div
          role="alert"
          style={{
            maxWidth: "460px",
            width: "100%",
            background: "#fff",
            border: "1px solid #e5e5e3",
            borderRadius: "16px",
            padding: "32px 24px",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: "22px", margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ fontSize: "14px", color: "#555", lineHeight: 1.55, margin: "0 0 20px" }}>
            An unexpected error interrupted TechChasers. Click below to reload the page.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              minHeight: "42px",
              padding: "0 20px",
              borderRadius: "999px",
              border: "none",
              background: "#171717",
              color: "#fff",
              fontSize: "14px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload page
          </button>
        </div>
      </body>
    </html>
  );
}
