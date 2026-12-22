'use client';

import type { FundBalance, Owing, PaymentMethod, PersonBrief } from '@family/shared';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { AmountField, MethodFields } from '@/components/money';
import { PersonPicker } from '@/components/person-picker';
import { ActionForm, Card, Choices, ErrorNotice, Loading, Notice, PageTitle, SelectField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { todayIso } from '@/lib/labels';
import { badAmount, moneyText, parseMoney, showMoney } from '@/lib/money';
import { t } from '@/lib/text';
import { useAction, useApi } from '@/lib/use-api';

interface Share {
  owing: Owing;
  /** What was typed for each fund, by fund id */
  amounts: Record<string, string>;
  appealId: string;
}

function NewPayment() {
  const router = useRouter();
  const firstMember = useSearchParams().get('member');
  const { data: funds, error: fundsError } = useApi<FundBalance[]>('/funds');
  // Sent with the payment, so that trying again after a lost connection cannot record it twice.
  const [id] = useState(() => crypto.randomUUID?.());
  const [total, setTotal] = useState('');
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(todayIso);
  const [shares, setShares] = useState<Share[]>([]);
  const [adding, setAdding] = useState(false);
  const [payer, setPayer] = useState<'MEMBER' | 'FAMILY' | 'OTHER'>('MEMBER');
  const [payerPerson, setPayerPerson] = useState<PersonBrief | null>(null);
  const [payerName, setPayerName] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, setError, run } = useAction();

  const add = (personId: string) =>
    run(async () => {
      const owing = await api<Owing>(`/contributions/owing/${personId}`);
      setShares((before) =>
        before.some((share) => share.owing.person.id === personId) ? before : [...before, { owing, amounts: {}, appealId: '' }],
      );
      setAdding(false);
    });
  useEffect(() => {
    if (firstMember) void add(firstMember);
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (fundsError) return <ErrorNotice error={fundsError} />;
  if (!funds) return <Loading />;

  const appeals = funds.filter((fund) => fund.kind === 'APPEAL' && fund.isOpen);
  const boxes = (share: Share) => [...share.owing.funds.map(({ fund }) => fund.id), ...(share.appealId ? [share.appealId] : [])];
  const typed = shares.flatMap((share) => boxes(share).map((fundId) => (share.amounts[fundId] ?? '').trim()));
  const sharedOut = typed.reduce((sum, text) => sum + (text ? (parseMoney(text) ?? 0) : 0), 0);
  const totalCents = parseMoney(total);
  const left = totalCents === null ? null : totalCents - sharedOut;
  const update = (index: number, change: Partial<Share>) =>
    setShares(shares.map((share, at) => (at === index ? { ...share, ...change } : share)));

  /** Pays what each member owes, in order. Anything extra goes to the first member's General Fund, as credit. */
  const fillIn = () => {
    let remaining = totalCents ?? 0;
    const filled = shares.map((share) => ({
      ...share,
      amounts: Object.fromEntries(
        share.owing.funds.map(({ fund, owedCents }) => {
          const part = Math.min(remaining, owedCents);
          remaining -= part;
          return [fund.id, part];
        }),
      ),
    }));
    const general = shares[0]!.owing.funds[0]!.fund.id;
    filled[0]!.amounts[general]! += remaining;
    setShares(
      filled.map((share) => ({
        ...share,
        amounts: Object.fromEntries(Object.entries(share.amounts).map(([fundId, cents]) => [fundId, cents ? moneyText(cents) : ''])),
      })),
    );
  };

  const save = () => {
    if (totalCents === null || typed.some((text) => text && parseMoney(text) === null)) return setError(badAmount);
    if (shares.length === 0) return setError(t('Choose the member this money is for'));
    if (payer === 'FAMILY' && !payerPerson) return setError(t('Choose who paid'));
    if (left !== 0) return setError(t('The shares must add up to the amount received'));
    const lines = shares.flatMap((share) =>
      boxes(share).flatMap((fundId) => {
        const amountCents = parseMoney(share.amounts[fundId] ?? '');
        return amountCents ? [{ personId: share.owing.person.id, fundId, amountCents }] : [];
      }),
    );
    return run(async () => {
      const saved = await api<{ id: string }>('/payments', 'POST', {
        id,
        paidOn,
        amountCents: totalCents,
        method,
        reference: reference || null,
        payerPersonId: payer === 'FAMILY' ? payerPerson?.id : null,
        payerName: payer === 'OTHER' ? payerName : null,
        note: note || null,
        lines,
      });
      router.replace(`/money/payments/${saved.id}?new=1`);
    });
  };

  return (
    <>
      <PageTitle title={t('Record a payment')} />
      <ActionForm onSubmit={save} busy={busy} error={error} submit={t('Save and show the receipt')} onCancel={() => router.back()}>
        <Card title={t('The money')}>
          <div className="space-y-4">
            <AmountField label={t('Amount received, in KES')} value={total} onChange={setTotal} />
            <MethodFields method={method} reference={reference} onMethod={setMethod} onReference={setReference} />
            <TextField label={t('Date paid')} type="date" max={todayIso()} value={paidOn} onChange={setPaidOn} />
          </div>
        </Card>

        <Card title={t('Who is it for?')}>
          <div className="space-y-4">
            {shares.map((share, index) => (
              <fieldset key={share.owing.person.id} className="rounded-lg border border-line p-3">
                <legend className="px-1 font-semibold">
                  {share.owing.person.fullName} <span className="font-normal text-soft">{share.owing.person.memberNo}</span>
                </legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {share.owing.funds.map(({ fund, owedCents, creditCents }) => (
                    <AmountField
                      key={fund.id}
                      label={fund.name}
                      optional
                      hint={
                        owedCents > 0
                          ? t('Owes {amount}', { amount: showMoney(owedCents) })
                          : creditCents > 0
                            ? t('Has paid {amount} ahead', { amount: showMoney(creditCents) })
                            : t('Owes nothing')
                      }
                      value={share.amounts[fund.id] ?? ''}
                      onChange={(text) => update(index, { amounts: { ...share.amounts, [fund.id]: text } })}
                    />
                  ))}
                  {appeals.length > 0 && (
                    <SelectField
                      label={t('Appeal')}
                      optional
                      value={share.appealId}
                      onChange={(appealId) => update(index, { appealId })}
                      options={[{ value: '', label: t('None') }, ...appeals.map((fund) => ({ value: fund.id, label: fund.name }))]}
                    />
                  )}
                  {share.appealId && (
                    <AmountField
                      label={t('For the appeal')}
                      value={share.amounts[share.appealId] ?? ''}
                      onChange={(text) => update(index, { amounts: { ...share.amounts, [share.appealId]: text } })}
                    />
                  )}
                </div>
                <button type="button" className="link mt-2 py-1" onClick={() => setShares(shares.filter((_, at) => at !== index))}>
                  {t('Remove')}
                </button>
              </fieldset>
            ))}

            {shares.length === 0 || adding ? (
              <PersonPicker
                label={shares.length === 0 ? t('Member') : t('Another member')}
                hint={t('Only registered members can be credited.')}
                value={null}
                onChange={(person) => person && void add(person.id)}
                allow={(person) => person.memberNo !== null && !shares.some((share) => share.owing.person.id === person.id)}
              />
            ) : (
              <button type="button" className="btn btn-plain" onClick={() => setAdding(true)}>
                {t('Share with another member')}
              </button>
            )}

            {shares.length > 0 && totalCents !== null && (
              <div aria-live="polite">
                <Notice tone={left === 0 ? 'good' : 'warn'}>
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    {left === 0
                      ? t('All {amount} is shared out.', { amount: showMoney(totalCents) })
                      : left! > 0
                        ? t('{amount} still to share out.', { amount: showMoney(left!) })
                        : t('{amount} too much is shared out.', { amount: showMoney(-left!) })}
                    {left !== 0 && (
                      <button type="button" className="btn btn-plain" onClick={fillIn}>
                        {t('Fill in what they owe')}
                      </button>
                    )}
                  </span>
                </Notice>
              </div>
            )}
          </div>
        </Card>

        <Card title={t('Who paid?')}>
          <div className="space-y-4">
            <Choices
              label={t('The money came from')}
              value={payer}
              onChange={setPayer}
              options={[
                { value: 'MEMBER', label: t('The member') },
                { value: 'FAMILY', label: t('Someone else in the family') },
                { value: 'OTHER', label: t('Someone outside the family') },
              ]}
            />
            {payer === 'FAMILY' && <PersonPicker label={t('Payer')} value={payerPerson} onChange={setPayerPerson} />}
            {payer === 'OTHER' && <TextField label={t('Payer’s name')} maxLength={120} value={payerName} onChange={setPayerName} />}
            <TextField label={t('Note')} optional maxLength={500} value={note} onChange={setNote} />
          </div>
        </Card>
      </ActionForm>
    </>
  );
}

export default function NewPaymentPage() {
  return (
    <Suspense fallback={<Loading />}>
      <NewPayment />
    </Suspense>
  );
}
