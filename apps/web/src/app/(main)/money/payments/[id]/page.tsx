'use client';

import type { PaymentView } from '@family/shared';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useMe } from '@/components/me';
import { ReversalNotice, ReverseDialog } from '@/components/money';
import { Card, ErrorNotice, Facts, Loading, Notice } from '@/components/ui';
import { paymentMethodLabels, showDate, showTime } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

function Receipt() {
  const { id } = useParams<{ id: string }>();
  const { me, has } = useMe();
  const isNew = useSearchParams().has('new');
  const { data: payment, error, reload } = useApi<PaymentView>(`/payments/${id}`);
  const [reversing, setReversing] = useState(false);
  if (error) return <ErrorNotice error={error} />;
  if (!payment) return <Loading />;

  return (
    <div className="space-y-4">
      {isNew && (
        <div className="no-print">
          <Notice tone="good">{t('Saved.')}</Notice>
        </div>
      )}
      <ReversalNotice reversal={payment.reversal} />
      <Card>
        <p className="font-semibold text-brand-dark">{me.familyName}</p>
        <h1 className="text-2xl font-bold">{t('Receipt {no}', { no: payment.receiptNo })}</h1>
        <p className="my-4 text-3xl font-bold tabular-nums">{showMoney(payment.amountCents)}</p>
        <Facts
          rows={[
            [t('Received from'), payment.payer],
            [t('Date'), showDate(payment.paidOn)],
            [t('Paid by'), `${paymentMethodLabels[payment.method]}${payment.reference ? `, ${payment.reference}` : ''}`],
            [t('Note'), payment.note],
          ]}
        />
        <table className="mt-5 w-full">
          <caption className="mb-1 text-left font-semibold">{t('Credited to')}</caption>
          <tbody className="divide-y divide-line border-y border-line">
            {payment.lines.map((line, index) => (
              <tr key={index}>
                <td className="py-2 pr-3">
                  <span className="font-medium">{line.person.fullName}</span> <span className="text-soft">{line.person.memberNo}</span>
                  <span className="block text-sm text-soft">{line.fund.name}</span>
                </td>
                <td className="py-2 text-right align-top font-semibold whitespace-nowrap tabular-nums">{showMoney(line.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {payment.isPartial && (
          <p className="mt-3 text-soft">{t('This was part of a larger payment. Only your share is shown.')}</p>
        )}
        <p className="mt-4 text-sm text-soft">
          {t('Recorded by {name}, {time}', { name: payment.recordedBy, time: showTime(payment.recordedAt) })}
        </p>
      </Card>
      <div className="no-print flex flex-wrap gap-2">
        {isNew && has('TREASURER') && (
          <Link href="/money/payments/new" className="btn btn-main">
            {t('Record another payment')}
          </Link>
        )}
        <button type="button" className="btn btn-plain" onClick={() => window.print()}>
          {t('Print or save as PDF')}
        </button>
        {payment.canReverse && (
          <button type="button" className="btn btn-bad" onClick={() => setReversing(true)}>
            {t('This is wrong')}
          </button>
        )}
      </div>
      {reversing && <ReverseDialog source={{ paymentId: id }} onClose={() => setReversing(false)} onSaved={reload} />}
    </div>
  );
}

export default function ReceiptPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Receipt />
    </Suspense>
  );
}
