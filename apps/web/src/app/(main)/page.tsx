'use client';

import type { HomeSummary, NoticeView } from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Announcement, EventRow } from '@/components/events';
import { useMe } from '@/components/me';
import { Card, ErrorNotice, Loading, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { showTime } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

/** News about the user's own applications. */
function Notices() {
  const { data, reload } = useApi<NoticeView[]>('/notices');
  const { run } = useAction();
  const [showAll, setShowAll] = useState(false);
  if (!data || data.length === 0) return null;
  const hasNew = data.some((notice) => !notice.isRead);
  return (
    <Card
      title={t('News for you')}
      action={
        hasNew && (
          <button
            type="button"
            className="link py-2"
            onClick={() => run(async () => {
              await api('/notices/read', 'POST');
              await reload();
            })}
          >
            {t('Mark all as read')}
          </button>
        )
      }
    >
      <ul className="divide-y divide-line">
        {(showAll ? data : data.slice(0, 3)).map((notice) => (
          <li key={notice.id}>
            <Link href={notice.href ?? '/'} className={`block py-2.5 hover:text-brand ${notice.isRead ? 'text-soft' : 'font-semibold'}`}>
              {notice.text}
              <span className="block text-sm font-normal text-soft">{showTime(notice.at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {!showAll && data.length > 3 && (
        <button type="button" className="link py-2" onClick={() => setShowAll(true)}>
          {t('Show all {count}', { count: data.length })}
        </button>
      )}
    </Card>
  );
}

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
          {has('MEMBER') && (
            <Link href="/bursaries" className="btn btn-plain">
              {t('Bursaries')}
            </Link>
          )}
          {me.personId && has('MEMBER') && (
            <Link href={`/money/statement/${me.personId}`} className="btn btn-plain">
              {t('My contributions')}
            </Link>
          )}
        </div>

        <Notices />

        {(has('ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE') || data.tasks.length > 0) && (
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

        {data.announcements.length > 0 && (
          <Card title={t('Announcements')}>
            <ul className="divide-y divide-line">
              {data.announcements.map((item) => (
                <li key={item.id} className="py-2.5 first:pt-0">
                  <Announcement item={item} />
                </li>
              ))}
            </ul>
          </Card>
        )}

        {data.events.length > 0 && (
          <Card title={t('Coming up')}>
            <ul className="divide-y divide-line">
              {data.events.map((event) => (
                <li key={event.id}>
                  <EventRow event={event} />
                </li>
              ))}
            </ul>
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
