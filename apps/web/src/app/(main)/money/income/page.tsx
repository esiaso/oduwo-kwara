'use client';

import { type FundBalance, INCOME_KINDS, type IncomeKind, type IncomeView } from '@family/shared';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { AmountField, FundField, MoneyRow, ReverseDialog } from '@/components/money';
import { ActionForm, Badge, Card, Dialog, ErrorNotice, Loading, PageTitle, SelectField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { incomeLabels, showDate, todayIso } from '@/lib/labels';
import { badAmount, parseMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function IncomePage() {
  const { has } = useMe();
  const { data, error, reload } = useApi<IncomeView[]>('/payments/income');
  const { data: funds } = useApi<FundBalance[]>('/funds');
  const [open, setOpen] = useState<'new' | { reverse: string } | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageTitle title={t('Other income')} note={t('Money that is not a member’s contribution, such as what a fund held before this system.')}>
        {has('TREASURER') && funds && (
          <button type="button" className="btn btn-main" onClick={() => setOpen('new')}>
            {t('Record other income')}
          </button>
        )}
      </PageTitle>
      <Card>
        <ul className="divide-y divide-line">
          {data.map((income) => (
            <li key={income.id}>
              <MoneyRow
                title={income.description}
                detail={[incomeLabels[income.kind], income.fund.name, showDate(income.receivedOn)].join(' · ')}
                cents={income.amountCents}
                badge={
                  income.isReversed ? (
                    <Badge tone="bad">{t('Reversed')}</Badge>
                  ) : (
                    income.reversal && <Badge tone="warn">{t('Correction waiting for approval')}</Badge>
                  )
                }
              />
              {has('TREASURER') && !income.reversal && (
                <button type="button" className="link pb-3 text-sm" onClick={() => setOpen({ reverse: income.id })}>
                  {t('This is wrong')}
                </button>
              )}
            </li>
          ))}
          {data.length === 0 && <li className="text-soft">{t('None recorded.')}</li>}
        </ul>
      </Card>
      {open === 'new' && funds && <IncomeDialog funds={funds} onClose={() => setOpen(null)} onSaved={reload} />}
      {open && open !== 'new' && <ReverseDialog source={{ incomeId: open.reverse }} onClose={() => setOpen(null)} onSaved={reload} />}
    </>
  );
}

function IncomeDialog({ funds, onClose, onSaved }: { funds: FundBalance[]; onClose: () => void; onSaved: () => void }) {
  const [fundId, setFund] = useState('');
  const [kind, setKind] = useState<IncomeKind>('OPENING_BALANCE');
  const [amount, setAmount] = useState('');
  const [receivedOn, setDate] = useState(todayIso);
  const [description, setDescription] = useState('');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const amountCents = parseMoney(amount);
    if (amountCents === null) return setError(badAmount);
    if (!fundId) return setError(t('Choose the fund'));
    return run(async () => {
      await api('/payments/income', 'POST', { fundId, kind, amountCents, receivedOn, description });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={t('Record other income')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        <SelectField
          label={t('Kind')}
          value={kind}
          onChange={setKind}
          options={INCOME_KINDS.map((value) => ({ value, label: incomeLabels[value] }))}
        />
        <FundField funds={funds.filter((fund) => fund.kind !== 'APPEAL')} value={fundId} onChange={setFund} />
        <AmountField value={amount} onChange={setAmount} />
        <TextField label={t('Date received')} type="date" max={todayIso()} value={receivedOn} onChange={setDate} />
        <TextField label={t('Where did it come from?')} maxLength={200} value={description} onChange={setDescription} />
      </ActionForm>
    </Dialog>
  );
}
