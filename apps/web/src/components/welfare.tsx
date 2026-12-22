'use client';

import {
  type CaseBrief,
  type CaseView,
  CHECK_IN_REASONS,
  CHECK_IN_RESULTS,
  type CheckInPlanView,
  type CheckInReason,
  type CheckInResult,
  type ContactView,
  type PersonBrief,
  WELFARE_KINDS,
  type WelfareKind,
} from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { checkInReasonLabels, checkInResultLabels, optionsOf, showDate, todayIso, welfareKindLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { PersonPicker } from './person-picker';
import { Avatar } from './person';
import { ActionForm, Badge, Choices, Dialog, SelectField, TextAreaField, TextField } from './ui';

interface DialogProps {
  onClose: () => void;
  onSaved: () => void;
}

const isActive = (person: PersonBrief) => person.membershipStatus === 'ACTIVE' && !person.isDeceased;
const CHOOSE = { value: '', label: t('Choose…') } as const;

/** Someone with a login, who will look after a case or a check-in. */
function ContactField({ label, value, onChange }: { label: string; value: string; onChange: (id: string) => void }) {
  const { data } = useApi<ContactView[]>('/welfare/contacts');
  return (
    <SelectField
      label={label}
      hint={t('Only people who can sign in are listed. They will see this member’s welfare notes.')}
      value={value}
      onChange={onChange}
      options={[CHOOSE, ...(data ?? []).map((contact) => ({ value: contact.id, label: contact.name }))]}
    />
  );
}

function MemberField({ value, onChange }: { value: PersonBrief | null; onChange: (person: PersonBrief | null) => void }) {
  return <PersonPicker label={t('Member')} hint={t('Welfare support is only for active members.')} value={value} onChange={onChange} allow={isActive} />;
}

function KindField({ value, onChange }: { value: WelfareKind | ''; onChange: (kind: WelfareKind | '') => void }) {
  return <SelectField label={t('What is the need?')} value={value} onChange={onChange} options={[CHOOSE, ...optionsOf(WELFARE_KINDS, welfareKindLabels)]} />;
}

export function CaseRow({ item }: { item: CaseBrief }) {
  return (
    <Link href={`/welfare/cases/${item.id}`} className="flex items-center gap-3 py-3 hover:text-brand">
      <Avatar person={item.person} />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{item.person.fullName}</span>
        <span className="block text-sm text-soft">
          {[item.refNo, welfareKindLabels[item.kind], t('contact: {name}', { name: item.contact.name })].join(' · ')}
        </span>
        <span className="mt-1 flex flex-wrap gap-1">
          <CaseBadge item={item} />
        </span>
      </span>
    </Link>
  );
}

export function CaseBadge({ item }: { item: CaseBrief }) {
  if (item.status === 'CLOSED') return <Badge>{t('Closed {date}', { date: showDate(item.closedOn) })}</Badge>;
  if (!item.followUpOn) return <Badge tone="good">{t('Open')}</Badge>;
  return (
    <Badge tone={item.isDue ? 'warn' : 'good'}>
      {t('Follow up {date}', { date: showDate(item.followUpOn) })}
    </Badge>
  );
}

/** Opens a case, or changes one that is open. */
export function CaseDialog({ item, person, onClose, onSaved }: { item?: CaseView; person?: PersonBrief; onClose: () => void; onSaved: (id: string) => void }) {
  const [member, setMember] = useState<PersonBrief | null>(item?.person ?? person ?? null);
  const [kind, setKind] = useState<WelfareKind | ''>(item?.kind ?? '');
  const [summary, setSummary] = useState(item?.summary ?? '');
  const [contactId, setContact] = useState(item?.contact.id ?? '');
  const [followUpOn, setFollowUp] = useState(item?.followUpOn ?? '');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    if (!member) return setError(t('Choose the member'));
    if (!kind || !contactId) return setError(t('Choose the kind of need and a contact person'));
    const fields = { kind, summary, contactId, followUpOn: followUpOn || null };
    return run(async () => {
      if (item) await api(`/welfare/cases/${item.id}`, 'PUT', fields);
      const { id } = item ?? (await api<{ id: string }>('/welfare/cases', 'POST', { personId: member.id, ...fields }));
      onSaved(id);
      onClose();
    });
  };
  return (
    <Dialog title={item ? t('Change this case') : t('Open a welfare case')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={item ? t('Save') : t('Open the case')} onCancel={onClose}>
        {item || person ? <p className="font-semibold">{member!.fullName}</p> : <MemberField value={member} onChange={setMember} />}
        <KindField value={kind} onChange={setKind} />
        <TextAreaField label={t('What is the situation?')} maxLength={4000} value={summary} onChange={setSummary} />
        <ContactField label={t('Contact person')} value={contactId} onChange={setContact} />
        <TextField label={t('Follow up on')} type="date" optional value={followUpOn} onChange={setFollowUp} />
      </ActionForm>
    </Dialog>
  );
}

export function NeedDialog({ person, onClose, onSaved }: DialogProps & { person: PersonBrief }) {
  const [kind, setKind] = useState<WelfareKind | ''>('');
  const [since, setSince] = useState(todayIso);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Dialog title={t('Record a need')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api('/welfare/needs', 'POST', { personId: person.id, kind, since, note: note || null });
            onSaved();
            onClose();
          })
        }
      >
        <p>{t('Something the family should know about {name}. Open a case when someone will act on it.', { name: person.fullName })}</p>
        <KindField value={kind} onChange={setKind} />
        <TextField label={t('Since')} type="date" max={todayIso()} value={since} onChange={setSince} />
        <TextAreaField label={t('Note')} optional maxLength={2000} value={note} onChange={setNote} />
      </ActionForm>
    </Dialog>
  );
}

