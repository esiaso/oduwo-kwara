'use client';

import type { ReportCell, ReportTable, ReportView } from '@family/shared';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { Filters, ScopeFields } from '@/components/scope-fields';
import { Card, ErrorNotice, Loading, PageTitle, SelectField } from '@/components/ui';
import { query } from '@/lib/api';
import { recentYears, showDate, thisYear } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Report() {
  const { kind: slug } = useParams<{ kind: string }>();
  const kind = slug.toUpperCase().replace('-', '_');
  const { values, change } = useFilters(`/reports/${slug}`, ['year', 'branch', 'generation']);
  const { data, error, loading } = useApi<ReportView>(`/reports/${kind}${query(values)}`);
  const file = (format: 'pdf' | 'xlsx') => `/api/reports/${kind}/file${query({ ...values, format })}`;
  const isBursaries = kind === 'BURSARIES';
  return (
    <>
      <PageTitle title={data?.title ?? t('Report')} note={data?.scope}>
        <a href={file('pdf')} className="btn btn-main" download>
          {t('Save as PDF')}
        </a>
        <a href={file('xlsx')} className="btn btn-plain" download>
          {t('Save as Excel')}
        </a>
      </PageTitle>
      <div className="space-y-4">
        <Filters isOn={Boolean(values.year || values.branch || values.generation)}>
          {kind !== 'NON_MEMBERS' && (
            <SelectField
              label={t('Year')}
              value={values.year}
              onChange={(year) => change({ year })}
              options={[
                { value: '', label: isBursaries ? t('Every year') : t('This year') },
                ...recentYears(Number(values.year) || undefined)
                  .filter((year) => isBursaries || year !== thisYear())
                  .map((year) => ({ value: String(year), label: String(year) })),
              ]}
            />
          )}
          {kind !== 'FUNDS' && <ScopeFields values={values} change={change} />}
        </Filters>
        <ErrorNotice error={error} />
        {!data && !error && <Loading />}
        {data && (
          <div className={`space-y-4 ${loading ? 'opacity-60' : ''}`}>
            {data.notes.map((note) => (
              <p key={note} className="text-soft">
                {note}
              </p>
            ))}
            {data.tables.every((table) => table.rows.length === 0) && (
              <Card>
                <p className="text-soft">{t('There is nothing to show for these choices.')}</p>
              </Card>
            )}
            {data.tables
              .filter((table) => table.rows.length > 0)
              .map((table, index) => (
                <Table key={index} table={table} />
              ))}
          </div>
        )}
      </div>
    </>
  );
}

type Column = ReportTable['columns'][number];
const isNumber = (column: Column) => column.type === 'number' || column.type === 'money';

function show(value: ReportCell, column: Column) {
  if (value === null || value === '') return '';
  if (column.type === 'money') return showMoney(Number(value));
  if (column.type === 'date') return showDate(String(value));
  return String(value);
}

function Table({ table }: { table: ReportTable }) {
  const cellClass = (column: Column) => `px-3 py-2 align-top ${isNumber(column) || column.type === 'date' ? 'whitespace-nowrap tabular-nums' : 'min-w-36'} ${isNumber(column) ? 'text-right' : 'text-left'}`;
  return (
    <Card title={table.title ?? undefined}>
      {/* Wide tables scroll sideways inside the card, not the whole page. */}
      <div className="-mx-4 overflow-x-auto sm:-mx-5" tabIndex={0} role="region" aria-label={table.title ?? t('Report')}>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-brand-tint">
              {table.columns.map((column) => (
                <th key={column.label} scope="col" className={`${cellClass(column)} font-semibold`}>
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className="border-b border-line">
                {row.map((value, cell) => (
                  <td key={cell} className={cellClass(table.columns[cell]!)}>
                    {show(value, table.columns[cell]!)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {table.total && (
            <tfoot>
              <tr className="font-bold">
                {table.total.map((value, cell) => (
                  <td key={cell} className={cellClass(table.columns[cell]!)}>
                    {show(value, table.columns[cell]!)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}

export default function ReportPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Report />
    </Suspense>
  );
}
