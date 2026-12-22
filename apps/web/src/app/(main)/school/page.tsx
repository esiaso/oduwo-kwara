'use client';

import type { LevelView, PersonBrief, StudentPage, StudentRow } from '@family/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Avatar } from '@/components/person';
import { PersonPicker } from '@/components/person-picker';
import { SchoolBadges, schoolSummary } from '@/components/school';
import { Badge, Card, Dialog, ErrorNotice, Loading, PageTitle, Pager, SelectField, TextField } from '@/components/ui';
import { query } from '@/lib/api';
import { thisYear } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Students() {
  const { values, page, change, search, setSearch } = useFilters('/school', ['year', 'show', 'level', 'search']);
  const year = Number(values.year) || thisYear();
  const { data, error } = useApi<StudentPage>(`/education/students${query({ ...values, year, page })}`);
  const { data: levels } = useApi<LevelView[]>('/education/levels');
  const [choosing, setChoosing] = useState(false);
  const counts = data?.counts;
  const option = (value: string, label: string, count?: number) => ({ value, label: count === undefined ? label : `${label} (${count})` });
  return (
    <>
      <PageTitle title={t('School records')} note={t('One record for each student, each year. Update everyone when the school year starts.')}>
        <button type="button" className="btn btn-main" onClick={() => setChoosing(true)}>
          {t('Update someone')}
        </button>
        <Link href="/school/lists" className="btn btn-plain">
          {t('Schools and levels')}
        </Link>
      </PageTitle>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label={t('Year')}
            value={String(year)}
            onChange={(next) => change({ year: next })}
            options={[1, 0, -1, -2, -3, -4].map((step) => ({ value: String(thisYear() + step), label: String(thisYear() + step) }))}
          />
          <SelectField
            label={t('Show')}
            value={values.show}
            onChange={(show) => change({ show })}
            options={[
              option('', t('Everyone'), counts?.all),
              option('MISSING', t('Not updated yet'), counts?.missing),
              option('IN_SCHOOL', t('In school'), counts?.inSchool),
              option('NEEDS_SUPPORT', t('Needs support'), counts?.needsSupport),
              option('OUT_OF_SCHOOL', t('Out of school'), counts?.out),
              option('COMPLETED', t('Finished'), counts?.completed),
            ]}
          />
          <SelectField
            label={t('Level')}
            value={values.level}
            onChange={(level) => change({ level })}
            options={[{ value: '', label: t('All levels') }, ...(levels ?? []).map((level) => ({ value: level.id, label: level.name }))]}
          />
        </div>
        <TextField label={t('Search by name, number or school')} type="search" optional value={search} onChange={setSearch} />
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <Card>
            <ul className="divide-y divide-line">
              {data.items.map((row) => (
                <Student key={row.person.id} row={row} year={year} />
              ))}
              {data.items.length === 0 && (
                <li className="py-2 text-soft">{values.show === 'MISSING' ? t('Everyone has been updated.') : t('No one found.')}</li>
              )}
            </ul>
            <Pager of={data} onChange={(next) => change({ page: next })} />
          </Card>
        )}
      </div>
      {choosing && <ChooseDialog year={year} onClose={() => setChoosing(false)} />}
    </>
  );
}

function Student({ row, year }: { row: StudentRow; year: number }) {
  const { person, age, record, previous } = row;
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Link href={`/school/${person.id}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar person={person} />
        <span className="min-w-0">
          <span className="block font-semibold">{person.fullName}</span>
          <span className="block text-sm text-soft">
            {[
              age !== null && t('age {age}', { age }),
              record ? schoolSummary(record) : previous && t('{year}: {school}', { year: previous.year, school: schoolSummary(previous) }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="mt-1 flex flex-wrap gap-1">
            {record ? <SchoolBadges record={record} /> : <Badge tone="warn">{t('Not updated yet')}</Badge>}
          </span>
        </span>
      </Link>
      <Link
        href={`/school/${person.id}/${year}`}
        className="btn btn-plain shrink-0"
        aria-label={t('Update {name}', { name: person.fullName })}
      >
        {record ? t('Change') : t('Update')}
      </Link>
    </li>
  );
}

function ChooseDialog({ year, onClose }: { year: number; onClose: () => void }) {
  const router = useRouter();
  const open = (person: PersonBrief | null) => person && router.push(`/school/${person.id}/${year}`);
  return (
    <Dialog title={t('Whose record for {year}?', { year })} onClose={onClose}>
      <PersonPicker
        label={t('Student')}
        hint={t('Any registered member, whatever their age')}
        value={null}
        onChange={open}
        allow={(person) => person.memberNo !== null && !person.isDeceased}
      />
    </Dialog>
  );
}

export default function SchoolPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Students />
    </Suspense>
  );
}
