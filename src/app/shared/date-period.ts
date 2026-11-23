export type DatePeriod = 'today' | 'month' | 'year' | 'all' | 'custom';

export interface FinanceFilterOptions<T> {
  query?: string;
  center?: string;
  centerValue?: (row: T) => unknown;
  status?: string;
  statusValue?: (row: T) => unknown;
  type?: string;
  typeValue?: (row: T) => unknown;
  period: DatePeriod;
  customStart: string;
  customEnd: string;
  dateValue: (row: T) => unknown;
  searchValues: (row: T) => unknown[];
}

export function filterFinanceRows<T>(rows: T[], options: FinanceFilterOptions<T>, now: Date = new Date()): T[] {
  const query = (options.query || '').trim().toLocaleLowerCase('fr');
  return rows.filter(row =>
    (!options.center || String(options.centerValue?.(row) ?? '') === options.center) &&
    (!options.status || String(options.statusValue?.(row) ?? '') === options.status) &&
    (!options.type || String(options.typeValue?.(row) ?? '') === options.type) &&
    matchesDatePeriod(options.dateValue(row), options.period, options.customStart, options.customEnd, now) &&
    (!query || options.searchValues(row).some(value => String(value ?? '').toLocaleLowerCase('fr').includes(query)))
  );
}

/** Return a local calendar date key without shifting SQL DATE values by timezone. */
export function localDateKey(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).trim();
  const dateOnly = text.match(/^(\d{4}-\d{2}-\d{2})(?:$|[ T])/);
  if (dateOnly && !/[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(text)) {
    return dateOnly[1];
  }

  const normalized = text.includes(' ') && !text.includes('T')
    ? text.replace(' ', 'T')
    : text;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

export function matchesDatePeriod(
  value: unknown,
  period: DatePeriod,
  customStart: string,
  customEnd: string,
  now: Date = new Date()
): boolean {
  if (period === 'all') return true;
  const key = localDateKey(value);
  if (!key) return false;

  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (period === 'today') return key === today;
  if (period === 'month') return key.slice(0, 7) === today.slice(0, 7);
  if (period === 'year') return key.slice(0, 4) === today.slice(0, 4);
  if (period === 'custom') return !!customStart && !!customEnd && key >= customStart && key <= customEnd;
  return true;
}
