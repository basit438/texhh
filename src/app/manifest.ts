import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'TechChasers — Precision Electronics & PC Parts',
    short_name: 'TechChasers',
    description:
      'Shop premium electronics, flagship smartphones, laptops, custom PC components, and build compatible systems with confidence.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FFFFFF',
    theme_color: '#1428A0',
  };
}
