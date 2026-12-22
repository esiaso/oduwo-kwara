'use client';

import type { Page, PersonListItem, TreeData } from '@family/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useMe } from '@/components/me';
import { PersonRow } from '@/components/person';
import { Card, ErrorNotice, Loading, Notice, PageTitle, SelectField, TextField } from '@/components/ui';
import { query } from '@/lib/api';
import { generationLabel } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

const FILTERS = ['search', 'branch', 'generation', 'membership', 'life', 'show', 'page'] as const;

const SHOW_NOTES: Record<string, string> = {
  NO_CONSENT: t('Living people with no consent on record. Open a person to add it.'),
  UNCONNECTED: t('People with no parent, marriage or founder status that joins them to the tree.'),
  ARCHIVED: t('Archived records. They are hidden from other lists but nothing is lost.'),
};

function PeopleList() {
  const router = useRouter();
  const params = useSearchParams();
  const { isClerk } = useMe();
  const values = Object.fromEntries(FILTERS.map((key) => [key, params.get(key) ?? ''])) as Record<(typeof FILTERS)[number], string>;
  const page = Number(values.page || 1);
  const { data, error, loading } = useApi<Page<PersonListItem>>(`/people${query({ ...values, page })}`);
  const { data: tree } = useApi<TreeData>('/tree');
  const [search, setSearch] = useState(values.search);

  const change = (next: Partial<typeof values>) =>
    router.replace(`/people${query({ ...values, page: '', ...next })}`, { scroll: 'page' in next });

  useEffect(() => {
    if (search === values.search) return;
    const timer = setTimeout(() => change({ search }), 350);
    return () => clearTimeout(timer);
  });

  const filtering = [values.branch, values.generation, values.membership, values.life, values.show].filter(Boolean).length;
  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;

  return (
    <>
      <PageTitle title={t('People')}>
        {isClerk && (
          <Link href="/people/new" className="btn btn-main">
            {t('Register a person')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        <TextField label={t('Search by name or number')} type="search" optional value={search} onChange={setSearch} />
        <details className="rounded-xl border border-line bg-card" open={filtering > 0}>
          <summary className="px-4 py-3 font-semibold">
            {filtering > 0 ? t('Filters ({n} on)', { n: filtering }) : t('Filters')}
          </summary>
          <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
            <SelectField
              label={t('Branch')}
              value={values.branch}
              onChange={(branch) => change({ branch })}
              options={[
                { value: '', label: t('All branches') },
                ...(tree?.branches ?? []).map((branch) => ({ value: branch.id, label: branch.name })),
              ]}
            />
            <SelectField
              label={t('Generation')}
              value={values.generation}
              onChange={(generation) => change({ generation })}
              options={[
                { value: '', label: t('All generations') },
                ...[...new Set((tree?.people ?? []).flatMap((person) => person.generation ?? []))]
                  .sort((a, b) => a - b)
                  .map((value) => ({ value: String(value), label: String(value) })),
              ]}
            />
            <SelectField
              label={t('Membership')}
              value={values.membership}
              onChange={(membership) => change({ membership })}
              options={[
                { value: '', label: t('Everyone') },
                { value: 'ACTIVE', label: t('Active members') },
                { value: 'SUSPENDED', label: t('Suspended members') },
                { value: 'ENDED', label: t('Ended memberships') },
                { value: 'NON_MEMBER', label: t('Non-members') },
              ]}
            />
            <SelectField
              label={t('Living or deceased')}
              value={values.life}
              onChange={(life) => change({ life })}
              options={[
                { value: '', label: t('Both') },
                { value: 'LIVING', label: t('Living') },
                { value: 'DECEASED', label: t('Deceased') },
              ]}
            />
            {isClerk && (
              <SelectField
                label={t('Special lists')}
                value={values.show}
                onChange={(show) => change({ show })}
                options={[
                  { value: '', label: t('None') },
                  { value: 'NO_CONSENT', label: t('No consent recorded') },
                  { value: 'UNCONNECTED', label: t('Not connected to the tree') },
                  { value: 'ARCHIVED', label: t('Archived') },
                ]}
              />
            )}
          </div>
        </details>
        {values.show && SHOW_NOTES[values.show] && <Notice>{SHOW_NOTES[values.show]}</Notice>}
        <ErrorNotice error={error} />
        {!data && loading && <Loading />}
        {data && (
          <Card>
            <p className="text-soft" aria-live="polite">
              {data.total === 1 ? t('1 person') : t('{n} people', { n: data.total })}
            </p>
            <ul className={`divide-y divide-line ${loading ? 'opacity-60' : ''}`}>
              {data.items.map((person) => (
                <li key={person.id}>
                  <PersonRow
                    person={person}
                    detail={
                      person.parentNames.length > 0
                        ? `${generationLabel(person)} · ${t('Child of {parents}', { parents: person.parentNames.join(t(' and ')) })}`
                        : generationLabel(person)
                    }
                  />
                </li>
              ))}
            </ul>
            {pages > 1 && (
              <div className="mt-3 flex items-center justify-between gap-3">
                <button type="button" className="btn btn-plain" disabled={page <= 1} onClick={() => change({ page: String(page - 1) })}>
                  {t('Previous')}
                </button>
                <span className="text-soft">{t('Page {page} of {pages}', { page, pages })}</span>
                <button type="button" className="btn btn-plain" disabled={page >= pages} onClick={() => change({ page: String(page + 1) })}>
                  {t('Next')}
                </button>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}

export default function PeoplePage() {
  return (
    <Suspense fallback={<Loading />}>
      <PeopleList />
    </Suspense>
  );
}
