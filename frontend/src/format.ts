const IST_OFFSET_MS = 330 * 60_000;

/** Today in India (YYYY-MM-DD), whatever the clock zone of this computer is. */
export function indianToday(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD. The API sends plain dates as they are and timestamps in UTC; those are shown as the Indian date. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const at = value.length > 10 ? new Date(value).getTime() : NaN;
  return Number.isNaN(at) ? value.slice(0, 10) : new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD HH:MM in India, of a UTC timestamp from the API. */
export function formatDateTime(value: string | null | undefined): string {
  const at = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(at) ? '—' : new Date(at + IST_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
}

const ACRONYMS = /\b(aitt|prn|cbt|nims|dst|mfa|sidh|cts|ojt)\b/gi;

/** STUDENT_UPDATED -> Student updated: the English key of a code that comes from the API. */
export function codeLabel(code: string): string {
  const text = code.replaceAll('_', ' ').toLowerCase();
  return (text.charAt(0).toUpperCase() + text.slice(1)).replace(ACRONYMS, (word) => word.toUpperCase()).replace(/\bmou\b/i, 'MoU');
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function numberInWords(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
  for (const [size, name] of [[10_000_000, 'Crore'], [100_000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']] as const) {
    if (n >= size) return `${numberInWords(Math.floor(n / size))} ${name} ${numberInWords(n % size)}`.trim();
  }
  return '';
}

/** 12500.50 -> Rupees Twelve Thousand Five Hundred and Fifty Paise Only, as Indian receipts have it. */
export function amountInWords(amount: string | number): string {
  const [rupees, paise] = Number(amount).toFixed(2).split('.').map(Number) as [number, number];
  return `Rupees ${numberInWords(rupees) || 'Zero'}${paise ? ` and ${numberInWords(paise)} Paise` : ''} Only`;
}
