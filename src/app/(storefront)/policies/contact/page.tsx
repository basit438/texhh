import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import Link from "next/link";
import PolicyLayout, { policyStyles as styles } from "../PolicyLayout";

export const metadata: Metadata = pageMetadata({
  title: "Contact",
  description:
    "Find order tracking, delivery information, return policies and available contact options.",
  path: '/policies/contact',
});

export default function ContactPage() {
  const email = process.env.SUPPORT_EMAIL?.trim();
  return (
    <PolicyLayout title="Help & support" updated="23 August 2026">
      <p>Find your order, check delivery times or see which items can be returned.</p>
      <nav className={styles.supportLinks} aria-label="Order help">
        <Link href="/account">Track an order</Link>
        <Link href="/policies/shipping">Shipping and delivery</Link>
        <Link href="/policies/refunds">Cancellations, returns and warranty</Link>
      </nav>

      <h2>Contact TechChasers</h2>
      {email ? (
        <p>
          Email <a href={`mailto:${email}`}>{email}</a>. For an existing order, include your
          order number and a description of the issue.
        </p>
      ) : (
        <p>Direct contact details aren’t available yet. You can still check the status of an order in your account.</p>
      )}
    </PolicyLayout>
  );
}
