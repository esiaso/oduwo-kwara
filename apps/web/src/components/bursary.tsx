'use client';

import type { BursaryBrief, BursaryStatus, BursaryView, PersonBrief, SchoolRecordView } from '@family/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { bursaryStatusLabels } from '@/lib/labels';
import { badAmount, moneyText, parseMoney, showMoney } from '@/lib/money';
import { documentForm } from '@/lib/photo';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';
import { AmountField, MoneyRow } from './money';
import { SchoolField } from './school';
import { ActionForm, Badge, Card, CheckField, DocumentField, TextAreaField, TextField } from './ui';

const tones: Record<BursaryStatus, 'plain' | 'good' | 'warn' | 'bad'> = {
  DRAFT: 'plain',
  SUBMITTED: 'warn',
  UNDER_REVIEW: 'warn',
  DEFERRED: 'warn',
  APPROVED: 'good',
  REJECTED: 'bad',
  DISBURSED: 'good',
  CONFIRMED: 'good',
  CANCELLED: 'plain',
};

export function BursaryBadge({ status }: { status: BursaryStatus }) {
  return <Badge tone={tones[status]}>{bursaryStatusLabels[status]}</Badge>;
}

/** Shows the award once there is one, and before that what was asked for. */
export function BursaryRow({ bursary }: { bursary: BursaryBrief }) {
  const { awardCents, requestedCents, paidCents } = bursary;
  const detail = [
    bursary.isAppeal ? t('{ref}, appeal', { ref: bursary.refNo }) : bursary.refNo,
    bursary.year,
    bursary.school,
    awardCents !== null && awardCents < requestedCents && t('asked for {amount}', { amount: showMoney(requestedCents) }),
    awardCents !== null && paidCents > 0 && paidCents < awardCents && t('{amount} paid', { amount: showMoney(paidCents) }),
  ];
  return (
    <li>
      <MoneyRow
        href={`/bursaries/${bursary.id}`}
        title={bursary.student.fullName}
        detail={detail.filter(Boolean).join(' · ')}
        cents={awardCents ?? requestedCents}
        badge={<BursaryBadge status={bursary.status} />}
      />
    </li>
  );
}

/** For a new application, or one being changed. The student and year never change. */
export function BursaryForm({
  student,
  year,
  record,
  limitCents,
  bursary,
}: {
  student: PersonBrief;
  year: number;
  record?: SchoolRecordView | null;
  limitCents?: number | null;
  bursary?: BursaryView;
}) {
  const router = useRouter();
  const details = bursary?.details;
  const known = record?.state === 'IN_SCHOOL' ? record : null;
  const [schoolId, setSchool] = useState(bursary?.schoolId ?? known?.school?.id ?? '');
  // The class and balance of an earlier year would be wrong by now.
  const current = known?.year === year ? known : null;
  const [className, setClass] = useState(bursary?.className ?? current?.className ?? '');
  const [balance, setBalance] = useState(moneyOf(details?.feeBalanceCents ?? current?.feeBalanceCents));
  const [requested, setRequested] = useState(moneyOf(bursary?.requestedCents));
  const [reason, setReason] = useState(details?.reason ?? '');
  const [household, setHousehold] = useState(details?.household ?? '');
  const [otherSupport, setOther] = useState(details?.otherSupport ?? '');
  const [feeStructure, setFeeStructure] = useState<File | null>(null);
  const [reportCard, setReportCard] = useState<File | null>(null);
  const [submitNow, setSubmitNow] = useState(true);
  // Kept if a later step fails, so that trying again does not make a second application.
  const [savedId, setSavedId] = useState(bursary?.id);
  const { busy, error, setError, run } = useAction();

  const save = () => {
    const [feeBalanceCents, requestedCents] = [parseMoney(balance), parseMoney(requested)];
    if (feeBalanceCents === null || requestedCents === null) return setError(badAmount);
    if (!schoolId) return setError(t('Choose the school'));
    const fields = { schoolId, className, feeBalanceCents, requestedCents, reason, household, otherSupport: otherSupport || null };
    return run(async () => {
      let id = savedId;
      if (id) await api(`/bursaries/${id}`, 'PUT', fields);
      else ({ id } = await api<{ id: string }>('/bursaries', 'POST', { ...fields, personId: student.id, year }));
      setSavedId(id);
      if (feeStructure) await api(`/bursaries/${id}/papers/fee-structure`, 'PUT', await documentForm('file', feeStructure));
      if (reportCard) await api(`/bursaries/${id}/papers/report-card`, 'PUT', await documentForm('file', reportCard));
      if (submitNow) await api(`/bursaries/${id}/submit`, 'POST');
      router.replace(`/bursaries/${id}`);
    });
  };

  return (
    <ActionForm onSubmit={save} busy={busy} error={error} submit={submitNow ? t('Submit application') : t('Save draft')} onCancel={() => router.back()}>
      <Card title={t('School and fees')}>
        <div className="space-y-4">
          <SchoolField value={schoolId} onChange={setSchool} />
          <TextField label={t('Class or year of study')} hint={t('Such as Grade 5, Form 3 or Year 2')} maxLength={60} value={className} onChange={setClass} />
          <AmountField label={t('Fees still to be paid, in KES')} value={balance} onChange={setBalance} />
          <AmountField
            label={t('How much are you asking for, in KES?')}
            hint={limitCents ? t('A student can receive up to {amount} a year.', { amount: showMoney(limitCents) }) : undefined}
            value={requested}
            onChange={setRequested}
          />
        </div>
      </Card>
      <Card title={t('Your situation')}>
        <div className="space-y-4">
          <p className="text-soft">{t('Only the clerks, the committee, the administrator and the auditor can read this.')}</p>
          <TextAreaField label={bursary?.isAppeal ? t('Why are you appealing?') : t('Why is help needed?')} maxLength={2000} value={reason} onChange={setReason} />
          <TextAreaField
            label={t('What is the situation at home?')}
            hint={t('Who earns, how many people depend on it, and anything that has changed')}
            maxLength={2000}
            value={household}
            onChange={setHousehold}
          />
          <TextField
            label={t('Other help you are getting')}
            optional
            hint={t('Such as a county or CDF bursary, and how much')}
            maxLength={500}
            value={otherSupport}
            onChange={setOther}
          />
        </div>
      </Card>
      <Card title={t('Papers')}>
        <div className="space-y-4">
          <DocumentField label={details?.hasFeeStructure ? t('Replace the fee structure') : t('Fee structure')} optional onChange={setFeeStructure} />
          <DocumentField label={details?.hasReportCard ? t('Replace the report card') : t('Report card')} optional onChange={setReportCard} />
          <CheckField
            label={t('Submit it now')}
            help={t('Leave this off to keep it as a draft and finish later.')}
            checked={submitNow}
            onChange={setSubmitNow}
          />
        </div>
      </Card>
    </ActionForm>
  );
}

function moneyOf(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? '' : moneyText(cents);
}
