'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import styles from './Sidebar.module.css';

interface SidebarProps {
  isOpen: boolean;
  onToggle: () => void;
}

interface NavSection {
  section: string;
  links: { href: string; label: string; icon: string; exact?: boolean }[];
}

const NAV: NavSection[] = [
  {
    section: 'Overview',
    links: [
      { href: '/admin', label: 'Dashboard', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z', exact: true },
      { href: '/admin/orders', label: 'Orders', icon: 'M4 6h16l1 15H3zM8 9V6a4 4 0 0 1 8 0v3' },
      { href: '/admin/customers', label: 'Customers', icon: 'M15 21v-2a6 6 0 0 0-12 0v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4a4 4 0 0 1 0 7m1 3q4 1 4 7' },
    ],
  },
  {
    section: 'Catalogue',
    links: [
      { href: '/admin/products', label: 'Products', icon: 'M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10' },
      { href: '/admin/pc-components', label: 'PC components', icon: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3m-6 14v3m6-3v3M2 9h3m-3 6h3m14 0h3m-3-6h3' },
      { href: '/admin/categories', label: 'Categories', icon: 'M2 3h7l3 3h10v14H2zM2 10h20' },
    ],
  },
  {
    section: 'Storefront',
    links: [
      { href: '/admin/homepage', label: 'Homepage', icon: 'M3 4h18v16H3zM3 9h18M9 9v11' },
      { href: '/admin/settings', label: 'Settings', icon: 'M3 7h5m4 0h9M3 17h10m4 0h4M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0' },
    ],
  },
];

export default function Sidebar({ isOpen, onToggle }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { logout } = useAuth();

  const isActive = (href: string, exact?: boolean) => {
    if (exact) return pathname === href;
    return pathname.startsWith(href);
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/auth/login');
  };

  return (
    <>
      <div
        className={`${styles.overlay} ${isOpen ? styles.overlayVisible : ''}`}
        onClick={onToggle}
      />
      <aside
        className={`${styles.sidebar} ${isOpen ? styles.sidebarOpen : ''}`}
        aria-label="Admin navigation"
      >
        <button
          className={styles.collapseBtn}
          onClick={onToggle}
          aria-label="Close sidebar"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <div className={styles.logo}>
          <Link href="/admin" className={styles.logoLink}>
            <Image src="/logo.svg" alt="TechChasers" width={135} height={28} unoptimized />
            <span className={styles.logoAdmin}>Store admin</span>
          </Link>
        </div>

        <nav className={styles.nav}>
          {NAV.map((section) => (
            <div key={section.section} className={styles.navSection}>
              <div className={styles.navSectionTitle}>{section.section}</div>
              {section.links.map((link) => {
                const active = isActive(link.href, link.exact);
                return (
                  <Link
                    key={link.href}
                    aria-current={active ? "page" : undefined}
                    href={link.href}
                    className={`${styles.navLink} ${active ? styles.navLinkActive : ''}`}
                    onClick={() => {
                      if (window.innerWidth <= 1024) onToggle();
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={link.icon} />
                    </svg>
                    {link.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className={styles.footer}>
          <Link
            href="/"
            className={styles.viewSite}
          >
            ← View store
          </Link>
          <button
            type="button"
            className={styles.logoutBtn}
            onClick={handleLogout}
          >
            Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
