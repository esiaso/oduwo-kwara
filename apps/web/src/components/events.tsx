'use client';

import { type AnnouncementView, EVENT_KINDS, type EventBrief, type EventKind, type EventView } from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { eventKindLabels, optionsOf, showDate, showEventTime, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';
import { ActionForm, Badge, Dialog, SelectField, TextAreaField, TextField } from './ui';

export function EventRow({ event }: { event: EventBrief }) {
  return (
    <Link href={`/events/${event.id}`} className="block py-2.5 hover:text-brand">
      <span className="font-semibold">{event.title}</span> {event.isCancelled && <Badge tone="bad">{t('Cancelled')}</Badge>}
      <span className="block text-sm text-soft">{[showEventTime(event.startsAt), event.place].filter(Boolean).join(' · ')}</span>
    </Link>
  );
}

export function Announcement({ item }: { item: AnnouncementView }) {
  return (
    <>
      <h3 className="font-semibold">{item.title}</h3>
      <p className="max-w-prose whitespace-pre-line">{item.body}</p>
      <p className="text-sm text-soft">{t('{date}, by {name}', { date: showDate(item.postedOn), name: item.postedBy })}</p>
    </>
  );
}

const kenyanDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' });
const kenyanTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Nairobi' });

/** For a new event, or one being changed. */
export function EventDialog({ event, onClose, onSaved }: { event?: EventView; onClose: () => void; onSaved: (id: string) => void }) {
  const startsAt = event && new Date(event.startsAt);
  const [kind, setKind] = useState<EventKind>(event?.kind ?? 'MEETING');
  const [title, setTitle] = useState(event?.title ?? '');
  const [date, setDate] = useState(startsAt ? kenyanDate.format(startsAt) : '');
  const [time, setTime] = useState(startsAt ? kenyanTime.format(startsAt) : '10:00');
  const [place, setPlace] = useState(event?.place ?? '');
  const [details, setDetails] = useState(event?.details ?? '');
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      const body = { kind, title, date, time, place: place || null, details: details || null };
      const { id } = await api<{ id: string }>(event ? `/events/${event.id}` : '/events', event ? 'PUT' : 'POST', body);
      onSaved(id);
      onClose();
    });
  return (
    <Dialog title={event ? t('Change this event') : t('Add an event')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        <SelectField label={t('Kind')} value={kind} onChange={setKind} options={optionsOf(EVENT_KINDS, eventKindLabels)} />
        <TextField label={t('Name')} maxLength={120} value={title} onChange={setTitle} />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={t('Date')} type="date" value={date} onChange={setDate} />
          <TextField label={t('Starts at')} type="time" value={time} onChange={setTime} />
        </div>
        <TextField label={t('Place')} optional maxLength={200} value={place} onChange={setPlace} />
        <TextAreaField label={t('Agenda or details')} optional maxLength={4000} value={details} onChange={setDetails} />
        <p className="text-soft">{t('Members with a phone number or email are reminded before it starts.')}</p>
      </ActionForm>
    </Dialog>
  );
}

export function AnnouncementDialog({ item, onClose, onSaved }: { item?: AnnouncementView; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [body, setBody] = useState(item?.body ?? '');
  const [showUntil, setShowUntil] = useState(item?.showUntil ?? '');
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      await api(item ? `/announcements/${item.id}` : '/announcements', item ? 'PUT' : 'POST', { title, body, showUntil: showUntil || null });
      onSaved();
      onClose();
    });
  return (
    <Dialog title={item ? t('Change this announcement') : t('New announcement')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={item ? t('Save') : t('Post it')} onCancel={onClose}>
        <TextField label={t('Heading')} maxLength={120} value={title} onChange={setTitle} />
        <TextAreaField label={t('Announcement')} rows={5} maxLength={4000} value={body} onChange={setBody} />
        <TextField label={t('Last day to show it')} type="date" min={todayIso()} optional value={showUntil} onChange={setShowUntil} />
        <p className="text-soft">{t('Everyone who signs in will see it on their home page. It is not sent by WhatsApp, SMS or email.')}</p>
      </ActionForm>
    </Dialog>
  );
}
