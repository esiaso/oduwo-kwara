'use client';

import Link from 'next/link';
import { useMe } from '@/components/me';
import { MORE, NavIcon, signOut } from '@/components/shell';
import { Card, PageTitle } from '@/components/ui';
import { t } from '@/lib/text';

export default function MorePage() {
  const { me, has } = useMe();
  return (
    <>
      <PageTitle title={t('More')} note={me.displayName} />
      <Card>
        <ul className="divide-y divide-line">
          {MORE.filter((item) => !item.roles || has(...item.roles)).map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="flex items-center gap-4 py-3">
                <span className="text-brand">
                  <NavIcon path={item.icon} />
                </span>
                <span>
                  <span className="block font-semibold">{item.label}</span>
                  <span className="block text-sm text-soft">{item.help}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <button type="button" onClick={signOut} className="btn btn-plain mt-3 w-full">
          {t('Sign out')}
        </button>
      </Card>
    </>
  );
}
