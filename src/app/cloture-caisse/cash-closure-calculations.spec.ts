import { cashVariance, expectedCashBalance, summaryMatchesRequest } from './cash-closure-calculations';

describe('cash closure calculations', () => {
  it('includes opening cash, confirmed cash movements and documented adjustments only', () => {
    expect(expectedCashBalance(120, 500, 75, -5, true)).toBe(540);
    expect(expectedCashBalance(0, 500, 0, 0, true)).toBe(500);
  });

  it('does not turn a missing opening balance or incomplete classification into zero', () => {
    expect(expectedCashBalance(null, 500, 0, 0, true)).toBeNull();
    expect(expectedCashBalance(0, 500, 0, 0, false)).toBeNull();
  });

  it('calculates a signed, millime-rounded cash difference', () => {
    expect(cashVariance(540.125, 540)).toBe(0.125);
    expect(cashVariance(499.5, 500)).toBe(-0.5);
    expect(cashVariance(500, null)).toBeNull();
  });

  it('rejects stale summaries from another date or centre', () => {
    const current = { closure_date: '2026-12-04', centre: 'Tunis' };
    expect(summaryMatchesRequest(current, '2026-12-04', 'Tunis', null)).toBeTrue();
    expect(summaryMatchesRequest(current, '2026-12-02', 'Tunis', null)).toBeFalse();
    expect(summaryMatchesRequest(current, '2026-12-04', '', null)).toBeFalse();
  });
});
