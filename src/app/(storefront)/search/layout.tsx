import type { Metadata } from 'next';

// Internal search results are thin, parameter-driven pages: they are useful to
// the shopper who typed the query but worthless as an indexed landing page.
export const metadata: Metadata = {
  title: 'Search',
  description: 'Search the TechChasers catalog.',
  robots: { index: false, follow: true },
};

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
