import type { Metadata } from 'next';

// Transactional, per-user page: nothing here belongs in an index.
export const metadata: Metadata = {
  title: 'Your cart',
  robots: { index: false, follow: false },
};

export default function CartLayout({ children }: { children: React.ReactNode }) {
  return children;
}
