'use client';

import type { PersonDetails, PersonProfile } from '@family/shared';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ExtraFields, MainFields, personBody, type PersonValues } from '@/components/person-fields';
import { ActionForm, Card, CheckField, ErrorNotice, Loading, PageTitle, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function EditPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error } = useApi<PersonProfile>(`/people/${id}`);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  if (!data.details || !data.canEdit) return <ErrorNotice error={t('Your role does not allow this.')} />;
  return <EditForm person={data} details={data.details} />;
}

function EditForm({ person, details }: { person: PersonProfile; details: PersonDetails }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  const kin = details.nextOfKin[0];
  const [values, setValues] = useState<PersonValues>({
    fullName: person.fullName,
    otherNames: details.otherNames ?? '',
    gender: person.gender,
    birthDate: details.birthPrecision === 'YEAR' ? '' : (details.birthDate ?? ''),
    birthYear: details.birthDate?.slice(0, 4) ?? '',
    birthPrecision: details.birthPrecision,
    phone: details.phone ?? '',
    email: details.email ?? '',
    idNumber: details.idNumber ?? '',
    residence: details.residence ?? '',
    occupation: details.occupation ?? '',
    skills: details.skills.join(', '),
    nextOfKin: { name: kin?.name ?? '', relation: kin?.relation ?? '', phone: kin?.phone ?? '' },
  });
  const [isFounder, setFounder] = useState(details.isFounder);
  const [note, setNote] = useState(details.parentUnknownNote ?? '');

  return (
    <>
      <PageTitle title={t('Edit {name}', { name: person.fullName })} />
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save changes')}
        onCancel={() => router.push(`/people/${person.id}`)}
        onSubmit={() =>
          run(async () => {
            await api(`/people/${person.id}`, 'PUT', { ...personBody(values), isFounder, parentUnknownNote: note });
            router.push(`/people/${person.id}`);
          })
        }
      >
        <Card title={t('Main details')}>
          <div className="space-y-4">
            <MainFields values={values} onChange={setValues} />
            {person.parents.length === 0 && (
              <>
                <CheckField
                  label={t('A founder of the family')}
                  help={t('Founders are Generation 1. The tree starts from them.')}
                  checked={isFounder}
                  onChange={setFounder}
                />
                {!isFounder && <TextField optional label={t('Note about unknown parents')} value={note} onChange={setNote} />}
              </>
            )}
          </div>
        </Card>
        <Card title={t('Other details')}>
          <ExtraFields values={values} onChange={setValues} />
        </Card>
      </ActionForm>
    </>
  );
}