interface Chosen {
  person: PersonBrief;
  reason: CheckInReason;
}

/** Plans check-ins for one member, or for everyone chosen from the suggestions. */
export function PlanDialog({ plan, person, chosen, onClose, onSaved }: DialogProps & { plan?: CheckInPlanView; person?: PersonBrief; chosen?: Chosen[] }) {
  const [member, setMember] = useState<PersonBrief | null>(person ?? null);
  const [reason, setReason] = useState<CheckInReason | ''>('');
  const [everyDays, setEveryDays] = useState(String(plan?.everyDays ?? 30));
  const [assignedToId, setAssigned] = useState(plan?.assignedTo.id ?? '');
  const [nextDueOn, setNextDue] = useState(plan?.nextDueOn ?? todayIso());
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const members = chosen ?? (member && reason ? [{ person: member, reason }] : []);
    if (!plan && members.length === 0) return setError(t('Choose the member and the reason'));
    if (!assignedToId) return setError(t('Choose who will check in'));
    const fields = { everyDays: Number(everyDays), assignedToId, nextDueOn };
    return run(async () => {
      if (plan) await api(`/welfare/check-ins/${plan.id}`, 'PUT', fields);
      else await api('/welfare/check-ins', 'POST', { ...fields, members: members.map((entry) => ({ personId: entry.person.id, reason: entry.reason })) });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={plan ? t('Change these check-ins') : t('Plan check-ins')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        {plan || person || chosen ? (
          <p className="font-semibold">{(chosen?.map((entry) => entry.person) ?? [plan?.person ?? person!]).map((entry) => entry.fullName).join(', ')}</p>
        ) : (
          <MemberField value={member} onChange={setMember} />
        )}
        {!plan && !chosen && (
          <SelectField label={t('Why?')} value={reason} onChange={setReason} options={[CHOOSE, ...optionsOf(CHECK_IN_REASONS, checkInReasonLabels)]} />
        )}
        <ContactField label={t('Who will check in?')} value={assignedToId} onChange={setAssigned} />
        <TextField label={t('How many days between check-ins?')} type="number" min={1} max={366} value={everyDays} onChange={setEveryDays} />
        <TextField label={plan ? t('Next one') : t('First one')} type="date" value={nextDueOn} onChange={setNextDue} />
      </ActionForm>
    </Dialog>
  );
}

function RecordDialog({ plan, onClose, onSaved }: DialogProps & { plan: CheckInPlanView }) {
  const [result, setResult] = useState<CheckInResult | ''>('');
  const [doneOn, setDoneOn] = useState(todayIso);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Dialog title={t('How is {name}?', { name: plan.person.fullName })} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/welfare/check-ins/${plan.id}/done`, 'POST', { doneOn, result, note: note || null });
            onSaved();
            onClose();
          })
        }
      >
        <Choices label={t('What did you find?')} value={result} onChange={setResult} options={optionsOf(CHECK_IN_RESULTS, checkInResultLabels)} />
        {result === 'NEEDS_HELP' && <p className="text-soft">{t('The clerk will be told, and can open a welfare case.')}</p>}
        {result === 'NOT_REACHED' && <p className="text-soft">{t('It stays on your list, so that you can try again.')}</p>}
        <TextAreaField label={t('Note')} optional maxLength={2000} value={note} onChange={setNote} />
        <TextField label={t('Date')} type="date" max={todayIso()} value={doneOn} onChange={setDoneOn} />
      </ActionForm>
    </Dialog>
  );
}

const resultTones = { WELL: 'good', NEEDS_HELP: 'bad', NOT_REACHED: 'warn' } as const;

/** One person to check in on, with the last few check-ins. */
export function CheckInCard({ plan, onSaved }: { plan: CheckInPlanView; onSaved: () => void }) {
  const [open, setOpen] = useState<'record' | 'change' | null>(null);
  const { busy, error, run } = useAction();
  const dialog = { plan, onClose: () => setOpen(null), onSaved };
  return (
    <div className="py-3">
      <div className="flex items-start gap-3">
        <Avatar person={plan.person} />
        <div className="min-w-0 flex-1">
          <Link href={`/people/${plan.person.id}`} className="font-semibold hover:text-brand">
            {plan.person.fullName}
          </Link>
          <p className="text-sm text-soft">
            {[checkInReasonLabels[plan.reason], t('every {n} days', { n: plan.everyDays }), t('by {name}', { name: plan.assignedTo.name })].join(' · ')}
          </p>
          <p className="mt-1">
            {plan.endedOn ? (
              <Badge>{t('Ended {date}', { date: showDate(plan.endedOn) })}</Badge>
            ) : (
              <Badge tone={plan.isOverdue ? 'bad' : plan.nextDueOn === todayIso() ? 'warn' : 'good'}>
                {plan.isOverdue ? t('Overdue since {date}', { date: showDate(plan.nextDueOn) }) : t('Due {date}', { date: showDate(plan.nextDueOn) })}
              </Badge>
            )}
          </p>
        </div>
      </div>
      {plan.checkIns.length > 0 && (
        <ul className="mt-2 space-y-1.5 border-l-2 border-line pl-3 text-sm">
          {plan.checkIns.map((entry) => (
            <li key={entry.id}>
              <Badge tone={resultTones[entry.result]}>{checkInResultLabels[entry.result]}</Badge>{' '}
              <span className="text-soft">{t('{date}, by {name}', { date: showDate(entry.doneOn), name: entry.doneBy })}</span>
              {entry.note && <span className="block text-base whitespace-pre-line">{entry.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-bad">{error}</p>}
      <div className="no-print mt-3 flex flex-wrap gap-2 empty:hidden">
        {plan.canRecord && (
          <button type="button" className="btn btn-main" onClick={() => setOpen('record')}>
            {t('Record a check-in')}
          </button>
        )}
        {plan.canRecord && plan.phone && (
          <a href={`tel:${plan.phone}`} className="btn btn-plain">
            {t('Call {phone}', { phone: plan.phone })}
          </a>
        )}
        {plan.canEdit && (
          <>
            <button type="button" className="btn btn-plain" onClick={() => setOpen('change')}>
              {t('Change')}
            </button>
            <button
              type="button"
              className="btn btn-plain"
              disabled={busy}
              onClick={() => run(async () => {
                await api(`/welfare/check-ins/${plan.id}/end`, 'POST');
                onSaved();
              })}
            >
              {t('Stop checking in')}
            </button>
          </>
        )}
      </div>
      {open === 'record' && <RecordDialog {...dialog} />}
      {open === 'change' && <PlanDialog {...dialog} />}
    </div>
  );
}
