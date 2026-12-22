'use client';

import { type LevelView, SCHOOL_STATES, type SchoolHistory, type SchoolState } from '@family/shared';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { AmountField } from '@/components/money';
import { SchoolField } from '@/components/school';
import {
  ActionForm,
  Card,
  CheckField,
  Choices,
  DocumentField,
  ErrorNotice,
  Loading,
  Notice,
  PageTitle,
  SelectField,
  TextAreaField,
  TextField,
} from '@/components/ui';
import { api } from '@/lib/api';
import { schoolStateLabels } from '@/lib/labels';
import { badAmount, moneyText, parseMoney } from '@/lib/money';
import { documentForm } from '@/lib/photo';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

export default function SchoolRecordPage() {
  const { personId, year } = useParams<{ personId: string; year: string }>();
  const { data, error } = useApi<SchoolHistory>(`/education/students/${personId}`);
  const { data: levels, error: levelsError } = useApi<LevelView[]>('/education/levels');
  if (error || levelsError) return <ErrorNotice error={error ?? levelsError} />;
  if (!data || !levels) return <Loading />;
  return (
    <>
      <PageTitle title={t('{name}, {year}', { name: data.person.fullName, year })} note={t('School record for the year')} />
      <RecordForm history={data} year={Number(year)} levels={levels} />
    </>
  );
}

function RecordForm({ history, year, levels }: { history: SchoolHistory; year: number; levels: LevelView[] }) {
  const router = useRouter();
  const { person, records } = history;
  const record = records.find((entry) => entry.year === year);
  // Last year's school is usually still right. Fees and notes are not, so they start empty.
  const previous = records.find((entry) => entry.year < year && entry.state === 'IN_SCHOOL');
  const start = record ?? previous;
  const amount = (cents: number | null | undefined) => (cents === null || cents === undefined ? '' : moneyText(cents));

  const [state, setState] = useState<SchoolState>(record?.state ?? 'IN_SCHOOL');
  const [schoolId, setSchool] = useState(start?.school?.id ?? '');
  const [levelId, setLevel] = useState(start?.level?.id ?? '');
  const [className, setClass] = useState(record?.className ?? '');
  const [admissionNo, setAdmission] = useState(start?.admissionNo ?? '');
  const [isBoarding, setBoarding] = useState(start?.isBoarding ?? false);
  const [fees, setFees] = useState(amount(record?.feesCents));
  const [balance, setBalance] = useState(amount(record?.feeBalanceCents));
  const [performanceNote, setPerformance] = useState(record?.performanceNote ?? '');
  const [outcomeNote, setOutcome] = useState(record?.outcomeNote ?? '');
  const [needsSupport, setNeeds] = useState(record?.needsSupport ?? false);
  const [supportReason, setReason] = useState(record?.supportReason ?? '');
  const [support, setSupport] = useState(amount(record?.supportCents));
  const [reportCard, setReportCard] = useState<File | null>(null);
  const { busy, error, setError, run } = useAction();
  const inSchool = state === 'IN_SCHOOL';

  const save = () => {
    const amounts = [fees, balance, support].map((text) => (text.trim() ? parseMoney(text) : undefined));
    if (amounts.includes(null)) return setError(badAmount);
    const [feesCents, feeBalanceCents, supportCents] = amounts.map((cents) => cents ?? null);
    const base = `/education/students/${person.id}/${year}`;
    return run(async () => {
      await api(base, 'PUT', {
        state,
        levelId: levelId || null,
        needsSupport,
        supportReason: needsSupport ? supportReason : null,
        supportCents: needsSupport ? supportCents : null,
        ...(inSchool
          ? {
              schoolId: schoolId || null,
              className,
              admissionNo: admissionNo || null,
              isBoarding,
              feesCents,
              feeBalanceCents,
              performanceNote: performanceNote || null,
            }
          : { outcomeNote }),
      });
      if (reportCard && inSchool) await api(`${base}/report-card`, 'PUT', await documentForm('file', reportCard));
      router.replace(`/school/${person.id}`);
    });
  };

  return (
    <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={() => router.back()}>
      {!record && previous && (
        <Notice tone="good">{t('The school is filled in from {year}. Check it, and enter the new class.', { year: previous.year })}</Notice>
      )}
      <Card>
        <div className="space-y-4">
          <Choices
            label={t('This year they are')}
            value={state}
            onChange={setState}
            options={SCHOOL_STATES.map((value) => ({ value, label: schoolStateLabels[value] }))}
          />
          {inSchool && <SchoolField value={schoolId} onChange={setSchool} />}
          <SelectField
            label={state === 'COMPLETED' ? t('Level finished') : inSchool ? t('Level') : t('Last level')}
            optional={!inSchool}
            value={levelId}
            onChange={setLevel}
            options={[
              { value: '', label: t('Choose…') },
              ...levels.filter((level) => level.isActive || level.id === levelId).map((level) => ({ value: level.id, label: level.name })),
            ]}
          />
          {inSchool ? (
            <>
              <TextField
                label={t('Class or year of study')}
                hint={previous && !record ? t('Last year: {class}', { class: previous.className ?? '' }) : t('Such as Grade 5, Form 3 or Year 2')}
                maxLength={60}
                value={className}
                onChange={setClass}
              />
              <TextField label={t('Admission number')} optional maxLength={60} value={admissionNo} onChange={setAdmission} />
              <CheckField label={t('Boarder')} checked={isBoarding} onChange={setBoarding} />
              <div className="grid gap-4 sm:grid-cols-2">
                <AmountField label={t('Fees for the year, in KES')} optional value={fees} onChange={setFees} />
                <AmountField label={t('Still to be paid, in KES')} optional value={balance} onChange={setBalance} />
              </div>
              <TextField
                label={t('How they are doing')}
                optional
                hint={t('Such as mean grade B, or needs help with maths')}
                maxLength={500}
                value={performanceNote}
                onChange={setPerformance}
              />
              <DocumentField
                label={record?.hasReportCard ? t('Replace the report card') : t('Report card')}
                optional
                onChange={setReportCard}
              />
            </>
          ) : (
            <TextField
              label={state === 'COMPLETED' ? t('What did they finish?') : t('Why are they out of school?')}
              hint={state === 'COMPLETED' ? t('Such as Diploma in Nursing. They will no longer be on the list to update.') : undefined}
              maxLength={500}
              value={outcomeNote}
              onChange={setOutcome}
            />
          )}
          <CheckField label={t('Needs support with school')} checked={needsSupport} onChange={setNeeds} />
          {needsSupport && (
            <>
              <TextAreaField
                label={t('Why is support needed?')}
                hint={t('Only clerks, the family and those who review a bursary application see this.')}
                maxLength={1000}
                value={supportReason}
                onChange={setReason}
              />
              <AmountField label={t('How much would help, in KES')} optional value={support} onChange={setSupport} />
            </>
          )}
        </div>
      </Card>
    </ActionForm>
  );
}
