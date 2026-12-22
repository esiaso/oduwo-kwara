'use client';

import { CASE_STATUSES, type CaseBrief, type CheckInPlanView, type CheckInSuggestion, type Page } from '@family/shared';
import { useRouter } from 'next/navigation';
import { Suspense, useState } from 'react';
import { useMe } from '@/components/me';
import { Card, CheckField, ErrorNotice, Loading, PageTitle, Pager, SelectField, Tabs } from '@/components/ui';
import { CaseDialog, CaseRow, CheckInCard, PlanDialog } from '@/components/welfare';
import { query } from '@/lib/api';
import { checkInReasonLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { useFilters } from '@/lib/use-filters';

function Welfare() {
  const router = useRouter();
  const { isClerk } = useMe();
  const { values, page, change } = useFilters('/welfare', ['tab', 'status']);
  const [adding, setAdding] = useState(false);
  const isCheckIns = values.tab === 'check-ins';
  return (
    <>
      <PageTitle
        title={t('Welfare')}
        note={isClerk ? t('Notes here are seen only by administrators, clerks and the contact person.') : t('The members you look after. Please keep what you read here private.')}
      >
        {isClerk && !isCheckIns && (
          <button type="button" className="btn btn-main" onClick={() => setAdding(true)}>
            {t('Open a case')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        <Tabs
          label={t('Welfare')}
          value={isCheckIns ? 'check-ins' : ''}
          options={[
            { value: '', label: t('Cases') },
            { value: 'check-ins', label: t('Check-ins') },
          ]}
          onChange={(tab) => change({ tab, status: '' })}
        />
        {isCheckIns ? <CheckIns /> : <Cases status={values.status || 'OPEN'} page={page} change={change} />}
      </div>
      {adding && <CaseDialog onClose={() => setAdding(false)} onSaved={(id) => router.push(`/welfare/cases/${id}`)} />}
    </>
  );
}

function Cases({ status, page, change }: { status: string; page: number; change: (next: { status?: string; page?: string }) => void }) {
  const shown = CASE_STATUSES.find((entry) => entry === status);
  const { data, error } = useApi<Page<CaseBrief>>(`/welfare/cases${query({ status: shown, page })}`);
  return (
    <>
      <SelectField
        label={t('Show')}
        value={status}
        onChange={(next) => change({ status: next })}
        options={[
          { value: 'OPEN', label: t('Open cases') },
          { value: 'CLOSED', label: t('Closed cases') },
          { value: 'ALL', label: t('All cases') },
        ]}
      />
      <ErrorNotice error={error} />
      {!data && !error && <Loading />}
      {data && (
        <Card>
          <ul className="divide-y divide-line">
            {data.items.map((item) => (
              <li key={item.id}>
                <CaseRow item={item} />
              </li>
            ))}
            {data.items.length === 0 && <li className="py-2 text-soft">{t('No cases here.')}</li>}
          </ul>
          <Pager of={data} onChange={(next) => change({ page: next })} />
        </Card>
      )}
    </>
  );
}

function CheckIns() {
  const { me, isClerk } = useMe();
  const { data, error, reload } = useApi<CheckInPlanView[]>('/welfare/check-ins');
  const suggestions = useApi<CheckInSuggestion[]>(isClerk ? '/welfare/check-ins/suggestions' : null);
  const [adding, setAdding] = useState(false);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const refresh = () => {
    void reload();
    void suggestions.reload();
  };
  const mine = data.filter((plan) => plan.assignedTo.id === me.id);
  const others = data.filter((plan) => plan.assignedTo.id !== me.id);
  const list = (plans: CheckInPlanView[]) => (
    <ul className="divide-y divide-line">
      {plans.map((plan) => (
        <li key={plan.id}>
          <CheckInCard plan={plan} onSaved={refresh} />
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <Card title={t('For you to make')}>{mine.length > 0 ? list(mine) : <p className="text-soft">{t('You have not been asked to check in on anyone.')}</p>}</Card>
      {isClerk && (
        <>
          <Card
            title={t('Made by others')}
            action={
              <button type="button" className="link py-2" onClick={() => setAdding(true)}>
                {t('Plan another')}
              </button>
            }
          >
            {others.length > 0 ? list(others) : <p className="text-soft">{t('None planned.')}</p>}
          </Card>
          {suggestions.data && suggestions.data.length > 0 && <Suggestions key={suggestions.data.length} items={suggestions.data} onSaved={refresh} />}
        </>
      )}
      {adding && <PlanDialog onClose={() => setAdding(false)} onSaved={refresh} />}
    </>
  );
}

const keyOf = (item: CheckInSuggestion) => `${item.person.id} ${item.reason}`;

function Suggestions({ items, onSaved }: { items: CheckInSuggestion[]; onSaved: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [planning, setPlanning] = useState(false);
  return (
    <Card title={t('Nobody is checking on them yet')}>
      <p className="text-soft">{t('Elderly, widowed, orphaned and unwell members with no check-ins planned. Tick the ones that one person can look after.')}</p>
      <ul className="my-2 divide-y divide-line">
        {items.map((item) => {
          const key = keyOf(item);
          return (
            <li key={key}>
              <CheckField
                label={item.person.fullName}
                help={[checkInReasonLabels[item.reason], item.age !== null && t('aged {n}', { n: item.age })].filter(Boolean).join(' · ')}
                checked={chosen.includes(key)}
                onChange={(checked) => setChosen(checked ? [...chosen, key] : chosen.filter((entry) => entry !== key))}
              />
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn btn-main" disabled={chosen.length === 0} onClick={() => setPlanning(true)}>
        {t('Plan check-ins')}
      </button>
      {planning && <PlanDialog chosen={items.filter((item) => chosen.includes(keyOf(item)))} onClose={() => setPlanning(false)} onSaved={onSaved} />}
    </Card>
  );
}

export default function WelfarePage() {
  return (
    <Suspense fallback={<Loading />}>
      <Welfare />
    </Suspense>
  );
}
