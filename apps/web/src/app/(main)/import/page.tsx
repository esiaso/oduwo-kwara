'use client';

import type { ImportBatchView } from '@family/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, ErrorNotice, Notice, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction } from '@/lib/use-api';

export default function ImportPage() {
  const [batch, setBatch] = useState<ImportBatchView | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const { busy, error, run } = useAction();

  const upload = (file: File) =>
    run(async () => {
      const form = new FormData();
      form.append('file', file);
      setDone(null);
      setBatch(await api<ImportBatchView>('/imports', 'POST', form));
    });
  const finish = (action: 'commit' | 'cancel') =>
    run(async () => {
      await api(`/imports/${batch!.id}/${action}`, 'POST');
      if (action === 'commit') setDone(batch!.rowCount);
      setBatch(null);
    });

  const problems = batch?.rows.filter((row) => row.errors.length + row.warnings.length > 0) ?? [];

  return (
    <>
      <PageTitle title={t('Import people')} note={t('Add many people at once from an Excel or CSV file. Nothing is saved until you have seen the result.')} />
      <div className="space-y-4">
        {done !== null && (
          <Notice tone="good">
            {t('{n} people were added.', { n: done })}{' '}
            <Link href="/people" className="link">
              {t('See the list')}
            </Link>
          </Notice>
        )}
        {!batch && (
          <Card>
            <ol className="list-decimal space-y-3 pl-5">
              <li>
                <a className="link" href="/api/imports/template.csv" download>
                  {t('Download the template')}
                </a>{' '}
                {t('and open it in Excel.')}
              </li>
              <li>{t('Give each person a short ref, such as A1. Use those refs in the father, mother and spouse columns.')}</li>
              <li>{t('For someone already in the system, use their ID, such as P-00012, as the father, mother or spouse.')}</li>
              <li>{t('Fill in consent_date only when you hold signed consent. It is needed for every member.')}</li>
              <li>{t('Delete the example row, then upload your file here.')}</li>
            </ol>
            <label className={`btn btn-main mt-5 ${busy ? 'opacity-55' : ''}`}>
              {busy ? t('Checking the file…') : t('Choose a file')}
              <input
                type="file"
                className="sr-only"
                accept=".xlsx,.csv,text/csv"
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void upload(file);
                }}
              />
            </label>
          </Card>
        )}
        <ErrorNotice error={error} />
        {batch && (
          <Card title={batch.fileName}>
            <p className="mb-3 flex flex-wrap gap-2">
              <Badge>{t('{n} people', { n: batch.rowCount })}</Badge>
              <Badge tone={batch.errorCount ? 'bad' : 'good'}>{t('{n} rows to fix', { n: batch.errorCount })}</Badge>
              <Badge tone={batch.warningCount ? 'warn' : 'good'}>{t('{n} rows to check', { n: batch.warningCount })}</Badge>
            </p>
            <p className="mb-4">
              {batch.errorCount > 0
                ? t('Nothing has been saved. Fix the rows below in your file, then upload it again.')
                : t('Everyone can be imported. Look at the rows to check first, if there are any.')}
            </p>
            <div className="mb-4 flex flex-wrap gap-2">
              {batch.errorCount === 0 && (
                <button type="button" className="btn btn-main" disabled={busy} onClick={() => finish('commit')}>
                  {busy ? t('Please wait…') : t('Import {n} people', { n: batch.rowCount })}
                </button>
              )}
              {problems.length > 0 && (
                <a className="btn btn-plain" href={`/api/imports/${batch.id}/problems.csv`} download>
                  {t('Download this report')}
                </a>
              )}
              <button type="button" className="btn btn-plain" disabled={busy} onClick={() => finish('cancel')}>
                {batch.errorCount > 0 ? t('Start again') : t('Cancel')}
              </button>
            </div>
            <ul className="divide-y divide-line">
              {problems.map((row) => (
                <li key={row.rowNo} className="py-3">
                  <p className="font-semibold">{t('Row {n}: {name}', { n: row.rowNo, name: row.fullName || t('no name') })}</p>
                  <ul className="mt-1 space-y-1">
                    {row.errors.map((message) => (
                      <li key={message} className="text-bad">
                        <strong>{t('Fix:')}</strong> {message}
                      </li>
                    ))}
                    {row.warnings.map((message) => (
                      <li key={message} className="text-warn">
                        <strong>{t('Check:')}</strong> {message}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
