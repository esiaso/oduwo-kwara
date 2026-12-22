'use client';

import { APPEAL_KINDS, type AppealKind, type AppealView, type PersonBrief } from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { AmountField } from '@/components/money';
import { PersonPicker } from '@/components/person-picker';
import { ActionForm, Badge, Card, Choices, Dialog, ErrorNotice, Field, Loading, PageTitle, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { appealLabels, showDate } from '@/lib/labels';
import { badAmount, moneyText, parseMoney, showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

type Open = { name: 'edit'; appeal: AppealView | null } | { name: 'close'; appeal: AppealView };

export default function AppealsPage() {
  const { has } = useMe();
  const { data, error, reload } = useApi<AppealView[]>('/appeals');
  const [open, setOpen] = useState<Open | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageTitle title={t('Appeals')} note={t('Money given to an appeal is kept apart from the other funds. To give, pay the treasurer and name the appeal.')}>
        {has('TREASURER') && (
          <button type="button" className="btn btn-main" onClick={() => setOpen({ name: 'edit', appeal: null })}>
            {t('Open an appeal')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        {data.length === 0 && (
          <Card>
            <p className="text-soft">{t('No appeals yet.')}</p>
          </Card>
        )}
        {data.map((appeal) => {
          const share = Math.min(100, Math.floor((appeal.raisedCents / appeal.targetCents) * 100));
          return (
            <Card key={appeal.id} title={appeal.fund.name} action={<Badge tone={appeal.isOpen ? 'good' : 'plain'}>{appeal.isOpen ? t('Open') : t('Closed')}</Badge>}>
              <p className="text-sm text-soft">
                {[appealLabels[appeal.kind], t('for {name}', { name: appeal.beneficiary.fullName }), t('opened {date}', { date: showDate(appeal.openedOn) })].join(' · ')}
              </p>
              <p className="mt-2 max-w-prose whitespace-pre-line">{appeal.description}</p>
              <div
                role="progressbar"
                aria-valuenow={share}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={t('Raised so far')}
                className="mt-4 h-3 overflow-hidden rounded-full bg-[#e9edea]"
              >
                <div className="h-full rounded-full bg-brand" style={{ width: `${share}%` }} />
              </div>
              <p className="mt-2">
                <strong>{showMoney(appeal.raisedCents)}</strong> {t('raised of {target}', { target: showMoney(appeal.targetCents) })}
                {appeal.balanceCents !== null && (
                  <>
                    {' · '}
                    <Link href={`/money/funds/${appeal.fund.id}`} className="link">
                      {t('{amount} not yet spent', { amount: showMoney(appeal.balanceCents) })}
                    </Link>
                  </>
                )}
              </p>
              {has('TREASURER') && appeal.isOpen && (
                <p className="mt-2 flex gap-5">
                  <button type="button" className="link py-1" onClick={() => setOpen({ name: 'edit', appeal })}>
                    {t('Change')}
                  </button>
                  <button type="button" className="link py-1" onClick={() => setOpen({ name: 'close', appeal })}>
                    {t('Close this appeal')}
                  </button>
                </p>
              )}
            </Card>
          );
        })}
      </div>
      {open?.name === 'edit' && <AppealDialog appeal={open.appeal} onClose={() => setOpen(null)} onSaved={reload} />}
      {open?.name === 'close' && <CloseDialog appeal={open.appeal} onClose={() => setOpen(null)} onSaved={reload} />}
    </>
  );
}

function AppealDialog({ appeal, onClose, onSaved }: { appeal: AppealView | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(appeal?.fund.name ?? '');
  const [kind, setKind] = useState<AppealKind | ''>('');
  const [person, setPerson] = useState<PersonBrief | null>(null);
  const [description, setDescription] = useState(appeal?.description ?? '');
  const [target, setTarget] = useState(appeal ? moneyText(appeal.targetCents) : '');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const targetCents = parseMoney(target);
    if (targetCents === null) return setError(badAmount);
    if (!appeal && !person) return setError(t('Choose who the appeal is for'));
    return run(async () => {
      const fields = { name, description, targetCents };
      if (appeal) await api(`/appeals/${appeal.id}`, 'PUT', fields);
      else await api('/appeals', 'POST', { ...fields, kind, beneficiaryPersonId: person!.id });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={appeal ? t('Change this appeal') : t('Open an appeal')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        {!appeal && (
          <>
            <Choices label={t('Kind')} value={kind} onChange={setKind} options={APPEAL_KINDS.map((value) => ({ value, label: appealLabels[value] }))} />
            <PersonPicker
              label={t('Who is it for?')}
              hint={t('An active member. For a funeral, choose the bereaved member.')}
              value={person}
              onChange={setPerson}
              allow={(option) => option.membershipStatus === 'ACTIVE'}
            />
          </>
        )}
        <TextField label={t('Name')} hint={t('Every member can see this. Leave out private health details.')} maxLength={80} value={name} onChange={setName} />
        <Field label={t('Description')} hint={t('Every member can see this too.')}>
          {(props) => (
            <textarea className="input" rows={3} required maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} {...props} />
          )}
        </Field>
        <AmountField label={t('Target in KES')} value={target} onChange={setTarget} />
      </ActionForm>
    </Dialog>
  );
}

function CloseDialog({ appeal, onClose, onSaved }: { appeal: AppealView; onClose: () => void; onSaved: () => void }) {
  const { busy, error, run } = useAction();
  return (
    <Dialog title={t('Close “{name}”?', { name: appeal.fund.name })} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Close appeal')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/appeals/${appeal.id}/close`, 'POST');
            onSaved();
            onClose();
          })
        }
      >
        <p>{t('It cannot be opened again or receive more gifts. Money left in it can still be spent on this need, or moved to another fund with approval.')}</p>
      </ActionForm>
    </Dialog>
  );
}
