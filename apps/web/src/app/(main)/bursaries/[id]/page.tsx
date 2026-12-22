'use client';

import type { BursaryView } from '@family/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { BursaryBadge } from '@/components/bursary';
import { PayBursaryDialog, PaymentsCard } from '@/components/bursary-payments';
import { ReviewPanel } from '@/components/bursary-review';
import { AmountField } from '@/components/money';
import { ReasonDialog } from '@/components/profile-dialogs';
import { ActionForm, Card, Dialog, ErrorNotice, Facts, Loading, Notice, TextAreaField } from '@/components/ui';
import { api } from '@/lib/api';
import { showTime } from '@/lib/labels';
import { badAmount, parseMoney, showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function BursaryPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: bursary, error, reload } = useApi<BursaryView>(`/bursaries/${id}`);
  const [open, setOpen] = useState<'pay' | 'release' | 'appeal' | null>(null);
  const { busy, error: actionError, run } = useAction();
  if (error) return <ErrorNotice error={error} />;
  if (!bursary) return <Loading />;
  const { can, details } = bursary;
  const close = () => setOpen(null);
  const send = (path: string) =>
    run(async () => {
      await api(`/bursaries/${id}/${path}`, 'POST');
      await reload();
    });
  const paper = (name: 'fee-structure' | 'report-card', has?: boolean) =>
    has ? (
      <a href={`/api/bursaries/${id}/papers/${name}`} target="_blank" rel="noreferrer" className="link">
        {t('Open')}
      </a>
    ) : (
      t('Not attached')
    );
  const other = (target: BursaryView['appeal'], label: string) =>
    target && (
      <Link href={`/bursaries/${target.id}`} className="link">
        {label}
      </Link>
    );

  const linked =
    other(bursary.appealOf, t('Against the decision on {ref}', { ref: bursary.appealOf?.refNo ?? '' })) ??
    other(bursary.appeal, t('See appeal {ref}', { ref: bursary.appeal?.refNo ?? '' }));

  return (
    <div className="space-y-4">
      <Card>
        <p className="flex flex-wrap items-center gap-2 text-soft">
          {bursary.isAppeal ? t('Appeal {ref}', { ref: bursary.refNo }) : t('Bursary application {ref}', { ref: bursary.refNo })}
          <BursaryBadge status={bursary.status} />
        </p>
        <h1 className="mt-1 text-2xl font-bold">
          <Link href={`/people/${bursary.student.id}`} className="hover:underline">
            {bursary.student.fullName}
          </Link>
        </h1>
        <p className="my-2 text-3xl font-bold tabular-nums">{showMoney(bursary.awardCents ?? bursary.requestedCents)}</p>
        <p className="mb-4 text-soft">
          {bursary.awardCents === null
            ? t('asked for')
            : t('awarded, of {amount} asked for', { amount: showMoney(bursary.requestedCents) })}
        </p>
        <Facts
          rows={[
            [t('Year'), bursary.year],
            [t('School'), bursary.school],
            [t('Class'), bursary.className],
            [t('Fee balance'), details && showMoney(details.feeBalanceCents)],
            [t('Entered by'), bursary.createdBy],
            [t('Submitted'), bursary.submittedAt && showTime(bursary.submittedAt)],
            [t('Appeal'), linked],
            [
              t('Confirmed'),
              bursary.confirmedAt && t('by {name} on {time}', { name: bursary.confirmedBy ?? '', time: showTime(bursary.confirmedAt) }),
            ],
          ]}
        />
      </Card>

      {bursary.decisionReason && (
        <Notice tone={bursary.status === 'REJECTED' ? 'bad' : 'warn'}>
          {bursary.status === 'REJECTED'
            ? t('Not approved. The committee said: {reason}', { reason: bursary.decisionReason })
            : t('Put off for now. The committee said: {reason}', { reason: bursary.decisionReason })}
        </Notice>
      )}
      {bursary.status === 'DRAFT' && <Notice>{t('This is a draft. The committee cannot see it until it is submitted.')}</Notice>}
      {bursary.cannotPay && <Notice>{bursary.cannotPay}.</Notice>}
      {bursary.cannotDecide && <Notice>{bursary.cannotDecide}.</Notice>}
      <ErrorNotice error={actionError} />

      <div className="no-print flex flex-wrap gap-2 empty:hidden">
        {can.submit && (
          <button type="button" className="btn btn-main" disabled={busy} onClick={() => send('submit')}>
            {t('Submit application')}
          </button>
        )}
        {can.startReview && (
          <button type="button" className="btn btn-main" disabled={busy} onClick={() => send('review')}>
            {bursary.status === 'DEFERRED' ? t('Take it up again') : t('Start the review')}
          </button>
        )}
        {can.pay && (
          <button type="button" className="btn btn-main" onClick={() => setOpen('pay')}>
            {t('Record a payment')}
          </button>
        )}
        {can.confirm && (
          <button type="button" className="btn btn-main" disabled={busy} onClick={() => send('confirm')}>
            {t('Confirm the money arrived')}
          </button>
        )}
        {can.edit && (
          <Link href={`/bursaries/${id}/edit`} className="btn btn-plain">
            {t('Change')}
          </Link>
        )}
        {can.appeal && (
          <button type="button" className="btn btn-plain" onClick={() => setOpen('appeal')}>
            {t('Appeal this decision')}
          </button>
        )}
        {can.release && (
          <button type="button" className="btn btn-plain" onClick={() => setOpen('release')}>
            {t('Do not pay the rest')}
          </button>
        )}
        {can.discard && (
          <button
            type="button"
            className="btn btn-bad"
            disabled={busy}
            onClick={() => run(async () => {
              await api(`/bursaries/${id}`, 'DELETE');
              router.replace('/bursaries');
            })}
          >
            {t('Discard this draft')}
          </button>
        )}
      </div>

      {details && (
        <Card title={t('What the family says')}>
          <h2 className="font-semibold">{bursary.isAppeal ? t('Why they are appealing') : t('Why help is needed')}</h2>
          <p className="mb-3 max-w-prose whitespace-pre-line">{details.reason}</p>
          <h2 className="font-semibold">{t('The situation at home')}</h2>
          <p className="mb-3 max-w-prose whitespace-pre-line">{details.household}</p>
          <Facts
            rows={[
              [t('Other help'), details.otherSupport ?? t('None mentioned')],
              [t('Fee structure'), paper('fee-structure', details.hasFeeStructure)],
              [t('Report card'), paper('report-card', details.hasReportCard)],
            ]}
          />
        </Card>
      )}
      <PaymentsCard bursary={bursary} onChanged={reload} />
      {bursary.review && <ReviewPanel bursary={bursary} review={bursary.review} onChanged={reload} />}

      {open === 'pay' && <PayBursaryDialog bursary={bursary} onClose={close} onSaved={reload} />}
      {open === 'appeal' && <AppealDialog bursary={bursary} onClose={close} />}
      {open === 'release' && (
        <ReasonDialog
          title={t('Do not pay the rest?')}
          submit={t('Return it to the fund')}
          send={(reason) => api(`/bursaries/${id}/release`, 'POST', { reason })}
          onClose={close}
          onSaved={reload}
        >
          <p>
            {t('{amount} goes back to the Education Fund for others. The family is told, and can read your reason.', {
              amount: showMoney(bursary.awardCents! - bursary.paidCents),
            })}
          </p>
        </ReasonDialog>
      )}
    </div>
  );
}

function AppealDialog({ bursary, onClose }: { bursary: BursaryView; onClose: () => void }) {
  const router = useRouter();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const requestedCents = parseMoney(amount);
    if (requestedCents === null) return setError(badAmount);
    return run(async () => {
      const { id } = await api<{ id: string }>(`/bursaries/${bursary.id}/appeal`, 'POST', { requestedCents, reason });
      onClose();
      router.push(`/bursaries/${id}`);
    });
  };
  return (
    <Dialog title={t('Appeal this decision')} onClose={onClose}>
      <ActionForm busy={busy} error={error} submit={t('Continue')} onCancel={onClose} onSubmit={save}>
        <p>{t('You can appeal once. Next you can check it and add papers, and then submit it.')}</p>
        <AmountField
          label={bursary.awardCents ? t('How much more are you asking for, in KES?') : t('How much are you asking for, in KES?')}
          value={amount}
          onChange={setAmount}
        />
        <TextAreaField label={t('Why are you appealing?')} hint={t('Say what the committee may have missed, or what has changed.')} maxLength={2000} value={reason} onChange={setReason} />
      </ActionForm>
    </Dialog>
  );
}
