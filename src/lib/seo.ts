import type { Metadata } from 'next';

export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://techchasers.in').replace(/\/$/, '');

export function absoluteUrl(path = '/'): string {
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

/**
 * Metadata for a static page: a unique title, description, self-referencing
 * canonical, and social cards. `path` doubles as the canonical so a page can
 * never point its canonical somewhere else by accident.
 */
export function pageMetadata({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}): Metadata {
  const url = absoluteUrl(path);
  const socialTitle = `${title} | TechChasers`;

  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      title: socialTitle,
      description,
      url,
      siteName: 'TechChasers',
      locale: 'en_IN',
      type: 'website',
    },
    twitter: { card: 'summary_large_image', title: socialTitle, description },
  };
}

export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}
