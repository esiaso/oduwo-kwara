'use client';

import type { MemberWelfare } from '@family/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, Card, ErrorNotice, Loading, Notice, PageTitle } from '@/components/ui';
import { CaseDialog, CaseRow, CheckInCard, NeedDialog, PlanDialog } from '@/components/welfare';
import { api } from '@/lib/api';
import { showDate, welfareKindLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function MemberWelfarePage() {
  const { personId } = useParams<{ personId: string }>();
  const router = useRouter();
  const { data, error, reload } = useApi<MemberWelfare>(`/welfare/members/${personId}`);
  const [open, setOpen] = useState<'need' | 'case' | 'plan' | null>(null);
  const ending = useAction();
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const { person, blocked } = data;
  const dialog = { person, onClose: () => setOpen(null), onSaved: reload };
  const add = (label: string, name: 'need' | 'case' | 'plan') =>
    !blocked && (
      <button type="button" className="link py-2" onClick={() => setOpen(name)}>
        {label}
      </button>
    );

  return (
    <>
      <PageTitle title={person.fullName} note={t('Welfare records')}>
        <Link href={`/people/${person.id}`} className="btn btn-plain">
          {t('Profile')}
        </Link>
      </PageTitle>
      <div className="space-y-4">
        {blocked && <Notice>{t('{reason}. Welfare support is only for active members.', { reason: blocked })}</Notice>}
        <ErrorNotice error={ending.error} />
        <Card title={t('Needs')} action={add(t('Record a need'), 'need')}>
          {data.needs.length === 0 ? (
            <p className="text-soft">{t('None recorded.')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.needs.map((need) => (
                <li key={need.id} className="flex items-start justify-between gap-3 py-2.5">
                  <span>
                    <span className="font-semibold">{welfareKindLabels[need.kind]}</span> {need.endedOn && <Badge>{t('Ended')}</Badge>}
                    <span className="block text-sm text-soft">
                      {need.endedOn
                        ? t('{from} to {to}', { from: showDate(need.since), to: showDate(need.endedOn) })
                        : t('Since {date}', { date: showDate(need.since) })}
                    </span>
                    {need.note && <span className="block whitespace-pre-line">{need.note}</span>}
                  </span>
                  {!need.endedOn && (
                    <button
                      type="button"
                      className="link shrink-0 py-2"
                      disabled={ending.busy}
                      onClick={() => ending.run(async () => {
                        await api(`/welfare/needs/${need.id}/end`, 'POST');
                        await reload();
                      })}
                    >
                      {t('It has ended')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('Cases')} action={add(t('Open a case'), 'case')}>
          {data.cases.length === 0 ? (
            <p className="text-soft">{t('None recorded.')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.cases.map((item) => (
                <li key={item.id}>
                  <CaseRow item={item} />
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title={t('Check-ins')} action={add(t('Plan check-ins'), 'plan')}>
          {data.plans.length === 0 ? (
            <p className="text-soft">{t('None planned.')}</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.plans.map((plan) => (
                <li key={plan.id}>
                  <CheckInCard plan={plan} onSaved={reload} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {open === 'need' && <NeedDialog {...dialog} />}
      {open === 'plan' && <PlanDialog {...dialog} />}
      {open === 'case' && <CaseDialog {...dialog} onSaved={(id) => router.push(`/welfare/cases/${id}`)} />}
    </>
  );
}
