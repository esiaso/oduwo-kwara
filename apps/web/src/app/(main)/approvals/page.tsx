'use client';

import type { RequestView } from '@family/shared';
import Link from 'next/link';
import { RequestCard } from '@/components/request-card';
import { Card, ErrorNotice, Loading, PageTitle } from '@/components/ui';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function ApprovalsPage() {
  const { data, error, reload } = useApi<RequestView[]>('/requests/waiting');
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const mine = data.filter((request) => request.canDecide);
  const others = data.filter((request) => !request.canDecide);
  return (
    <>
      <PageTitle title={t('Approvals')} note={t('Expenses, transfers and corrections waiting for the committee.')}>
        <Link href="/bursaries" className="btn btn-plain">
          {t('Bursary applications')}
        </Link>
      </PageTitle>
      <div className="space-y-4">
        {mine.length === 0 && (
          <Card>
            <p className="text-soft">{t('Nothing is waiting for you.')}</p>
          </Card>
        )}
        {mine.map((request) => (
          <RequestCard key={request.id} request={request} onDecided={reload} />
        ))}
        {others.length > 0 && <h2 className="pt-3 text-lg font-bold">{t('Waiting for others')}</h2>}
        {others.map((request) => (
          <RequestCard key={request.id} request={request} onDecided={reload} />
        ))}
      </div>
    </>
  );
}
