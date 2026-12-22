'use client';

import type { DatePrecision, Gender, IsoDate } from '@family/shared';
import { DATE_PRECISIONS } from '@family/shared';
import { precisionLabels, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { Choices, SelectField, TextField } from './ui';

export interface PersonValues {
  fullName: string;
  otherNames: string;
  gender: Gender | '';
  birthDate: IsoDate;
  birthYear: string;
  birthPrecision: DatePrecision;
  phone: string;
  email: string;
  idNumber: string;
  residence: string;
  occupation: string;
  skills: string;
  nextOfKin: { name: string; relation: string; phone: string };
}

export const emptyPerson: PersonValues = {
  fullName: '',
  otherNames: '',
  gender: '',
  birthDate: '',
  birthYear: '',
  birthPrecision: 'EXACT',
  phone: '',
  email: '',
  idNumber: '',
  residence: '',
  occupation: '',
  skills: '',
  nextOfKin: { name: '', relation: '', phone: '' },
};

/** Turns the form into what the API expects. */
export function personBody(values: PersonValues) {
  const { birthYear, skills, nextOfKin, ...rest } = values;
  return {
    ...rest,
    birthDate: values.birthPrecision === 'YEAR' ? `${birthYear}-01-01` : values.birthDate,
    skills: skills.split(',').map((skill) => skill.trim()).filter(Boolean),
    nextOfKin: nextOfKin.name.trim() ? [nextOfKin] : [],
  };
}

interface Props {
  values: PersonValues;
  onChange: (values: PersonValues) => void;
}

export function MainFields({ values, onChange }: Props) {
  const set = (change: Partial<PersonValues>) => onChange({ ...values, ...change });
  return (
    <>
      <TextField label={t('Full name')} value={values.fullName} onChange={(fullName) => set({ fullName })} autoComplete="off" />
      <Choices
        label={t('Gender')}
        value={values.gender}
        onChange={(gender) => set({ gender })}
        options={[
          { value: 'FEMALE', label: t('Female') },
          { value: 'MALE', label: t('Male') },
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label={t('Date of birth')}
          value={values.birthPrecision}
          onChange={(birthPrecision) => set({ birthPrecision })}
          options={DATE_PRECISIONS.map((value) => ({ value, label: precisionLabels[value] }))}
        />
        {values.birthPrecision === 'YEAR' ? (
          <TextField
            label={t('Year of birth')}
            inputMode="numeric"
            pattern="(18|19|20)[0-9]{2}"
            title={t('A year such as 1948')}
            maxLength={4}
            value={values.birthYear}
            onChange={(birthYear) => set({ birthYear })}
          />
        ) : (
          <TextField
            label={values.birthPrecision === 'EXACT' ? t('Born on') : t('Born around')}
            type="date"
            min="1800-01-01"
            max={todayIso()}
            value={values.birthDate}
            onChange={(birthDate) => set({ birthDate })}
          />
        )}
      </div>
    </>
  );
}

export function ExtraFields({ values, onChange }: Props) {
  const set = (change: Partial<PersonValues>) => onChange({ ...values, ...change });
  const kin = (change: Partial<PersonValues['nextOfKin']>) => set({ nextOfKin: { ...values.nextOfKin, ...change } });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <TextField optional label={t('Other names')} hint={t('Nickname, or a name used before')} value={values.otherNames} onChange={(otherNames) => set({ otherNames })} />
      <TextField optional label={t('Phone')} type="tel" value={values.phone} onChange={(phone) => set({ phone })} />
      <TextField optional label={t('Email')} type="email" value={values.email} onChange={(email) => set({ email })} />
      <TextField optional label={t('ID number')} value={values.idNumber} onChange={(idNumber) => set({ idNumber })} autoComplete="off" />
      <TextField optional label={t('Where they live')} value={values.residence} onChange={(residence) => set({ residence })} />
      <TextField optional label={t('Occupation')} value={values.occupation} onChange={(occupation) => set({ occupation })} />
      <div className="sm:col-span-2">
        <TextField optional label={t('Skills')} hint={t('Put a comma between each one, such as: teaching, tailoring')} value={values.skills} onChange={(skills) => set({ skills })} />
      </div>
      <TextField optional label={t('Next of kin')} value={values.nextOfKin.name} onChange={(name) => kin({ name })} />
      <TextField optional label={t('Next of kin’s phone')} type="tel" value={values.nextOfKin.phone} onChange={(phone) => kin({ phone })} />
      <TextField optional label={t('How they are related')} hint={t('For example: brother')} value={values.nextOfKin.relation} onChange={(relation) => kin({ relation })} />
    </div>
  );
}
