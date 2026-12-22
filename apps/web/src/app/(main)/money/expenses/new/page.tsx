import { ExpenseForm } from '@/components/expense-form';
import { PageTitle } from '@/components/ui';
import { t } from '@/lib/text';

export default function NewExpensePage() {
  return (
    <>
      <PageTitle title={t('Enter an expense')} note={t('The committee approves it before any money is paid.')} />
      <ExpenseForm />
    </>
  );
}
