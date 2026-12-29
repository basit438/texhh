import type { Metadata } from 'next';

// Authenticated account area: order history and addresses are private.
export const metadata: Metadata = {
  title: 'Your account',
  robots: { index: false, follow: false },
};

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
