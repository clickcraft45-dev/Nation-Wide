import { statementBounds, statementPeriodLabel } from './statement-period';

describe('statementPeriodLabel', () => {
  it('names a whole month', () => {
    expect(statementPeriodLabel('2026-11-01', '2026-11-30')).toEqual({
      kind: 'Monthly',
      label: 'November 2026',
    });
    expect(statementPeriodLabel('2028-02-01', '2028-02-29').kind).toBe(
      'Monthly',
    );
  });

  it('names financial-year quarters, Q4 spanning the new calendar year', () => {
    expect(statementPeriodLabel('2026-10-01', '2026-12-31')).toEqual({
      kind: 'Quarterly',
      label: 'Q3 FY 2026-27 (Oct to Dec 2026)',
    });
    expect(statementPeriodLabel('2027-01-01', '2027-03-31')).toEqual({
      kind: 'Quarterly',
      label: 'Q4 FY 2026-27 (Jan to Mar 2027)',
    });
    expect(statementPeriodLabel('2026-04-01', '2026-06-30').label).toMatch(
      /^Q1 FY 2026-27/,
    );
  });

  it('names a financial year', () => {
    expect(statementPeriodLabel('2026-04-01', '2027-03-31')).toEqual({
      kind: 'Yearly',
      label: 'FY 2026-27',
    });
  });

  it('prints the dates for anything else', () => {
    expect(statementPeriodLabel('2026-11-03', '2026-11-26')).toEqual({
      kind: 'Custom',
      label: '3 Nov 2026 to 26 Nov 2026',
    });
    // Three whole months that are not a financial quarter.
    expect(statementPeriodLabel('2026-05-01', '2026-07-31').kind).toBe(
      'Custom',
    );
  });
});

describe('statementBounds', () => {
  it('runs from midnight IST on the first day to midnight IST after the last', () => {
    const { start, end } = statementBounds('2026-11-01', '2026-11-30');
    expect(start.toISOString()).toBe('2026-10-31T18:30:00.000Z');
    expect(end.toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });

  it('refuses anything that is not a calendar date', () => {
    expect(() => statementBounds('2026-11', '2026-11-30')).toThrow();
  });
});
