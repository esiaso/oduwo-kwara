'use client';

import { type ContributionYear, EXEMPTION_REASONS, type ExemptionReason, type ExemptionView, type PersonBrief } from '@family/shared';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { PersonRow } from '@/components/person';
import { PersonPicker } from '@/components/person-picker';
import { ReasonDialog } from '@/components/profile-dialogs';
import { ActionForm, Card, Choices, Dialog, ErrorNotice, Loading, PageTitle, SelectField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { exemptionLabels, todayIso } from '@/lib/labels';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function ExemptionsPage() {
  const { has } = useMe();
  const canChange = has('ADMIN', 'TREASURER');
  const { data: years, error: yearsError } = useApi<ContributionYear[]>('/contributions/years');
  const [chosen, setYear] = useState('');
  const current = years?.find((entry) => entry.startsOn <= todayIso())?.year;
  const year = chosen || (current ? String(current) : '');
  const { data, error, reload } = useApi<ExemptionView[]>(year ? `/contributions/exemptions?year=${year}` : null);
  const [open, setOpen] = useState<'new' | ExemptionView | null>(null);
  if (yearsError ?? error) return <ErrorNotice error={yearsError ?? error} />;
  if (!years || !data) return <Loading />;
  return (
    <>
      <PageTitle title={t('Exemptions')} note={t('Members excused for one year. Age limits apply by themselves and are not listed here.')}>
        {canChange && (
          <button type="button" className="btn btn-main" onClick={() => setOpen('new')}>
            {t('Excuse a member')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        <SelectField
          label={t('Year')}
          value={year}
          onChange={setYear}
          options={years.map((entry) => ({ value: String(entry.year), label: String(entry.year) }))}
        />
        <Card>
          {data.length === 0 && <p className="text-soft">{t('No one is excused for {year}.', { year })}</p>}
          <ul className="divide-y divide-line">
            {data.map((exemption) => (
              <li key={exemption.id}>
                <PersonRow
                  person={exemption.person}
                  detail={[exemptionLabels[exemption.reason], exemption.fund?.name ?? t('both funds'), exemption.note].filter(Boolean).join(' · ')}
                  end={
                    canChange && (
                      <button type="button" className="link py-2" onClick={() => setOpen(exemption)}>
                        {t('End')}
                      </button>
                    )
                  }
                />
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {open === 'new' && <ExemptionDialog year={Number(year)} onClose={() => setOpen(null)} onSaved={reload} />}
      {open && open !== 'new' && (
        <ReasonDialog
          title={t('End the exemption of {name}?', { name: open.person.fullName })}
          submit={t('End exemption')}
          send={(reason) => api(`/contributions/exemptions/${open.id}/end`, 'POST', { reason })}
          onClose={() => setOpen(null)}
          onSaved={reload}
        >
          <p>{t('They will owe the contributions for {year} again.', { year })}</p>
        </ReasonDialog>
      )}
    </>
  );
}

function ExemptionDialog({ year, onClose, onSaved }: { year: number; onClose: () => void; onSaved: () => void }) {
  const [person, setPerson] = useState<PersonBrief | null>(null);
  const [reason, setReason] = useState<ExemptionReason | ''>('');
  const [note, setNote] = useState('');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    if (!person) return setError(t('Choose a member'));
    return run(async () => {
      await api('/contributions/exemptions', 'POST', { personId: person.id, year, reason, note: note || null });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={t('Excuse a member for {year}', { year })} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        <PersonPicker label={t('Member')} value={person} onChange={setPerson} allow={(option) => option.memberNo !== null} />
        <Choices label={t('Reason')} value={reason} onChange={setReason} options={EXEMPTION_REASONS.map((value) => ({ value, label: exemptionLabels[value] }))} />
        <TextField label={t('Note')} optional hint={t('Only administrators and treasurers can read it.')} maxLength={500} value={note} onChange={setNote} />
      </ActionForm>
    </Dialog>
  );
}
