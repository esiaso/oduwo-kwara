'use client';

import type { BursaryView } from '@family/shared';
import { useParams } from 'next/navigation';
import { BursaryForm } from '@/components/bursary';
import { ErrorNotice, Loading, Notice, PageTitle } from '@/components/ui';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function EditBursaryPage() {
  const { id } = useParams<{ id: string }>();
  const { data: bursary, error } = useApi<BursaryView>(`/bursaries/${id}`);
  if (error) return <ErrorNotice error={error} />;
  if (!bursary) return <Loading />;
  if (!bursary.can.edit) return <Notice>{t('This application can no longer be changed.')}</Notice>;
  return (
    <>
      <PageTitle title={t('Change application {ref}', { ref: bursary.refNo })} note={`${bursary.student.fullName}, ${bursary.year}`} />
      {bursary.status !== 'DRAFT' && (
        <div className="mb-4">
          <Notice>{t('Saving a change sends this back to the start. Any approvals given so far no longer count.')}</Notice>
        </div>
      )}
      <BursaryForm student={bursary.student} year={bursary.year} bursary={bursary} />
    </>
  );
}
