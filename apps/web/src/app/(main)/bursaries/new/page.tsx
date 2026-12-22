'use client';

import type { BursaryStart, MyStudent } from '@family/shared';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { BursaryForm } from '@/components/bursary';
import { useMe } from '@/components/me';
import { PersonPicker } from '@/components/person-picker';
import { Card, Choices, ErrorNotice, Loading, Notice, PageTitle } from '@/components/ui';
import { query } from '@/lib/api';
import { thisYear } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

function NewBursary() {
  const { isClerk } = useMe();
  const asked = useSearchParams().get('person') ?? '';
  const [personId, setPerson] = useState(asked);
  const [year, setYear] = useState(String(thisYear()));
  const { data: students, error: studentsError } = useApi<MyStudent[]>(isClerk ? null : '/bursaries/students');
  const { data: start, error } = useApi<BursaryStart>(personId ? `/bursaries/start${query({ person: personId, year })}` : null);
  const ready = personId && start && start.person.id === personId && start.year === Number(year);

  return (
    <>
      <PageTitle title={t('Apply for a bursary')} note={t('The student must be a registered, active member. A parent’s membership does not cover them.')} />
      <div className="space-y-4">
        <Card>
          <div className="space-y-4">
            {isClerk ? (
              <PersonPicker label={t('Student')} value={personId && start ? start.person : null} onChange={(person) => setPerson(person?.id ?? '')} />
            ) : (
              students && (
                <Choices
                  label={t('Who is it for?')}
                  value={personId}
                  onChange={setPerson}
                  options={students.map(({ person, blocked }) => ({
                    value: person.id,
                    label: person.fullName,
                    help: blocked ? t('Not an active member') : undefined,
                  }))}
                />
              )
            )}
            {!isClerk && students?.length === 0 && (
              <p>{t('Your login is not linked to your record in the family tree. Ask a clerk to link it, or to apply for you.')}</p>
            )}
            <Choices
              label={t('School year')}
              value={year}
              onChange={setYear}
              options={[thisYear(), thisYear() + 1].map((value) => ({ value: String(value), label: String(value) }))}
            />
          </div>
        </Card>
        <ErrorNotice error={error ?? studentsError} />
        {personId && !ready && !error && <Loading />}
        {ready && start.blocked && (
          <Notice>
            {start.blocked}.{' '}
            <Link href="/bursaries" className="link">
              {t('See applications')}
            </Link>
          </Notice>
        )}
        {ready && !start.blocked && (
          <BursaryForm key={`${personId}-${year}`} student={start.person} year={start.year} record={start.record} limitCents={start.limitCents} />
        )}
      </div>
    </>
  );
}

export default function NewBursaryPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewBursary />
    </Suspense>
  );
}
