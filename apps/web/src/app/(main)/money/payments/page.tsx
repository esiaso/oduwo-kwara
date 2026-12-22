'use client';

import type { Page, PaymentListItem } from '@family/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { useMe } from '@/components/me';
import { MoneyRow } from '@/components/money';
import { Badge, Card, ErrorNotice, Loading, PageTitle, Pager, TextField } from '@/components/ui';
import { query } from '@/lib/api';
import { paymentMethodLabels, showDate } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function names(members: string[]): string {
  return members.length > 3 ? t('{names} and {n} more', { names: members.slice(0, 2).join(', '), n: members.length - 2 }) : members.join(', ');
}

function Payments() {
  const { has } = useMe();
  const { values, page, change, search, setSearch } = useFilters('/money/payments', ['search']);
  const { data, error } = useApi<Page<PaymentListItem>>(`/payments${query({ ...values, page })}`);
  return (
    <>
      <PageTitle title={t('Payments and receipts')}>
        {has('TREASURER') && (
          <Link href="/money/payments/new" className="btn btn-main">
            {t('Record a payment')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        <TextField label={t('Search by name, receipt or M-Pesa code')} type="search" optional value={search} onChange={setSearch} />
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <Card>
            <ul className="divide-y divide-line">
              {data.items.map((payment) => (
                <li key={payment.id}>
                  <MoneyRow
                    href={`/money/payments/${payment.id}`}
                    title={names(payment.members)}
                    detail={[
                      payment.receiptNo,
                      showDate(payment.paidOn),
                      `${paymentMethodLabels[payment.method]}${payment.reference ? ` ${payment.reference}` : ''}`,
                      !payment.members.includes(payment.payer) && t('paid by {name}', { name: payment.payer }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    cents={payment.amountCents}
                    badge={payment.isReversed && <Badge tone="bad">{t('Reversed')}</Badge>}
                  />
                </li>
              ))}
              {data.items.length === 0 && <li className="py-2 text-soft">{t('No payments found.')}</li>}
            </ul>
            <Pager of={data} onChange={(next) => change({ page: next })} />
          </Card>
        )}
      </div>
    </>
  );
}

export default function PaymentsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Payments />
    </Suspense>
  );
}
