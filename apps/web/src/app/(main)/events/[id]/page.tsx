'use client';

import type { AttendanceStatus, EventView, TreeData } from '@family/shared';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { EventDialog } from '@/components/events';
import { PersonRow } from '@/components/person';
import { ReasonDialog } from '@/components/profile-dialogs';
import { ActionForm, Card, Dialog, DocumentField, ErrorNotice, Facts, Loading, Notice, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { eventKindLabels, showEventTime } from '@/lib/labels';
import { documentForm } from '@/lib/photo';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function EventPage() {
  const { id } = useParams<{ id: string }>();
  const { data: event, error, reload } = useApi<EventView>(`/events/${id}`);
  const [open, setOpen] = useState<'change' | 'cancel' | 'minutes' | 'attendance' | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!event) return <Loading />;
  const canEdit = event.canEdit && !event.isCancelled;
  const hasStarted = new Date(event.startsAt) <= new Date();
  const present = event.attendance.filter((entry) => entry.status === 'PRESENT');
  const apologies = event.attendance.filter((entry) => entry.status === 'APOLOGY');
  const dialog = { event, onClose: () => setOpen(null), onSaved: () => void reload() };

  return (
    <div className="space-y-4">
      <Card>
        <p className="text-soft">{eventKindLabels[event.kind]}</p>
        <h1 className="mt-1 mb-3 text-2xl font-bold">{event.title}</h1>
        <Facts
          rows={[
            [t('When'), showEventTime(event.startsAt)],
            [t('Where'), event.place],
          ]}
        />
        {event.details && <p className="mt-4 max-w-prose whitespace-pre-line">{event.details}</p>}
      </Card>
      {event.isCancelled && <Notice tone="bad">{t('Cancelled. {reason}', { reason: event.cancelReason ?? '' })}</Notice>}

      {canEdit && !hasStarted && (
        <div className="no-print flex flex-wrap gap-2">
          <button type="button" className="btn btn-plain" onClick={() => setOpen('change')}>
            {t('Change')}
          </button>
          <button type="button" className="btn btn-bad" onClick={() => setOpen('cancel')}>
            {t('Cancel this event')}
          </button>
        </div>
      )}

      {(hasStarted || event.minutes || event.hasMinutesFile) && !event.isCancelled && (
        <Card
          title={t('Minutes')}
          action={
            canEdit && (
              <button type="button" className="link py-2" onClick={() => setOpen('minutes')}>
                {event.minutes || event.hasMinutesFile ? t('Change') : t('Add minutes')}
              </button>
            )
          }
        >
          {event.minutes && <p className="max-w-prose whitespace-pre-line">{event.minutes}</p>}
          {event.hasMinutesFile && (
            <a href={`/api/events/${id}/minutes-file`} target="_blank" rel="noreferrer" className="link mt-2 inline-block py-1">
              {t('Open the attached minutes')}
            </a>
          )}
          {!event.minutes && !event.hasMinutesFile && <p className="text-soft">{t('None yet.')}</p>}
        </Card>
      )}

      {!event.isCancelled && (hasStarted || canEdit || event.attendance.length > 0) && (
        <Card
          title={t('Attendance')}
          action={
            canEdit && (
              <button type="button" className="link py-2" onClick={() => setOpen('attendance')}>
                {hasStarted ? t('Mark attendance') : t('Record an apology')}
              </button>
            )
          }
        >
          {event.attendance.length === 0 && <p className="text-soft">{t('Nobody has been marked yet.')}</p>}
          {present.length > 0 && (
            <>
              <h3 className="font-semibold">{t('Present ({count})', { count: present.length })}</h3>
              <div className="mb-3 divide-y divide-line">
                {present.map(({ person }) => (
                  <PersonRow key={person.id} person={person} />
                ))}
              </div>
            </>
          )}
          {apologies.length > 0 && (
            <>
              <h3 className="font-semibold">{t('Sent apologies ({count})', { count: apologies.length })}</h3>
              <div className="divide-y divide-line">
                {apologies.map(({ person }) => (
                  <PersonRow key={person.id} person={person} />
                ))}
              </div>
            </>
          )}
        </Card>
      )}

      {open === 'change' && <EventDialog {...dialog} />}
      {open === 'minutes' && <MinutesDialog {...dialog} />}
      {open === 'attendance' && <AttendanceDialog {...dialog} hasStarted={hasStarted} />}
      {open === 'cancel' && (
        <ReasonDialog
          {...dialog}
          title={t('Cancel this event?')}
          submit={t('Cancel this event')}
          send={(reason) => api(`/events/${id}/cancel`, 'POST', { reason })}
        >
          <p>{t('Members who were already reminded will get a message that it is cancelled.')}</p>
        </ReasonDialog>
      )}
    </div>
  );
}

