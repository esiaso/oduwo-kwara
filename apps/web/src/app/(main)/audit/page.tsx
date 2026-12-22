'use client';

import type { AuditEntry, Page } from '@family/shared';
import { useEffect, useState } from 'react';
import { Badge, Card, ErrorNotice, Loading, Notice, PageTitle, SelectField, TextField } from '@/components/ui';
import { api, query } from '@/lib/api';
import { showTime } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

interface Check {
  intact: boolean;
  firstBrokenId: string | null;
  entries: number;
}

const ENTITIES = [
  { value: '', label: t('Everything') },
  { value: 'person', label: t('People') },
  { value: 'parent_child', label: t('Parents and children') },
  { value: 'marriage', label: t('Marriages') },
  { value: 'membership', label: t('Memberships') },
  { value: 'consent', label: t('Consent') },
  { value: 'payment', label: t('Payments') },
  { value: 'expense', label: t('Expenses') },
  { value: 'bursary', label: t('Bursaries') },
  { value: 'welfare_case', label: t('Welfare cases') },
  { value: 'check_in', label: t('Check-ins') },
  { value: 'event', label: t('Events') },
  { value: 'announcement', label: t('Announcements') },
  { value: 'message', label: t('Messages') },
  { value: 'report', label: t('Exported reports') },
  { value: 'user', label: t('Users and sign-ins') },
  { value: 'setting', label: t('Settings') },
  { value: 'import', label: t('Imports') },
];

export default function AuditPage() {
  const [entity, setEntity] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, loading } = useApi<Page<AuditEntry>>(`/audit${query({ entity, search, page })}`);
  const [check, setCheck] = useState<Check | null>(null);
  const checking = useAction();

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed);
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <>
      <PageTitle title={t('Activity log')} note={t('Every change and sign-in. No one can edit or delete these entries.')}>
        <button type="button" className="btn btn-plain" disabled={checking.busy} onClick={() => checking.run(async () => setCheck(await api('/audit/verify')))}>
          {checking.busy ? t('Checking…') : t('Check for tampering')}
        </button>
      </PageTitle>
      <div className="space-y-4">
        <ErrorNotice error={checking.error ?? error} />
        {check && (
          <Notice tone={check.intact ? 'good' : 'bad'}>
            {check.intact
              ? t('All {n} entries are intact.', { n: check.entries })
              : t('The log has been altered, starting at entry {id}. Stop and find out who has access to the database server.', { id: check.firstBrokenId ?? '' })}
          </Notice>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t('Search by name or words')} optional type="search" value={typed} onChange={setTyped} />
          <SelectField label={t('Show')} value={entity} onChange={(value) => (setEntity(value), setPage(1))} options={ENTITIES} />
        </div>
        {!data && loading && <Loading />}
        {data && (
          <Card>
            <ul className={`divide-y divide-line ${loading ? 'opacity-60' : ''}`}>
              {data.items.length === 0 && <li className="text-soft">{t('No entries.')}</li>}
              {data.items.map((entry) => (
                <li key={entry.id} className="py-3">
                  <p className="font-semibold">
                    {entry.summary} {entry.action === 'LOGIN_FAILED' && <Badge tone="bad">{t('Failed')}</Badge>}
                  </p>
                  <p className="text-sm text-soft">
                    {showTime(entry.at)} · {entry.userName ?? t('From the server')}
                  </p>
                  {(entry.oldValues || entry.newValues) && <Changes before={entry.oldValues ?? {}} after={entry.newValues ?? {}} />}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-3">
              <button type="button" className="btn btn-plain" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                {t('Newer')}
              </button>
              <span className="text-soft">{t('Page {page} of {pages}', { page, pages })}</span>
              <button type="button" className="btn btn-plain" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                {t('Older')}
              </button>
            </div>
          </Card>
        )}
      </div>
    </>
  );
}

function Changes({ before, after }: { before: Record<string, unknown>; after: Record<string, unknown> }) {
  const show = (value: unknown): string => {
    if (value === null || value === undefined || value === '') return t('empty');
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  };
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => show(before[key]) !== t('empty') || show(after[key]) !== t('empty'),
  );
  if (keys.length === 0) return null;
  return (
    <details className="mt-1 text-sm">
      <summary className="font-semibold text-brand">{t('Show values')}</summary>
      <dl className="mt-1 space-y-1">
        {keys.map((key) => (
          <div key={key} className="break-words">
            <dt className="inline text-soft">{key}: </dt>
            <dd className="inline">
              {key in before && (
                <>
                  <span className="line-through decoration-bad">{show(before[key])}</span>{' '}
                </>
              )}
              {key in after && <span>{show(after[key])}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
