import { filterFinanceRows, localDateKey, matchesDatePeriod } from './date-period';

describe('date period filters', () => {
  const now = new Date(2026, 10, 19, 12, 0, 0);

  it('compares a date-only value to the local calendar day without UTC shifting', () => {
    expect(localDateKey('2026-11-19')).toBe('2026-11-19');
    expect(matchesDatePeriod('2026-11-19', 'today', '', '', now)).toBeTrue();
    expect(matchesDatePeriod('2026-11-18', 'today', '', '', now)).toBeFalse();
  });

  it('matches current month and year boundaries', () => {
    expect(matchesDatePeriod('2026-11-01', 'month', '', '', now)).toBeTrue();
    expect(matchesDatePeriod('2026-10-31', 'month', '', '', now)).toBeFalse();
    expect(matchesDatePeriod('2026-01-01', 'year', '', '', now)).toBeTrue();
    expect(matchesDatePeriod('2025-12-31', 'year', '', '', now)).toBeFalse();
  });

  it('uses inclusive custom date bounds and rejects incomplete or invalid dates', () => {
    expect(matchesDatePeriod('2026-11-10', 'custom', '2026-11-10', '2026-11-15', now)).toBeTrue();
    expect(matchesDatePeriod('2026-11-15', 'custom', '2026-11-10', '2026-11-15', now)).toBeTrue();
    expect(matchesDatePeriod('2026-11-16', 'custom', '2026-11-10', '2026-11-15', now)).toBeFalse();
    expect(matchesDatePeriod('2026-11-12', 'custom', '2026-11-10', '', now)).toBeFalse();
    expect(matchesDatePeriod('', 'today', '', '', now)).toBeFalse();
  });

  it('keeps all dates when the period is Tout', () => {
    expect(matchesDatePeriod(null, 'all', '', '', now)).toBeTrue();
  });

  it('combines invoice text, centre, payment status and period filters', () => {
    const fixtures = [
      { number: 'INV-1', patient: 'Synthetic One', centre: 'Tunis', status: 'Paid', date: '2026-11-03' },
      { number: 'INV-2', patient: 'Synthetic Two', centre: 'Sfax', status: 'Paid', date: '2026-11-03' },
      { number: 'INV-3', patient: 'Synthetic Three', centre: 'Tunis', status: 'Unpaid', date: '2026-10-03' }
    ];
    const result = filterFinanceRows(fixtures, {
      query: 'synthetic one', center: 'Tunis', centerValue: row => row.centre,
      status: 'Paid', statusValue: row => row.status,
      period: 'month', customStart: '', customEnd: '', dateValue: row => row.date,
      searchValues: row => [row.number, row.patient, row.centre]
    }, now);
    expect(result.map(row => row.number)).toEqual(['INV-1']);
  });

  it('combines pack status and centre with the selected date window', () => {
    const fixtures = [
      { patient: 'Synthetic Pack A', centre: 'Sousse', status: 'En cours', started_on: '2026-11-01' },
      { patient: 'Synthetic Pack B', centre: 'Sousse', status: 'Épuisé', started_on: '2026-11-01' }
    ];
    const result = filterFinanceRows(fixtures, {
      center: 'Sousse', centerValue: row => row.centre,
      status: 'Épuisé', statusValue: row => row.status,
      period: 'month', customStart: '', customEnd: '', dateValue: row => row.started_on,
      searchValues: row => [row.patient]
    }, now);
    expect(result.map(row => row.patient)).toEqual(['Synthetic Pack B']);
  });

  it('combines transfer type and status without requiring live records', () => {
    const fixtures = [
      { ref: 'TEST-A', centre: 'Tunis', type: 'incoming', status: 'confirmed', date: '2026-11-19' },
      { ref: 'TEST-B', centre: 'Tunis', type: 'outgoing', status: 'confirmed', date: '2026-11-19' }
    ];
    const result = filterFinanceRows(fixtures, {
      center: 'Tunis', centerValue: row => row.centre,
      type: 'incoming', typeValue: row => row.type,
      status: 'confirmed', statusValue: row => row.status,
      period: 'today', customStart: '', customEnd: '', dateValue: row => row.date,
      searchValues: row => [row.ref]
    }, now);
    expect(result.map(row => row.ref)).toEqual(['TEST-A']);
  });
});
