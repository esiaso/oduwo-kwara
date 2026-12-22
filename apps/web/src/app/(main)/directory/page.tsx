'use client';

import { type DirectoryPage, HELP_KINDS } from '@family/shared';
import Link from 'next/link';
import { Suspense } from 'react';
import { useMe } from '@/components/me';
import { Avatar } from '@/components/person';
import { Badge, Card, ErrorNotice, Loading, PageTitle, Pager, SelectField, TextField } from '@/components/ui';
import { query } from '@/lib/api';
import { helpLabels, optionsOf } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Directory() {
  const { me } = useMe();
  const { values, page, change, search, setSearch } = useFilters('/directory', ['search', 'helpsWith']);
  const { data, error } = useApi<DirectoryPage>(`/directory${query({ ...values, page })}`);
  return (
    <>
      <PageTitle title={t('Skills and professions')} note={t('Relatives who agreed to help with mentorship, jobs or school guidance.')}>
        {me.personId && (
          <Link href={`/directory/${me.personId}`} className="btn btn-main">
            {t('My place in the directory')}
          </Link>
        )}
      </PageTitle>
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('Search by skill, work, name or place')} type="search" optional value={search} onChange={setSearch} />
          <SelectField
            label={t('Can help with')}
            value={values.helpsWith}
            onChange={(helpsWith) => change({ helpsWith })}
            options={[{ value: '', label: t('Anything') }, ...optionsOf(HELP_KINDS, helpLabels)]}
          />
        </div>
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <Card>
            <ul className="divide-y divide-line">
              {data.items.map((row) => (
                <li key={row.person.id} className="flex items-start gap-3 py-3">
                  <Avatar person={row.person} />
                  <div className="min-w-0 flex-1">
                    <Link href={`/people/${row.person.id}`} className="font-semibold hover:text-brand">
                      {row.person.fullName}
                    </Link>
                    <p className="text-sm text-soft">{[row.occupation, row.residence].filter(Boolean).join(' · ')}</p>
                    {row.skills.length > 0 && <p>{row.skills.join(', ')}</p>}
                    {row.about && <p className="max-w-prose whitespace-pre-line text-soft">{row.about}</p>}
                    <p className="mt-1 flex flex-wrap gap-1">
                      {row.helpsWith.map((kind) => (
                        <Badge key={kind} tone="good">
                          {helpLabels[kind]}
                        </Badge>
                      ))}
                    </p>
                    <p className="mt-1 flex flex-wrap gap-x-4">
                      {row.phone && (
                        <a href={`tel:${row.phone}`} className="link py-1">
                          {row.phone}
                        </a>
                      )}
                      {row.email && (
                        <a href={`mailto:${row.email}`} className="link py-1 break-all">
                          {row.email}
                        </a>
                      )}
                    </p>
                  </div>
                </li>
              ))}
              {data.items.length === 0 && (
                <li className="py-2 text-soft">{values.search || values.helpsWith ? t('No one found.') : t('Nobody has joined the directory yet.')}</li>
              )}
            </ul>
            <Pager of={data} onChange={(next) => change({ page: next })} />
          </Card>
        )}
      </div>
    </>
  );
}

export default function DirectoryPageScreen() {
  return (
    <Suspense fallback={<Loading />}>
      <Directory />
    </Suspense>
  );
}
