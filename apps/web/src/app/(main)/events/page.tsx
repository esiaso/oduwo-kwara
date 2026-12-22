'use client';

import type { AnnouncementView, EventBrief, Page } from '@family/shared';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Announcement, AnnouncementDialog, EventDialog, EventRow } from '@/components/events';
import { useMe } from '@/components/me';
import { Badge, Card, ErrorNotice, Loading, PageTitle, Pager, Tabs } from '@/components/ui';
import { api, query } from '@/lib/api';
import { showDate } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Events() {
  const router = useRouter();
  const { isClerk } = useMe();
  const { values, page, change } = useFilters('/events', ['show']);
  const [adding, setAdding] = useState(false);
  const isNews = values.show === 'news';
  return (
    <>
      <PageTitle title={t('Events and news')}>
        {isClerk && !isNews && (
          <button type="button" className="btn btn-main" onClick={() => setAdding(true)}>
            {t('Add an event')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        <Tabs
          label={t('Show')}
          value={values.show}
          options={[
            { value: '', label: t('Coming up') },
            { value: 'past', label: t('Past') },
            { value: 'news', label: t('News') },
          ]}
          onChange={(show) => change({ show })}
        />
        {isNews ? <News /> : <EventList isPast={values.show === 'past'} page={page} onPage={(next) => change({ page: next })} />}
      </div>
      {adding && <EventDialog onClose={() => setAdding(false)} onSaved={(id) => router.push(`/events/${id}`)} />}
    </>
  );
}

function EventList({ isPast, page, onPage }: { isPast: boolean; page: number; onPage: (page: string) => void }) {
  const { data, error } = useApi<Page<EventBrief>>(`/events${query({ when: isPast ? 'PAST' : 'UPCOMING', page })}`);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return (
    <Card>
      <ul className="divide-y divide-line">
        {data.items.map((event) => (
          <li key={event.id}>
            <EventRow event={event} />
          </li>
        ))}
        {data.items.length === 0 && <li className="py-2 text-soft">{isPast ? t('No past events.') : t('Nothing is planned yet.')}</li>}
      </ul>
      <Pager of={data} onChange={onPage} />
    </Card>
  );
}

function News() {
  const { isClerk } = useMe();
  const { data, error, reload } = useApi<AnnouncementView[]>('/announcements');
  const [editing, setEditing] = useState<AnnouncementView | 'new' | null>(null);
  const { busy, error: actionError, run } = useAction();
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      {isClerk && (
        <button type="button" className="btn btn-main" onClick={() => setEditing('new')}>
          {t('Post an announcement')}
        </button>
      )}
      <ErrorNotice error={actionError} />
      <Card>
        <ul className="divide-y divide-line">
          {data.map((item) => (
            <li key={item.id} className="py-3">
              <Announcement item={item} />
              {isClerk && (
                <div className="flex flex-wrap items-center gap-x-4">
                  {item.isShown ? (
                    <>
                      {item.showUntil && <span className="text-sm text-soft">{t('Shown until {date}', { date: showDate(item.showUntil) })}</span>}
                      <button type="button" className="link py-2" onClick={() => setEditing(item)}>
                        {t('Change')}
                      </button>
                      <button
                        type="button"
                        className="link py-2"
                        disabled={busy}
                        onClick={() => run(async () => {
                          await api(`/announcements/${item.id}/withdraw`, 'POST');
                          await reload();
                        })}
                      >
                        {t('Take it down')}
                      </button>
                    </>
                  ) : (
                    <Badge>{t('No longer shown')}</Badge>
                  )}
                </div>
              )}
            </li>
          ))}
          {data.length === 0 && <li className="py-2 text-soft">{t('No announcements.')}</li>}
        </ul>
      </Card>
      {editing && <AnnouncementDialog item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSaved={reload} />}
    </>
  );
}

export default function EventsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Events />
    </Suspense>
  );
}
