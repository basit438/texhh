import type { Metadata } from 'next';
import AdminShell from './AdminShell';

// The admin console is an authenticated tool, never a search destination.
export const metadata: Metadata = {
  title: 'Admin',
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
