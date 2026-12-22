'use client';

import type { FlagView } from '@family/shared';
import { useState } from 'react';
import { PersonRow } from '@/components/person';
import { ReasonDialog } from '@/components/profile-dialogs';
import { Badge, Card, ErrorNotice, Loading, PageTitle } from '@/components/ui';
import { api } from '@/lib/api';
import { flagLabels } from '@/lib/labels';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function ReviewPage() {
  const { data, error, reload } = useApi<FlagView[]>('/review');
  const [checking, setChecking] = useState<FlagView | null>(null);
  if (error) return <ErrorNotice error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageTitle title={t('Records to check')} note={t('These were saved, but something about them is unusual. Correct the record, or say why it is right.')} />
      {data.length === 0 ? (
        <Card>
          <p className="text-soft">{t('Nothing to check.')}</p>
        </Card>
      ) : (
        <ul className="space-y-3">
          {data.map((flag) => (
            <li key={flag.id}>
              <Card>
                <Badge tone="warn">{flagLabels[flag.kind]}</Badge>
                <p className="mt-2">{flag.detail}</p>
                <div className="my-2 divide-y divide-line">
                  <PersonRow person={flag.person} />
                  {flag.otherPerson && <PersonRow person={flag.otherPerson} />}
                </div>
                <button type="button" className="btn btn-plain" onClick={() => setChecking(flag)}>
                  {t('Mark as checked')}
                </button>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {checking && (
        <ReasonDialog
          title={t('Mark as checked')}
          submit={t('Save')}
          onClose={() => setChecking(null)}
          onSaved={reload}
          send={(reason) => api(`/review/${checking.id}/resolve`, 'POST', { reason })}
        >
          <p>{checking.detail}</p>
        </ReasonDialog>
      )}
    </>
  );
}
