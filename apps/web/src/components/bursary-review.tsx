'use client';

import type { BursaryReview, BursaryView, Decision } from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { badAmount, moneyText, parseMoney, showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';
import { BursaryRow } from './bursary';
import { AmountField, ApprovalList } from './money';
import { ActionForm, Card, Dialog, ErrorNotice, Facts, Field, Notice, TextAreaField } from './ui';

const orphanLabels: Record<BursaryReview['orphan'], string> = {
  NONE: t('No parent is recorded as deceased'),
  ONE_PARENT: t('One parent has died'),
  BOTH_PARENTS: t('Both parents have died'),
};

/** What the committee needs to decide, seen only by those who judge or oversee. */
export function ReviewPanel({ bursary, review, onChanged }: { bursary: BursaryView; review: BursaryReview; onChanged: () => void }) {
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const { can } = bursary;
  const isOpen = bursary.status === 'UNDER_REVIEW';
  return (
    <>
      {review.warning && <Notice>{review.warning}.</Notice>}
      <Card
        title={t('To help you decide')}
        action={
          <Link href={`/school/${bursary.student.id}`} className="link py-2">
            {t('School history')}
          </Link>
        }
      >
        <Facts
          rows={[
            [t('Parents'), orphanLabels[review.orphan]],
            [
              t('Overdue contributions'),
              review.arrears.length === 0 ? t('None') : review.arrears.map((entry) => `${entry.person.fullName}, ${showMoney(entry.overdueCents)}`).join('; '),
            ],
            [t('Yearly limit'), review.limitLeftCents === null ? t('No limit') : t('{amount} left for this student', { amount: showMoney(review.limitLeftCents) })],
            [t('Education Fund'), t('{amount} available', { amount: showMoney(review.availableCents) })],
          ]}
        />
        {review.arrears.length > 0 && <p className="mt-2 text-sm text-soft">{t('Overdue contributions are for information. They do not stop an award.')}</p>}
        <h3 className="mt-4 font-bold">{t('Earlier awards')}</h3>
        {review.earlierAwards.length === 0 ? (
          <p className="text-soft">{t('None')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {review.earlierAwards.map((award) => (
              <BursaryRow key={award.id} bursary={award} />
            ))}
          </ul>
        )}
      </Card>

      <Scores key={`${can.score} ${review.scores.map((score) => score.points).join()}`} bursary={bursary} review={review} onSaved={onChanged} />

      <Card title={t('Decision')}>
        {review.proposedCents !== null && isOpen && (
          <p className="mb-3">
            {t('{amount} has been put forward.', { amount: showMoney(review.proposedCents) })}{' '}
            {t('{given} of {needed} approvals', { given: review.approvals.length, needed: review.approvalsNeeded })}
          </p>
        )}
        {review.approvals.length > 0 ? <ApprovalList approvals={review.approvals} /> : <p className="text-soft">{t('No one has decided yet.')}</p>}
        {review.earlier.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-2 font-bold">{t('Earlier decisions, which no longer count')}</h3>
            <ApprovalList approvals={review.earlier} />
          </div>
        )}
        {can.decide && (
          <div className="no-print mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn btn-main" onClick={() => setDeciding('APPROVE')}>
              {t('Approve')}
            </button>
            <button type="button" className="btn btn-plain" onClick={() => setDeciding('DEFER')}>
              {t('Put off for now')}
            </button>
            <button type="button" className="btn btn-bad" onClick={() => setDeciding('REJECT')}>
              {t('Do not approve')}
            </button>
          </div>
        )}
      </Card>
      {deciding && (
        <DecisionDialog bursary={bursary} review={review} decision={deciding} onClose={() => setDeciding(null)} onDecided={onChanged} />
      )}
    </>
  );
}

function Scores({ bursary, review, onSaved }: { bursary: BursaryView; review: BursaryReview; onSaved: () => void }) {
  const canScore = bursary.can.score;
  const [points, setPoints] = useState<Record<string, string>>(() =>
    // Suggestions are filled in, but count only once someone has looked at them and saved.
    Object.fromEntries(
      review.scores.map(({ criterion, points: given, suggested }) => [criterion.id, String(given ?? (canScore ? suggested : null) ?? '')]),
    ),
  );
  const { busy, error, run } = useAction();
  const total = Object.values(points).reduce((sum, value) => sum + (Number(value) || 0), 0);
  const isSaved = review.scores.every(({ criterion, points: given }) => String(given ?? '') === points[criterion.id]);
  const save = () =>
    run(async () => {
      const scores = Object.entries(points).map(([criterionId, value]) => ({ criterionId, points: value === '' ? null : Number(value) }));
      await api(`/bursaries/${bursary.id}/scores`, 'PUT', { scores });
      onSaved();
    });
  return (
    <Card title={t('Score: {points} of {most}', { points: canScore ? total : review.totalPoints, most: review.maxPoints })}>
      <p className="mb-3 text-soft">{t('A guide only. The committee decides.')}</p>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {review.scores.map(({ criterion, suggestedBecause, suggested, scoredBy }) => {
          const hint = [
            criterion.guidance,
            suggestedBecause && t('{reason}, which suggests {points}.', { reason: suggestedBecause, points: suggested ?? 0 }),
            scoredBy && t('Scored by {name}.', { name: scoredBy }),
          ]
            .filter(Boolean)
            .join(' ');
          return canScore ? (
            <Field key={criterion.id} label={t('{name}, up to {points}', { name: criterion.name, points: criterion.maxPoints })} hint={hint}>
              {(props) => (
                <input
                  className="input max-w-28"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={criterion.maxPoints}
                  value={points[criterion.id]}
                  onChange={(e) => setPoints({ ...points, [criterion.id]: e.target.value })}
                  {...props}
                />
              )}
            </Field>
          ) : (
            <div key={criterion.id} className="flex items-start justify-between gap-4">
              <span className="min-w-0">
                <span className="block font-semibold">{criterion.name}</span>
                <span className="block text-sm text-soft">{hint}</span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">
                {points[criterion.id] || t('Not scored')} / {criterion.maxPoints}
              </span>
            </div>
          );
        })}
        <ErrorNotice error={error} />
        {canScore && (
          <button className="btn btn-plain" disabled={busy || isSaved}>
            {isSaved ? t('Scores saved') : t('Save scores')}
          </button>
        )}
      </form>
    </Card>
  );
}

const words: Record<Decision, { title: string; submit: string; reason: string; hint?: string }> = {
  APPROVE: { title: t('Approve this bursary?'), submit: t('Approve'), reason: t('Why this amount?') },
  REJECT: {
    title: t('Turn this down?'),
    submit: t('Do not approve'),
    reason: t('Why is it not approved?'),
    hint: t('The family will read this, but not who wrote it. They can appeal once.'),
  },
  DEFER: {
    title: t('Put this off for now?'),
    submit: t('Put off'),
    reason: t('What are you waiting for?'),
    hint: t('The family will read this, but not who wrote it. The committee can take it up again.'),
  },
};

function DecisionDialog({
  bursary,
  review,
  decision,
  onClose,
  onDecided,
}: {
  bursary: BursaryView;
  review: BursaryReview;
  decision: Decision;
  onClose: () => void;
  onDecided: () => void;
}) {
  const proposed = review.proposedCents;
  const [amount, setAmount] = useState(moneyText(proposed ?? bursary.requestedCents));
  const [comment, setComment] = useState('');
  const { busy, error, setError, run } = useAction();
  const { title, submit, reason, hint } = words[decision];
  const isApproval = decision === 'APPROVE';
  const typed = parseMoney(amount);
  const startsAgain = isApproval && proposed !== null && typed !== null && typed !== proposed;

  const save = () => {
    if (isApproval && typed === null) return setError(badAmount);
    return run(async () => {
      await api(`/bursaries/${bursary.id}/decision`, 'POST', { decision, comment, amountCents: isApproval ? typed : null });
      onDecided();
      onClose();
    });
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <ActionForm busy={busy} error={error} danger={decision === 'REJECT'} submit={submit} onCancel={onClose} onSubmit={save}>
        <p>
          {t('{name}, {year}. Asked for {amount}.', {
            name: bursary.student.fullName,
            year: bursary.year,
            amount: showMoney(bursary.requestedCents),
          })}
        </p>
        {isApproval && (
          <AmountField
            label={t('Amount to award, in KES')}
            hint={
              proposed === null
                ? t('Everyone who approves must agree on the same amount.')
                : t('{amount} has been put forward.', { amount: showMoney(proposed) })
            }
            value={amount}
            onChange={setAmount}
          />
        )}
        {startsAgain && <Notice>{t('A different amount starts the approvals again, and the others have to agree to it.')}</Notice>}
        <TextAreaField label={reason} hint={hint} maxLength={500} value={comment} onChange={setComment} />
      </ActionForm>
    </Dialog>
  );
}
