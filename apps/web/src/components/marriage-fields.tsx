'use client';

import { MARRIAGE_TYPES, type MarriageStatus, type MarriageType } from '@family/shared';
import { useEffect } from 'react';
import { marriageStatusLabels, marriageTypeLabels, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { SelectField, TextField } from './ui';

export interface MarriageValues {
  type: MarriageType;
  status: MarriageStatus;
  startDate: string;
  endDate: string;
}

export const emptyMarriage: MarriageValues = { type: 'CUSTOMARY', status: 'MARRIED', startDate: '', endDate: '' };

export function marriageBody(values: MarriageValues) {
  const ended = values.status === 'DIVORCED' || values.status === 'WIDOWED';
  return {
    type: values.type,
    status: values.status,
    startDate: values.startDate || null,
    endDate: ended ? values.endDate || null : null,
  };
}

/** Only offers the statuses that make sense, given whether one of the two has died. */
export function MarriageFields({
  values,
  onChange,
  oneHasDied,
}: {
  values: MarriageValues;
  onChange: (values: MarriageValues) => void;
  oneHasDied: boolean;
}) {
  const set = (change: Partial<MarriageValues>) => onChange({ ...values, ...change });
  const statuses: MarriageStatus[] = oneHasDied ? ['WIDOWED', 'DIVORCED'] : ['MARRIED', 'SEPARATED', 'DIVORCED'];
  const status = statuses.includes(values.status) ? values.status : statuses[0]!;
  useEffect(() => {
    if (status !== values.status) onChange({ ...values, status });
  });
  const ended = status === 'DIVORCED' || status === 'WIDOWED';
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SelectField
        label={t('Type of marriage')}
        value={values.type}
        onChange={(type) => set({ type })}
        options={MARRIAGE_TYPES.map((value) => ({ value, label: marriageTypeLabels[value] }))}
      />
      <SelectField
        label={t('The marriage now')}
        value={status}
        onChange={(value) => set({ status: value })}
        options={statuses.map((value) => ({ value, label: marriageStatusLabels[value] }))}
      />
      <TextField optional label={t('Started on')} type="date" max={todayIso()} value={values.startDate} onChange={(startDate) => set({ startDate })} />
      {ended && (
        <TextField optional label={t('Ended on')} type="date" max={todayIso()} value={values.endDate} onChange={(endDate) => set({ endDate })} />
      )}
    </div>
  );
}
