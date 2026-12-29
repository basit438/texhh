import { Suspense } from "react";
import type { Metadata } from "next";
import LoadingState from "@/components/ui/LoadingState";
import VerifyEmailClient from "./VerifyEmailClient";
import styles from "../login/page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Verify your email",
  description: "Confirm your email address to activate your TechChasers account.",
  robots: { index: false, follow: false },
};

export default function VerifyEmailPage() {
  return (
    <div className={styles.page}>
      <Suspense
        fallback={
          <div className={styles.card}>
            <LoadingState label="Verifying your email" compact />
          </div>
        }
      >
        <VerifyEmailClient />
      </Suspense>
    </div>
  );
}
