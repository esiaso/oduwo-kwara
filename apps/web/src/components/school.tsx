'use client';

import type { SchoolRecordView, SchoolView } from '@family/shared';
import { useState } from 'react';
import { api } from '@/lib/api';
import { schoolStateLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { useMe } from './me';
import { ActionForm, Badge, CheckField, Dialog, SelectField, TextAreaField, TextField } from './ui';

const tones = { IN_SCHOOL: 'good', OUT_OF_SCHOOL: 'warn', COMPLETED: 'plain' } as const;

export function SchoolBadges({ record }: { record: SchoolRecordView }) {
  return (
    <>
      <Badge tone={tones[record.state]}>{schoolStateLabels[record.state]}</Badge>
      {record.needsSupport && <Badge tone="bad">{t('Needs support')}</Badge>}
    </>
  );
}

/** "Grade 5, Lake School" or why they are not there */
export function schoolSummary(record: SchoolRecordView): string {
  if (record.state !== 'IN_SCHOOL') return record.outcomeNote ?? '';
  return [record.className, record.school?.name].filter(Boolean).join(', ');
}

/** The schools on the list. Clerks can add one without leaving the form. */
export function SchoolField({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const { isClerk } = useMe();
  const { data, reload } = useApi<SchoolView[]>('/education/schools');
  const [adding, setAdding] = useState(false);
  const schools = (data ?? []).filter((school) => school.isActive || school.id === value);
  return (
    <div>
      <SelectField
        label={t('School')}
        hint={isClerk ? undefined : t('If the school is not on the list, ask a clerk to add it.')}
        value={value}
        onChange={onChange}
        options={[
          { value: '', label: t('Choose…') },
          ...schools.map((school) => ({ value: school.id, label: [school.name, school.place].filter(Boolean).join(', ') })),
        ]}
      />
      {isClerk && (
        <button type="button" className="link py-2" onClick={() => setAdding(true)}>
          {t('Add a school that is not on the list')}
        </button>
      )}
      {adding && (
        <SchoolDialog
          school={null}
          onClose={() => setAdding(false)}
          onSaved={async (id) => {
            await reload();
            onChange(id);
          }}
        />
      )}
    </div>
  );
}

export function SchoolDialog({
  school,
  onClose,
  onSaved,
}: {
  school: SchoolView | null;
  onClose: () => void;
  onSaved: (id: string) => void | Promise<void>;
}) {
  const [name, setName] = useState(school?.name ?? '');
  const [place, setPlace] = useState(school?.place ?? '');
  const [paymentDetails, setPaymentDetails] = useState(school?.paymentDetails ?? '');
  const [isActive, setActive] = useState(school?.isActive ?? true);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={school ? t('Change this school') : t('Add a school')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            const body = { name, place: place || null, paymentDetails: paymentDetails || null, isActive };
            const id = school
              ? await api(`/education/schools/${school.id}`, 'PUT', body).then(() => school.id)
              : (await api<{ id: string }>('/education/schools', 'POST', body)).id;
            await onSaved(id);
            onClose();
          })
        }
      >
        <TextField label={t('Name of the school')} maxLength={120} value={name} onChange={setName} />
        <TextField label={t('Town or county')} optional maxLength={120} value={place} onChange={setPlace} />
        <TextAreaField
          label={t('How to pay the school')}
          optional
          hint={t('Paybill or bank account from the fee structure. The treasurer sees this when paying a bursary.')}
          rows={2}
          maxLength={300}
          value={paymentDetails}
          onChange={setPaymentDetails}
        />
        {school && <CheckField label={t('Still used')} help={t('Turn this off to take it out of the choices. Old records keep it.')} checked={isActive} onChange={setActive} />}
      </ActionForm>
    </Dialog>
  );
}
