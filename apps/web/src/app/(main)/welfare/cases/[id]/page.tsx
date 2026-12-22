'use client';

import type { CaseView } from '@family/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AmountField, MoneyRow } from '@/components/money';
import { useMe } from '@/components/me';
import { ActionForm, Card, Dialog, ErrorNotice, Facts, Loading, Notice, TextAreaField, TextField } from '@/components/ui';
import { CaseBadge, CaseDialog } from '@/components/welfare';
import { api } from '@/lib/api';
import { showDate, todayIso, welfareKindLabels } from '@/lib/labels';
import { badAmount, parseMoney, showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function CasePage() {
  const { id } = useParams<{ id: string }>();
  const { has, isClerk } = useMe();
  const { data: item, error, reload } = useApi<CaseView>(`/welfare/cases/${id}`);
  const [open, setOpen] = useState<'support' | 'change' | 'close' | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!item) return <Loading />;
  const dialog = { item, onClose: () => setOpen(null), onSaved: reload };
  const seesMoney = has('ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR');

  return (
    <div className="space-y-4">
      <Card>
        <p className="flex flex-wrap items-center gap-2 text-soft">
          {t('Welfare case {ref}', { ref: item.refNo })}
          <CaseBadge item={item} />
        </p>
        <h1 className="mt-1 mb-3 text-2xl font-bold">
          <Link href={`/people/${item.person.id}`} className="hover:underline">
            {item.person.fullName}
          </Link>
        </h1>
        <p className="mb-4 max-w-prose whitespace-pre-line">{item.summary}</p>
        <Facts
          rows={[
            [t('Need'), welfareKindLabels[item.kind]],
            [t('Contact person'), item.contact.name],
            [t('Opened'), t('{date}, by {name}', { date: showDate(item.openedOn), name: item.openedBy })],
            [t('How it ended'), item.outcome && <span className="whitespace-pre-line">{item.outcome}</span>],
          ]}
        />
      </Card>

      {item.blocked && (
        <Notice>
          {t('{reason}. No more support can be given, but you can close the case. Its history is kept.', { reason: item.blocked })}
        </Notice>
      )}

      {item.status === 'OPEN' && (
        <div className="no-print flex flex-wrap gap-2">
          {item.canSupport && (
            <button type="button" className="btn btn-main" onClick={() => setOpen('support')}>
              {t('Record support given')}
            </button>
          )}
          {item.canEdit && (
            <button type="button" className="btn btn-plain" onClick={() => setOpen('change')}>
              {t('Change')}
            </button>
          )}
          <button type="button" className="btn btn-plain" onClick={() => setOpen('close')}>
            {t('Close the case')}
          </button>
          {isClerk && (
            <Link href={`/welfare/members/${item.person.id}`} className="btn btn-plain">
              {t('All welfare records')}
            </Link>
          )}
        </div>
      )}

      <Card title={t('Support given')}>
        {item.support.length === 0 ? (
          <p className="text-soft">{t('None recorded yet.')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {item.support.map((entry) => (
              <li key={entry.id} className="py-2.5">
                <p className="whitespace-pre-line">{entry.note}</p>
                <p className="text-sm text-soft">
                  {[
                    t('{date}, by {name}', { date: showDate(entry.givenOn), name: entry.recordedBy }),
                    entry.valueCents !== null && t('worth {amount}', { amount: showMoney(entry.valueCents) }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {item.payments.length > 0 && (
        <Card title={t('Paid from family funds')}>
          <div className="divide-y divide-line">
            {item.payments.map((payment) => (
              <MoneyRow
                key={payment.id}
                href={seesMoney ? `/money/expenses/${payment.id}` : null}
                title={payment.description}
                detail={`${payment.refNo} · ${showDate(payment.paidOn)}`}
                cents={payment.amountCents}
              />
            ))}
          </div>
        </Card>
      )}

      {open === 'support' && <SupportDialog {...dialog} />}
      {open === 'change' && <CaseDialog {...dialog} />}
      {open === 'close' && <CloseDialog {...dialog} />}
    </div>
  );
}

interface Props {
  item: CaseView;
  onClose: () => void;
  onSaved: () => void;
}

function SupportDialog({ item, onClose, onSaved }: Props) {
  const [note, setNote] = useState('');
  const [value, setValue] = useState('');
  const [givenOn, setGivenOn] = useState(todayIso);
  const [followUpOn, setFollowUp] = useState(item.followUpOn && item.followUpOn > todayIso() ? item.followUpOn : '');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const valueCents = value ? parseMoney(value) : null;
    if (value && valueCents === null) return setError(badAmount);
    return run(async () => {
      await api(`/welfare/cases/${item.id}/support`, 'POST', { givenOn, note, valueCents, followUpOn: followUpOn || null });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={t('Record support given')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        <TextAreaField label={t('What was done or given?')} hint={t('This cannot be changed later.')} maxLength={2000} value={note} onChange={setNote} />
        <AmountField
          label={t('What was it worth, in KES?')}
          optional
          hint={t('For gifts such as food. Money from a family fund goes through an expense, which the committee approves.')}
          value={value}
          onChange={setValue}
        />
        <TextField label={t('Date')} type="date" max={todayIso()} value={givenOn} onChange={setGivenOn} />
        <TextField label={t('Next follow-up')} type="date" min={todayIso()} optional value={followUpOn} onChange={setFollowUp} />
      </ActionForm>
    </Dialog>
  );
}

function CloseDialog({ item, onClose, onSaved }: Props) {
  const [outcome, setOutcome] = useState('');
  const { busy, error, run } = useAction();
  return (
    <Dialog title={t('Close this case?')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Close the case')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/welfare/cases/${item.id}/close`, 'POST', { outcome });
            onSaved();
            onClose();
          })
        }
      >
        <p>{t('A closed case cannot be opened again. If the need comes back, open a new one.')}</p>
        <TextAreaField label={t('How did it end?')} maxLength={2000} value={outcome} onChange={setOutcome} />
      </ActionForm>
    </Dialog>
  );
}
