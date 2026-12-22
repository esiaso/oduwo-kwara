'use client';

import type { FundBalance, RequestView } from '@family/shared';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { AmountField, FundField } from '@/components/money';
import { RequestCard } from '@/components/request-card';
import { ActionForm, Card, Dialog, ErrorNotice, Loading, PageTitle, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { badAmount, parseMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function TransfersPage() {
  const { has } = useMe();
  const { data, error, reload } = useApi<RequestView[]>('/requests/moves');
  const { data: funds } = useApi<FundBalance[]>('/funds');
  const [asking, setAsking] = useState(false);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageTitle title={t('Transfers and corrections')} note={t('To correct a payment or expense, open it and choose “This is wrong”.')}>
        {has('TREASURER') && funds && (
          <button type="button" className="btn btn-main" onClick={() => setAsking(true)}>
            {t('Move money between funds')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        {data.length === 0 && (
          <Card>
            <p className="text-soft">{t('None yet.')}</p>
          </Card>
        )}
        {data.map((request) => (
          <RequestCard key={request.id} request={request} onDecided={reload} />
        ))}
      </div>
      {asking && funds && <TransferDialog funds={funds} onClose={() => setAsking(false)} onSaved={reload} />}
    </>
  );
}

function TransferDialog({ funds, onClose, onSaved }: { funds: FundBalance[]; onClose: () => void; onSaved: () => void }) {
  const [fromFundId, setFrom] = useState('');
  const [toFundId, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const amountCents = parseMoney(amount);
    if (amountCents === null) return setError(badAmount);
    if (!fromFundId || !toFundId) return setError(t('Choose both funds'));
    return run(async () => {
      await api('/requests/transfers', 'POST', { fromFundId, toFundId, amountCents, reason });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={t('Move money between funds')} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Ask for approval')} onCancel={onClose}>
        <FundField label={t('From')} funds={funds.filter((fund) => fund.availableCents > 0)} value={fromFundId} onChange={setFrom} />
        <FundField label={t('To')} funds={funds.filter((fund) => fund.isOpen && fund.id !== fromFundId)} value={toFundId} onChange={setTo} />
        <AmountField value={amount} onChange={setAmount} />
        <TextField label={t('Reason')} maxLength={500} value={reason} onChange={setReason} />
      </ActionForm>
    </Dialog>
  );
}
