'use client';

import type { CriterionView, ScoringMeasure } from '@family/shared';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { ActionForm, Badge, Card, CheckField, Dialog, ErrorNotice, Loading, PageTitle, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

const measured: Record<ScoringMeasure, string | null> = {
  MANUAL: null,
  ORPHAN: t('Points are suggested from the family tree.'),
  FEE_BALANCE: t('Points are suggested from the school record.'),
  PREVIOUS_SUPPORT: t('Points are suggested from earlier bursaries.'),
};

export default function ScoringPage() {
  const { has } = useMe();
  const { data, error, reload } = useApi<CriterionView[]>('/bursaries/criteria');
  const [open, setOpen] = useState<CriterionView | 'new' | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  const isAdmin = has('ADMIN');
  return (
    <>
      <PageTitle title={t('Scoring guide')} note={t('Scores help the committee compare applications. They never decide on their own.')}>
        {isAdmin && (
          <button type="button" className="btn btn-main" onClick={() => setOpen('new')}>
            {t('Add a rule')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        {data.map((criterion) => (
          <Card
            key={criterion.id}
            title={criterion.name}
            action={
              isAdmin && (
                <button type="button" className="link py-2" onClick={() => setOpen(criterion)}>
                  {t('Change')}
                </button>
              )
            }
          >
            <p className="mb-2 flex flex-wrap gap-1.5">
              <Badge tone="good">{t('Up to {points} points', { points: criterion.maxPoints })}</Badge>
              {!criterion.isActive && <Badge>{t('No longer used')}</Badge>}
            </p>
            <p className="max-w-prose">
              {criterion.guidance} {measured[criterion.measure]}
            </p>
          </Card>
        ))}
      </div>
      {open && <CriterionDialog criterion={open === 'new' ? null : open} onClose={() => setOpen(null)} onSaved={reload} />}
    </>
  );
}

function CriterionDialog({ criterion, onClose, onSaved }: { criterion: CriterionView | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(criterion?.name ?? '');
  const [guidance, setGuidance] = useState(criterion?.guidance ?? '');
  const [maxPoints, setMax] = useState(String(criterion?.maxPoints ?? 10));
  const [isActive, setActive] = useState(criterion?.isActive ?? true);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={criterion ? t('Change this rule') : t('Add a rule')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/bursaries/criteria${criterion ? `/${criterion.id}` : ''}`, criterion ? 'PUT' : 'POST', {
              name,
              guidance,
              maxPoints: Number(maxPoints),
              isActive,
            });
            onSaved();
            onClose();
          })
        }
      >
        <TextField label={t('Name')} maxLength={80} value={name} onChange={setName} />
        <TextAreaField label={t('How to give points')} maxLength={500} value={guidance} onChange={setGuidance} />
        <TextField label={t('Most points')} type="number" min={1} max={100} value={maxPoints} onChange={setMax} />
        {criterion && <CheckField label={t('Still used')} checked={isActive} onChange={setActive} />}
      </ActionForm>
    </Dialog>
  );
}
