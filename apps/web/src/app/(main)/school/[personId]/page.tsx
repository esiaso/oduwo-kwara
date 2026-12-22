'use client';

import type { BursaryPage, SchoolHistory, SchoolRecordView } from '@family/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { BursaryRow } from '@/components/bursary';
import { SchoolBadges } from '@/components/school';
import { Card, ErrorNotice, Facts, Loading, PageTitle } from '@/components/ui';
import { showTime, thisYear } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function SchoolHistoryPage() {
  const { personId } = useParams<{ personId: string }>();
  const { data, error } = useApi<SchoolHistory>(`/education/students/${personId}`);
  const { data: bursaries } = useApi<BursaryPage>(`/bursaries?person=${personId}&page=1`);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const { person, records, canEdit, canApply } = data;
  const isUpdated = records.some((record) => record.year === thisYear());
  return (
    <>
      <PageTitle
        title={t('School: {name}', { name: person.fullName })}
        note={
          <Link href={`/people/${person.id}`} className="link">
            {t('Open their record')}
          </Link>
        }
      >
        {canEdit && !isUpdated && !person.isDeceased && (
          <Link href={`/school/${personId}/${thisYear()}`} className="btn btn-main">
            {t('Update for {year}', { year: thisYear() })}
          </Link>
        )}
        {canApply && (
          <Link href={`/bursaries/new?person=${personId}`} className="btn btn-plain">
            {t('Apply for a bursary')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        {records.length === 0 && (
          <Card>
            <p className="text-soft">{t('No school records yet.')}</p>
          </Card>
        )}
        {records.map((record) => (
          <YearCard key={record.id} personId={personId} record={record} canEdit={canEdit} />
        ))}
        {bursaries && bursaries.items.length > 0 && (
          <Card title={t('Bursaries')}>
            <ul className="divide-y divide-line">
              {bursaries.items.map((bursary) => (
                <BursaryRow key={bursary.id} bursary={bursary} />
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}

function YearCard({ personId, record, canEdit }: { personId: string; record: SchoolRecordView; canEdit: boolean }) {
  const amount = (cents: number | null) => cents !== null && showMoney(cents);
  return (
    <Card
      title={String(record.year)}
      action={
        canEdit && (
          <Link href={`/school/${personId}/${record.year}`} className="link py-2">
            {t('Change')}
          </Link>
        )
      }
    >
      <p className="mb-3 flex flex-wrap gap-1.5">
        <SchoolBadges record={record} />
      </p>
      <Facts
        rows={[
          [t('School'), record.school && [record.school.name, record.school.place].filter(Boolean).join(', ')],
          [t('Level'), record.level?.name],
          [t('Class'), record.className],
          [t('Admission number'), record.admissionNo],
          [t('Boarding'), record.state === 'IN_SCHOOL' && (record.isBoarding ? t('Boarder') : t('Day student'))],
          [record.state === 'COMPLETED' ? t('Finished') : t('Why not in school'), record.outcomeNote],
          [t('Fees for the year'), amount(record.feesCents)],
          [t('Fee balance'), amount(record.feeBalanceCents)],
          [t('Performance'), record.performanceNote],
          [
            t('Report card'),
            record.hasReportCard && (
              <a href={`/api/education/students/${personId}/${record.year}/report-card`} target="_blank" rel="noreferrer" className="link">
                {t('Open')}
              </a>
            ),
          ],
          [t('Why support is needed'), record.supportReason],
          [t('Support needed'), amount(record.supportCents)],
        ]}
      />
      <p className="mt-3 text-sm text-soft">{t('Updated by {name} on {time}', { name: record.updatedBy, time: showTime(record.updatedAt) })}</p>
    </Card>
  );
}
