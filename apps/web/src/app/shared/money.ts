import { CURRENCY_SYMBOLS, type Currency, type CurrencyTotals } from '@planpad/shared';

/** "€1,234.56" */
export function fmtMoney(amount: number, currency: Currency): string {
  const num = amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${CURRENCY_SYMBOLS[currency]}${num}`;
}

/**
 * "€1,234.56 · $40.00" — only currencies with a non-zero total; "€0.00" when
 * nothing is booked at all. Currencies are never converted or summed together.
 */
export function fmtTotals(totals: CurrencyTotals): string {
  const parts: string[] = [];
  if (totals.EUR !== 0) parts.push(fmtMoney(totals.EUR, 'EUR'));
  if (totals.USD !== 0) parts.push(fmtMoney(totals.USD, 'USD'));
  return parts.length ? parts.join(' · ') : fmtMoney(0, 'EUR');
}
