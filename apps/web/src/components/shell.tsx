'use client';

import type { Role } from '@family/shared';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useMe } from './me';

interface NavItem {
  href: string;
  label: string;
  help?: string;
  icon: string;
  roles?: Role[];
  /** Also shown to someone who looks after a member's welfare, whatever their role */
  forHelpers?: boolean;
}

const MAIN: NavItem[] = [
  { href: '/', label: t('Home'), icon: 'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z' },
  { href: '/tree', label: t('Tree'), icon: 'M12 8v4m0 0H5v4m7-4h7v4M9 3h6v5H9zM2 16h6v5H2zm14 0h6v5h-6z' },
  { href: '/people', label: t('People'), icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 10c0-4 3-6.5 7-6.5s7 2.5 7 6.5M16 4a4 4 0 0 1 0 7m2 4c2.5 1 4 3 4 6' },
];

const MORE: NavItem[] = [
  { href: '/dashboard', label: t('Dashboard'), help: t('Totals, collection, balances and what needs attention'), icon: 'M4 20V10m6 10V4m6 16v-7m5 7H3', roles: ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR'] },
  { href: '/approvals', label: t('Approvals'), help: t('Expenses, transfers and corrections to decide on'), icon: 'M9 11.5 12 14l5-6M4 4h16v16H4z', roles: ['COMMITTEE'] },
  { href: '/money', label: t('Money'), help: t('Contributions, receipts, expenses and appeals'), icon: 'M3 6h18v12H3zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM6 9v0m12 6v0', roles: ['ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR', 'MEMBER'] },
  { href: '/bursaries', label: t('Bursaries'), help: t('Apply for help with school fees, and follow it'), icon: 'M2 9l10-5 10 5-10 5zM6 11.5V17c3 2.5 9 2.5 12 0v-5.5M22 9v6' },
  { href: '/school', label: t('School records'), help: t('Who is in school, where, and who needs help'), icon: 'M4 5c3-1.5 6-1 8 1 2-2 5-2.5 8-1v14c-3-1.5-6-1-8 1-2-2-5-2.5-8-1zM12 6v14', roles: ['ADMIN', 'CLERK'] },
  { href: '/welfare', label: t('Welfare'), help: t('Cases, needs and check-ins'), icon: 'M12 20C5 15 3 11.5 3 8.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 9 1.5C21 11.5 19 15 12 20Z', roles: ['ADMIN', 'CLERK'], forHelpers: true },
  { href: '/events', label: t('Events and news'), help: t('Meetings, minutes and announcements'), icon: 'M4 6h16v15H4zM4 10.5h16M8 3v5m8-5v5' },
  { href: '/directory', label: t('Skills and professions'), help: t('Relatives who can help with work, school or advice'), icon: 'M3 8h18v12H3zM8.5 8V4.5h7V8M3 13.5h18', roles: ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'MEMBER'] },
  { href: '/reports', label: t('Reports'), help: t('Read, print, or save as PDF or Excel'), icon: 'M6 3h9l4 4v14H6zM9 12h7m-7 4h7', roles: ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR'] },
  { href: '/review', label: t('Records to check'), help: t('Unusual dates and other questions'), icon: 'M4 12.5 9 18 20 6', roles: ['ADMIN', 'CLERK'] },
  { href: '/import', label: t('Import people'), help: t('Add many people from Excel or CSV'), icon: 'M12 3v12m0 0 5-5m-5 5-5-5M4 20h16', roles: ['ADMIN', 'CLERK'] },
  { href: '/messages', label: t('Messages'), help: t('Reminders sent by WhatsApp, SMS and email'), icon: 'M3 5h18v13H9l-4 3.5V18H3z', roles: ['ADMIN', 'CLERK'] },
  { href: '/users', label: t('Users and roles'), help: t('Who can sign in, and what they can do'), icon: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm-9 9c0-5 4-7 9-7s9 2 9 7', roles: ['ADMIN'] },
  { href: '/settings', label: t('Family settings'), help: t('Amounts, dates and limits'), icon: 'M4 7h10m4 0h2M4 17h2m4 0h10M16 4v6M8 14v6', roles: ['ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR'] },
  { href: '/audit', label: t('Activity log'), help: t('Who changed what, and when'), icon: 'M12 7v5l3 3m6-3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', roles: ['ADMIN', 'AUDITOR'] },
  { href: '/account', label: t('My account'), help: t('Password, reminders and signing out'), icon: 'M6 10V7a6 6 0 1 1 12 0v3M5 10h14v11H5z' },
];

export function useMoreItems(): NavItem[] {
  const { me, has } = useMe();
  return MORE.filter((item) => !item.roles || has(...item.roles) || (item.forHelpers && me.helpsMembers));
}

export function NavIcon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-6 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      <path d={path} />
    </svg>
  );
}

export async function signOut() {
  await api('/auth/logout', 'POST').catch(() => {});
  window.location.assign('/login');
}

export function Shell({ children }: { children: ReactNode }) {
  const { me } = useMe();
  const path = usePathname();
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  const more = useMoreItems();
  const wide = path === '/tree';

  return (
    <div className="md:flex">
      <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col overflow-y-auto border-r border-line bg-card p-3 md:flex">
        <p className="px-3 py-3 text-lg leading-tight font-bold text-brand-dark">{me.familyName}</p>
        <nav aria-label={t('Main menu')} className="flex-1 space-y-1">
          {[...MAIN, ...more].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active(item.href) ? 'page' : undefined}
              className="flex items-center gap-3 rounded-lg px-3 py-2.5 font-medium hover:bg-brand-tint aria-[current=page]:bg-brand aria-[current=page]:text-white"
            >
              <NavIcon path={item.icon} />
              {item.label}
            </Link>
          ))}
        </nav>
        <p className="px-3 pt-4 text-sm text-soft">{me.displayName}</p>
        <button type="button" onClick={signOut} className="px-3 py-2 text-left font-semibold text-brand">
          {t('Sign out')}
        </button>
      </aside>

      <main className={wide ? 'min-w-0 flex-1' : 'mx-auto w-full max-w-4xl min-w-0 flex-1 px-4 pt-5 pb-28 md:px-8 md:pb-12'}>
        {children}
      </main>

      <nav aria-label={t('Main menu')} className="no-print fixed inset-x-0 bottom-0 z-20 grid grid-cols-4 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
        {[...MAIN, { href: '/more', label: t('More'), icon: 'M4 6h16M4 12h16M4 18h16' }].map((item) => {
          const current = active(item.href) || (item.href === '/more' && more.some((entry) => active(entry.href)));
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={current ? 'page' : undefined}
              className="flex h-16 flex-col items-center justify-center gap-0.5 text-sm font-medium text-soft aria-[current=page]:text-brand-dark aria-[current=page]:shadow-[inset_0_3px_0_var(--color-brand)]"
            >
              <NavIcon path={item.icon} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
