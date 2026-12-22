'use client';

import type { CategoryView, ExpenseView, FundBalance, PersonBrief } from '@family/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { todayIso } from '@/lib/labels';
import { badAmount, moneyText, parseMoney } from '@/lib/money';
import { documentForm } from '@/lib/photo';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';
import { AmountField, FundField } from './money';
import { PersonPicker } from './person-picker';
import { ActionForm, Card, CheckField, DocumentField, ErrorNotice, Loading, SelectField, TextAreaField, TextField } from './ui';

export async function sendReceipt(expenseId: string, file: File) {
  await api(`/expenses/${expenseId}/receipt`, 'PUT', await documentForm('receipt', file));
}

/** For a new expense, or one being changed. */
export function ExpenseForm({ expense }: { expense?: ExpenseView }) {
  const router = useRouter();
  const { data: funds, error: fundsError } = useApi<FundBalance[]>('/funds');
  const { data: categories, error: categoriesError } = useApi<CategoryView[]>('/budgets/categories');
  const [amount, setAmount] = useState(expense ? moneyText(expense.amountCents) : '');
  const [categoryId, setCategory] = useState(expense?.categoryId ?? '');
  const [fundId, setFund] = useState(expense?.fund.id ?? '');
  const [expenseOn, setDate] = useState(expense?.expenseOn ?? todayIso());
  const [isFamily, setFamily] = useState(Boolean(expense?.payee));
  const [payee, setPayee] = useState<PersonBrief | null>(expense?.payee ?? null);
  const [payeeName, setPayeeName] = useState(expense?.payeeName ?? '');
  const [isWelfare, setWelfare] = useState(Boolean(expense?.beneficiary));
  const [beneficiary, setBeneficiary] = useState<PersonBrief | null>(expense?.beneficiary ?? null);
  const [description, setDescription] = useState(expense?.description ?? '');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [submitNow, setSubmitNow] = useState(true);
  // Kept if a later step fails, so that trying again does not make a second expense.
  const [savedId, setSavedId] = useState(expense?.id);
  const { busy, error, setError, run } = useAction();
  const loadError = fundsError ?? categoriesError;
  if (loadError) return <ErrorNotice error={loadError} />;
  if (!funds || !categories) return <Loading />;

  const save = () => {
    const amountCents = parseMoney(amount);
    if (amountCents === null) return setError(badAmount);
    if (!categoryId || !fundId) return setError(t('Choose a category and a fund'));
    if (isFamily && !payee) return setError(t('Choose who will be paid'));
    if (isWelfare && !beneficiary) return setError(t('Choose the member this support is for'));
    const body = {
      amountCents,
      categoryId,
      fundId,
      expenseOn,
      payeeName: isFamily ? payee!.fullName : payeeName,
      payeePersonId: isFamily ? payee!.id : null,
      beneficiaryPersonId: isWelfare ? beneficiary!.id : null,
      description,
    };
    return run(async () => {
      let id = savedId;
      if (id) await api(`/expenses/${id}`, 'PUT', body);
      else ({ id } = await api<{ id: string }>('/expenses', 'POST', body));
      setSavedId(id);
      if (receipt) await sendReceipt(id, receipt);
      if (submitNow) await api(`/expenses/${id}/submit`, 'POST');
      router.replace(`/money/expenses/${id}`);
    });
  };

  return (
    <ActionForm onSubmit={save} busy={busy} error={error} submit={submitNow ? t('Send for approval') : t('Save draft')} onCancel={() => router.back()}>
      <Card>
        <div className="space-y-4">
          <AmountField value={amount} onChange={setAmount} />
          <SelectField
            label={t('Category')}
            value={categoryId}
            onChange={setCategory}
            options={[
              { value: '', label: t('Choose…') },
              ...categories
                .filter((category) => category.isActive || category.id === expense?.categoryId)
                .map((category) => ({ value: category.id, label: category.name })),
            ]}
          />
          <FundField label={t('Pay from')} funds={funds.filter((fund) => fund.isOpen || fund.balanceCents > 0)} value={fundId} onChange={setFund} />
          <TextField label={t('Date')} type="date" value={expenseOn} onChange={setDate} />
          <CheckField
            label={t('The money goes to someone in the family')}
            help={t('Their close relatives will not be able to approve it.')}
            checked={isFamily}
            onChange={setFamily}
          />
          {isFamily ? (
            <PersonPicker label={t('Who will be paid?')} value={payee} onChange={setPayee} />
          ) : (
            <TextField label={t('Who will be paid?')} hint={t('A shop, hospital or person')} maxLength={120} value={payeeName} onChange={setPayeeName} />
          )}
          <CheckField
            label={t('This is welfare support for a member')}
            help={t('Only active members can receive it. This is checked again when it is approved and paid.')}
            checked={isWelfare}
            onChange={setWelfare}
          />
          {isWelfare && (
            <PersonPicker
              label={t('Which member is it for?')}
              value={beneficiary}
              onChange={setBeneficiary}
              allow={(person) => person.membershipStatus === 'ACTIVE' && !person.isDeceased}
            />
          )}
          <TextAreaField label={t('What is it for?')} maxLength={1000} value={description} onChange={setDescription} />
          <DocumentField label={t('Receipt or quotation')} optional hint={t('A photo or PDF. You can also add it later.')} onChange={setReceipt} />
          <CheckField
            label={t('Send to the committee now')}
            help={t('Leave this off to keep it as a draft.')}
            checked={submitNow}
            onChange={setSubmitNow}
          />
        </div>
      </Card>
    </ActionForm>
  );
}
