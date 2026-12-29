import type { Metadata } from 'next';
import { SITE_URL } from '@/lib/seo';

const TITLE = 'PC Builder — Build a compatible custom PC';
const DESCRIPTION =
  'Pick a CPU, motherboard, RAM, GPU, storage, PSU, case, and cooler. TechChasers checks compatibility as you build and adds the whole build to your cart in one step.';

export const metadata: Metadata = {
  title: 'PC Builder',
  description: DESCRIPTION,
  alternates: { canonical: '/pc-builder' },
  openGraph: {
    title: `${TITLE} | TechChasers`,
    description: DESCRIPTION,
    url: `${SITE_URL}/pc-builder`,
    siteName: 'TechChasers',
    locale: 'en_IN',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: `${TITLE} | TechChasers`,
    description: DESCRIPTION,
  },
};

export default function PCBuilderLayout({ children }: { children: React.ReactNode }) {
  return children;
}
