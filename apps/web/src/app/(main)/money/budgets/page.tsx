'use client';

import type { BudgetRow, CategoryView, ContributionYear, FundBalance } from '@family/shared';
import { useState } from 'react';
import { useMe } from '@/components/me';
import { AmountField } from '@/components/money';
import { ActionForm, Badge, Card, CheckField, Dialog, ErrorNotice, Loading, PageTitle, SelectField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { todayIso } from '@/lib/labels';
import { badAmount, moneyText, parseMoney, showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

type Open = { name: 'budget'; row: BudgetRow | null } | { name: 'category'; category: CategoryView | null };

export default function BudgetsPage() {
  const { has } = useMe();
  const canChange = has('TREASURER');
  const { data: years, error: yearsError } = useApi<ContributionYear[]>('/contributions/years');
  const [chosen, setYear] = useState('');
  const current = years?.find((entry) => entry.startsOn <= todayIso())?.year;
  const year = chosen || (current ? String(current) : '');
  const { data: rows, error, reload } = useApi<BudgetRow[]>(year ? `/budgets?year=${year}` : null);
  const { data: categories, reload: reloadCategories } = useApi<CategoryView[]>('/budgets/categories');
  const { data: funds } = useApi<FundBalance[]>('/funds');
  const [open, setOpen] = useState<Open | null>(null);
  if (yearsError ?? error) return <ErrorNotice error={yearsError ?? error} />;
  if (!years || !rows || !categories || !funds) return <Loading />;

  const options = [...new Set([...years.map((entry) => entry.year), current! + 1])].sort((a, b) => b - a);
  const main = funds.filter((fund) => fund.kind !== 'APPEAL');
  return (
    <>
      <PageTitle title={t('Budgets')} note={t('A budget is a plan. Going over it shows a warning but does not stop an expense.')}>
        {canChange && (
          <button type="button" className="btn btn-main" onClick={() => setOpen({ name: 'budget', row: null })}>
            {t('Set a budget')}
          </button>
        )}
      </PageTitle>
      <div className="space-y-4">
        <SelectField label={t('Year')} value={year} onChange={setYear} options={options.map((value) => ({ value: String(value), label: String(value) }))} />
        {main.map((fund) => {
          const own = rows.filter((row) => row.fund.id === fund.id);
          const sum = (key: 'budgetCents' | 'spentCents') => own.reduce((total, row) => total + row[key], 0);
          return (
            <Card key={fund.id} title={fund.name}>
              {own.length === 0 ? (
                <p className="text-soft">{t('No budget or spending for {year}.', { year })}</p>
              ) : (
                <>
                  <ul className="divide-y divide-line">
                    {own.map((row) => (
                      <BudgetLine key={row.category.id} row={row} onChange={canChange ? () => setOpen({ name: 'budget', row }) : undefined} />
                    ))}
                  </ul>
                  <p className="mt-2 border-t border-line pt-3 font-semibold">
                    {t('Total: {spent} spent of {budget}', { spent: showMoney(sum('spentCents')), budget: showMoney(sum('budgetCents')) })}
                  </p>
                </>
              )}
            </Card>
          );
        })}
        <Card
          title={t('Expense categories')}
          action={
            canChange && (
              <button type="button" className="link py-1" onClick={() => setOpen({ name: 'category', category: null })}>
                {t('Add a category')}
              </button>
            )
          }
        >
          <ul className="divide-y divide-line">
            {categories.map((category) => (
              <li key={category.id} className="flex min-h-11 items-center justify-between gap-3 py-1">
                <span>
                  {category.name} {!category.isActive && <Badge>{t('No longer used')}</Badge>}
                </span>
                {canChange && (
                  <button type="button" className="link py-1" onClick={() => setOpen({ name: 'category', category })}>
                    {t('Change')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      {open?.name === 'budget' && (
        <BudgetDialog row={open.row} year={Number(year)} funds={main} categories={categories.filter((category) => category.isActive)} onClose={() => setOpen(null)} onSaved={reload} />
      )}
      {open?.name === 'category' && <CategoryDialog category={open.category} onClose={() => setOpen(null)} onSaved={reloadCategories} />}
    </>
  );
}

function BudgetLine({ row, onChange }: { row: BudgetRow; onChange?: () => void }) {
  const { budgetCents, spentCents, committedCents } = row;
  const used = spentCents + committedCents;
  const over = used - budgetCents;
  return (
    <li className="py-3">
      <div className="flex items-start justify-between gap-3">
        <span className="font-semibold">{row.category.name}</span>
        {onChange && (
          <button type="button" className="link" onClick={onChange}>
            {t('Change')}
          </button>
        )}
      </div>
      {budgetCents > 0 && (
        <div className="my-2 h-2.5 overflow-hidden rounded-full bg-[#e9edea]" aria-hidden>
          <div className={`h-full rounded-full ${over > 0 ? 'bg-bad' : 'bg-brand'}`} style={{ width: `${Math.min(100, (used / budgetCents) * 100)}%` }} />
        </div>
      )}
      <p className="text-sm text-soft">
        {budgetCents > 0
          ? t('{spent} spent of {budget}', { spent: showMoney(spentCents), budget: showMoney(budgetCents) })
          : t('{spent} spent, with no budget', { spent: showMoney(spentCents) })}
        {committedCents > 0 && `, ${t('{amount} approved and not yet paid', { amount: showMoney(committedCents) })}`}
      </p>
      {budgetCents > 0 && over > 0 && <p className="text-sm font-semibold text-bad">{t('{amount} over budget', { amount: showMoney(over) })}</p>}
    </li>
  );
}

function BudgetDialog({
  row,
  year,
  funds,
  categories,
  onClose,
  onSaved,
}: {
  row: BudgetRow | null;
  year: number;
  funds: FundBalance[];
  categories: CategoryView[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [fundId, setFund] = useState(row?.fund.id ?? funds[0]!.id);
  const [categoryId, setCategory] = useState(row?.category.id ?? categories[0]?.id ?? '');
  const [amount, setAmount] = useState(row?.budgetCents ? moneyText(row.budgetCents) : '');
  const { busy, error, setError, run } = useAction();
  const save = () => {
    const amountCents = parseMoney(amount);
    if (amountCents === null) return setError(badAmount);
    return run(async () => {
      await api('/budgets', 'PUT', { year, fundId, categoryId, amountCents });
      onSaved();
      onClose();
    });
  };
  return (
    <Dialog title={row ? t('{category} in {year}', { category: row.category.name, year }) : t('Set a budget for {year}', { year })} onClose={onClose}>
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save')} onCancel={onClose}>
        {!row && (
          <>
            <SelectField label={t('Fund')} value={fundId} onChange={setFund} options={funds.map((fund) => ({ value: fund.id, label: fund.name }))} />
            <SelectField label={t('Category')} value={categoryId} onChange={setCategory} options={categories.map((entry) => ({ value: entry.id, label: entry.name }))} />
          </>
        )}
        <AmountField label={t('Budget for the year, in KES')} hint={t('Enter 0 for no budget.')} value={amount} onChange={setAmount} />
      </ActionForm>
    </Dialog>
  );
}

function CategoryDialog({ category, onClose, onSaved }: { category: CategoryView | null; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(category?.name ?? '');
  const [isActive, setActive] = useState(category?.isActive ?? true);
  const { busy, error, run } = useAction();
  return (
    <Dialog title={category ? t('Change this category') : t('Add a category')} onClose={onClose}>
      <ActionForm
        busy={busy}
        error={error}
        submit={t('Save')}
        onCancel={onClose}
        onSubmit={() =>
          run(async () => {
            const body = { name, isActive };
            await (category ? api(`/budgets/categories/${category.id}`, 'PUT', body) : api('/budgets/categories', 'POST', body));
            onSaved();
            onClose();
          })
        }
      >
        <TextField label={t('Name')} maxLength={60} value={name} onChange={setName} />
        {category && <CheckField label={t('Can be chosen for new expenses')} checked={isActive} onChange={setActive} />}
      </ActionForm>
    </Dialog>
  );
}