interface Props {
  event: EventView;
  onClose: () => void;
  onSaved: () => void;
}

function MinutesDialog({ event, onClose, onSaved }: Props) {
  const [minutes, setMinutes] = useState(event.minutes ?? '');
  const [file, setFile] = useState<File | null>(null);
  const { busy, error, run } = useAction();
  const save = () =>
    run(async () => {
      if (minutes !== (event.minutes ?? '')) await api(`/events/${event.id}/minutes`, 'PUT', { minutes: minutes || null });
      if (file) await api(`/events/${event.id}/minutes-file`, 'PUT', await documentForm('file', file));
      onSaved();
      onClose();
    });
  return (
    <Dialog title={t('Minutes')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        <p className="text-soft">{t('Everyone who signs in can read the minutes, so leave out health and hardship details.')}</p>
        <TextAreaField label={t('What was discussed and agreed')} optional rows={10} maxLength={50_000} value={minutes} onChange={setMinutes} />
        <DocumentField
          label={event.hasMinutesFile ? t('Replace the attached file') : t('Or attach them')}
          optional
          onChange={setFile}
        />
      </ActionForm>
    </Dialog>
  );
}

const MOST_SHOWN = 30;

/** Every tap is saved at once, so nothing is lost if the phone goes to sleep in the middle of a meeting. */
function AttendanceDialog({ event, hasStarted, onClose, onSaved }: Props & { hasStarted: boolean }) {
  const { data: tree, error: loadError } = useApi<TreeData>('/tree');
  const [marks, setMarks] = useState(() => new Map<string, AttendanceStatus | null>(event.attendance.map((entry) => [entry.person.id, entry.status])));
  const [search, setSearch] = useState('');
  const { error, run } = useAction();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const members = (tree?.people ?? [])
    .filter((person) => person.membershipStatus === 'ACTIVE' && !person.isDeceased)
    .filter((person) => words.every((word) => `${person.fullName} ${person.memberNo}`.toLowerCase().includes(word)))
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  const mark = (personId: string, status: AttendanceStatus | null) => {
    const before = marks.get(personId) ?? null;
    setMarks((current) => new Map(current).set(personId, status));
    void run(async () => {
      try {
        await api(`/events/${event.id}/attendance`, 'PUT', { changes: [{ personId, status }] });
        onSaved();
      } catch (reason) {
        setMarks((current) => new Map(current).set(personId, before));
        throw reason;
      }
    });
  };
  const button = (personId: string, status: AttendanceStatus, label: string) => {
    const isOn = marks.get(personId) === status;
    return (
      <button
        type="button"
        aria-pressed={isOn}
        onClick={() => mark(personId, isOn ? null : status)}
        className="min-h-11 rounded-lg border border-[#9aa89f] bg-white px-3 text-sm font-semibold aria-pressed:border-brand aria-pressed:bg-brand aria-pressed:text-white"
      >
        {label}
      </button>
    );
  };

  return (
    <Dialog title={hasStarted ? t('Mark attendance') : t('Record an apology')} onClose={onClose}>
      <div className="space-y-3">
        <TextField label={t('Search by name or number')} type="search" optional value={search} onChange={setSearch} />
        <ErrorNotice error={error ?? loadError} />
        {!tree && !loadError && <Loading />}
        <ul className="divide-y divide-line">
          {members.slice(0, MOST_SHOWN).map((person) => (
            <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="block font-semibold">{person.fullName}</span>
                <span className="text-sm text-soft">{person.memberNo}</span>
              </span>
              <span className="flex gap-2">
                {hasStarted && button(person.id, 'PRESENT', t('Present'))}
                {button(person.id, 'APOLOGY', t('Apology'))}
              </span>
            </li>
          ))}
          {tree && members.length === 0 && <li className="py-2 text-soft">{t('No member found with that name.')}</li>}
        </ul>
        {members.length > MOST_SHOWN && <p className="text-soft">{t('Type a name to see the other {n} members.', { n: members.length - MOST_SHOWN })}</p>}
        <button type="button" className="btn btn-main" onClick={onClose}>
          {t('Done')}
        </button>
      </div>
    </Dialog>
  );
}
