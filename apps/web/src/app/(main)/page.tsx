'use client';

import type { HomeSummary } from '@family/shared';
import Link from 'next/link';
import { useMe } from '@/components/me';
import { Card, ErrorNotice, Loading, PageTitle } from '@/components/ui';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function HomePage() {
  const { me, has, isClerk } = useMe();
  const isTreasurer = has('TREASURER');
  const { data, error } = useApi<HomeSummary>('/home');
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;

  return (
    <>
      <PageTitle title={t('Hello, {name}', { name: me.displayName })} note={me.familyName} />
      <div className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-3">
          {isClerk && (
            <Link href="/people/new" className="btn btn-main">
              {t('Register a person')}
            </Link>
          )}
          {isTreasurer && (
            <Link href="/money/payments/new" className="btn btn-main">
              {t('Record a payment')}
            </Link>
          )}
          <Link href="/tree" className={`btn ${isClerk || isTreasurer ? 'btn-plain' : 'btn-main'}`}>
            {t('Open the family tree')}
          </Link>
          {me.personId ? (
            <Link href={`/people/${me.personId}`} className="btn btn-plain">
              {t('My record')}
            </Link>
          ) : (
            <Link href="/people" className="btn btn-plain">
              {t('Find someone')}
            </Link>
          )}
          {me.personId && has('MEMBER') && (
            <Link href={`/money/statement/${me.personId}`} className="btn btn-plain">
              {t('My contributions')}
            </Link>
          )}
        </div>

        {has('ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE') && (
          <Card title={t('Waiting for you')}>
            {data.tasks.length === 0 ? (
              <p className="text-soft">{t('Nothing needs your attention.')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {data.tasks.map((task) => (
                  <li key={task.label}>
                    <Link href={task.href} className="flex min-h-12 items-center justify-between gap-3 py-2 hover:text-brand">
                      <span>{task.label}</span>
                      <span className="min-w-9 rounded-md bg-warn-tint px-2 py-0.5 text-center font-bold text-warn">{task.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        <Card title={t('The family so far')}>
          <dl className="grid grid-cols-3 gap-3">
            {[
              [t('In the tree'), data.people],
              [t('Living'), data.living],
              [t('Active members'), data.members],
            ].map(([label, value]) => (
              <div key={label}>
                <dd className="text-3xl font-bold tabular-nums">{value}</dd>
                <dt className="text-sm text-soft">{label}</dt>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    </>
  );
}
