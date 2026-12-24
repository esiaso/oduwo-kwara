'use client';

import { MESSAGE_CHANNELS, MESSAGE_KINDS, MESSAGE_STATUSES, type MessagePage } from '@family/shared';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useMe } from '@/components/me';
import { Badge, Card, ErrorNotice, Loading, Notice, PageTitle, Pager, SelectField } from '@/components/ui';
import { api, query } from '@/lib/api';
import { channelLabels, messageKindLabels, messageStatusLabels, optionsOf, showTime } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

const tones = { QUEUED: 'warn', SENDING: 'warn', SENT: 'good', FAILED: 'bad', TEST: 'plain' } as const;

function Messages() {
  const { has } = useMe();
  const { values, page, change } = useFilters('/messages', ['kind', 'status']);
  const { data, error, reload } = useApi<MessagePage>(`/messages${query({ ...values, page })}`);
  const [written, setWritten] = useState<number | null>(null);
  const { busy, error: runError, run } = useAction();
  const missing = data ? MESSAGE_CHANNELS.filter((channel) => !data.isConnected[channel]) : [];
  return (
    <>
      <PageTitle title={t('Messages')} note={t('Reminders go out by themselves between 8 in the morning and 6 in the evening.')}>
        {has('ADMIN') && (
          <button
            type="button"
            className="btn btn-plain"
            disabled={busy}
            onClick={() => run(async () => {
              setWritten((await api<{ written: number }>('/messages/run', 'POST')).written);
              await reload();
            })}
          >
            {busy ? t('Please wait…') : t('Check for reminders now')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        {missing.length > 0 && (
          <Notice>
            {t('Nobody can receive reminders by {channels} yet, because no service is connected. Until one is, reminders are only written here for you to read.', {
              channels: missing.map((channel) => channelLabels[channel]).join(t(' or ')),
            })}
          </Notice>
        )}
        {written !== null && <Notice tone="good">{written === 0 ? t('There was nothing new to send.') : t('New messages: {n}', { n: written })}</Notice>}
        <ErrorNotice error={runError ?? error} />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={t('Kind')}
            value={values.kind}
            onChange={(kind) => change({ kind })}
            options={[{ value: '', label: t('Every kind') }, ...optionsOf(MESSAGE_KINDS, messageKindLabels)]}
          />
          <SelectField
            label={t('Show')}
            value={values.status}
            onChange={(status) => change({ status })}
            options={[{ value: '', label: t('All messages') }, ...optionsOf(MESSAGE_STATUSES, messageStatusLabels)]}
          />
        </div>
        {!data && !error && <Loading />}
        {data && (
          <Card>
            <ul className="divide-y divide-line">
              {data.items.map((message) => (
                <li key={message.id} className="py-3">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/people/${message.person.id}`} className="font-semibold hover:text-brand">
                      {message.person.fullName}
                    </Link>
                    <Badge tone={tones[message.status]}>{messageStatusLabels[message.status]}</Badge>
                  </p>
                  <p className="text-sm break-words text-soft">
                    {[channelLabels[message.channel], message.sentTo, showTime(message.at)].join(' · ')}
                  </p>
                  <p className="mt-1 max-w-prose break-words whitespace-pre-line">{message.text}</p>
                  {message.error && <p className="text-bad">{message.error}</p>}
                </li>
              ))}
              {data.items.length === 0 && <li className="py-2 text-soft">{t('No messages yet.')}</li>}
            </ul>
            <Pager of={data} onChange={(next) => change({ page: next })} />
          </Card>
        )}
      </div>
    </>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Messages />
    </Suspense>
  );
}
