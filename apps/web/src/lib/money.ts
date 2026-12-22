import { t } from './text';

const format = new Intl.NumberFormat('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Whole cents to "KES 1,500.00" */
export function showMoney(cents: number): string {
  return `${cents < 0 ? '−' : ''}KES ${format.format(Math.abs(cents) / 100)}`;
}

export const badAmount = t('Enter an amount such as 2000 or 2000.50');

/** Works on the digits themselves, so that cents are never rounded. Null when it is not an amount. */
export function parseMoney(text: string): number | null {
  const match = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(text.replaceAll(',', '').trim());
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : null;
}

/** For filling a box with an amount that is already known */
export function moneyText(cents: number): string {
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}
