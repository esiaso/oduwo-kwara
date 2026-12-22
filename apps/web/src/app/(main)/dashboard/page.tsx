'use client';

import type { CountRow, Dashboard } from '@family/shared';
import Link from 'next/link';
import { type ReactNode, Suspense } from 'react';
import { useMe } from '@/components/me';
import { Filters, ScopeFields } from '@/components/scope-fields';
import { Card, ErrorNotice, Loading, PageTitle, SelectField } from '@/components/ui';
import { query } from '@/lib/api';
import { recentYears } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Overview() {
  const { has } = useMe();
  const { values, change } = useFilters('/dashboard', ['year', 'branch', 'generation']);
  const { data, error, loading } = useApi<Dashboard>(`/dashboard${query(values)}`);
  return (
    <>
      <PageTitle title={t('Dashboard')}>
        <Link href="/reports" className="btn btn-plain">
          {t('Reports')}
        </Link>
      </PageTitle>
      <div className="space-y-4">
        <Filters isOn={Boolean(values.branch || values.generation)}>
          <SelectField
            label={t('Year')}
            value={values.year || String(data?.year ?? '')}
            onChange={(year) => change({ year })}
            options={recentYears(Number(values.year) || data?.year).map((year) => ({ value: String(year), label: String(year) }))}
          />
          <ScopeFields values={values} change={change} />
        </Filters>
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <div className={`space-y-4 ${loading ? 'opacity-60' : ''}`}>
            {data.people && <People people={data.people} year={data.year} canFollow={has('ADMIN', 'CLERK')} />}
            {data.money && <Money money={data.money} year={data.year} isFiltered={Boolean(values.branch || values.generation)} canApprove={has('COMMITTEE')} />}
          </div>
        )}
      </div>
    </>
  );
}

function People({ people, year, canFollow }: { people: NonNullable<Dashboard['people']>; year: number; canFollow: boolean }) {
  return (
    <>
      <Card title={t('Needs attention')}>
        <Numbers>
          <Figure label={t('Students needing support in {year}', { year })} value={people.studentsNeedingSupport} href={canFollow ? `/school?year=${year}&show=NEEDS_SUPPORT` : null} />
          <Figure label={t('Overdue check-ins')} value={people.overdueCheckIns} href="/welfare?tab=check-ins" />
          <Figure label={t('Welfare cases to follow up')} value={people.casesToFollowUp} href="/welfare" />
        </Numbers>
      </Card>
      <Card title={t('People')}>
        <Numbers>
          <Figure label={t('In the tree')} value={people.total} />
          <Figure label={t('Living')} value={people.living} />
          <Figure label={t('Deceased')} value={people.deceased} />
          <Figure label={t('Active members')} value={people.activeMembers} />
          <Figure label={t('Living non-members')} value={people.nonMembers} />
        </Numbers>
      </Card>
      <Card title={t('Active members')}>
        <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
          <Bars title={t('By generation')} rows={people.byGeneration} />
          <Bars title={t('By age')} rows={people.byAge} />
          <Bars title={t('By gender')} rows={people.byGender} />
        </div>
      </Card>
    </>
  );
}

function Money({ money, year, isFiltered, canApprove }: { money: NonNullable<Dashboard['money']>; year: number; isFiltered: boolean; canApprove: boolean }) {
  return (
    <>
      <Card title={t('Waiting for a decision')}>
        <Numbers>
          <Figure label={t('Expenses, transfers and corrections')} value={money.pendingApprovals} href={canApprove ? '/approvals' : '/money/expenses?status=SUBMITTED'} />
          <Figure label={t('Bursary applications')} value={money.pendingBursaries} href="/bursaries" />
        </Numbers>
      </Card>
      <Card title={t('Contributions collected for {year}', { year })}>
        <div className="space-y-5">
          {money.collection.map(({ fund, dueCents, paidCents }) => (
            <Collection key={fund.id} name={fund.name} dueCents={dueCents} paidCents={paidCents} />
          ))}
        </div>
      </Card>
      <Card title={t('Fund balances')}>
        {isFiltered && <p className="mb-2 text-soft">{t('Funds belong to the whole family, so the branch and generation do not change them.')}</p>}
        <ul className="divide-y divide-line">
          {money.funds.map((fund) => (
            <li key={fund.id}>
              <Link href={`/money/funds/${fund.id}`} className="flex justify-between gap-4 py-2.5 hover:text-brand">
                <span className="font-semibold">{fund.name}</span>
                <span className="shrink-0 text-right">
                  <span className="font-bold tabular-nums">{showMoney(fund.balanceCents)}</span>
                  {fund.committedCents > 0 && (
                    <span className="block text-sm text-soft">{t('{amount} is free to use', { amount: showMoney(fund.availableCents) })}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}

function Numbers({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">{children}</dl>;
}

function Figure({ label, value, href }: { label: string; value: number; href?: string | null }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="text-sm text-soft">
        {href && value > 0 ? (
          <Link href={href} className="link">
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd className="text-3xl font-bold tabular-nums">{value}</dd>
    </div>
  );
}

/** Horizontal bars with the number beside each one, so that nothing depends on reading a scale. */
function Bars({ title, rows }: { title: string; rows: CountRow[] }) {
  const most = Math.max(1, ...rows.map((row) => row.count));
  return (
    <div>
      <h3 className="mb-2 font-semibold">{title}</h3>
      {rows.length === 0 && <p className="text-soft">{t('Nothing to show.')}</p>}
      <dl className="space-y-2">
        {rows.map((row) => (
          <div key={row.label} className="grid grid-cols-[8.5rem_1fr] items-center gap-3">
            <dt className="text-sm text-soft">{row.label}</dt>
            <dd className="flex items-center gap-2">
              <span className="h-4 rounded-r bg-brand" style={{ width: `${(row.count / most) * 80}%` }} />
              <span className="font-semibold tabular-nums">{row.count}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Collection({ name, dueCents, paidCents }: { name: string; dueCents: number; paidCents: number }) {
  if (dueCents === 0) {
    return (
      <div>
        <h3 className="font-semibold">{name}</h3>
        <p className="text-soft">{t('Nothing was due.')}</p>
      </div>
    );
  }
  // Rounded down, so that 100% always means everything.
  const rate = Math.floor((paidCents / dueCents) * 100);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold">{name}</h3>
        <p className="text-2xl font-bold tabular-nums">{rate}%</p>
      </div>
      <div className="my-1.5 h-3 overflow-hidden rounded bg-[#d3e3da]">
        <div className="h-full rounded-r bg-brand" style={{ width: `${Math.min(100, (paidCents / dueCents) * 100)}%` }} />
      </div>
      <p className="text-sm text-soft">{t('{paid} paid of {due}', { paid: showMoney(paidCents), due: showMoney(dueCents) })}</p>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Overview />
    </Suspense>
  );
}
