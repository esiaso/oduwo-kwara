'use client';

import { EXPENSE_STATUSES, type ExpenseListItem, type FundBalance, type Page } from '@family/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { useMe } from '@/components/me';
import { MoneyRow, RequestBadge } from '@/components/money';
import { Card, ErrorNotice, Loading, PageTitle, Pager, SelectField, TextField } from '@/components/ui';
import { query } from '@/lib/api';
import { requestStatusLabels, showDate } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Expenses() {
  const { has } = useMe();
  const { values, page, change, search, setSearch } = useFilters('/money/expenses', ['status', 'fundId', 'search']);
  const { data, error } = useApi<Page<ExpenseListItem>>(`/expenses${query({ ...values, page })}`);
  const { data: funds } = useApi<FundBalance[]>('/funds');
  return (
    <>
      <PageTitle title={t('Expenses')}>
        {has('TREASURER') && (
          <Link href="/money/expenses/new" className="btn btn-main">
            {t('Enter an expense')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label={t('Show')}
            value={values.status}
            onChange={(status) => change({ status })}
            options={[
              { value: '', label: t('All expenses') },
              ...EXPENSE_STATUSES.map((status) => ({ value: status, label: requestStatusLabels[status] })),
            ]}
          />
          <SelectField
            label={t('Fund')}
            value={values.fundId}
            onChange={(fundId) => change({ fundId })}
            options={[{ value: '', label: t('All funds') }, ...(funds ?? []).map((fund) => ({ value: fund.id, label: fund.name }))]}
          />
        </div>
        <TextField label={t('Search by payee, description or number')} type="search" optional value={search} onChange={setSearch} />
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <Card>
            <ul className="divide-y divide-line">
              {data.items.map((expense) => (
                <li key={expense.id}>
                  <MoneyRow
                    href={`/money/expenses/${expense.id}`}
                    title={expense.payeeName}
                    detail={[expense.category, expense.fund.name, showDate(expense.expenseOn), expense.refNo].join(' · ')}
                    cents={expense.amountCents}
                    badge={<RequestBadge status={expense.status} isReversed={expense.isReversed} />}
                  />
                </li>
              ))}
              {data.items.length === 0 && <li className="py-2 text-soft">{t('No expenses found.')}</li>}
            </ul>
            <Pager of={data} onChange={(next) => change({ page: next })} />
          </Card>
        )}
      </div>
    </>
  );
}

export default function ExpensesPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Expenses />
    </Suspense>
  );
}
