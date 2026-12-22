'use client';

import { BURSARY_STATUSES, type BursaryPage } from '@family/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { BursaryRow } from '@/components/bursary';
import { useMe } from '@/components/me';
import { Card, ErrorNotice, Loading, PageTitle, Pager, SelectField, TextField } from '@/components/ui';
import { query } from '@/lib/api';
import { bursaryStatusLabels, thisYear } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Bursaries() {
  const { me, has, isClerk } = useMe();
  const { values, page, change, search, setSearch } = useFilters('/bursaries', ['status', 'year', 'search']);
  const { data, error } = useApi<BursaryPage>(`/bursaries${query({ ...values, page })}`);
  const handlesMany = has('ADMIN', 'CLERK', 'TREASURER', 'COMMITTEE', 'AUDITOR');
  return (
    <>
      <PageTitle title={t('Bursaries')} note={t('Help with school fees from the Education Fund, for active members.')}>
        {(isClerk || me.personId) && (
          <Link href="/bursaries/new" className="btn btn-main">
            {t('Apply for a bursary')}
          </Link>
        )}
        {has('ADMIN', 'COMMITTEE', 'AUDITOR') && (
          <Link href="/bursaries/scoring" className="btn btn-plain">
            {t('Scoring guide')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        {data?.fund && (
          <Card title={t('Education Fund')}>
            <p className="text-2xl font-bold tabular-nums">{t('{amount} available', { amount: showMoney(data.fund.availableCents) })}</p>
            {data.fund.committedCents > 0 && (
              <p className="text-soft">
                {t('{balance} in the fund, of which {committed} is approved but not yet paid', {
                  balance: showMoney(data.fund.balanceCents),
                  committed: showMoney(data.fund.committedCents),
                })}
              </p>
            )}
          </Card>
        )}
        {handlesMany && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label={t('Show')}
                value={values.status}
                onChange={(status) => change({ status })}
                options={[
                  { value: '', label: t('All applications') },
                  ...BURSARY_STATUSES.map((status) => ({ value: status, label: bursaryStatusLabels[status] })),
                ]}
              />
              <SelectField
                label={t('Year')}
                value={values.year}
                onChange={(year) => change({ year })}
                options={[
                  { value: '', label: t('All years') },
                  ...[1, 0, -1, -2, -3, -4].map((step) => ({ value: String(thisYear() + step), label: String(thisYear() + step) })),
                ]}
              />
            </div>
            <TextField label={t('Search by student, school or number')} type="search" optional value={search} onChange={setSearch} />
          </>
        )}
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <Card>
            <ul className="divide-y divide-line">
              {data.items.map((bursary) => (
                <BursaryRow key={bursary.id} bursary={bursary} />
              ))}
              {data.items.length === 0 && <li className="py-2 text-soft">{t('No applications found.')}</li>}
            </ul>
            <Pager of={data} onChange={(next) => change({ page: next })} />
          </Card>
        )}
      </div>
    </>
  );
}

export default function BursariesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Bursaries />
    </Suspense>
  );
}
