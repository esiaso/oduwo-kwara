'use client';

import type { ContributionState, ContributionStatusPage, ContributionYear, FundStanding, TreeData } from '@family/shared';
import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useMe } from '@/components/me';
import { Avatar } from '@/components/person';
import { ReasonDialog } from '@/components/profile-dialogs';
import { ActionForm, Badge, Card, Dialog, ErrorNotice, Loading, Notice, PageTitle, Pager, SelectField, TextField } from '@/components/ui';
import { api, query } from '@/lib/api';
import { contributionStateLabels, frequencyLabels, showDate, todayIso } from '@/lib/labels';
import { showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

const tones = { PAID: 'good', PART: 'warn', UNPAID: 'bad', EXEMPT: 'plain' } as const;
const STATES: ContributionState[] = ['PAID', 'PART', 'UNPAID', 'EXEMPT'];

function Standing({ name, standing }: { name: string; standing: FundStanding }) {
  return (
    <p className="flex flex-wrap items-center gap-x-2">
      <span className="text-sm text-soft">{name}</span>
      <Badge tone={tones[standing.state]}>{contributionStateLabels[standing.state]}</Badge>
      <span className="text-sm text-soft">
        {standing.state === 'EXEMPT'
          ? standing.reason
          : t('{paid} of {due}', { paid: showMoney(standing.paidCents), due: showMoney(standing.dueCents) })}
      </span>
    </p>
  );
}

function Contributions() {
  const { has } = useMe();
  const { values, page, change, search, setSearch } = useFilters('/money/contributions', [
    'year', 'fund', 'state', 'branch', 'generation', 'search',
  ]);
  const { data: years, error: yearsError, reload } = useApi<ContributionYear[]>('/contributions/years');
  // The newest open year that has begun, or the year waiting to be opened.
  const started = years?.filter((entry) => entry.startsOn <= todayIso());
  const year = years?.find((entry) => String(entry.year) === values.year) ?? started?.[0];
  const status = useApi<ContributionStatusPage>(
    year?.isOpen ? `/contributions/status${query({ ...values, year: year.year, page })}` : null,
  );
  const { data: tree } = useApi<TreeData>('/tree');
  const [asking, setAsking] = useState<'open' | 'undo' | null>(null);
  if (yearsError) return <ErrorNotice error={yearsError} />;
  if (!years || !year) return <Loading />;

  const { data } = status;
  const seesStatements = has('ADMIN', 'TREASURER', 'AUDITOR');
  const newestOpen = Math.max(...years.filter((entry) => entry.isOpen).map((entry) => entry.year));
  const saved = async () => {
    await reload();
    await status.reload();
  };

  return (
    <>
      <PageTitle title={t('Contributions')} />
      <div className="space-y-4">
        <SelectField
          label={t('Year')}
          value={String(year.year)}
          onChange={(next) => change({ year: next, state: '' })}
          options={years.map((entry) => ({
            value: String(entry.year),
            label: entry.isOpen ? String(entry.year) : t('{year} (not open yet)', { year: entry.year }),
          }))}
        />

        <Card title={t('What each member pays')}>
          {year.rules.length === 0 ? (
            <p className="text-soft">{t('An administrator needs to enter the amounts in the family settings.')}</p>
          ) : (
            <ul className="space-y-1">
              {year.rules.map((rule) => (
                <li key={rule.fund.id}>
                  <strong>{rule.fund.name}:</strong> {showMoney(rule.amountCents)} {frequencyLabels[rule.frequency]}
                  {rule.frequency === 'YEARLY' && `, ${t('due by {date}', { date: showDate(rule.dueOn) })}`}
                </li>
              ))}
              <li className="text-soft">
                {year.rules[0]!.exemptFromAge > 0
                  ? t('Paid by members aged {from} to {to} on {date}.', { from: year.rules[0]!.minimumAge, to: year.rules[0]!.exemptFromAge - 1, date: showDate(year.startsOn) })
                  : t('Paid by members aged {from} or over on {date}.', { from: year.rules[0]!.minimumAge, date: showDate(year.startsOn) })}
              </li>
            </ul>
          )}
          {has('TREASURER') && !year.isOpen && year.rules.length > 0 && (
            <button type="button" className="btn btn-main mt-4" onClick={() => setAsking('open')}>
              {t('Open contributions for {year}', { year: year.year })}
            </button>
          )}
          {has('TREASURER') && year.isOpen && year.year === newestOpen && (
            <button type="button" className="link mt-3 py-1" onClick={() => setAsking('undo')}>
              {t('This year was opened by mistake')}
            </button>
          )}
        </Card>

        {!year.isOpen && <Notice>{t('No one is asked to pay for {year} until the treasurer opens it.', { year: year.year })}</Notice>}
        <ErrorNotice error={status.error} />

        {year.isOpen && (
          <>
            <details className="rounded-xl border border-line bg-card" open={Boolean(values.branch || values.generation || values.fund)}>
              <summary className="px-4 py-3 font-semibold">{t('Filters')}</summary>
              <div className="grid gap-3 px-4 pb-4 sm:grid-cols-3">
                <SelectField
                  label={t('Fund')}
                  value={values.fund}
                  onChange={(fund) => change({ fund })}
                  options={[{ value: '', label: t('General Fund') }, { value: 'EDUCATION', label: t('Education Fund') }]}
                />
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
              </div>
            </details>
            <TextField label={t('Search by name or number')} type="search" optional value={search} onChange={setSearch} />
            {!data && !status.error && <Loading />}
            {data && (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label={t('Show only')}>
                  {STATES.map((state) => (
                    <button
                      key={state}
                      type="button"
                      aria-pressed={values.state === state}
                      onClick={() => change({ state: values.state === state ? '' : state })}
                      className="rounded-xl border border-line bg-card p-3 text-left hover:border-brand aria-pressed:border-brand aria-pressed:bg-brand-tint"
                    >
                      <span className="block text-2xl font-bold tabular-nums">{data.counts[state]}</span>
                      <span className="text-sm text-soft">{contributionStateLabels[state]}</span>
                    </button>
                  ))}
                </div>
                <Card>
                  <p>
                    {t('{fund}: {paid} received of {due} due', {
                      fund: values.fund === 'EDUCATION' ? t('Education Fund') : t('General Fund'),
                      paid: showMoney(data.paidCents),
                      due: showMoney(data.dueCents),
                    })}
                  </p>
                  <ul className="mt-2 divide-y divide-line">
                    {data.items.map((row) => (
                      <li key={row.person.id} className="flex gap-3 py-3">
                        <Avatar person={row.person} />
                        <div className="min-w-0 flex-1 space-y-1">
                          <Link
                            href={seesStatements ? `/money/statement/${row.person.id}` : `/people/${row.person.id}`}
                            className="block font-semibold hover:text-brand"
                          >
                            {row.person.fullName} <span className="font-normal text-soft">{row.person.memberNo}</span>
                          </Link>
                          <Standing name={t('General')} standing={row.general} />
                          <Standing name={t('Education')} standing={row.education} />
                          {row.overdueCents > 0 && (
                            <p className="text-sm font-semibold text-bad">{t('{amount} overdue in all', { amount: showMoney(row.overdueCents) })}</p>
                          )}
                        </div>
                      </li>
                    ))}
                    {data.items.length === 0 && <li className="py-3 text-soft">{t('No members match.')}</li>}
                  </ul>
                  <Pager of={data} onChange={(next) => change({ page: next })} />
                </Card>
              </>
            )}
          </>
        )}
      </div>
      {asking === 'open' && <OpenYearDialog year={year.year} onClose={() => setAsking(null)} onSaved={saved} />}
      {asking === 'undo' && (
        <ReasonDialog
          title={t('Undo opening {year}?', { year: year.year })}
          submit={t('Undo')}
          send={(reason) => api(`/contributions/years/${year.year}/undo`, 'POST', { reason })}
          onClose={() => setAsking(null)}
          onSaved={saved}
        >
          <p>{t('What members owe for this year is removed. Payments are kept, and count again when the year is reopened.')}</p>
        </ReasonDialog>
      )}
    </>
  );
}

function OpenYearDialog({ year, onClose, onSaved }: { year: number; onClose: () => void; onSaved: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <Dialog title={t('Open contributions for {year}?', { year })} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Open {year}', { year })}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api('/contributions/years', 'POST', { year });
            await onSaved();
            onClose();
          })
        }
      >
        <p>{t('Every member who should pay will owe these amounts. Later changes to the settings will not change this year.')}</p>
      </ActionForm>
    </Dialog>
  );
}

export default function ContributionsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Contributions />
    </Suspense>
  );
}
