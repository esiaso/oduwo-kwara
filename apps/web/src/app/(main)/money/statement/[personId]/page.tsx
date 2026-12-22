'use client';

import type { MemberStatement } from '@family/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMe } from '@/components/me';
import { MoneyRow } from '@/components/money';
import { Badge, Card, ErrorNotice, Loading, PageTitle } from '@/components/ui';
import { showDate, todayIso } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

function balanceText(cents: number): string {
  if (cents === 0) return t('Nothing owed');
  return cents > 0 ? t('Owes {amount}', { amount: showMoney(cents) }) : t('{amount} ahead', { amount: showMoney(-cents) });
}

export default function StatementPage() {
  const { personId } = useParams<{ personId: string }>();
  const { me, has } = useMe();
  const { data, error } = useApi<MemberStatement>(`/contributions/statement/${personId}`);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const { person } = data;

  return (
    <>
      <PageTitle
        title={person.id === me.personId ? t('My contributions') : t('Contributions of {name}', { name: person.fullName })}
        note={`${person.fullName}, ${person.memberNo}. ${me.familyName}, ${showDate(todayIso())}`}
      >
        <span className="no-print flex flex-wrap gap-2">
          {has('TREASURER') && (
            <Link href={`/money/payments/new?member=${personId}`} className="btn btn-main">
              {t('Record a payment')}
            </Link>
          )}
          <button type="button" className="btn btn-plain" onClick={() => window.print()}>
            {t('Print or save as PDF')}
          </button>
        </span>
      </PageTitle>
      <div className="space-y-4">
        {data.funds.map(({ fund, owedCents, overdueCents, creditCents, lines }) => (
          <Card
            key={fund.id}
            title={fund.name}
            action={
              overdueCents > 0 ? (
                <Badge tone="bad">{t('{amount} overdue', { amount: showMoney(overdueCents) })}</Badge>
              ) : owedCents > 0 ? (
                <Badge tone="warn">{t('Owes {amount}', { amount: showMoney(owedCents) })}</Badge>
              ) : (
                <Badge tone="good">{creditCents > 0 ? t('Paid {amount} ahead', { amount: showMoney(creditCents) }) : t('Up to date')}</Badge>
              )
            }
          >
            {lines.length === 0 ? (
              <p className="text-soft">{t('Nothing due or paid yet.')}</p>
            ) : (
              <ul className="divide-y divide-line">
                {lines.map((line, index) => (
                  <li key={index} className="flex items-start justify-between gap-3 py-2.5">
                    <span>
                      {line.paymentId ? (
                        <Link href={`/money/payments/${line.paymentId}`} className="font-semibold hover:text-brand">
                          {line.label}
                        </Link>
                      ) : (
                        <span className="font-semibold">{line.label}</span>
                      )}
                      <span className="block text-sm text-soft">{showDate(line.on)}</span>
                    </span>
                    <span className="text-right">
                      <span className={`block font-semibold tabular-nums ${line.exempt ? 'text-soft line-through' : ''}`}>
                        {showMoney(line.chargedCents ?? line.paidCents ?? 0)}
                      </span>
                      <span className="block text-sm text-soft">
                        {line.exempt ? t('Excused: {reason}', { reason: line.exempt }) : balanceText(line.balanceCents)}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ))}
        {data.appeals.length > 0 && (
          <Card title={t('Given to appeals')}>
            <ul className="divide-y divide-line">
              {data.appeals.map((gift, index) => (
                <li key={index}>
                  <MoneyRow href={`/money/payments/${gift.paymentId}`} title={gift.name} detail={showDate(gift.on)} cents={gift.amountCents} />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
