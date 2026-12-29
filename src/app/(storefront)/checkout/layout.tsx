import type { Metadata } from 'next';

// Transactional, per-user page: nothing here belongs in an index.
export const metadata: Metadata = {
  title: 'Checkout',
  robots: { index: false, follow: false },
};

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
