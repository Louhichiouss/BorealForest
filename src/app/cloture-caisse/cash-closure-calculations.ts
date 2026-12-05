export interface CashSummaryIdentity {
  closure_date?: string | null;
  centre?: string | null;
}

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function roundDinars(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/** Physical cash balance: opening float + cash receipts - cash expenses + documented adjustments. */
export function expectedCashBalance(
  opening: unknown,
  cashReceipts: unknown,
  cashExpenses: unknown,
  cashAdjustments: unknown,
  classificationComplete: boolean
): number | null {
  const values = [opening, cashReceipts, cashExpenses, cashAdjustments].map(finiteNumber);
  if (!classificationComplete || values.some(value => value === null)) return null;
  const [start, receipts, expenses, adjustments] = values as number[];
  return roundDinars(start + receipts - expenses + adjustments);
}

/** Positive means over; negative means short. */
export function cashVariance(actual: unknown, expected: unknown): number | null {
  const counted = finiteNumber(actual);
  const balance = finiteNumber(expected);
  return counted === null || balance === null ? null : roundDinars(counted - balance);
}

/** Reject delayed responses so a previous date/centre cannot overwrite the current summary. */
export function summaryMatchesRequest(
  summary: CashSummaryIdentity | null | undefined,
  date: string,
  centre: string,
  centreScope: string | null | undefined
): boolean {
  if (!summary || summary.closure_date !== date) return false;
  const expectedCentre = centre || centreScope || 'Tous les centres';
  return summary.centre === expectedCentre;
}
