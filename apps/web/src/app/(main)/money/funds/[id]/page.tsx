'use client';

import type { LedgerPage } from '@family/shared';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { MoneyRow } from '@/components/money';
import { Card, ErrorNotice, Facts, Loading, PageTitle, Pager } from '@/components/ui';
import { showDate } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function FundPage() {
  const { id } = useParams<{ id: string }>();
  const [page, setPage] = useState('1');
  const { data, error } = useApi<LedgerPage>(`/funds/${id}/ledger?page=${page}`);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const { fund } = data;
  return (
    <>
      <PageTitle title={fund.name} note={t('Every movement of money, newest first. Entries are never changed or removed.')} />
      <div className="space-y-4">
        <Card>
          <Facts
            rows={[
              [t('Balance'), <strong key="balance">{showMoney(fund.balanceCents)}</strong>],
              [t('Approved, not yet paid'), fund.committedCents > 0 && showMoney(fund.committedCents)],
              [t('Available to spend'), showMoney(fund.availableCents)],
            ]}
          />
        </Card>
        <Card>
          <ul className="divide-y divide-line">
            {data.items.map((row) => (
              <li key={row.id}>
                <MoneyRow href={row.href} title={row.description} detail={showDate(row.on)} cents={row.amountCents} signed />
              </li>
            ))}
            {data.items.length === 0 && <li className="text-soft">{t('No money has moved yet.')}</li>}
          </ul>
          <Pager of={data} onChange={setPage} />
        </Card>
      </div>
    </>
  );
}
