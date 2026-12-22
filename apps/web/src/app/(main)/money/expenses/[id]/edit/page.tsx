'use client';

import type { ExpenseView } from '@family/shared';
import { useParams } from 'next/navigation';
import { ExpenseForm } from '@/components/expense-form';
import { ErrorNotice, Loading, Notice, PageTitle } from '@/components/ui';
import { t } from '@/lib/text';
import { useApi } from '@/lib/use-api';

export default function EditExpensePage() {
  const { id } = useParams<{ id: string }>();
  const { data: expense, error } = useApi<ExpenseView>(`/expenses/${id}`);
  if (error) return <ErrorNotice error={error} />;
  if (!expense) return <Loading />;
  return (
    <>
      <PageTitle title={t('Change expense {ref}', { ref: expense.refNo })} />
      {expense.status !== 'DRAFT' && (
        <div className="mb-4">
          <Notice>{t('Saving a change cancels any approvals. The committee decides again.')}</Notice>
        </div>
      )}
      <ExpenseForm expense={expense} />
    </>
  );
}
