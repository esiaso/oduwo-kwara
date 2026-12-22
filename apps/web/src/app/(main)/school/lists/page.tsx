'use client';

import type { LevelView, SchoolView } from '@family/shared';
import { useState } from 'react';
import { SchoolDialog } from '@/components/school';
import { ActionForm, Badge, Card, CheckField, Dialog, ErrorNotice, Loading, PageTitle, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function SchoolListsPage() {
  const { data: schools, error, reload } = useApi<SchoolView[]>('/education/schools');
  const { data: levels, error: levelsError, reload: reloadLevels } = useApi<LevelView[]>('/education/levels');
  const [school, setSchool] = useState<SchoolView | 'new' | null>(null);
  const [level, setLevel] = useState<LevelView | 'new' | null>(null);
  if (error || levelsError) return <ErrorNotice error={error ?? levelsError} />;
  if (!schools || !levels) return <Loading />;
  const add = (onClick: () => void) => (
    <button type="button" className="btn btn-plain" onClick={onClick}>
      {t('Add')}
    </button>
  );
  const row = (item: SchoolView | LevelView, detail: string, onClick: () => void) => (
    <li key={item.id}>
      <button type="button" className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:text-brand" onClick={onClick}>
        <span className="min-w-0">
          <span className="block font-semibold">{item.name}</span>
          {detail && <span className="block text-sm text-soft">{detail}</span>}
        </span>
        {!item.isActive && <Badge>{t('No longer used')}</Badge>}
      </button>
    </li>
  );
  return (
    <>
      <PageTitle title={t('Schools and levels')} note={t('Tap one to change it.')} />
      <div className="space-y-4">
        <Card title={t('Schools')} action={add(() => setSchool('new'))}>
          <ul className="divide-y divide-line">
            {schools.map((item) => row(item, [item.place, item.paymentDetails].filter(Boolean).join(' · '), () => setSchool(item)))}
            {schools.length === 0 && <li className="py-2 text-soft">{t('No schools yet.')}</li>}
          </ul>
        </Card>
        <Card title={t('Levels')} action={add(() => setLevel('new'))}>
          <ul className="divide-y divide-line">{levels.map((item) => row(item, '', () => setLevel(item)))}</ul>
        </Card>
      </div>
      {school && <SchoolDialog school={school === 'new' ? null : school} onClose={() => setSchool(null)} onSaved={reload} />}
      {level && <LevelDialog level={level === 'new' ? null : level} onClose={() => setLevel(null)} onSaved={reloadLevels} />}
    </>
  );
}

function LevelDialog({ level, onClose, onSaved }: { level: LevelView | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(level?.name ?? '');
  const [isActive, setActive] = useState(level?.isActive ?? true);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={level ? t('Change this level') : t('Add a level')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            await api(`/education/levels${level ? `/${level.id}` : ''}`, level ? 'PUT' : 'POST', { name, isActive });
            onSaved();
            onClose();
          })
        }
      >
        <TextField label={t('Name')} maxLength={80} value={name} onChange={setName} />
        {level && <CheckField label={t('Still used')} checked={isActive} onChange={setActive} />}
      </ActionForm>
    </Dialog>
  );
}
