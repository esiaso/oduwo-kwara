'use client';

import { ADULT_AGE, CONSENT_METHODS, type ConsentMethod, type PersonBrief } from '@family/shared';
import { consentMethodLabels, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { SelectField, TextField } from './ui';

export interface ConsentValues {
  givenById: string;
  method: ConsentMethod;
  givenOn: string;
}

export const newConsent = (): ConsentValues => ({ givenById: '', method: 'SIGNED_FORM', givenOn: todayIso() });

/** A guide for the form only. The API decides who counts as a child. */
export function looksLikeMinor(birthDate: string): boolean {
  if (!birthDate) return false;
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year + ADULT_AGE, month - 1, day)) > new Date();
}

export function ConsentFields({
  minor,
  parents,
  values,
  onChange,
}: {
  minor: boolean;
  parents: PersonBrief[];
  values: ConsentValues;
  onChange: (values: ConsentValues) => void;
}) {
  const set = (change: Partial<ConsentValues>) => onChange({ ...values, ...change });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {minor && (
        <SelectField
          label={t('Parent or guardian who agreed')}
          value={values.givenById}
          onChange={(givenById) => set({ givenById })}
          options={[
            { value: '', label: t('Choose one') },
            ...parents.filter((parent) => !parent.isDeceased).map((parent) => ({ value: parent.id, label: parent.fullName })),
          ]}
        />
      )}
      <SelectField
        label={t('How they agreed')}
        value={values.method}
        onChange={(method) => set({ method })}
        options={CONSENT_METHODS.map((value) => ({ value, label: consentMethodLabels[value] }))}
      />
      <TextField label={t('Date they agreed')} type="date" max={todayIso()} value={values.givenOn} onChange={(givenOn) => set({ givenOn })} />
    </div>
  );
}
