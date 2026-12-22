'use client';

import type { ExpenseView, PaymentMethod } from '@family/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { sendReceipt } from '@/components/expense-form';
import { ApprovalList, MethodFields, RequestBadge, ReversalNotice, ReverseDialog } from '@/components/money';
import { RequestCard } from '@/components/request-card';
import { ActionForm, Card, Dialog, ErrorNotice, Facts, Loading, Notice, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { paymentMethodLabels, showDate, todayIso } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function ExpensePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: expense, error, reload } = useApi<ExpenseView>(`/expenses/${id}`);
  const [open, setOpen] = useState<'pay' | 'reverse' | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { busy, error: actionError, run } = useAction();
  if (error) return <ErrorNotice error={error} />;
  if (!expense) return <Loading />;
  const { can } = expense;

  return (
    <div className="space-y-4">
      <ReversalNotice reversal={expense.reversal} />
      <Card>
        <p className="flex flex-wrap items-center gap-2 text-soft">
          {t('Expense {ref}', { ref: expense.refNo })}
          <RequestBadge status={expense.status} isReversed={expense.isReversed} />
        </p>
        <h1 className="mt-1 text-2xl font-bold">{expense.payeeName}</h1>
        <p className="my-2 text-3xl font-bold tabular-nums">{showMoney(expense.amountCents)}</p>
        <p className="mb-4 max-w-prose whitespace-pre-line">{expense.description}</p>
        <Facts
          rows={[
            [t('Category'), expense.category],
            [t('Fund'), expense.fund.name],
            [t('Date'), showDate(expense.expenseOn)],
            [t('Entered by'), expense.requestedBy],
            [
              t('Family member'),
              expense.payee && (
                <Link href={`/people/${expense.payee.id}`} className="link">
                  {expense.payee.fullName}
                </Link>
              ),
            ],
            [
              t('Welfare support for'),
              expense.beneficiary && (
                <Link href={`/people/${expense.beneficiary.id}`} className="link">
                  {expense.beneficiary.fullName}
                </Link>
              ),
            ],
            [
              t('Paid'),
              expense.paidOn &&
                [showDate(expense.paidOn), paymentMethodLabels[expense.paidMethod!], expense.paidReference, t('by {name}', { name: expense.paidBy ?? '' })]
                  .filter(Boolean)
                  .join(', '),
            ],
            [
              t('Receipt'),
              expense.hasReceipt ? (
                <a href={`/api/expenses/${id}/receipt`} target="_blank" rel="noreferrer" className="link">
                  {t('Open')}
                </a>
              ) : (
                t('Not attached yet')
              ),
            ],
          ]}
        />
      </Card>

      {expense.status === 'DRAFT' && <Notice>{t('This is a draft. The committee cannot see it until it is sent for approval.')}</Notice>}
      {expense.cannotPay && <Notice>{expense.cannotPay}.</Notice>}
      <ErrorNotice error={actionError} />

      <input
        ref={file}
        type="file"
        accept="image/*,application/pdf"
        hidden
        onChange={(e) => {
          const chosen = e.target.files?.[0];
          e.target.value = '';
          if (chosen) void run(async () => {
            await sendReceipt(id, chosen);
            await reload();
          });
        }}
      />
      <div className="no-print flex flex-wrap gap-2">
        {can.submit && (
          <button
            type="button"
            className="btn btn-main"
            disabled={busy}
            onClick={() => run(async () => {
              await api(`/expenses/${id}/submit`, 'POST');
              await reload();
            })}
          >
            {t('Send for approval')}
          </button>
        )}
        {can.pay && (
          <button type="button" className="btn btn-main" onClick={() => setOpen('pay')}>
            {t('Record that it was paid')}
          </button>
        )}
        {can.edit && (
          <Link href={`/money/expenses/${id}/edit`} className="btn btn-plain">
            {t('Change')}
          </Link>
        )}
        {can.attach && (
          <button type="button" className="btn btn-plain" disabled={busy} onClick={() => file.current?.click()}>
            {expense.hasReceipt ? t('Replace the receipt') : t('Add the receipt')}
          </button>
        )}
        {can.discard && (
          <button
            type="button"
            className="btn btn-bad"
            disabled={busy}
            onClick={() => run(async () => {
              await api(`/expenses/${id}`, 'DELETE');
              router.replace('/money/expenses');
            })}
          >
            {t('Discard this draft')}
          </button>
        )}
        {can.reverse && (
          <button type="button" className="btn btn-bad" onClick={() => setOpen('reverse')}>
            {t('This is wrong')}
          </button>
        )}
      </div>

      {expense.request && <RequestCard request={expense.request} onDecided={reload} brief />}
      {expense.earlierApprovals.length > 0 && (
        <Card title={t('Before it was changed')}>
          <ApprovalList approvals={expense.earlierApprovals} />
        </Card>
      )}
      {open === 'pay' && <PayDialog expense={expense} onClose={() => setOpen(null)} onSaved={reload} />}
      {open === 'reverse' && <ReverseDialog source={{ expenseId: id }} onClose={() => setOpen(null)} onSaved={reload} />}
    </div>
  );
}

function PayDialog({ expense, onClose, onSaved }: { expense: ExpenseView; onClose: () => void; onSaved: () => void }) {
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={t('Paid {amount} to {name}?', { amount: showMoney(expense.amountCents), name: expense.payeeName })} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Record payment')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/expenses/${expense.id}/pay`, 'POST', { paidOn, method, reference: reference || null });
            onSaved();
            onClose();
          })
        }
      >
        <p>{t('This system does not send money. Pay it first, then record it here.')}</p>
        <MethodFields method={method} reference={reference} onMethod={setMethod} onReference={setReference} />
        <TextField label={t('Date paid')} type="date" max={todayIso()} value={paidOn} onChange={setPaidOn} />
      </ActionForm>
    </Dialog>
  );
}
