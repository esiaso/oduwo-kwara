'use client';

import type { FundBalance, Role } from '@family/shared';
import Link from 'next/link';
import { useMe } from '@/components/me';
import { Badge, Card, ErrorNotice, PageTitle } from '@/components/ui';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

const FINANCE: Role[] = ['ADMIN', 'TREASURER', 'COMMITTEE', 'AUDITOR'];

const PAGES: { href: string; label: string; help: string; roles: Role[] }[] = [
  { href: '/money/contributions', label: t('Contributions'), help: t('Who has paid, part paid or not paid this year'), roles: FINANCE },
  { href: '/money/payments', label: t('Payments and receipts'), help: t('Money received from members'), roles: ['ADMIN', 'TREASURER', 'AUDITOR'] },
  { href: '/money/expenses', label: t('Expenses'), help: t('Money spent, and what is waiting for approval'), roles: FINANCE },
  { href: '/money/budgets', label: t('Budgets'), help: t('What was planned for the year, beside what was spent'), roles: FINANCE },
  { href: '/money/appeals', label: t('Appeals'), help: t('Medical, funeral and other needs, each with its own fund'), roles: [...FINANCE, 'MEMBER'] },
  { href: '/money/transfers', label: t('Transfers and corrections'), help: t('Moving money between funds, and reversed entries'), roles: FINANCE },
  { href: '/money/income', label: t('Other income'), help: t('Opening balances, bank interest and other money'), roles: FINANCE },
  { href: '/money/exemptions', label: t('Exemptions'), help: t('Members excused from contributing this year'), roles: FINANCE },
];

export default function MoneyPage() {
  const { me, has } = useMe();
  const { data: funds, error } = useApi<FundBalance[]>(has(...FINANCE) ? '/funds' : null);
  const shown = funds?.filter((fund) => fund.isOpen || fund.balanceCents !== 0);

  return (
    <>
      <PageTitle title={t('Money')}>
        {has('TREASURER') && (
          <>
            <Link href="/money/payments/new" className="btn btn-main">
              {t('Record a payment')}
            </Link>
            <Link href="/money/expenses/new" className="btn btn-plain">
              {t('Enter an expense')}
            </Link>
          </>
        )}
        {me.personId && has('MEMBER') && (
          <Link href={`/money/statement/${me.personId}`} className="btn btn-plain">
            {t('My contributions')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        <ErrorNotice error={error} />
        {shown && (
          <div className="grid gap-3 sm:grid-cols-2">
            {shown.map((fund) => (
              <Link key={fund.id} href={`/money/funds/${fund.id}`} className="rounded-xl border border-line bg-card p-4 hover:border-brand">
                <span className="flex items-start justify-between gap-2">
                  <span className="font-semibold">{fund.name}</span>
                  {fund.kind === 'APPEAL' && <Badge>{fund.isOpen ? t('Appeal') : t('Closed appeal')}</Badge>}
                </span>
                <span className="mt-1 block text-2xl font-bold tabular-nums">{showMoney(fund.balanceCents)}</span>
                {fund.committedCents > 0 && (
                  <span className="block text-sm text-soft">
                    {t('{amount} is approved to be paid out', { amount: showMoney(fund.committedCents) })}
                  </span>
                )}
              </Link>
            ))}
          </div>
        )}
        <Card>
          <ul className="divide-y divide-line">
            {PAGES.filter((page) => has(...page.roles)).map((page) => (
              <li key={page.href}>
                <Link href={page.href} className="block py-3 hover:text-brand">
                  <span className="block font-semibold">{page.label}</span>
                  <span className="block text-sm text-soft">{page.help}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
