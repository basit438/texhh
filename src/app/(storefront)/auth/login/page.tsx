import { Suspense } from "react";
import type { Metadata } from "next";
import LoginForm from "./LoginForm";
import LoadingState from "@/components/ui/LoadingState";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your TechChasers account to track orders and check out faster.",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <div className={styles.page}>
      <Suspense
        fallback={
          <div className={styles.card}>
            <LoadingState label="Opening sign in" compact />
          </div>
        }
      >
        <LoginForm />
      </Suspense>
    </div>
  );
}
