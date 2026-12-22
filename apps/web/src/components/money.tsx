'use client';

import type {
  ApprovalView,
  BursaryDecisionView,
  ExpenseStatus,
  FundBalance,
  FundView,
  PaymentMethod,
  RequestStatus,
  ReversalBrief,
} from '@family/shared';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { api } from '@/lib/api';
import { decisionLabels, paymentMethodLabels, requestStatusLabels, showTime } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { ReasonDialog } from './profile-dialogs';
import { Badge, Choices, Notice, SelectField, TextField } from './ui';

export function AmountField({
  label = t('Amount in KES'),
  value,
  onChange,
  hint,
  optional,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  optional?: boolean;
}) {
  return <TextField label={label} hint={hint} optional={optional} inputMode="decimal" autoComplete="off" value={value} onChange={onChange} />;
}

export function FundField({
  label = t('Fund'),
  funds,
  value,
  onChange,
}: {
  label?: string;
  funds: FundBalance[];
  value: string;
  onChange: (id: string) => void;
}) {
  const chosen = funds.find((fund) => fund.id === value);
  return (
    <SelectField
      label={label}
      hint={chosen && t('{amount} available', { amount: showMoney(chosen.availableCents) })}
      value={value}
      onChange={onChange}
      options={[{ value: '', label: t('Choose…') }, ...funds.map((fund) => ({ value: fund.id, label: fund.name }))]}
    />
  );
}

/** How money was paid, with the reference that goes with it. */
export function MethodFields({
  method,
  reference,
  onMethod,
  onReference,
}: {
  method: PaymentMethod | '';
  reference: string;
  onMethod: (method: PaymentMethod) => void;
  onReference: (reference: string) => void;
}) {
  return (
    <>
      <Choices
        label={t('How was it paid?')}
        value={method}
        onChange={onMethod}
        options={(['MPESA', 'BANK', 'CASH'] as const).map((value) => ({ value, label: paymentMethodLabels[value] }))}
      />
      {method === 'MPESA' && (
        <TextField
          label={t('M-Pesa code')}
          hint={t('The code at the start of the M-Pesa message, such as SLK4H7R2TQ')}
          autoCapitalize="characters"
          autoComplete="off"
          value={reference}
          onChange={onReference}
        />
      )}
      {method === 'BANK' && <TextField label={t('Bank reference')} autoComplete="off" value={reference} onChange={onReference} />}
      {method === 'CASH' && (
        <TextField label={t('Paper receipt number')} optional autoComplete="off" value={reference} onChange={onReference} />
      )}
    </>
  );
}

const statusTones = { DRAFT: 'plain', SUBMITTED: 'warn', APPROVED: 'good', REJECTED: 'bad', PAID: 'good' } as const;

export function RequestBadge({ status, isReversed }: { status: ExpenseStatus | RequestStatus; isReversed?: boolean }) {
  return isReversed ? <Badge tone="bad">{t('Reversed')}</Badge> : <Badge tone={statusTones[status]}>{requestStatusLabels[status]}</Badge>;
}

/** One line in a list of money: what it was on the left, how much on the right. */
export function MoneyRow({
  href,
  title,
  detail,
  cents,
  badge,
  signed,
}: {
  href?: string | null;
  title: ReactNode;
  detail?: ReactNode;
  cents: number;
  badge?: ReactNode;
  /** Shows a plus for money in */
  signed?: boolean;
}) {
  const content = (
    <>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {detail && <span className="block text-sm text-soft">{detail}</span>}
        {badge && <span className="mt-1 flex flex-wrap gap-1">{badge}</span>}
      </span>
      <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">
        {signed && cents > 0 && '+'}
        {showMoney(cents)}
      </span>
    </>
  );
  const className = 'flex min-h-12 items-start justify-between gap-3 py-2.5';
  return href ? (
    <Link href={href} className={`${className} hover:text-brand`}>
      {content}
    </Link>
  ) : (
    <div className={className}>{content}</div>
  );
}

export function fundNames(funds: FundView[]): string {
  return funds.map((fund) => fund.name).join(', ');
}

const decisionTones = { APPROVE: 'good', REJECT: 'bad', DEFER: 'warn' } as const;

export function ApprovalList({ approvals }: { approvals: (ApprovalView | BursaryDecisionView)[] }) {
  return (
    <ul className="space-y-2">
      {approvals.map((approval) => (
        <li key={approval.at}>
          <Badge tone={decisionTones[approval.decision]}>{decisionLabels[approval.decision]}</Badge>{' '}
          {'amountCents' in approval && typeof approval.amountCents === 'number' && <strong>{showMoney(approval.amountCents)} </strong>}
          {approval.name} <span className="text-sm text-soft">{showTime(approval.at)}</span>
          {approval.comment && <span className="block text-soft">“{approval.comment}”</span>}
        </li>
      ))}
    </ul>
  );
}

export function ReversalNotice({ reversal }: { reversal: ReversalBrief | null }) {
  if (!reversal) return null;
  const values = { ref: reversal.refNo, reason: reversal.reason };
  return reversal.status === 'APPROVED' ? (
    <Notice tone="bad">{t('Reversed under {ref}. Reason: {reason}', values)}</Notice>
  ) : (
    <Notice>{t('A correction ({ref}) is waiting for approval. Reason: {reason}', values)}</Notice>
  );
}

/** Posted money is never edited. This asks the committee to add an opposite entry. */
export function ReverseDialog({
  source,
  onClose,
  onSaved,
}: {
  source: { paymentId: string } | { incomeId: string } | { expenseId: string } | { disbursementId: string };
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <ReasonDialog
      title={t('Reverse this entry?')}
      submit={t('Ask for approval')}
      send={(reason) => api('/requests/reversals', 'POST', { ...source, reason })}
      onClose={onClose}
      onSaved={onSaved}
    >
      <p>{t('Nothing is erased. Once a committee member approves, an opposite entry cancels this one. You can then enter it again correctly.')}</p>
    </ReasonDialog>
  );
}
