export type FinancePeriod = 'today' | 'month' | 'year' | 'all' | 'custom';

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Inclusive date bounds matching finance_legacy_read.php's from/to contract. */
export function financePeriodRange(period: FinancePeriod, customStart: string, customEnd: string, now = new Date()): { from: string; to: string } {
  if (period === 'all') return { from: '', to: '' };
  if (period === 'custom') return customStart && customEnd && customStart <= customEnd
    ? { from: customStart, to: customEnd }
    : { from: '', to: '' };
  if (period === 'today') {
    const today = dateKey(now);
    return { from: today, to: today };
  }
  if (period === 'month') return {
    from: dateKey(new Date(now.getFullYear(), now.getMonth(), 1)),
    to: dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0))
  };
  return {
    from: dateKey(new Date(now.getFullYear(), 0, 1)),
    to: dateKey(new Date(now.getFullYear(), 11, 31))
  };
}
