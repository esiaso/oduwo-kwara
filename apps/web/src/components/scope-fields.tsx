'use client';

import type { TreeData } from '@family/shared';
import type { ReactNode } from 'react';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';
import { SelectField } from './ui';

interface Scope {
  branch: string;
  generation: string;
}

/** Folded away on arrival, so that a phone shows the numbers first. */
export function Filters({ isOn, children }: { isOn: boolean; children: ReactNode }) {
  return (
    <details className="no-print rounded-xl border border-line bg-card" open={isOn}>
      <summary className="px-4 py-3 font-semibold">{t('Filters')}</summary>
      <div className="grid gap-3 px-4 pb-4 sm:grid-cols-3">{children}</div>
    </details>
  );
}

/** Limits a list to one branch, one generation, or both. */
export function ScopeFields({ values, change }: { values: Scope; change: (next: Partial<Scope>) => void }) {
  const { data: tree } = useApi<TreeData>('/tree');
  const generations = [...new Set((tree?.people ?? []).flatMap((person) => person.generation ?? []))].sort((a, b) => a - b);
  return (
    <>
      <SelectField
        label={t('Branch')}
        value={values.branch}
        onChange={(branch) => change({ branch })}
        options={[{ value: '', label: t('All branches') }, ...(tree?.branches ?? []).map((branch) => ({ value: branch.id, label: branch.name }))]}
      />
      <SelectField
        label={t('Generation')}
        value={values.generation}
        onChange={(generation) => change({ generation })}
        options={[{ value: '', label: t('All generations') }, ...generations.map((value) => ({ value: String(value), label: String(value) }))]}
      />
    </>
  );
}
