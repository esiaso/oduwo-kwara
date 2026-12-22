'use client';

import type { Decision, RequestView } from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { showTime } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';
import { ApprovalList, fundNames, RequestBadge } from './money';
import { ActionForm, Card, Dialog, Notice, TextField } from './ui';

/** Something the committee decides on, with its approvals so far. */
export function RequestCard({ request, onDecided, brief }: { request: RequestView; onDecided: () => void; brief?: boolean }) {
  const [deciding, setDeciding] = useState<Decision | null>(null);
  const isWaiting = request.status === 'SUBMITTED';
  return (
    <Card>
      {!brief && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <h2 className="text-lg font-bold">
              {request.href ? (
                <Link href={request.href} className="hover:underline">
                  {request.title}
                </Link>
              ) : (
                request.title
              )}
            </h2>
            <p className="text-lg font-bold tabular-nums">{showMoney(request.amountCents)}</p>
          </div>
          <p className="mt-1 max-w-prose whitespace-pre-line">{request.detail}</p>
          <p className="mt-1 text-sm text-soft">
            {[request.refNo, fundNames(request.funds), t('asked by {name} on {time}', { name: request.requestedBy, time: showTime(request.requestedAt) })].join(' · ')}
          </p>
        </>
      )}
      <div className={`flex flex-wrap items-center gap-2 ${brief ? '' : 'mt-3'}`}>
        {!(brief && request.approvals.length > 0) && <RequestBadge status={request.status} />}
        {isWaiting && (
          <span className="text-soft">
            {t('{given} of {needed} approvals', { given: request.approvals.length, needed: request.approvalsNeeded })}
          </span>
        )}
      </div>
      {request.approvals.length > 0 && (
        <div className="mt-3">
          <ApprovalList approvals={request.approvals} />
        </div>
      )}
      {request.warning && (
        <div className="mt-3">
          <Notice>{request.warning}</Notice>
        </div>
      )}
      {request.cannotDecide && <p className="mt-3 text-soft">{request.cannotDecide}.</p>}
      {request.canDecide && (
        <div className="no-print mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-main" onClick={() => setDeciding('APPROVE')}>
            {t('Approve')}
          </button>
          <button type="button" className="btn btn-bad" onClick={() => setDeciding('REJECT')}>
            {t('Reject')}
          </button>
        </div>
      )}
      {deciding && <DecisionDialog request={request} decision={deciding} onClose={() => setDeciding(null)} onDecided={onDecided} />}
    </Card>
  );
}

function DecisionDialog({
  request,
  decision,
  onClose,
  onDecided,
}: {
  request: RequestView;
  decision: Decision;
  onClose: () => void;
  onDecided: () => void;
}) {
  const [comment, setComment] = useState('');
  const { busy, error, run } = useAction();
  const approving = decision === 'APPROVE';
  return (
    <Dialog title={approving ? t('Approve this?') : t('Reject this?')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        danger={!approving}
        submit={approving ? t('Approve {amount}', { amount: showMoney(request.amountCents) }) : t('Reject')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/requests/${request.kind}/${request.id}/decision`, 'POST', { decision, comment: comment || null });
            onDecided();
            onClose();
          })
        }
      >
        <p>
          <strong>{request.title}</strong>
          <br />
          {request.detail}
        </p>
        <TextField
          label={approving ? t('Comment') : t('Why are you rejecting it?')}
          hint={approving ? undefined : t('The treasurer sees this, and can correct the request.')}
          optional={approving}
          maxLength={500}
          value={comment}
          onChange={setComment}
        />
      </ActionForm>
    </Dialog>
  );
}
