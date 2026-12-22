'use client';

import { type BursaryView, type DisbursementView, PAYEE_KINDS, type PayeeKind, type PaymentMethod } from '@family/shared';
import { useState } from 'react';
import { api } from '@/lib/api';
import { payeeKindLabels, paymentMethodLabels, showDate, todayIso } from '@/lib/labels';
import { badAmount, moneyText, parseMoney, showMoney } from '@/lib/money';
import { documentForm } from '@/lib/photo';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';
import { AmountField, MethodFields, MoneyRow, ReversalNotice, ReverseDialog } from './money';
import { ActionForm, Badge, Card, Choices, Dialog, DocumentField, Notice, TextField } from './ui';

export function PaymentsCard({ bursary, onChanged }: { bursary: BursaryView; onChanged: () => void }) {
  const [reversing, setReversing] = useState<DisbursementView | null>(null);
  const { payments, awardCents, paidCents, releaseReason } = bursary;
  if (awardCents === null) return null;
  const left = awardCents - paidCents;
  return (
    <Card title={t('Payments')}>
      <p>
        {releaseReason
          ? t('{paid} paid of the {award} awarded. The rest will not be paid.', { paid: showMoney(paidCents), award: showMoney(awardCents) })
          : left === 0
            ? t('All of the {award} awarded has been paid.', { award: showMoney(awardCents) })
            : t('{paid} paid of the {award} awarded. {left} is still to come.', {
                paid: showMoney(paidCents),
                award: showMoney(awardCents),
                left: showMoney(left),
              })}
      </p>
      {releaseReason && <p className="text-soft">{t('Reason: {reason}', { reason: releaseReason })}</p>}
      <ul className="mt-2 divide-y divide-line">
        {payments.map((payment) => (
          <li key={payment.id} className="pb-2">
            <MoneyRow
              title={payment.payeeName}
              detail={[showDate(payment.paidOn), paymentMethodLabels[payment.method], payment.reference, payment.refNo, t('by {name}', { name: payment.paidBy })]
                .filter(Boolean)
                .join(' · ')}
              cents={payment.amountCents}
              badge={payment.isReversed && <Badge tone="bad">{t('Reversed')}</Badge>}
            />
            {payment.payeeReason && <p className="text-sm text-soft">{t('Not paid to the school: {reason}', { reason: payment.payeeReason })}</p>}
            <p className="flex flex-wrap gap-x-5">
              <a href={`/api/bursaries/${bursary.id}/payments/${payment.id}/proof`} target="_blank" rel="noreferrer" className="link py-1.5">
                {t('Proof of payment')}
              </a>
              {payment.canReverse && (
                <button type="button" className="link py-1.5" onClick={() => setReversing(payment)}>
                  {t('This is wrong')}
                </button>
              )}
            </p>
            <ReversalNotice reversal={payment.reversal} />
          </li>
        ))}
      </ul>
      {reversing && <ReverseDialog source={{ disbursementId: reversing.id }} onClose={() => setReversing(null)} onSaved={onChanged} />}
    </Card>
  );
}

export function PayBursaryDialog({ bursary, onClose, onSaved }: { bursary: BursaryView; onClose: () => void; onSaved: () => void }) {
  const left = bursary.awardCents! - bursary.paidCents;
  const [amount, setAmount] = useState(moneyText(left));
  const [payeeKind, setKind] = useState<PayeeKind>('SCHOOL');
  const [payeeName, setPayee] = useState(bursary.school);
  const [payeeReason, setPayeeReason] = useState('');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso);
  const [proof, setProof] = useState<File | null>(null);
  const { busy, error, setError, run } = useAction();

  const save = () => {
    const amountCents = parseMoney(amount);
    if (amountCents === null) return setError(badAmount);
    if (!proof) return setError(t('Add the proof of payment'));
    return run(async () => {
      const values = { amountCents: String(amountCents), paidOn, method, reference, payeeKind, payeeName, payeeReason };
      await api(`/bursaries/${bursary.id}/payments`, 'POST', await documentForm('proof', proof, values));
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={t('Record a bursary payment')} onClose={onClose}>
      <ActionForm busy={busy} error={error} submit={t('Record payment')} onCancel={onClose} onSubmit={save}>
        <p>{t('This system does not send money. Pay it first, then record it here.')}</p>
        {bursary.schoolPaymentDetails && payeeKind === 'SCHOOL' && (
          <Notice tone="good">
            <span className="whitespace-pre-line">{t('Pay {school}: {details}', { school: bursary.school, details: bursary.schoolPaymentDetails })}</span>
          </Notice>
        )}
        <AmountField
          hint={t('{amount} is left to pay. Enter less to pay in instalments.', { amount: showMoney(left) })}
          value={amount}
          onChange={setAmount}
        />
        <Choices
          label={t('Who was paid?')}
          value={payeeKind}
          onChange={(kind) => {
            setKind(kind);
            setPayee(kind === 'SCHOOL' ? bursary.school : '');
          }}
          options={PAYEE_KINDS.map((value) => ({ value, label: payeeKindLabels[value] }))}
        />
        {payeeKind === 'FAMILY' && (
          <>
            <TextField label={t('Name of the person paid')} maxLength={120} value={payeeName} onChange={setPayee} />
            <TextField label={t('Why not straight to the school?')} maxLength={500} value={payeeReason} onChange={setPayeeReason} />
          </>
        )}
        <MethodFields method={method} reference={reference} onMethod={setMethod} onReference={setReference} />
        <TextField label={t('Date paid')} type="date" max={todayIso()} value={paidOn} onChange={setPaidOn} />
        <DocumentField label={t('Proof of payment')} hint={t('A photo or PDF of the slip, message or school receipt')} onChange={setProof} />
      </ActionForm>
    </Dialog>
  );
}
